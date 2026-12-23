import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { checkMaxReceipt, maxReference } from '../../src/tests/shared/transfer/generative/max.mjs';
import { advanceMax, initialMax } from '../../src/tests/shared/transfer/generative/max-state.mjs';
import { controlled, parseArgs } from './transfer-controlled.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';
import { auditMax, exerciseMax } from './transfer-max.mjs';
import { probeMax } from './transfer-max-probes.mjs';

const seed = 20261221;
const byId = id => maxProfiles.find(t=>t.id === id);
const memory = {dom:false,max:true};
const clone = data => JSON.parse(JSON.stringify(data));

test('Max accepts only exact opt-ins, one case and a signed seed', async () => {
  assert.deepEqual(parseArgs(['--id','COSMOS-L31','--max','--seed','-1']),{max:true,id:'COSMOS-L31',seed:-1});
  for (const flags of [['--fields'],['--max'],['--id','EVM-001'],['--id','EVM-01'],
    ['--wallet'],['--submit'],['--seed','2147483648'],['--seed','1.5'],['--id','TRON-004','--id','EVM-002']])
    assert.throws(()=>parseArgs(['--max',...flags]));
  assert.throws(()=>parseArgs(['--id','COSMOS-L31']));
  await assert.rejects(controlled({...memory,fields:true}));
  await assert.rejects(controlled({...memory,id:'EVM-001'}));
  assert.throws(()=>advanceMax(initialMax(),{op:'preview'},maxProfiles[0]));
  assert.throws(()=>advanceMax({screen:'edit'},{op:'submit'},maxProfiles[0]));
});

test('Max requires independent fee evidence, units and asset identity', () => {
  const t = byId('COSMOS-L31');
  for (const change of [{source:''},{step:'0'},{denominator:'0'},{numerator:'1'},{feeDecimals:5},{feeToken:'X'}])
    assert.throws(()=>maxReference({...t,...change},t.fixed),{blocked:true});
  for (const change of [{gas:'1'},{quote:null},{balance:'1.5',gas:'1.5'}])
    assert.throws(()=>maxReference(t,{...t.fixed,...change}),{blocked:true});
  for (const [id,change] of [['EVM-015',{total:'1'}],['TRON-004',{activated:undefined}],
    ['TRON-004',{unitPrice:'0'}],['EVM-010',{tip:null}],['EVM-011',{l1:null}],
    ['EVM-002',{gasPrice:'0'}],['COSMOS-L31',{fee:'0'}],['EVM-013',{version:0}]]) {
    const r = byId(id);
    assert.throws(()=>maxReference(r,{...r.fixed,quote:{...r.fixed.quote,...change}}),{blocked:true});
  }
  const token = byId('EVM-014');
  assert.throws(()=>checkMaxReceipt(token,{...token.fixed,gas:'0'},{}),/费用不足/);
});

test('Max rounds down after a single rounded-up reserve, including large balances and custom steps', () => {
  fc.assert(fc.property(fc.bigInt({min:0n,max:10n**40n}),fc.bigInt({min:1n,max:10n**35n}),
    fc.bigInt({min:1n,max:1000n}), (balance,fee,step)=>{
      const t = {...byId('COSMOS-L31'),step:String(step)};
      const {maximum,reserve} = maxReference(t,{balance:String(balance),gas:String(balance),
        quote:{...t.fixed.quote,fee:String(fee)}});
      assert.ok(2n*reserve >= 3n*fee && 2n*(reserve-1n) < 3n*fee);
      assert.equal(maximum%step,0n);
      assert.ok(!maximum || maximum+reserve<=balance);
      assert.ok(maximum+step+reserve>balance);
    }),{seed,numRuns:256});
});

test('Trace equivalence across local DOM, memory, single replay and serialized evidence', async () => {
  const local = await controlled({max:true,seed});
  assert.equal(local.scope,'synthetic-max');
  assert.equal(local.passed,true);
  assert.equal(local.rowResults.length,9);
  for (const row of local.rowResults) {
    assert.ok(auditMax(clone(row),byId(row.id),seed));
    const single = await controlled({...memory,id:row.id,seed});
    assert.deepEqual(single.rowResults,[{...row,layer:'memory'}]);
  }
});

