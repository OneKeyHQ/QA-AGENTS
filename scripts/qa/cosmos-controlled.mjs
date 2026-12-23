// Isolated negative controls for Desktop's checks. No platform, UI, CDP or service imports.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import fc from 'fast-check';
import {
  defaultSeed, formatUnits, maxUnits, reserveUnits, toUnits, verifyPreview,
} from '../../src/tests/shared/transfer/cosmos/checks.mjs';

const version = 'cosmos-preview/v1';
const scriptHash = createHash('sha256')
  .update(readFileSync(new URL(import.meta.url)))
  .update(readFileSync(new URL('../../src/tests/shared/transfer/cosmos/checks.mjs',import.meta.url)))
  .digest('hex');
const { values } = parseArgs({ options: { seed: { type:'string' }, replay: { type:'string' } } });
if (values.replay !== undefined && !values.replay.trim()) throw Error('重放需要本地受控报告');
if (values.replay && values.seed !== undefined) throw Error('重放使用原报告种子');
const previous = values.replay && JSON.parse(readFileSync(values.replay, 'utf8'));
if (values.replay && (!previous || previous.version !== version || previous.fastCheck !== fc.__version ||
    previous.scriptHash !== scriptHash || previous.level !== 'controlled-fixture' ||
    !previous.runId || !Array.isArray(previous.faults))) {
  throw Error('受控报告格式或规则版本不兼容');
}
const seed = previous ? previous.seed : Number(values.seed ?? defaultSeed);
assert.ok(Number.isInteger(seed) && Math.abs(seed) <= 2147483647, '种子必须为 32 位整数');
const prior = id => previous?.faults.find(f => f.id === id);
const replayOptions = record => record ? {seed, path:record.path, endOnFailure:true} : {seed};

function fixedControl(wrong) {
  verifyPreview({amount:wrong ? '0.002' : '0.001',fee:'0.00001'}, {amount:'0.001'});
}

function fixedFault() {
  const reproduce = () => {
    try { fixedControl(true); } catch (e) {
      assert.equal(e.expected,'0.001');
      assert.equal(e.actual,'0.002');
      return {id:'fixed', input:'0.001', expected:e.expected, actual:e.actual};
    }
    assert.fail('未检出固定金额偏差');
  };
  const fault = reproduce();
  assert.deepEqual(reproduce(),fault);
  return {...fault,detected:true,reproduced:true};
}

// Generate the residual independently. The test knows the answer before constructing
// the balance. Match the UI check after passing through decimal text and a fee ratio.
const amountInputs = fc.tuple(
  fc.bigInt({min:1n,max:10n**18n}),
  fc.oneof(fc.constantFrom(-1n,0n,1n,2n),fc.bigInt({min:1n,max:10n**24n})),
  fc.constantFrom(6,8,18), fc.constantFrom(10n,11n,12n),
);
function amounts(inject, replay) {
  let firstInput;
  const property = fc.property(amountInputs, ([fee,delta,decimals,tenths]) => {
    const expectedReserve = (fee*tenths+9n)/10n;
    const balance = expectedReserve+delta;
    const terms = JSON.stringify({AKT:{ratio:String(Number(tenths)/10),decimals,source:'synthetic'}});
    const feeText = formatUnits(fee,decimals);
    const reserve = reserveUnits('AKT',feeText,decimals,terms);
    assert.equal(reserve,expectedReserve);
    const budget = maxUnits(balance,reserve);
    if (delta <= 0n) {
      assert.equal(budget,0n);
      return;
    }
    const displayed = formatUnits(inject ? delta-1n : delta,decimals);
    if (inject) firstInput ??= {balance:String(balance),fee:String(fee),decimals,
      ratio:String(Number(tenths)/10),expected:formatUnits(delta,decimals),actual:displayed};
    verifyPreview({amount:displayed,fee:feeText},{amount:'Max',balance,reserve,decimals});
    assert.equal(toUnits(displayed,decimals),delta);
  });
  const result = fc.check(property,{numRuns:1000,...replayOptions(replay)});
  return {...result,firstInput};
}

function amountFault(saved) {
  const failure = amounts(true);
  assert.ok(failure.failed && failure.errorInstance?.code === 'ERR_ASSERTION');
  const [[fee,delta,decimals,tenths]] = failure.counterexample;
  assert.ok(delta > 0n);
  const record = {
    id:'minusOne', path:failure.counterexamplePath, shrinks:failure.numShrinks,firstInput:failure.firstInput,
    input:{balance:String((fee*tenths+9n)/10n+delta),fee:String(fee),decimals,ratio:String(Number(tenths)/10)},
    expected:failure.errorInstance.expected, actual:failure.errorInstance.actual,
  };
  assert.equal(toUnits(record.expected,decimals),delta);
  assert.equal(toUnits(record.actual,decimals),delta-1n);
  const replay = amounts(true,saved ?? record);
  assert.deepEqual(replay.counterexample,failure.counterexample);
  assert.equal(replay.errorInstance?.actual,record.actual);
  return {...record,detected:true,reproduced:true};
}

