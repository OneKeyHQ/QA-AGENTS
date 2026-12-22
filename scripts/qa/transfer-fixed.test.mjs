import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { controlled, parseArgs } from './transfer-controlled.mjs';
import { fixedProfiles } from './transfer-fixed-profiles.mjs';
import { exerciseFixed, auditFixed } from './transfer-fixed.mjs';
import { compareFixed } from './transfer-fixed-comparison.mjs';
import { probeFixed } from './transfer-fixed-probes.mjs';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { initial, advance, fixedLimits, fixedIssues } from '../../src/tests/shared/transfer/generative/fixed-state.mjs';

const seed = 20261221;
const byId = id => fixedProfiles.find(t=>t.id === id);
const memory = {fixed:true,dom:false};
const copy = row=>JSON.parse(JSON.stringify(row));

test('Fixed cases require a single explicit offline mode and an exact ID',async ()=>{
  assert.deepEqual(parseArgs(['--id','EVM-012','--fixed','--seed','-7']),{fixed:true,id:'EVM-012',seed:-7});
  for (const flags of [['--max'],['--fields'],['--fixed'],['--id','COSMOS-L31'],['--id','EVM-00'],
    ['--id','base-usdc'],['--seed','0.5'],['--seed','2147483648'],['--id','TRON-001'],['--submit'],['--wallet']])
    assert.throws(()=>parseArgs(['--fixed',...flags]));
  assert.throws(()=>parseArgs(['--id','EVM-009']));
  await assert.rejects(controlled({...memory,max:true}));
  await assert.rejects(controlled({...memory,fields:true}));
  await assert.rejects(controlled({...memory,id:'EVM-010'}));
  assert.throws(()=>advance(initial(),{op:'preview'},fixedProfiles[0]));
  assert.throws(()=>advance({screen:'edit'},{op:'submit'},fixedProfiles[0]));
});

test('Fixed snapshots require independent identity, precision, quote, step and denomination',()=>{
  const t = fixedProfiles[0];
  for (const patch of [{step:'0'},{step:'2',minimum:'3'},{assetId:''},{feeDecimals:7},
    {feeToken:'OTHER'},{source:'live'},{prefix:''},{memoLimit:0}])
    assert.throws(()=>fixedLimits({...t,...patch},t.fixed),{blocked:true});
  for (const patch of [{gas:'5'},{fee:'0'},{fee:null},{balance:'1e10'},{version:0}])
    assert.throws(()=>fixedLimits(t,{...t.fixed,...patch}),{blocked:true});
  const inRange = {...t,minimum:'5',step:'5'};
  assert.deepEqual(fixedIssues({...inRange,minimum:'10'},t.fixed,{value:'0.000005',to:t.to,memo:''}),['minimum']);
  assert.deepEqual(fixedIssues(inRange,t.fixed,{value:'0.000006',to:t.to,memo:''}),['precision']);
});

test('Increasing a fee cannot increase spendable principal or consume an independently paid token',()=>{
  fc.assert(fc.property(fc.constantFrom(...fixedProfiles),
    fc.bigInt({min:1n,max:10n**30n}),fc.bigInt({min:1n,max:10n**24n}),
    fc.bigInt({min:1n,max:10n**18n}),(t,balance,fee,delta)=>{
      const separate = t.feeMode === 'separate';
      const principal = formatUnits(balance,t.decimals);
      const initial = {...t.fixed,balance:principal,gas:separate ? formatUnits(fee,t.feeDecimals) : principal,
        fee:formatUnits(fee,t.feeDecimals)};
      const before = fixedLimits(t,initial);
      const after = fixedLimits(t,{...initial,fee:formatUnits(fee+delta,t.feeDecimals)});
      if (separate) {
        assert.equal(before.maximum,balance);
        assert.equal(after.maximum,balance);
        assert.ok(!before.short && after.short);
      } else {
        assert.equal(before.maximum,balance>fee ? balance-fee : 0n);
        assert.equal(after.maximum,before.maximum>delta ? before.maximum-delta : 0n);
      }
    }),{seed,numRuns:256});
});

test('Seven fixed examples and 21 generated paths give identical DOM, memory and individual traces',async ()=>{
  const suite = await controlled({fixed:true});
  assert.ok(suite.passed && suite.scope==='synthetic-fixed' && suite.rowResults.length===7);
  for (const row of suite.rowResults) {
    const {fixed,generation} = row.context, t = byId(row.id);
    assert.equal(fixed.completed,1);
    assert.equal(fixed.previews,t.id==='EVM-012' ? 0 : 1);
    assert.equal(generation.completed,3);
    const preview = fixed.samples[0].observations.find(x=>x.cmd.op==='preview').actual;
    if (t.id==='EVM-012') {
      assert.ok(preview.disabled && !preview.receipt);
      assert.deepEqual(preview.issues,['zero']);
    } else {
      assert.equal(preview.receipt.amount,t.amount);
      assert.equal(preview.receipt.memo,t.memo);
    }
    assert.ok(auditFixed(copy(row),t,seed));
    const single = await controlled({...memory,id:row.id});
    assert.deepEqual(single.rowResults,[{...row,layer:'memory'}]);
  }
});

