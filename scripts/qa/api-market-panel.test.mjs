// Market API #155: request parity, coverage boundaries and offline runner checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS } from '../../src/tests/api/market/data/groups.mjs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cases, requestFor } from '../../src/tests/api/modules/index.mjs';
import { panelTokens } from '../../src/tests/api/modules/market-panel-tokens.mjs';
import { panelCases } from '../../src/tests/api/modules/market-panel.mjs';
import { testCases } from '../../src/tests/api/modules/market.test.mjs';
import { runDaily } from '../../src/tests/api/daily.mjs';
import { writeReport } from '../../src/tests/api/report.mjs';
import { buildCatalog } from '../../src/tests/api/catalog.mjs';

export const displayName = 'Market 主分支覆盖、全链校验与独立报告';
const market=cases.filter(c=>c.module==='market');
const baseline=[1,2,3,4,5,6,7,8,9,13,15,16,17,19,23,25,26,27,30,31,32,33,34,35,36,37]
  .map(n=>'API-MARKET-'+String(n).padStart(3,'0'));
const get=n=>market.find(tc=>tc.id==='API-MARKET-'+n);
const check=(n,data,expect='failed',query=get(n).query)=>{
  const result=get(n).check({code:0,data},query);
  assert.equal(result.status,expect,get(n).id+' '+result.reason);
};
const signature=({path,query})=>[path,Object.keys(query).sort().map(k=>
  [k,['timeFrom','timeTo'].includes(k)?'<time>':String(query[k])])];

test('all 68 panel samples resolve once, with two duplicate mappings and no extra dashboard calls', async ()=>{
  const manifest=await buildCatalog();
  assert.deepEqual(testCases.map(c=>c.id),market.map(c=>c.id));
  const registered=new Map(market.map(c=>[c.id,c]));
  assert.equal(registered.size,market.length);
  // Pin the original business coverage and the independent #155 import, not the evolving total.
  const required=[...baseline,...panelCases.map(c=>c.id)];
  for (const id of required) assert.ok(registered.has(id),id);
  assert.equal(new Set(required.map(id=>registered.get(id).path)).size,16);
  assert.equal(new Set(market.map(c=>JSON.stringify(signature(requestFor(c.id))))).size,market.length);
  assert.equal(panelCases.length,66);
  const source=manifest.marketPanel.flatMap(c=>c.panelRefs.map(ref=>[ref,...signature(requestFor(c.id))]));
  assert.equal(source.length,68);
  assert.equal(new Set(source.map(([ref])=>ref)).size,68);
  assert.equal(new Set(source.map(([ref])=>ref.split('#')[0])).size,32);
  assert.deepEqual(panelCases.filter(c=>c.panelRefs.length>1).map(c=>c.id),['API-MARKET-301','API-MARKET-612']);
  // Check the actual standalone CLI inputs, including each iteration of a group.
  const expected = GROUPS.flatMap(group=>group.cases.flatMap(tc=>
    tc.iterate ? tc.iterate.map((item,i)=>[tc.id+'#'+(i+1),...signature({...tc,...tc.resolve(item)})])
      : [[tc.id,...signature({query:{},...tc})]]));
  assert.deepEqual(new Map(source.map(([id,...args])=>[id,args])),
    new Map(expected.map(([id,...args])=>[id,args])));
  assert.equal(get(207).query.tokenAddress,get(310).query.tokenAddress);
  assert.equal(get(207).query.networkId,'evm--43114');
  assert.equal(get(209).query.tokenAddress,'0x2::sui::SUI');
  for (const tc of panelCases) {
    assert.ok(Object.isFrozen(tc.panelRefs));
    for (const body of [{code:0,data:{}},{code:0,data:null},{code:'0',data:{}},{code:500,data:{}}]) {
      assert.equal(tc.check(body).status,'failed',tc.id);
    }
  }
});

const base={networkId:'sol--101',isNative:false,logoUrl:'',symbol:'T',name:'Test',decimals:6,
  price:'1',marketCap:'0',liquidity:'10',address:'Asset'};
