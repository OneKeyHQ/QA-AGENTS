// Polygon native-token synthetic editor. No transaction, wallet or transport.
// FeeEditor exposes maxBaseFee + priorityFee, not an independent total Max Fee.
// TxAdvancedSettingsContainer displays data read-only; input is on SendAmountInput.
// Assume custom nonce and tx messages enabled, gas-limit validation enabled,
// and strict decimal input in Gwei. The cap is not a live estimate or payment.
import fc from 'fast-check';
import { profiles } from './transfer-profiles.mjs';
import { scenarioSeed } from '../../src/tests/shared/transfer/generative/inputs.mjs';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { runRecord, requireSample, verify } from '../../src/tests/shared/transfer/generative/model.mjs';

const polygon = profiles.find(t => t.id === 'EVM-007');
const rules = { id:polygon.id, scenarioVersion:1, ruleVersion:'polygon-advanced-v1' };
const draws = fc.record({
  current:fc.integer({min:1, max:10000}),
  base:fc.bigInt({min:2n, max:150_000_000_000n}),
  tip:fc.bigInt({min:1n, max:50_000_000_000n}),
  limit:fc.integer({min:100000, max:180000}),
  data:fc.uint8Array({minLength:1, maxLength:12}),
  reverse:fc.boolean(),
});
const faults = ['normal','staleFee','priorityAboveMax','nonceResidue','hexDrift',
  'wrongRecipient','amountDrift','missingFee','pendingAccepted','contractText'];

// Construct known valid/invalid edits independently of the form's parsers.
function plan({current, base, tip, limit, data, reverse}, round) {
  const contract = round === 1;
  // Keep the initial nonce available. A different, higher value is pending
  // on the second draw so it must produce the conflict before a high warning.
  const snapshot = {current:String(current), pending:contract ? [String(current + 2)] : [], contract};
  const step = op => ({op});
  const edit = (op, value, error = '') => ({op, value:String(value), error});
  const gas = [edit('gasLimit',20999,'gasLimit'), edit('gasLimit',21000),
    edit('gasLimit',21001), edit('gasLimit',limit)];
  const rates = ['maxBaseFee','priorityFee'].flatMap((field, index) => [
    edit(field, round ? 'bad' : '-1',field), edit(field, '0',field),
    edit(field,'0.000000001'), edit(field,formatUnits(index ? tip : base,9)),
  ]);
  const hex = '0x' + Buffer.from(data).toString('hex');
  const message = '转账🙂' + current;
  const steps = [step('open'),
    ...(contract ? [edit('data','0xZZ','hex'), edit('data',message,'hex')] :
      [{...edit('data',message), encoded:'0x' + Array.from(new TextEncoder().encode(message),
        byte => byte.toString(16).padStart(2,'0')).join('')}, step('preview'), step('back')]),
    edit('data',hex), step('preview'),
    edit('nonce',current - 1,'low'), edit('nonce',current + 1,'high'),
    ...(contract ? [edit('nonce',current + 2,'pending')] : []),
    edit('nonce',current), edit('nonce',''),
    step('fees'), ...(reverse ? [...gas,...rates] : [...rates,...gas]), step('apply'),
    step('back'), edit('data',''), step('preview'), step('cancel'),
    step('open'), step('preview'), step('cancel')];
  return {snapshot, steps};
}

function editor(snapshot, identity, fault) {
  let fields, screen = 'home', revision = 0, injected = false;
  function inject(name) {
    if (fault !== name || injected) return false;
    injected = true;
    return true;
  }
  function rate(s) {
    if (!/^\d+(?:\.\d{1,9})?$/.test(s)) return 0n;
    const [units, fraction = ''] = s.split('.');
    return BigInt(units + fraction.padEnd(9,'0'));
  }
  function read() {
    if (screen === 'home') return {screen, ...identity};
    const {gasLimit, maxBaseFee, priorityFee, nonce, data} = fields;
    const base = rate(maxBaseFee), priority = rate(priorityFee);
    const hex = /^(?:0x)?[\da-f]+$/i.test(data);
    let error = '';
    if (data && !hex && snapshot.contract && !inject('contractText')) error = 'hex';
    else if (!/^\d+$/.test(gasLimit) || BigInt(gasLimit) < 21000n) error = 'gasLimit';
    else if (!base) error = 'maxBaseFee';
    else if (!priority) error = 'priorityFee';
    else if (nonce && snapshot.pending.includes(nonce) && !inject('pendingAccepted')) error = 'pending';
    else if (nonce && BigInt(nonce) < BigInt(snapshot.current)) error = 'low';
    else if (nonce && BigInt(nonce) > BigInt(snapshot.current)) error = 'high';
    const actual = {screen, ...identity, ...fields, error, disabled:!!error,
      hexData:!data || error === 'hex' ? '' : hex ? data : '0x' + Buffer.from(data,'utf8').toString('hex')};
    if (!error) {
      actual.maxFeeWei = String(base + priority);
      actual.feeCapWei = String((base + priority) * BigInt(gasLimit));
    }
    if (screen === 'preview' && data && inject('hexDrift')) actual.hexData += '00';
    if (screen === 'fees' && !error && maxBaseFee !== '30') {
      if (inject('staleFee')) actual.feeCapWei = String(31_000_000_000n * BigInt(gasLimit));
      if (inject('priorityAboveMax')) actual.maxFeeWei = String(priority - 1n);
      if (inject('wrongRecipient')) actual.to += '-other';
      if (inject('amountDrift')) actual.amount = '0';
      if (inject('missingFee')) delete actual.feeCapWei;
    }
    return actual;
  }
  return ({op, value}) => {
    switch (op) {
      case 'open':
        fields = {gasLimit:'21000', maxBaseFee:'30', priorityFee:'1', data:'',
          nonce:revision++ && inject('nonceResidue') ? fields.nonce : snapshot.current};
        screen = 'amount';
        break;
      case 'preview': case 'apply': screen = 'preview'; break;
      case 'fees': screen = 'fees'; break;
      case 'back': screen = 'amount'; break;
      case 'cancel': screen = 'home'; break;
      default: fields[op] = value;
    }
    return read();
  };
}

