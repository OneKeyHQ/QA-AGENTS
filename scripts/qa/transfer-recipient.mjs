// An explicit offline extension to the amount pilot. This model only exposes
// edits, local field reads, a simulated preview and cancellation.
import fc from 'fast-check';
import { isDeepStrictEqual } from 'node:util';
import { scenarioSeed } from '../../src/tests/shared/transfer/generative/inputs.mjs';
import { runGenerated, runRecord, verify, requireSample } from '../../src/tests/shared/transfer/generative/model.mjs';
import { verifyRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { verifyReceipt } from '../../src/tests/shared/transfer/generative/receipt.mjs';
import { fixedRecipient, recipientPlans, recipientProfiles } from './transfer-recipient-plans.mjs';
import { recipientForm, recipientFaults } from './transfer-recipient-form.mjs';
import { exerciseAdvanced } from './transfer-advanced.mjs';

const bytes = value => Buffer.byteLength(value,'utf8');
const initial = () => ({screen:'home', pending:false});
const label = cmd => cmd.op === 'address' ? cmd.mode + ':' + cmd.kind :
  cmd.op === 'memo' ? cmd.mode + ':memo(' + bytes(cmd.value) + 'B)' : cmd.op;

function expectFields(actual, expected) {
  for (const [key,value] of Object.entries(expected)) {
    requireSample(actual && Object.hasOwn(actual,key) && actual[key] !== undefined, '缺少字段 ' + key);
    verify(actual[key] === value, '回读不符 ' + key);
  }
}

function check(m, cmd, t) {
  const op = cmd.op;
  if (op === 'open') return m.screen === 'home';
  if (op === 'cancel') return m.screen === 'recipient' || m.screen === 'preview';
  if (op === 'back') return m.screen === 'preview';
  if (m.screen !== 'recipient') return false;
  switch (op) {
    case 'address': return true;
    case 'memo': return t.chain === 'cosmos';
    case 'erase': return t.chain === 'cosmos' && m.reason === 'over';
    case 'lookup': return !m.pending && !m.reason;
    case 'resolve': return m.pending;
    case 'tryNext': return Boolean(m.reason);
    case 'preview': return !m.reason && !m.pending;
    default: return false;
  }
}

// Check the actual form immediately, not just its final value. The reference
// model uses the generator's semantic cases, never the editor's validator.
function observe(m, cmd, actual, t) {
  const {networkId,assetId,from} = t;
  switch (cmd.op) {
    case 'open':
      Object.assign(m,{screen:'recipient', address:'', to:null, memo:''});
      break;
    case 'address':
      m.address = cmd.value;
      m.to = cmd.normalized;
      break;
    case 'memo': m.memo = cmd.value; break;
    case 'erase': m.memo = m.memo.replace(/.$/u, ''); break;
    case 'lookup': m.pending = true; break;
    case 'resolve': m.pending = false; break;
    case 'tryNext': break;
    case 'preview':
      expectFields(actual, {screen:'preview'});
      verifyRecipient(actual.receipt, {from, to:m.to, memo:m.memo});
      verifyReceipt(actual.receipt, {...t, to:m.to, amount:t.previewAmount});
      m.screen = 'preview';
      return;
    case 'back': m.screen = 'recipient'; break;
    case 'cancel':
      expectFields(actual, {screen:'home', history:0, submitted:false, previewOpen:false,
        balance:t.available, networkId, assetId, from});
      m.screen = 'home';
      return;
    default: throw Error('未知动作');
  }
  m.reason = !m.address ? 'empty' : m.to === null ? 'invalid' :
    t.chain === 'tron' && m.to === from ? 'self' : bytes(m.memo) > 512 ? 'over' : '';
  expectFields(actual, {screen:m.screen, networkId, assetId, from, address:m.address, to:m.to,
    memo:m.memo, memoVisible:t.chain === 'cosmos', bytes:bytes(m.memo),
    reason:m.reason, disabled:Boolean(m.reason)});
}

async function sequence(path, driver, record, stop) {
  const sample = {path:path.map(label), observations:[], executed:0, state:'home'};
  record.samples.push(sample);
  const commands = path.map((cmd,i) => ({
    check(m) {
      verify(check(m,cmd,driver.t), '非法收款状态转换 ' + m.screen + ' → ' + cmd.op);
      return true;
    },
    async run(m, editor) {
      stop();
      sample.current = sample.path[i];
      const actual = editor.perform(cmd);
      sample.observations.push({cmd, actual});
      observe(m,cmd,actual,driver.t);
      stop();
      if (cmd.op === 'preview') record.previews++;
      sample.executed++;
      sample.state = m.screen;
      delete sample.current;
      record.commands++;
    },
  }));
  const model = initial();
  await fc.asyncModelRun(() => ({model, real:driver.editor}), commands);
  verify(sample.executed === path.length && sample.state === 'home' && !model.pending,
    '存在未执行动作、未关闭表单或遗留地址查询');
}

// Rebuild the required commands from the seed and verify each serialized
// reading. Never rerun an editor, shorten a path or trust summary counts here.
export function auditRecipient(row, t, seed) {
  requireSample(row?.status === 'passed' && !row.firstFailure && row.id === t.id &&
    ['memory','local-dom'].includes(row.layer) && row.cleanup?.closed === true &&
    !row.cleanup.error && isDeepStrictEqual(row.context?.rules,t), '收款执行记录或恢复不完整');
  const {fixed,generation} = row.context;
  const {arbitrary,select} = recipientPlans(t);
  const rowSeed = scenarioSeed(seed,t);
  const samples = fc.sample(arbitrary,{seed:rowSeed,numRuns:2}).map(select);
  let opens = 0, cancels = 0, previews = 0;
  for (const [record,paths] of [[fixed,[fixedRecipient(t)]],[generation,samples]]) {
    requireSample(record?.version === fc.__version && record.randomSeed === seed &&
      record.rowSeed === rowSeed && record.planned === paths.length && record.completed === paths.length &&
      !('counterexamplePath' in record) && Array.isArray(record.samples) &&
      record.samples.length === paths.length, '种子、轮次或版本不符');
    let count = 0, seen = 0;
    for (const [i,path] of paths.entries()) {
      const s = record.samples[i], model = initial();
      requireSample(s?.state === 'home' && !('current' in s) && s.executed === path.length &&
        isDeepStrictEqual(s.path,path.map(label)) && Array.isArray(s.observations) &&
        s.observations.length === path.length, '输入记录不完整');
      for (const [j,cmd] of path.entries()) {
        const event = s.observations[j];
        requireSample(isDeepStrictEqual(event?.cmd,cmd) && check(model,cmd,t), '缺少必经输入动作');
        observe(model,cmd,event.actual,t);
        if (cmd.op === 'open') opens++;
        if (cmd.op === 'cancel') cancels++;
        if (cmd.op === 'preview') seen++;
        count++;
      }
      requireSample(model.screen === 'home' && !model.pending, '没有恢复到首页');
    }
    requireSample(record.commands === count && record.previews === seen, '收款命令数不符');
    previews += seen;
  }
  expectFields(row.cleanup,{opens,cancels,previews,faults:0});
  return true;
}

export async function exerciseRecipient(t, {seed=20261221,dom=false,fault,stop=()=>{}}={}) {
  requireSample(recipientProfiles.includes(t) && (!fault || recipientFaults.includes(fault)), '未批准的收款样本');
  const rowSeed = scenarioSeed(seed,t);
  const generation = runRecord(seed,rowSeed,2), fixed = runRecord(seed,rowSeed,1);
  const row = {id:t.id, layer:dom?'local-dom':'memory', status:'blocked', context:{rules:t,fixed,generation}};
  const editor = recipientForm(t,{dom,fault});
  const {arbitrary,select} = recipientPlans(t);
  let phase = 'fixed';
  function fail(error) {
    const sample = (fixed.completed ? generation : fixed).samples.at(-1);
    row.status = error.blocked ? 'blocked' : 'failed';
    row.firstFailure ??= {phase,command:sample?.current,reason:error.message};
  }
  try {
    await sequence(fixedRecipient(t),{t,editor},fixed,stop);
    fixed.completed++;
    phase = 'generated';
    await runGenerated(arbitrary,{t,editor},generation,stop,select,sequence);
  } catch (error) {
    fail(error);
  } finally {
    phase = 'cleanup';
    row.cleanup = editor.stats;
    try { editor.close(); } catch (error) {
      row.cleanup.error = error.message;
      fail(error);
    }
  }
  if (!row.firstFailure) {
    phase = 'evidence';
    row.status = 'passed';
    try { auditRecipient(row,t,seed); } catch (error) { fail(error); }
  }
  return row;
}

export async function controlledFields({id,seed=20261221,dom=true}={}) {
  const selected = recipientProfiles.filter(t => id === undefined || id === t.id);
  requireSample(selected.length, '不支持此收款专项编号');
  const rowResults = [];
  let advanced;
  for (const t of selected) {
    const row = await exerciseRecipient(t,{seed,dom});
    rowResults.push(row);
    if (row.status !== 'passed') break;
    if (t.id === 'EVM-007') {
      const to = row.context.generation.samples[0].observations.find(e=>e.cmd.op==='preview').actual.receipt.to;
      advanced = await exerciseAdvanced({seed,to,amount:t.previewAmount});
      if (advanced.status !== 'passed') break;
    }
  }
  const passed = selected.length === rowResults.length && rowResults.every(row=>row.status==='passed') &&
    (!selected.some(t=>t.id==='EVM-007') || advanced?.status==='passed');
  return {scope:'synthetic-fields', seed, requested:selected.length, passed, rowResults, advanced};
}