// Only an in-memory form. Operation 'inspect' reads a draft and cannot sign or send.
// A and B belong to the first transfer. C is issued after reopening the form.
function form(fault, calls) {
  let active, amount = null, draft = null, recipient = 'first';
  // Hold each callback separately. Resolving B never consumes or cancels A.
  const replies = new Map();
  function request(key, fee) {
    active = key;
    amount = draft = null;
    const target = recipient;
    replies.set(key, () => {
      const available = 20 - fee;
      if (active === key || (!active && fault === 'revive')) {
        amount = available;
        draft = {amount,recipient:target};
      } else if (fault === 'stale' && key === 'A' && active === 'B' && draft) {
        draft.amount = available;
      }
    });
  }
  request('A', 10);
  return {
    act(event) {
      if (event === 'selectB') {
        request('B', 12);
      } else if (event === 'cancel') {
        active = amount = draft = null;
      } else if (event === 'new') {
        recipient = 'second';
        request('C', 13);
      } else if (event === 'edit') {
        active = 'manual'; amount = 3; draft = {amount,recipient};
      } else if (event.startsWith('return')) {
        const key = event.at(-1);
        replies.get(key)();
        replies.delete(key);
      } else if (event === 'inspect') {
        calls.precheck(amount);
        calls.capture(draft);
      }
      return { amount, recipient };
    },
  };
}
const allowed = {
  selectB:m=>m.active==='A', returnA:m=>m.pending.has('A'),
  returnB:m=>m.pending.has('B'), returnC:m=>m.pending.has('C'),
  edit:m=>m.active==='B' && m.value!==null,
  cancel:m=>m.active!==null, new:m=>m.active===null && m.owner==='first',
  inspect:m=>m.value!==null,
};
function command(event) {
  return {
    check:m=>!m.finished && allowed[event](m),
    toString:()=>event,
    run(m,real) {
      m.trace.push(event);
      const observed=real.act(event);
      if (event==='cancel') { m.active=null; m.value=null; }
      if (event==='selectB' || event==='new') {
        if (event==='new') m.owner='second';
        m.active=event==='new'?'C':'B';
        m.pending.add(m.active);
        m.value=null;
      }
      if (event==='edit') { m.active='manual'; m.value=3; }
      if (event.startsWith('return')) {
        const returned=event.at(-1);
        m.pending.delete(returned);
        if (returned===m.active) m.value={A:10,B:8,C:7}[returned];
      }
      assert.equal(observed.amount,m.value,'当前页面金额');
      assert.equal(observed.recipient,m.owner,'当前收款方');
      m.evidence.page=observed.amount;
      m.evidence.recipient=observed.recipient;
      assert.equal(m.evidence.signCalls,0,'不得调用签名');
      assert.equal(m.evidence.broadcastCalls,0,'不得调用广播');
      if (event==='inspect') {
        assert.equal(m.evidence.precheck,m.value,'预检查金额');
        assert.equal(m.evidence.draft,m.value,'待签金额');
        assert.equal(m.draftRecipient,m.owner,'待签收款方');
        m.finished=true;
      }
    },
  };
}
const fixedPaths = {
  M1:['returnA','inspect'],
  M2:['returnA','selectB','returnB','edit','inspect'],
  M3:['selectB','returnB','returnA','inspect'],
  M4:['cancel','returnA'],
  M5:['cancel','new','returnC','returnA','inspect'],
};
function runPath(commands, fault) {
  const evidence={page:null,precheck:null,draft:null,recipient:'first',signCalls:0,broadcastCalls:0};
  const model={active:'A',owner:'first',value:null,pending:new Set(['A']),trace:[],evidence};
  const calls=Object.freeze({
    precheck(value){ evidence.precheck=value; },
    capture(tx){ evidence.draft=tx.amount; model.draftRecipient=tx.recipient; },
    sign(){ evidence.signCalls++; },
    broadcast(){ evidence.broadcastCalls++; },
  });
  try {
    fc.modelRun(()=>({model,real:form(fault,calls)}),commands);
  } catch (error) {
    // Some generated commands are inapplicable. Only expose the actions actually run.
    error.trace = model.trace;
    throw error;
  }
  return model;
}
function sequences(fault, replay) {
  let firstEvents;
  const counts={executed:0,empty:0,draftInspections:0,lateDraft:0,cancelled:0};
  const actions=Object.keys(allowed).map(e=>fc.constant(command(e)));
  const generated=fc.commands(actions,{size:'large',maxCommands:16,replayPath:replay?.replayPath});
  const result=fc.check(fc.property(generated,commands=>{
    let outcome;
    try { outcome=runPath(commands,fault); }
    catch (error) { firstEvents ??= error.trace; throw error; }
    const {trace,finished}=outcome;
    if (trace.length) counts.executed++;
    else counts.empty++;
    if (finished) counts.draftInspections++;
    if (trace.includes('cancel')) counts.cancelled++;
    if (trace.join(',')===fixedPaths.M3.join(',')) counts.lateDraft++;
  }),{numRuns:500,...replayOptions(replay)});
  return {result,counts,firstEvents};
}