const page=list=>({list,total:list.length});
test('panel filters, page two and chain-scoped identities remain distinct beyond the display limit',()=>{
  assert.equal(get(110).query.networkId,'');
  assert.deepEqual(get(111).query,{networkId:'sol--101',page:'2',limit:'20',type:'trending',timeFrame:'4',minLiquidity:'5000',currency:'usd'});
  assert.deepEqual([112,113,114,115].map(i=>get(i).query.sortBy),['liquidity','mc','v24hUSD','v24hChangePercent']);
  check(111,page([]),'passed');
  check(111,page([base]));
  check(101,page([]));
  check(101,page([base]),'failed',{...get(101).query,limit:'19'});
  check(101,page([base]),'failed',{...get(101).query,sortBy:'mc'});
  const many=Array.from({length:21},(_,i)=>({...base,address:'asset'+i}));
  check(101,page(many),'passed');
  for(const override of [{price:'nan'},{networkId:'evm--1'},{address:'asset0'},{liquidity:'-1'},
    {isNative:'false'},{marketCap:null},{logoUrl:3}]) check(101,page([...many.slice(0,20),{...many[20],...override}]));
  const {marketCap,...noCap}=base;
  check(101,page([noCap]));
  check(101,page([base,{...noCap,address:'Another'}]),'passed');
  check(110,page([base,{...base,networkId:'evm--1'}]),'passed');
  const evm={...base,networkId:'evm--1'};
  check(110,page([evm,{...evm,address:'ASSET'}]));
  check(110,page([base,{...base,address:'ASSET'}]),'passed');
  check(110,page([{...base,networkId:''}]));
});

test('nine details bind contract, precision, price and websocket capabilities to the target network',()=>{
  for (const [i,t] of panelTokens.entries()){
    const token={networkId:t.networkId,address:t.tokenAddress,symbol:t.symbol,decimals:t.decimals,price:'1',isNative:t.symbol==='SUI'};
    const websocket={txs:false,kline:true};
    check(201+i,{token,websocket},'passed');
    check(201+i,{token,websocket:{txs:true}});
    check(201+i,{token:{name:'other'},websocket});
    for (const patch of [{networkId:'other'},{address:'bad'},{symbol:'other'},{decimals:t.decimals+1},
      {price:'0'},{isNative:!token.isNative}]) check(201+i,{token:{...token,...patch},websocket});
    if(t.symbol==='WMATIC') check(201+i,{token:{...token,symbol:'WPOL'},websocket},'passed');
  }
});

test('public rankings skip only a legitimate empty list, including the four additional samples',()=>{
  const holder={accountAddress:'holder',amount:'1',fiatValue:'1',percentage:'100'};
  for(const n of [501,502,503,504]){
    check(n,{list:[]},'skipped');
    check(n,{list:[],networkId:'wrong'});
    check(n,{list:[holder]},'passed');
    check(n,{list:[{}]});
    check(n,{list:[holder,holder]});
    check(n,{list:[{...holder,percentage:'100.000000000000000001'}]});
  }
});

test('v2 trades and trending keep independent paths and verify the response payload',()=>{
  const q=get(401).query;
  assert.equal(get(401).path,'/utility/v2/market/token/transactions');
  assert.equal('limit' in q,false);
  const tx={hash:'synthetic',timestamp:1710000000,owner:'owner',type:'buy',
    from:{symbol:'SOL',address:'',price:'100',amount:'1'},
    to:{symbol:'TRUMP',address:q.tokenAddress,price:'1',amount:'100'}};
  check(401,{list:[tx],hasMore:true},'passed');
  check(401,{list:[{...tx,type:'sell',from:tx.to,to:tx.from}]},'passed');
  check(401,{list:[{...tx,networkId:'other'}]});
  check(401,{list:[{...tx,to:{...tx.to,symbol:'USDC'}}]});
  check(401,{list:[{...tx,type:'sell'}]});
  check(401,{list:[]},'skipped');
  assert.equal(get(701).path,'/utility/v2/market/token/trending');
  const row={network:'sol--101',address:'Asset',name:'Test',symbol:'T',isNative:false,decimals:6,price:'1'};
  check(701,[row],'passed');
  check(701,[],'skipped');
  check(701,[row,row]);
  check(701,[{...row,price:'NaN'}]);
});

test('a daily Market report binds exactly one complete queue and service limits stop dispatch',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'market-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let calls=0;
  const r=await runDaily('market',{dir,environment:'production',fetchImpl:async()=>{
    calls++;
    return Response.json({code:20344,data:{}});
  }});
  assert.equal(calls,1);
  assert.deepEqual(r.rows.map(r=>r.id),market.map(c=>c.id));
  assert.equal(r.summary.blocked,market.length);
  const opts={since:r.startedAt,dir,outputDir:dir,market:true};
  const result=await writeReport(opts);
  assert.deepEqual(result.missing,[]);
  assert.equal(result.counts.blocked,market.length);
  assert.match(await readFile(result.file,'utf8'),/Market 接口测试报告/);
  for (const name of ['includeModules','productionModules','marketPerps','withMarketPerps','perpsDeposit','withRequotes']) {
    await assert.rejects(writeReport({...opts,[name]:true}));
  }
  await writeFile(join(dir,'latest-production-market.json'),JSON.stringify({...r,rows:r.rows.slice(1)}));
  assert.deepEqual((await writeReport(opts)).missing,['production-market']);
});
