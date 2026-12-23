// In-memory regression at the same row boundary used by COSMOS-PREVIEW-001.
import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import {runChapter,chapters} from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import {createChapterSession} from '../../src/tests/desktop/transfer/cosmos/preview-session.mjs';
import {assetFixture} from './cosmos-asset-fixture.mjs';

const chapter=chapters[0];
const micro=s=>{
  const [whole,part='']=s.split('.');
  assert.ok(part.length<=6);
  return BigInt(whole+part.padEnd(6,'0'));
};

async function one(line,{randomSeed=20261221,runs=2,change=()=>{},...options}={}){
  let driver,calls=0;
  const key='L'+line;
  const result=await runChapter(chapter.id,spec=>{
    calls++;
    driver=assetFixture(spec,options);
    change(driver);
    return driver;
  },()=>{},[key],{randomSeed,runs});
  assert.equal(calls,1);
  assert.notEqual(result.status,'passed');
  const {stats,events}=driver;
  assert.equal(result.fatalRestore,false);
  assert.equal(stats.opens,stats.cancels);
  assert.equal(stats.starts,stats.ends);
  if(events.includes('prepare')) assert.deepEqual(events.slice(-3),['clean','restoreNetwork','close']);
  else assert.deepEqual(events,['clean','close']);
  return {row:result.rowResults.find(r=>r.ids[0]===key),driver,record:result.context.generation?.[key]};
}

test('JUNO, Osmosis and Noble keep fixed observations before generated traces',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of [31,33,37]) for(const multiFee of [false,true]){
    const {row,record,driver}=await one(line,{multiFee});
    assert.equal(row.status,'passed',row.missing);
    const base=1+Number(multiFee);
    assert.equal(record.fixedPreviews,base);
    assert.equal(record.multiFee,multiFee);
    assert.equal(record.completed,2);
    assert.equal(record.samples.length,2);
    assert.equal(record.commands,record.samples.reduce((n,s)=>n+s.path.length,0));
    assert.equal(record.previews+record.fixedPreviews,driver.observations.length);
    if(line===31) {
      assert.equal(record.nearMax,true);
      assert.equal(driver.observations.filter(o=>o.input!=='Max').length,2);
      for(const o of driver.observations) {
        if(o.input==='Max') assert.equal(micro(o.amount)+micro(o.fee),1000000n);
        else assert.ok(o.input===o.amount && micro(o.amount)+micro(o.fee)<1000000n);
      }
      assert.ok(multiFee ? driver.stats.changes>=5 : driver.stats.changes===0);
    } else {
      assert.equal(driver.stats.changes,Number(multiFee));
      assert.equal(record.previews,line===33?6:10);
    }
    assert.equal(driver.stats.opens,line===33?7:3);
    for(const s of record.samples) {
      assert.equal(s.state,'home');
      assert.equal(s.executed,s.path.length);
    }
  }
});

test('session retains both distinct references from the same Osmosis configuration',()=>{
  const spec=chapter.rows.find(s=>s.line===33);
  const {config,nativeConfig}=assetFixture(spec);
  const page={locator:()=>page,getByText:()=>page,filter:()=>page};
  const session=createChapterSession(page,{primary:{accountName:'fixture'}},spec,()=>{},
    JSON.stringify({'Osmosis/ATOM':config,'Osmosis/OSMO':nativeConfig}));
  assert.deepEqual(session.config,config);
  assert.deepEqual(session.nativeConfig,nativeConfig);
});

test('one account pair switches both ways, with per-token amounts, labels, quotes and fresh forms',async t=>{
  t.mock.method(console,'log',()=>{});
  const directions=new Set(),methods=new Set(),suffixes=new Set();
  for(let randomSeed=0;randomSeed<16;randomSeed++) {
    const {row,driver}=await one(33,{randomSeed,change:d=>{
      d.nativeConfig.fiat.price='0.75';
      const fiat=d.fields.fiat,open=d.ui.open;
      d.fields.fiat=async (value,terms)=>{
        assert.equal(terms.price,terms.token==='OSMO'?'0.75':'1');
        return fiat(value,terms);
      };
      d.ui.open=opts=>{
        if(d.stats.opens) assert.equal(opts.fresh,true);
        return open(opts);
      };
    }});
    assert.equal(row.status,'passed',row.missing);
    for(const index of [1,4]){
      const trio=driver.observations.slice(index,index+3);
      directions.add(trio.map(o=>o.token).join('/'));
      assert.equal(new Set(trio.map(o=>o.memo)).size,3);
      for(const [i,o] of trio.entries()){
        assert.equal(o.feeToken,'OSMO');
        assert.equal(o.input,o.amount);
        assert.equal(micro(o.amount),micro(trio[0].amount)+BigInt(i));
        assert.ok(o.icon.endsWith('/'+o.token));
        assert.match(o.memo,o.token==='OSMO'?/^onekey\d{6}$/:/^\d{6}$/);
        suffixes.add(o.memo);
      }
    }
    for(const e of driver.events) if(e.startsWith('enter:')) methods.add(e.split(':')[1]);
  }
  assert.deepEqual(directions,new Set(['ATOM/OSMO/ATOM','OSMO/ATOM/OSMO']));
  assert.deepEqual(methods,new Set(['type','paste']));
  assert.ok(suffixes.size>24);
});