function modelFault(id, fixed, saved) {
  // Always run the mandatory path even when a new seed never selects it.
  const expectedMessage = id === 'stale' ? '待签金额' : '当前页面金额';
  const reproduce = events => {
    try { runPath(events.map(command),id); } catch(e) {
      assert.ok(e.code==='ERR_ASSERTION' && e.message.startsWith(expectedMessage));
      return {actual:String(e.actual),expected:String(e.expected)};
    }
    assert.fail('未检出异常路径 ' + fixed);
  };
  const mandatory = reproduce(fixedPaths[fixed]);
  const {result,firstEvents}=sequences(id);
  let record={id,events:fixedPaths[fixed],firstEvents:fixedPaths[fixed],shrinks:0,...mandatory};
  if (result.failed) {
    const [commands]=result.counterexample;
    const events=result.errorInstance.trace;
    const replayPath=String(commands).match(/replayPath="([^"]+)"/)?.[1];
    assert.ok(replayPath);
    record={id,events,firstEvents,shrinks:result.numShrinks,path:result.counterexamplePath,replayPath,...reproduce(events)};
    const again=sequences(id,saved ?? record).result;
    assert.ok(again.failed && again.errorInstance?.message.startsWith(expectedMessage));
    assert.deepEqual(again.errorInstance.trace,events);
  }
  assert.deepEqual(reproduce(record.events),{actual:record.actual,expected:record.expected});
  return {...record,detected:true,reproduced:true};
}

const startedAt=new Date().toISOString();
const initialRss=process.memoryUsage.rss();
const started=performance.now();
fixedControl(false);
const boundaries=[];
for (const [name,balance,budget] of [['R-1',11n,0n],['R',12n,0n],['R+1',13n,1n]]) {
  assert.equal(maxUnits(balance,12n),budget);
  boundaries.push(name);
}
for (const [name,units] of [['Max-1',7n],['Max',8n],['Max+1',9n]]) {
  const check=()=>verifyPreview({amount:formatUnits(units),fee:'0.000012'},{amount:'Max',balance:20n,reserve:12n});
  if (units === 8n) check();
  else assert.throws(check,{expected:'0.000008',actual:formatUnits(units)});
  boundaries.push(name);
}
const paths={};
for (const [id,events] of Object.entries(fixedPaths)) {
  const model=runPath(events.map(command));
  assert.deepEqual(model.trace,events);
  paths[id]={events:model.trace,...model.evidence};
}
const properties=amounts(false);
const {result,counts}=sequences();
assert.ok(!properties.failed,properties.errorInstance?.message);
assert.ok(!result.failed,result.errorInstance?.message);
const faults=[fixedFault(),amountFault(prior('minusOne')),modelFault('stale','M3',prior('stale')),
  modelFault('revive','M4',prior('revive'))];
if (previous) assert.deepEqual(faults,previous.faults,'重放与原反例不一致');
const runId=randomUUID();
const folder=join('shared','results','cosmos-controlled');
const file=join(folder,runId+'.json');
const report={
  ok:true,version,scriptHash,level:'controlled-fixture',fastCheck:fc.__version,seed,runId,file,
  replayOf:previous?.runId,startedAt,
  rssBytes:{initial:initialRss,final:process.memoryUsage.rss()},
  durationMs:Math.round(performance.now()-started),fixed:Object.keys(fixedPaths),paths,boundaries,
  properties:{generated:properties.numRuns},sequences:{generated:result.numRuns,...counts},faults,
};
mkdirSync(folder,{recursive:true});
writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report));