test('Max covers adjacent values, balance recovery, races and manual edits in all 32 extra seeds', async () => {
  const distinct = new Set();
  for (let n=0;n<32;n++) {
    const run = await controlled({...memory,seed:n});
    assert.ok(run.passed,JSON.stringify(run.rowResults.at(-1).firstFailure));
    assert.equal(run.rowResults.length,9);
    for (const {id,context:{generation}} of run.rowResults) {
      const t = byId(id);
      const [pricing,limits] = generation.samples.map(sample=>sample.observations);
      const s = limits[0].cmd.snapshot;
      const {maximum,step,separate,reserve} = maxReference(t,s);
      const at = value=>limits.find(e=>e.cmd.op==='enter' && e.cmd.value===formatUnits(value,t.decimals));
      for (const amount of [maximum-step,maximum]) assert.equal(at(amount).actual.disabled,false);
      assert.equal(at(maximum+step).actual.reason,'excess');
      assert.equal(at(BigInt(s.balance)).actual.disabled,!separate);
      const balances = limits.filter(e=>e.cmd.op==='balance');
      for (const n of [-1n,0n,1n]) {
        const {actual} = balances.find(e=>BigInt(e.cmd.gas)===reserve+n);
        assert.equal(actual.disabled,separate ? n<0n : n<=0n);
        assert.equal(toUnits(actual.value,t.decimals),separate ? maximum : n>0n ? n : 0n);
      }
      if (separate) assert.ok(limits.some(e=>e.cmd.op==='resolve' && e.actual.reason==='fee'));
      assert.ok(pricing.some(e=>e.cmd.op==='preview' && e.actual.reason==='pending' && !e.actual.receipt));
      assert.ok(pricing.some(e=>e.cmd.version===5 && e.actual.quote.version===6));
      assert.ok(pricing.some(e=>e.cmd.version===13 && !e.actual.value && e.actual.quote.version===14));
      assert.ok(pricing.some(e=>e.cmd.version===4 && !e.actual.selected && e.actual.value));
      assert.ok(pricing.some(e=>e.actual.fiat && e.actual.selected));
      if (t.peer) assert.ok(pricing.some(e=>e.actual.receipt?.networkId===byId(t.peer).networkId));
      if (t.policy==='resource') {
        assert.ok(pricing.some(e=>e.actual.receipt?.fee==='0'));
        assert.ok(pricing.some(e=>e.actual.quote?.version===7 && e.actual.receipt?.fee!=='0' && e.actual.receipt));
      }
      distinct.add(limits.map(e=>e.cmd.op).join(','));
    }
  }
  assert.ok(distinct.size > 32);
});

test('Max evidence cannot pass with a missing command, mutated preview, stale quote or inflated counters', async () => {
  const t = byId('EVM-008'), baseline = await exerciseMax(t);
  assert.ok(auditMax(clone(baseline),t,seed));
  assert.throws(()=>auditMax(baseline,t,seed+1));
  for (const tamper of [
    r=>r.context.generation.samples[0].observations.pop(),
    r=>r.context.fixed.samples[0].observations[2].actual.receipt.amount='0',
    r=>r.context.generation.samples[0].observations.find(e=>e.cmd.version===5).actual.quote.version=5,
    r=>r.context.generation.samples[1].observations.find(e=>e.actual.disabled).actual.disabled=false,
    r=>r.context.generation.samples[1].observations.at(-1).actual.submitted=true,
    r=>r.context.generation.previews++,r=>r.context.generation.completed--,
    r=>r.context.rules.ruleVersion='obsolete',r=>r.cleanup.closed=false,
  ]) {
    const row = clone(baseline);
    tamper(row);
    assert.throws(()=>auditMax(row,t,seed));
  }
});

test('Max rejects injected faults before the evidence audit in both editors', async () => {
  const probes = await probeMax();
  assert.deepEqual(await probeMax(true),probes);
  assert.equal(probes.length,15);
});

test('Stop during a generated sequence closes the editor with no retries', async () => {
  let calls = 0;
  const row = await exerciseMax(byId('TRON-004'),{stop(){
    if (++calls>=13) throw Error('stop');
  }});
  assert.equal(calls,13);
  assert.equal(row.firstFailure.phase,'generated');
  assert.equal(row.firstFailure.reason,'stop');
  assert.equal(row.context.generation.completed,0);
  assert.equal(row.context.generation.samples.length,1);
  assert.equal(row.cleanup.closed,true);
});