test('Noble threshold uses the supplied price including non-parity with an inexact crossing',async t=>{
  t.mock.method(console,'log',()=>{});
  await fc.assert(fc.asyncProperty(fc.integer({min:30,max:5000}),fc.integer(),async (p,randomSeed)=>{
    const price=String(Math.floor(p/1000))+'.'+String(p%1000).padStart(3,'0');
    const {row,record,driver}=await one(37,{randomSeed,runs:1,price});
    assert.equal(row.status,'passed',row.missing);
    const first=BigInt(record.threshold), rate=BigInt(p);
    assert.ok(first*rate>=10000000n && (first-1n)*rate<10000000n);
    const amounts=new Set();
    for(const o of driver.observations.slice(1)){
      const value=micro(o.amount);
      assert.ok(value>0n);
      assert.equal(o.input,o.amount);
      assert.equal(o.estimate.startsWith('<'),value*rate<10000000n);
      assert.equal(o.feeToken,'USDC');
      amounts.add(value);
    }
    assert.equal(amounts.size,5);
    for(const x of [1n,first-1n,first,first+1n]) assert.ok(amounts.has(x));
  }),{seed:20261221,numRuns:96});
});

test('three fixed and seven generated-only mutations fail once and clean up, replaying the same first divergence',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of [31,33,37]){
    const {row,driver,record}=await one(line,{fault:'fixed'});
    assert.equal(row.status,'failed');
    assert.equal(driver.stats.faults,1);
    assert.equal(record?.samples.length??0,0);
  }
  for(const [line,fault,reason] of [[33,'icon',/图标/],[33,'memo',/备注/],[33,'fee',/网络费用资产/],
      [37,'zero',/金额不一致/],[37,'stale',/金额不一致/],[37,'threshold',/金额不一致/],[37,'small',/小额标记/]]){
    const {row,driver,record}=await one(line,{fault});
    assert.equal(row.status,'failed',row.detail);
    assert.match(row.missing,reason);
    assert.equal(driver.stats.faults,1);
    assert.equal(record.completed,0);
    assert.equal(record.counterexamplePath,'0');
    assert.equal(record.samples.length,1);
    assert.ok(record.samples[0].current);
    const replay=await one(line,{fault,randomSeed:record.randomSeed});
    assert.deepEqual(replay.record,record);
    assert.deepEqual(replay.driver.events,driver.events);
  }
});

test('missing or inconsistent evidence and insufficient balances cannot yield a generated pass',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [line,options] of [
    [33,{change:d=>delete d.nativeConfig}],[33,{change:d=>d.nativeConfig.icon=d.config.icon}],
    [33,{change:d=>d.nativeConfig.labels.to=['Other']}],[33,{change:d=>d.nativeConfig.decimals=8}],
    [33,{gas:0n}],[37,{price:'0'}],[37,{change:d=>d.config.decimals=8}],
    [37,{change:d=>d.config.feeToken='UUSDC'}],[37,{change:d=>d.config.fiat.decimals=3}],
    [37,{balance:10012n}],[37,{price:'0.00001'}],
  ]){
    const {row,record}=await one(line,options);
    assert.equal(row.status,'skipped',row.missing);
    assert.ok(row.missing);
    assert.equal(record.completed,0);
  }
});

test('OSMO amounts fit after the observed fee reserve, even with a small fee balance',async()=>{
  for(const [gas,multiFee,ratio,held] of [[13n,false,'1',12n],[16n,false,'1',12n],
      [17n,true,'1',14n],[21n,true,'1.2',17n]]){
    const {row,driver}=await one(33,{gas,multiFee,change:d=>{d.nativeConfig.ratio=ratio;}});
    if(gas-held<4n){
      assert.equal(row.status,'skipped',row.missing);
      assert.match(row.missing,/OSMO.*预留/);
      assert.equal(driver.stats.opens,1);
    }else{
      assert.equal(row.status,'passed',row.missing);
      const native=driver.observations.filter(o=>o.token==='OSMO');
      assert.ok(native.length>=2);
      for(const o of native) assert.ok(micro(o.amount)+held<gas);
    }
  }
});

test('crossed per-asset available balances block before a generated amount is entered',async()=>{
  const {row,driver}=await one(33,{change:d=>{
    const open=d.ui.open;
    d.ui.open=async opts=>{
      const actual=await open(opts);
      if(!opts.fresh) return actual;
      return opts.token==='ATOM'?d.nativeConfig.available:d.config.available;
    };
  }});
  assert.equal(row.status,'skipped');
  assert.match(row.missing,/可用余额/);
  assert.equal(driver.stats.previews,1);
  assert.equal(driver.stats.fiats,1);
});

test('changes to the other asset between forms fail before another send can open',async()=>{
  const {row,driver}=await one(33,{change:d=>{
    const begin=d.audit.begin;
    d.audit.begin=async()=>{
      const snapshot=await begin();
      if(d.stats.opens===2) snapshot.balances.OSMO='1.8';
      return snapshot;
    };
  }});
  assert.equal(row.status,'failed');
  assert.match(row.missing,/首页余额发生变化/);
  assert.equal(driver.stats.opens,2);
});

test('stop on a generated asset switch only releases observers and never retries',async()=>{
  let driver,stopped=false;
  await assert.rejects(runChapter(chapter.id,spec=>{
    driver=assetFixture(spec);
    const open=driver.ui.open;
    driver.ui.open=async opts=>{
      const value=await open(opts);
      if(driver.stats.opens===2) stopped=true;
      return value;
    };
    return driver;
  },()=>{if(stopped) throw Error('__STOP_REQUESTED__');},['L33'],{randomSeed:11,runs:1}),/__STOP_REQUESTED__/);
  assert.equal(driver.stats.previews,1);
  assert.deepEqual(driver.events.slice(-2),['clean','close']);
});