test('32 seeds cover recoveries, fee boundaries, Unicode deletion, address and stale quotes on every row',async ()=>{
  const paths = new Set();
  for (let n=0;n<32;n++) {
    const suite = await controlled({...memory,seed:n});
    assert.ok(suite.passed,JSON.stringify(suite.rowResults.at(-1).firstFailure));
    assert.equal(suite.rowResults.length,7);
    for (const {id,context:{generation}} of suite.rowResults) {
      const t = byId(id);
      const [amount,fields,pricing] = generation.samples.map(s=>s.observations);
      paths.add(amount.map(e=>e.cmd.op).join(' '));
      const {maximum,minimum,step,separate} = fixedLimits(t,amount[0].cmd.snapshot);
      const entered = units=>amount.find(e=>e.cmd.op==='enter' && e.cmd.value===formatUnits(units,t.decimals));
      for (const value of [minimum,minimum+step,maximum-step,maximum])
        assert.equal(entered(value).actual.disabled,false);
      assert.deepEqual(entered(maximum+step).actual.issues,['excess']);
      for (const error of ['precision','zero','empty'])
        assert.ok(amount.some(e=>e.cmd.op==='preview' && e.actual.issues.includes(error) && !e.actual.receipt));
      assert.ok(fields.some(e=>e.cmd.op==='preview' && e.actual.issues.includes('address')));
      if (t.memoLimit) {
        for (const bytes of [511,512,513]) {
          const event = fields.find(e=>e.actual.bytes===bytes && e.cmd.op==='preview');
          assert.equal(event.actual.disabled,bytes>512);
        }
        assert.ok(fields.some(e=>e.cmd.op==='erase' && e.cmd.suffix==='👨‍👩‍👧‍👦'));
        assert.ok(fields.some(e=>e.cmd.op==='preview' && e.actual.issues.join()==='address,memo'));
      } else assert.ok(fields.every(e=>!e.actual.memoVisible && !e.actual.memo));
      const at = version=>pricing.find(e=>e.cmd.op==='resolve' && e.cmd.version===version).actual;
      assert.equal(at(2).version,3);
      assert.equal(at(2).value,at(4).value);
      assert.equal(at(2).disabled,true);
      assert.equal(at(4).disabled,false);
      assert.equal(at(9).version,10);
      assert.equal(at(9).value,'');
      if (t.peer) {
        assert.equal(at(5).version,6);
        assert.notEqual(at(5).networkId,t.networkId);
        assert.equal(at(7).networkId,t.networkId);
      }
      if (separate) {
        for (const issue of ['zero,fee','zero','fee'])
          assert.ok(pricing.some(e=>e.cmd.op==='preview' && e.actual.issues.join()===issue && !e.actual.receipt));
      }
    }
  }
  assert.ok(paths.size>15);
});

test('Serialized replay rejects missing commands, changed quote, wrong results and broken cleanup',async ()=>{
  const t = byId('COSMOS-L36'), baseline = await exerciseFixed(t);
  assert.ok(auditFixed(copy(baseline),t,seed));
  assert.throws(()=>auditFixed(baseline,t,seed+1));
  for (const tamper of [
    r=>r.context.generation.samples[1].observations.pop(),
    r=>r.context.generation.samples[2].observations.find(e=>e.cmd.version===2 && e.cmd.op==='resolve').actual.version=2,
    r=>r.context.fixed.samples[0].observations.find(e=>e.actual.receipt).actual.receipt.memo='changed',
    r=>r.context.generation.samples[0].observations.find(e=>e.actual.disabled).actual.disabled=false,
    r=>r.context.generation.samples[1].observations.at(-1).actual.history=1,
    r=>r.context.generation.samples[0].observations[0].cmd.snapshot.gas='0',
    r=>r.context.generation.previews++,r=>r.context.generation.completed--,r=>r.cleanup.closed=false,
  ]) {
    const row = copy(baseline);
    tamper(row);
    assert.throws(()=>auditFixed(row,t,seed));
  }
});

test('Old and new decisions on identical controls and 22 single-field mutations',async ()=>{
  const samples = await compareFixed();
  assert.equal(samples.length,29);
  for (const x of samples) {
    if (x.kind==='control') {
      assert.equal(x.before,'passed',x.beforeReason);
      assert.equal(x.after,'passed',x.afterReason);
    } else {
      const missed = x.kind==='fee' || x.kind==='missingWarning' ||
        (x.kind==='recipient' && x.id.startsWith('EVM')) || (x.kind==='amount' && x.id==='EVM-016');
      assert.equal(x.before,missed ? 'passed' : 'failed',x.id+' '+x.kind);
      assert.equal(x.after,'failed');
    }
    if (x.kind==='recipient' && x.id.startsWith('EVM')) {
      assert.notEqual(x.input.to,x.input.expectedTo);
      assert.equal(x.input.to.slice(0,6),x.input.expectedTo.slice(0,6));
      assert.equal(x.input.to.slice(-4),x.input.expectedTo.slice(-4));
    }
    if (x.kind==='amount') {
      const t = byId(x.id);
      assert.equal(toUnits(x.input.amount,t.decimals)-toUnits(t.amount,t.decimals),1n);
    }
  }
});

test('Fixed probes trip at the edited field and distinguish unavailable evidence',async ()=>{
  const probes = await probeFixed();
  assert.equal(probes.length,13);
  assert.deepEqual(await probeFixed(true),probes);
});

test('Stop during a generated edit closes once and preserves the first failure',async ()=>{
  let calls = 0;
  const r = await exerciseFixed(byId('EVM-009'),{stop(){
    if (++calls>=17) throw Error('stop');
  }});
  assert.equal(calls,17);
  assert.equal(r.status,'failed');
  assert.equal(r.firstFailure.phase,'generated');
  assert.equal(r.firstFailure.reason,'stop');
  assert.equal(r.context.generation.completed,0);
  assert.equal(r.context.generation.samples.length,1);
  assert.ok(r.cleanup.closed);
});
