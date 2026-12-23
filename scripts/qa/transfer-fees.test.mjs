import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { controlled,parseArgs } from './transfer-controlled.mjs';
import { feeProfiles } from './transfer-fees-profiles.mjs';
import { auditFees,exerciseFees } from './transfer-fees.mjs';
import { probeFees } from './transfer-fees-probes.mjs';
import { compareFees } from './transfer-fees-comparison.mjs';
import { toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { feeReference,sponsorship,resourceCharge } from '../../src/tests/shared/transfer/generative/fee-policy.mjs';
import { advance,initial } from '../../src/tests/shared/transfer/generative/fee-state.mjs';

const [usd1,usdt,tron] = feeProfiles;
const seed = 20261221;
const memory = {dom:false,fees:true};
const copy = value=>JSON.parse(JSON.stringify(value));

test('Fees mode is isolated, exact and preview-only',async()=>{
  assert.deepEqual(parseArgs(['--seed','-1','--id','TRON-001','--fees']),{seed:-1,id:tron.id,fees:true});
  for (const opts of [['--max'],['--fields'],['--fixed'],['--fees'],['--submit'],['--wallet'],
    ['--id','TRON-004'],['--id','EVM-00'],['--id','EVM-005','--id','EVM-006'],['--seed','2147483648']])
    assert.throws(()=>parseArgs(['--fees',...opts]));
  assert.throws(()=>parseArgs(['--id',usdt.id]));
  await assert.rejects(controlled({...memory,fixed:true}));
  await assert.rejects(controlled({...memory,id:'EVM-007'}));
  assert.throws(()=>advance(initial(),{op:'preview'},usd1));
  assert.throws(()=>advance({screen:'edit'},{op:'submit'},usd1));
});

test('Fees need independent references for rule, account, day, amount and both resources',()=>{
  const blocked = {blocked:true};
  for (const patch of [{source:'live'},{policy:'unknown'},{step:'0'},{threshold:null},{limit:0},
    {assetId:usdt.feeAssetId},{feeDecimals:42}])
    assert.throws(()=>feeReference({...usdt,...patch},usdt.fixed),blocked);
  for (const patch of [{day:''},{used:-1},{used:undefined},{from:usdt.fixed.to},{value:'0.0000000000000000001'},
    {quote:{version:1,baseFee:'0'}},{quote:{version:0,baseFee:'1'}},{gas:'-1'},{balance:null}])
    assert.throws(()=>feeReference(usdt,{...usdt.fixed,...patch}),blocked);
  const q = tron.fixed.quote;
  for (const patch of [{energy:null},{bandwidth:null},{baseFee:'1'},
    {energy:{...q.energy,rate:'0'}},{bandwidth:{...q.bandwidth,available:'-1'}}])
    assert.throws(()=>feeReference(tron,{...tron.fixed,quote:{...q,...patch}}),blocked);
  const m = initial();
  advance(m,{op:'open',snapshot:usdt.fixed},usdt);
  assert.throws(()=>advance(m,{op:'request',patch:{day:'D2'},quote:{...usdt.fixed.quote,version:2}},usdt),blocked);
});

test('Generated eligibility is strict at the configured threshold and exhausted allowance',()=>{
  fc.assert(fc.property(fc.integer({min:1,max:12}),fc.bigInt({min:1n,max:10n**19n}),
    fc.integer({min:0,max:100}), (limit,n,used)=>{
      const policy = {...usdt,threshold:String(n),decimals:0,limit};
      assert.equal(sponsorship(policy,n,used),false);
      assert.equal(sponsorship(policy,n-1n,used),false);
      assert.equal(sponsorship(policy,n+1n,limit-1),true);
      assert.equal(sponsorship(policy,n+1n,limit),false);
      assert.equal(sponsorship(usd1,n,used),true);
    }),{seed,numRuns:256});
});

test('Each resource is conserved, extra supply never increases the fee or subsidizes the other resource',()=>{
  const count = fc.bigInt({min:1n,max:10n**22n});
  fc.assert(fc.property(count,count,count,count,count,(need,available,rate,other,extra)=>{
    const energy = {required:String(need),available:String(available),rate:String(rate)};
    const bandwidth = {required:String(other),available:'0',rate:'27'};
    const {cost,resources} = resourceCharge({energy,bandwidth});
    const withMore = resourceCharge({energy:{...energy,available:String(available+extra)},bandwidth});
    assert.equal(BigInt(resources.energy.covered)+BigInt(resources.energy.deficit),need);
    assert.ok(BigInt(resources.energy.covered)<=available);
    assert.ok(cost>=withMore.cost && withMore.cost>=other*27n);
    assert.equal(cost-withMore.cost,rate*(BigInt(withMore.resources.energy.covered)-BigInt(resources.energy.covered)));
    assert.equal(resourceCharge({energy:{...energy,available:String(need+extra)},bandwidth}).cost,other*27n);
  }),{seed,numRuns:256});
});

test('Fees DOM, memory, single-row seed replay and independently calculated original examples agree',async()=>{
  const report = await controlled({fees:true,seed});
  assert.ok(report.passed && report.scope==='synthetic-fees' && report.rowResults.length===3);
  for (const [i,row] of report.rowResults.entries()) {
    const t = feeProfiles[i], {fixed,generation} = row.context;
    assert.ok(auditFees(copy(row),t,seed));
    const only = await controlled({...memory,id:t.id});
    assert.deepEqual(only.rowResults,[{...row,layer:'memory'}]);
    assert.equal(fixed.previews,1);
    assert.equal(generation.completed,3);
    const r = fixed.samples[0].observations[1].actual.receipt;
    assert.equal(r.amount,t.amount);
    assert.equal(r.fee,['0','0.00015','0.32'][i]);
    assert.equal(r.sponsored,i===0);
    if (t===tron) {
      assert.equal(r.resources.energy.deficit,'2000');
      assert.equal(r.resources.bandwidth.deficit,'120');
    }
  }
});

test('All 32 additional seeds cover the matrices, daily scope, asset changes, stale responses and recovery',async()=>{
  const orders = new Set();
  for (let n=0;n<32;n++) {
    const r = await controlled({...memory,seed:n});
    assert.ok(r.passed,JSON.stringify(r.rowResults.at(-1).firstFailure));
    assert.equal(r.rowResults.length,3);
    for (const [i,row] of r.rowResults.entries()) {
      const t = feeProfiles[i];
      const [grid,changes,race] = row.context.generation.samples.map(s=>s.observations);
      orders.add(race.map(e=>e.cmd.op).join(','));
      const ready = grid.filter(e=>e.actual.receipt).map(e=>e.actual);
      assert.ok(race.some(e=>e.cmd.op==='preview' && e.actual.pending && e.actual.disabled && !e.actual.receipt));
      assert.ok(race.some(e=>e.cmd.version===2 && e.actual.version===3 && !e.actual.pending));
      assert.ok(race.some(e=>e.cmd.version===4 && e.actual.version===5 && e.actual.pending));
      const reopened = race.findLastIndex(e=>e.cmd.op==='open');
      assert.equal(race[reopened+1].cmd.op,'resolve');
      assert.deepEqual(race[reopened+1].actual,race[reopened].actual);
      if (t===tron) {
        const masks = new Set();
        for (const x of ready) {
          const {energy,bandwidth} = x.resources;
          const mask = (energy.deficit==='0'?0:1)+(bandwidth.deficit==='0'?0:2);
          masks.add(mask);
          assert.equal(x.sponsored,false);
          assert.equal(x.fee==='0',!mask);
        }
        assert.equal(masks.size,4);
        for (const offset of [-1n,0n,1n]) {
          const attempts = grid.filter(e=>e.cmd.op==='preview' && e.actual.fee!=='0' &&
            toUnits(e.actual.gas,6)-toUnits(e.actual.fee,6)===offset);
          assert.equal(attempts.length,3);
          assert.ok(attempts.every(e=>e.actual.disabled===(offset<0n)));
        }
        const abc = changes.filter(e=>e.actual.receipt).slice(0,3).map(e=>e.actual);
        assert.notEqual(abc[0].to,abc[1].to);
        assert.equal(abc[0].to,abc[2].to);
        assert.notEqual(abc[0].fee,abc[1].fee);
        assert.equal(abc[0].fee,abc[2].fee);
      } else {
        const matrix = ready.slice(0,9);
        assert.equal(new Set(matrix.map(x=>x.used+'|'+x.value)).size,9);
        if (t===usd1) {
          const levels = [...new Set(matrix.map(x=>toUnits(x.value,t.decimals)))].sort((a,b)=>a<b?-1:1);
          assert.equal(levels[0],1n);
          assert.ok(levels[0]<levels[1] && levels[1]<levels[2]);
          assert.equal(levels[2],toUnits(matrix[0].balance,t.decimals));
        }
        assert.equal(matrix.filter(x=>x.sponsored).length,t===usd1 ? 9 : 2);
        assert.ok(grid.some(e=>e.actual.issues.includes('zero')));
        assert.ok(grid.some(e=>e.actual.issues.includes('excess')));
        const states = changes.filter(e=>e.actual.receipt).map(e=>e.actual);
        assert.notEqual(states[0].from,states[1].from);
        assert.equal(states[0].from,states[2].from);
        assert.deepEqual(states.slice(0,5).map(x=>x.sponsored),t===usd1 ?
          [true,true,true,true,true] : [true,false,true,false,true]);
        assert.ok(states.some(x=>x.assetId!==t.assetId));
        assert.ok(changes.some(e=>e.actual.issues.includes('fee')));
      }
    }
  }
  assert.ok(orders.size>20);
});

test('Fee evidence rejects wrong version, balance, sender, consumption, partial breakdown or skipped actions',async()=>{
  const baseline = await exerciseFees(tron);
  assert.ok(auditFees(copy(baseline),tron,seed));
  assert.throws(()=>auditFees(baseline,tron,seed+1));
  for (const edit of [
    r=>r.context.fixed.samples[0].observations[1].actual.receipt.resources.energy.covered='1',
    r=>delete r.context.fixed.samples[0].observations[1].actual.receipt.resources.bandwidth,
    r=>r.context.generation.samples[2].observations[0].actual.from='other',
    r=>r.context.generation.samples[2].observations[0].actual.version=3,
    r=>r.context.generation.samples[1].observations.at(-1).actual.used++,
    r=>r.context.generation.samples[1].observations.at(-1).actual.gas='0',
    r=>r.context.generation.samples[0].observations.pop(),
    r=>r.context.generation.completed--,r=>r.context.generation.previews++,r=>r.cleanup.closed=false,
  ]) {
    const row=copy(baseline);
    edit(row);
    assert.throws(()=>auditFees(row,tron,seed));
  }
});

test('Identical readings separate mismatches, valid controls and insufficient evidence',async()=>{
  const samples = await compareFees();
  assert.equal(samples.length,22);
  for (const r of samples) {
    const expected = r.kind==='control' ? 'passed' : r.kind.startsWith('missing') ? 'blocked' : 'failed';
    assert.equal(r.after,expected,r.id+' '+r.kind);
    assert.equal(r.before,['recipient','amount'].includes(r.kind) ? 'failed' : 'passed',r.id+' '+r.kind);
  }
});

test('Independent editor mutations are caught on the affected action in both layers',async()=>{
  const results = await probeFees();
  assert.equal(results.length,14);
  assert.deepEqual(await probeFees(true),results);
});

test('Stop closes the editor without replaying or masking the original failure',async()=>{
  let count = 0;
  const row = await exerciseFees(usdt,{stop(){ if (++count===12) throw Error('stop'); }});
  assert.equal(count,12);
  assert.equal(row.status,'failed');
  assert.equal(row.firstFailure.reason,'stop');
  assert.equal(row.firstFailure.phase,'generated');
  assert.equal(row.context.generation.completed,0);
  assert.equal(row.context.generation.samples.length,1);
  assert.ok(row.cleanup.closed);
});
