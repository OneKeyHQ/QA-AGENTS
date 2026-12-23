// Offline only: run the real chapter/model with an independent in-memory form.
import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import {runChapter} from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import {croTerms,feeFixture} from './cosmos-fee-fixture.mjs';

const chapter='COSMOS-PREVIEW-001';
async function one(line,{randomSeed=20261221,runs=2,change=()=>{},...options}={}) {
  const key='L'+line;
  let driver;
  const result=await runChapter(chapter,spec=>{
    driver=feeFixture(spec,options);
    change(driver);
    return driver;
  },()=>{},[key],{randomSeed,runs});
  const row=result.rowResults.find(r=>r.ids[0]===key);
  assert.notEqual(result.status,'passed','a selection must not count as a full chapter');
  assert.equal(result.fatalRestore,false);
  const {stats,events}=driver;
  assert.equal(stats.starts,stats.ends);
  assert.equal(stats.opens,stats.cancels);
  if(events.includes('prepare')) assert.deepEqual(events.slice(-3),['clean','restoreNetwork','close']);
  else assert.deepEqual(events,['clean','close']);
  return {driver,row,record:result.context.generation[key]};
}

function units(text,places) {
  const [whole,fraction='']=text.split('.');
  assert.ok(fraction.length<=places);
  return BigInt(whole+fraction.padEnd(places,'0'));
}

test('fee rows run fixed examples first, then all state transitions and cancel each preview form',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of [27,29]) {
    const {driver,row,record}=await one(line);
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.fixedPreviews,2);
    assert.equal(record.completed,2);
    assert.equal(record.samples.length,2);
    assert.equal(driver.stats.opens,3);
    assert.equal(record.fixedPreviews+record.previews,driver.observations.length);
    assert.equal(record.commands,record.samples.reduce((n,s)=>n+s.path.length,0));
    for(const sample of record.samples) {
      assert.equal(sample.executed,sample.path.length);
      assert.equal(sample.state,'home');
      assert.equal(sample.path.at(-1),'cancel');
    }
    const fixed=driver.observations.slice(0,2);
    assert.deepEqual(fixed.map(o=>o.input),line===27?['0.001','0.001']:['Max','Max']);
    assert.notEqual(fixed[0].fee,fixed[1].fee);
    if(line===27) {
      assert.ok(driver.observations.every(o=>o.input===o.amount));
      assert.equal(driver.stats.fiats,1+record.samples.flatMap(s=>s.path).filter(op=>op==='fiat').length);
    } else {
      assert.deepEqual(fixed.map(o=>o.amount),['0.99999989','0.99999986']);
      assert.ok(driver.observations.every(o=>o.memo==='😂yes'));
      assert.equal(record.nearMax,true);
    }
  }
});

test('fixed faults stop at fixed checks, including fee-only matches and rounding down CRO reserves',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [line,fault] of [[27,'fixed'],[29,'fixed'],[27,'feeOnly'],[29,'floor']]){
    const {driver,row,record}=await one(line,{fault});
    assert.equal(row.status,'failed');
    assert.match(row.missing,/金额不一致/);
    assert.equal(record.samples.length,0);
    assert.equal(driver.stats.faults,1);
    if(fault==='feeOnly') assert.equal(driver.observations[0].fee,'0.001');
  }
});

test('extended fee, edited principal, precision and memo faults fail once and replay at the same command',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [line,fault,op] of [[27,'principal','fee'],[27,'stale','preview'],[29,'staleMax','fee'],
    [29,'precision','preview'],[29,'memo','preview'],[31,'staleMax','fee']]){
    const {row,driver,record}=await one(line,{fault});
    assert.equal(row.status,'failed',row.detail);
    assert.match(row.missing,fault==='memo'?/预览备注/:/金额不一致/);
    assert.equal(driver.stats.faults,1);
    assert.equal(driver.stats.opens,2);
    assert.equal(record.completed,0);
    assert.equal(record.counterexamplePath,'0');
    assert.equal(record.samples.length,1);
    assert.equal(record.samples[0].current,op);
    const replay=await one(line,{fault,randomSeed:record.randomSeed});
    assert.deepEqual(replay.record,record);
    assert.deepEqual(replay.driver.observations,driver.observations);
  }
});

test('JUNO checks the editable Max separately from the later quoted transfer',async t=>{
  t.mock.method(console,'log',()=>{});
  const {row,driver,record}=await one(31,{fault:'editableMax',change:d=>{d.config.maxInput='1';}});
  assert.equal(row.status,'failed');
  assert.match(row.missing,/Max.*输入/);
  assert.equal(record.fixedPreviews,2);
  assert.equal(record.completed,0);
  assert.equal(driver.stats.previews,1);
  const unknown=await one(31,{fault:'editableMax'});
  assert.equal(unknown.row.status,'skipped');
  const unpriced=await one(31,{change:d=>{delete d.config.quotes;}});
  assert.equal(unpriced.row.status,'skipped');
});

test('JUNO checks six-place rounded reserves and blocks without room for a manual neighbor',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [balance,status] of [[18n,'skipped'],[19n,'passed'],[123456789123456789n,'passed']]){
    const {row,driver,record}=await one(31,{ratio:'1.2',fee:11n,fast:14n,balance});
    assert.equal(row.status,status,row.missing);
    assert.equal(record.completed,status==='passed'?2:0);
    for(const o of driver.observations){
      const max=balance-(o.level==='Fast'?17n:14n);
      if(o.input==='Max') assert.equal(units(o.amount,6),max);
      else assert.ok(units(o.amount,6)<max && o.amount===o.input);
    }
  }
});