const allowed = {
  open:'home', data:'amount', preview:'amount', back:'preview', cancel:'preview',
  nonce:'preview', fees:'preview', gasLimit:'fees', maxBaseFee:'fees', priorityFee:'fees', apply:'fees',
};
const screens = {open:'amount', preview:'preview', apply:'preview', fees:'fees', back:'amount', cancel:'home'};

function compare(model, cmd, actual, snapshot) {
  if (cmd.op === 'open') {
    Object.assign(model, {gasLimit:'21000', maxBaseFee:'30', priorityFee:'1',
      data:'', hexData:'', nonce:snapshot.current, disabled:false, error:''});
  }
  if (cmd.value !== undefined) {
    model[cmd.op] = cmd.value;
    model.error = cmd.error;
    model.disabled = !!cmd.error;
    if (cmd.op === 'data') model.hexData = cmd.error ? '' : cmd.encoded ?? cmd.value;
  }
  model.screen = screens[cmd.op] ?? model.screen;
  const {screen, to, amount} = model;
  const expected = screen === 'home' ? {screen, to, amount} : {...model};
  if (screen !== 'home' && !model.disabled) {
    const rate = toUnits(model.maxBaseFee,9) + toUnits(model.priorityFee,9);
    expected.maxFeeWei = String(rate);
    expected.feeCapWei = String(rate * BigInt(model.gasLimit));
  } else {
    verify(!('maxFeeWei' in actual) && !('feeCapWei' in actual), '旧费用未失效');
  }
  for (const [key, value] of Object.entries(expected)) {
    requireSample(actual[key] != null, '缺少进阶读数 ' + key);
    verify(actual[key] === value, '进阶读数不符 ' + key);
  }
}

export async function exerciseAdvanced({seed = 20261221, fault = 'normal',
  to = polygon.to, amount = polygon.amount} = {}) {
  const row = {id:rules.id, layer:'memory', status:'blocked', context:{rules}};
  try {
    requireSample(typeof to === 'string' && to.trim() && !/…|\.\.\.|\*/.test(to) &&
      amount === polygon.amount && faults.includes(fault), '缺少完整收款人或 EVM-007 固定输入');
    const g = row.context.generation = runRecord(seed, scenarioSeed(seed,rules), 2);
    const property = fc.asyncProperty(draws, async draw => {
      const {steps, snapshot} = plan(draw, g.completed);
      const sample = {snapshot, path:steps.map(c => c.value === undefined ? c.op : c.op + '(' + c.value + ')'),
        observations:[], executed:0, state:'home'};
      g.samples.push(sample);
      const commands = steps.map((cmd,i) => ({
        check(m) {
          verify(m.screen === allowed[cmd.op] && (!m.disabled || cmd.op === sample.observations.at(-1)?.op),
            '非法进阶状态转换 ' + cmd.op);
          return true;
        },
        async run(m, perform) {
          sample.current = sample.path[i];
          const actual = perform(cmd);
          sample.observations.push({op:cmd.op, actual});
          compare(m,cmd,actual,snapshot);
          sample.executed++;
          sample.state = m.screen;
          delete sample.current;
          g.commands++;
          if (cmd.op === 'preview') g.previews++;
        },
      }));
      await fc.asyncModelRun(() => ({model:{screen:'home',to,amount}, real:editor(snapshot,{to,amount},fault)}), commands);
      verify(sample.state === 'home' && sample.executed === steps.length, '进阶检查未完整执行');
      g.completed++;
    });
    const result = await fc.check(property, {seed:g.rowSeed, numRuns:g.planned, endOnFailure:true});
    if (result.failed) {
      g.counterexamplePath = result.counterexamplePath;
      throw result.errorInstance ?? Error('进阶输入检查失败');
    }
    requireSample(g.completed === g.planned, '进阶检查缺少完整轮次');
    row.status = 'passed';
  } catch (error) {
    row.status = error.blocked ? 'blocked' : 'failed';
    row.firstFailure = {command:row.context.generation?.samples.at(-1)?.current, reason:error.message};
  }
  return row;
}