test('AKT randomized principal and fee plans cover both directions, repeated conversions and different fees',async t=>{
  t.mock.method(console,'log',()=>{});
  const changes=new Set(),directions=new Set(),cycles=new Set();
  for(let randomSeed=0;randomSeed<32;randomSeed++){
    const {driver,row,record}=await one(27,{randomSeed,ratio:'1.2',fee:BigInt(randomSeed+1),fast:BigInt(randomSeed+3)});
    assert.equal(row.status,'passed',row.missing);
    for(const {path} of record.samples){
      const [a,b]=path.filter(s=>s.startsWith('type(')).map(s=>units(s.slice(5,-1),6));
      assert.ok(a-b===1n || b-a===1n);
      directions.add(a>b);
      changes.add(path.filter(s=>s==='fee').length);
      cycles.add(path.filter(s=>s==='fiat').length);
    }
    assert.ok(driver.observations.every(o=>o.input===o.amount));
  }
  assert.equal(directions.size,2);
  assert.ok(changes.size>=3 && cycles.size>=2);
});

test('CRO randomized balances and integer quotes exercise all 8 decimals, single and multiple tiers',async t=>{
  t.mock.method(console,'log',()=>{});
  const coverage=new Set();
  await fc.assert(fc.asyncProperty(croTerms,async terms=>{
    const {driver,row,record}=await one(29,{...terms,runs:1});
    assert.equal(row.status,'passed',row.missing);
    const {ratio,balance,multiFee,fee,fast}=terms;
    const rate=units(ratio,2);
    const max=balance-((multiFee?fast:fee)*rate+99n)/100n;
    assert.equal(record.nearMax,max>1n);
    assert.equal(driver.stats.changes>0,multiFee);
    assert.equal(record.fixedPreviews,multiFee?2:1);
    coverage.add(multiFee?'multiple':'single');
    if(max===1n) coverage.add('one');
    if(balance>9007199254740991n) coverage.add('large');
    const label=record.samples[0].path.find(op=>op.includes('Max-'));
    assert.equal(Boolean(label),max>1n);
    for(const q of driver.observations){
      const cost=q.level==='Fast'?fast:fee;
      assert.equal(units(q.fee,8),cost);
      assert.equal(q.memo,'😂yes');
      const amount=units(q.amount,8);
      if(q.input==='Max') {
        // Check ceil without reusing the fixture or production reserve formula.
        const reserved=balance-amount;
        assert.ok((reserved-1n)*100n<cost*rate && cost*rate<=reserved*100n);
        coverage.add(cost*rate%100n?'rounded':'exact');
      } else {
        assert.equal(amount,max-BigInt(/Max-(\d+)/.exec(label)[1]));
        assert.ok(amount>0n && amount<max);
      }
    }
  }),{seed:20261221,numRuns:128});
  assert.deepEqual(coverage,new Set(['one','large','multiple','single','exact','rounded']));
});

test('only an isolated form shrinks a rounding failure and replays it without touching a live session',async t=>{
  t.mock.method(console,'log',()=>{});
  const wrong=fc.asyncProperty(fc.bigInt({min:1n,max:10000n}),async fee=>{
    const balance=(fee*12n+9n)/10n+1n;
    const {row}=await one(29,{balance,fee,multiFee:false,fault:'floor',runs:1});
    if(!row.complete) assert.match(row.missing,/金额不一致/);
    return row.complete;
  });
  const failure=await fc.check(wrong,{seed:20261221,numRuns:12});
  assert.equal(failure.failed,true);
  assert.deepEqual(failure.counterexample,[1n]);
  assert.ok(failure.numShrinks>0);
  const replay=await fc.check(wrong,{seed:failure.seed,path:failure.counterexamplePath,endOnFailure:true});
  assert.deepEqual(replay.counterexample,failure.counterexample);
});

test('CRO no spendable Max, missing evidence and unavailable AKT tier never grant a pass',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [line,options,prepared] of [[29,{balance:14n,multiFee:false},true],[27,{multiFee:false},false],
    [29,{change:d=>{delete d.config.ratio;}},false],[29,{change:d=>{d.config.available='2';}},true],
    [29,{change:d=>{d.config.quotes.Normal='0.0000001';}},true]]){
    const {row,record,driver}=await one(line,options);
    assert.equal(driver.events.includes('prepare'),prepared);
    assert.equal(row.status,'skipped',row.missing);
    assert.equal(record.completed,0);
  }
});

test('a user stop during generated fiat conversion prevents any later UI action',async()=>{
  let driver,stopped=false;
  await assert.rejects(runChapter(chapter,spec=>{
    driver=feeFixture(spec);
    const convert=driver.fields.fiat;
    driver.fields.fiat=async (...args)=>{
      await convert(...args);
      if(driver.stats.opens===2) stopped=true;
    };
    return driver;
  },()=>{if(stopped) throw Error('__STOP_REQUESTED__');},['L27'],{randomSeed:2,runs:1}),/__STOP_REQUESTED__/);
  assert.equal(driver.stats.previews,1);
  assert.deepEqual(driver.events.slice(-2),['clean','close']);
});
