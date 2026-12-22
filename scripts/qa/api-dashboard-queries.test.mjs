import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDashboardQueries } from '../../src/tests/api/dashboard-queries.mjs';
import { createReader } from '../../src/tests/api/daily.mjs';
import { runScheduledPerps } from '../../src/tests/api/perps-deposit.mjs';
import { recipientAddress } from '../../src/tests/api/modules/perps-recipient.mjs';
import { NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';

export const displayName = '接口面板 · Borrow 和 Perps 单项查询与专项隔离';
const perps = n => 'API-PERPS-0' + n;
const hash = digit => '0x' + digit.repeat(64);
const orders = [
  {networkId:'evm--42161',txId:hash('1'),isArbUSDCToken:true},
  {networkId:'evm--56',txId:hash('2'),isArbUSDCToken:false,orderId:'sample-order'},
];
const target = {destinationHash:hash('3')};
const other = '0x' + 'd'.repeat(40);
const bridge = {status:'DONE',substatus:'COMPLETED',fromAddress:recipientAddress,toAddress:recipientAddress,
  sending:{txHash:orders[1].txId,chainId:56},receiving:{txHash:target.destinationHash,chainId:1337,amount:'123456',
    token:{address:NETWORKS.arbitrum.usdc,decimals:6,symbol:'USDC'}}};
const inbound = {hash:target.destinationHash,delta:{type:'send',token:'USDC',amount:'4.123456',
  user:other,destination:recipientAddress,fee:'0'}};
const native = {hash:orders[0].txId,delta:{type:'deposit',usdc:'1.25'}};
const ok = data => Response.json({code:0,data});
const status = '/swap/v1/perp-deposit-order-status';

async function fixture(t, respond) {
  const root = await mkdtemp(join(tmpdir(),'dashboard-queries-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir = join(root,'daily');
  await mkdir(dir);
  const save = (name,data) => writeFile(join(root,'perps-deposit-'+name+'.local.json'),JSON.stringify(data));
  await Promise.all([save('orders',orders), save('target',target)]);
  const paths = [];
  const fetchImpl = async (url, options) => {
    paths.push(url.pathname);
    return respond(url.pathname,options.body ? JSON.parse(options.body) : Object.fromEntries(url.searchParams));
  };
  function round(options={}) {
    const environment = options.environment ?? 'production';
    return createDashboardQueries({dir,environment,startedAt:new Date().toISOString(),fetchImpl,
      requests:[],snapshots:new Map(),readBody:response=>response.json(),read:createReader(fetchImpl, environment),
      stopped:new Map(),shouldStop:()=>false,...options});
  }
  return {dir, paths, save, round, fetchImpl};
}

test('Borrow and Perps dispatch the selected ID with explicit production-only actions',async()=>{
  const borrow = await import('../../src/tests/api/modules/borrow.test.mjs');
  const history = await import('../../src/tests/api/modules/perps-history.test.mjs');
  for (const [group,scope,ids] of [[borrow,'borrow',['BORROW-01','BORROW-03']],
    [history,'perps',[18,19,22,23,24,25,20,21].map(perps)]]) {
    assert.equal(group.platform,'api');
    assert.deepEqual((group.marketChecks??group.testCases).map(tc=>tc.id),ids);
    for (const tc of group.marketChecks??group.testCases) {
      assert.equal(tc.apiModule,scope);
      const action=[perps(20),perps(21)].includes(tc.id);
      assert.equal(!!tc.perpsAction,action);
      assert.equal(tc.readOnly,!action);
      assert.equal(Boolean(tc.productionOnly),scope==='perps');
      assert.equal(await tc.fn(async id=>id),tc.id);
    }
  }
});

test('generic runner Map uses one test-only Borrow directory and never dispatches a production-only check',async t=>{
  const [borrow,history]=await Promise.all([import('../../src/tests/api/modules/borrow.test.mjs'),
    import('../../src/tests/api/modules/perps-history.test.mjs')]);
  const calls=[], stopped=new Map();
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url.host);
    return new Response('',{status:403});
  });
  for (const tc of [...borrow.marketChecks,...history.testCases]) {
    const row=await tc.fn(stopped);
    assert.equal(row.status,'skipped');
    assert.equal(row.blocked,true);
    assert.ok(row.reason);
  }
  assert.deepEqual(calls,['earn.onekeytest.com']);
});

const markets = count => ok({markets:Array.from({length:count},(_,i)=>({
  name:'Kamino',networkId:'sol--101',provider:'kamino',marketAddress:'A'.repeat(35)+(i+1),
}))});
const reserves = () => ok({overview:{},supply:{assets:[]},borrow:{assets:[]}});
const marketPath='/earn/v1/borrow/markets', reservePath='/earn/v1/borrow/reserves';

test('Borrow 01 only discovers markets, 03 alone loads its prerequisite once and preserves hashed steps',async t=>{
  const {round,paths} = await fixture(t,path=>path===marketPath?markets(2):reserves());
  const first = round({environment:'test'});
  assert.equal((await first('BORROW-01')).status,'passed');
  assert.deepEqual(paths,[marketPath]);
  const result = await first('BORROW-03');
  assert.equal(result.status,'passed');
  assert.equal(result.steps.filter(s=>/BORROW-03-[a-f0-9]{12}/.test(s.name)).length,2);
  assert.doesNotMatch(JSON.stringify(result),/A{35}/);
  assert.deepEqual(paths,[marketPath,reservePath,reservePath]);
  paths.length=0;
  const next = round();
  assert.equal((await next('BORROW-03')).status,'passed');
  assert.equal((await next('BORROW-01')).status,'passed');
  assert.deepEqual(paths,[marketPath,reservePath,reservePath]);
});

test('Borrow counts up to five markets, marks gaps, gives failures priority and pauses Earn on rate limits',async t=>{
  for (const [reply,expected,count] of [[reserves,'blocked',5],[()=>ok({}),'failed',5],
    [()=>Response.json({code:20344}),'blocked',1]]) {
    const stopped=new Map();
    const {round,paths} = await fixture(t,path=>path===marketPath?markets(7):reply());
    const row=await round({stopped})('BORROW-03');
    assert.equal(row.status,expected);
    assert.equal(paths.filter(path=>path===reservePath).length,count);
    assert.ok(row.steps.some(s=>s.detail.includes('2 个市场未覆盖')));
    assert.equal(stopped.has('earn'),count===1);
  }
});

test('BORROW-03 keeps failed directory checks distinct from access restrictions',async t=>{
  for (const [reply,expected] of [[ok({}),'failed'],[new Response(null,{status:403}),'blocked']]) {
    const {round,paths}=await fixture(t,()=>reply);
    const row=await round()('BORROW-03');
    assert.equal(row.status,expected);
    assert.deepEqual(row.steps.map(s=>s.status),[expected,'blocked']);
    assert.ok(row.reason.includes(row.steps[0].detail));
    assert.deepEqual(paths,[marketPath]);
  }
});

test('024 alone reads only the ledger, 025 still checks LI.FI when the shared ledger is empty',async t=>{
  for (const [value,expected] of [[bridge,'skipped'],[{...bridge,code:51},'failed'],[{},'failed'],
    [{...bridge,receiving:{...bridge.receiving,amount:'1.2'}},'failed'],[{...bridge,toAddress:other},'failed']]) {
    const {round,paths}=await fixture(t,path=>Response.json(path==='/info'?[]:value));
    const exec=round();
    assert.equal((await exec(perps(24))).status,'skipped');
    assert.deepEqual(paths,['/info']);
    assert.equal((await exec(perps(25))).status,expected);
    assert.equal((await exec(perps(18))).status,'skipped');
    assert.deepEqual(paths,['/info','/v1/status']);
  }
});

test('daily health accepts non-final statuses and differing amounts, never substitutes a different record',async t=>{
  for (const [entries,expected] of [[[inbound],'passed'],[[native],'skipped'],
    [[{...inbound,delta:{...inbound.delta,token:'USDT'}}],'failed']]) {
    const {round,paths}=await fixture(t,(path,q)=>Response.json(path==='/info'?
      entries.map(r=>({...r,time:q.endTime})): {...bridge,status:'PENDING',substatus:'WAIT_DESTINATION_TRANSACTION'}));
    const exec=round();
    const row=await exec(perps(25));
    assert.equal(row.status,expected);
    assert.equal((await exec(perps(24))).status,entries[0]===native?'passed':'skipped');
    assert.deepEqual(paths,['/info','/v1/status']);
    assert.doesNotMatch(JSON.stringify(row),/0x[a-f0-9]{40}|sample-order/i);
  }
});

test('invalid samples and unavailable prerequisites are blocked while missing original orderId is skipped',async t=>{
  const {round,save,paths}=await fixture(t,path=>path==='/info'?new Response(null,{status:403}):ok({state:'pending'}));
  await save('orders',[orders[0],{...orders[1],orderId:undefined}]);
  const exec=round();
  assert.equal((await exec(perps(23))).status,'skipped');
  assert.equal((await exec(perps(22))).status,'passed');
  assert.deepEqual(paths,[status]);
  assert.equal((await exec(perps(24))).status,'blocked');
  assert.equal((await exec(perps(19))).status,'blocked');
  assert.deepEqual(paths,[status,'/info']);
  await save('orders',[]);
  const invalid=round();
  for(const n of [22,23,24,25]) assert.equal((await invalid(perps(n))).status,'blocked');
  assert.deepEqual(paths,[status,'/info']);
});

test('production-only checks, paused Swap and manual mismatches do not issue requests',async t=>{
  const {round,paths}=await fixture(t,()=>ok({}));
  for(const n of [18,19,20,21,22,23,24,25]) {
    assert.equal((await round({environment:'test'})(perps(n))).status,'blocked');
  }
  for(const n of [20,21]) {
    assert.equal((await round()(perps(n))).status,'blocked');
    assert.equal((await round({manualId:perps(n)})(perps(n))).status,'blocked');
    assert.equal((await round({manualId:perps(41-n),approvalId:'one'})(perps(n))).status,'blocked');
  }
  for (const id of [perps(18),'BORROW-01']) {
    assert.equal((await round({manualId:id,approvalId:'one'})(id)).status,'blocked');
  }
  const paused=round({stopped:new Map([['swap','限流']])});
  for(const n of [22,23]) assert.equal((await paused(perps(n))).status,'blocked');
  assert.deepEqual(paths,[]);
});

test('a missing LI.FI record does not hide a failed ledger or conflicting account identity',async t=>{
  for (const [ledger,lifi,expected] of [[[],{status:'NOT_FOUND'},'skipped'],
    [{code:32},{status:'NOT_FOUND'},'failed'],[[],{status:'NOT_FOUND',toAddress:other},'failed']]) {
    const {round,paths}=await fixture(t,path=>Response.json(path==='/info'?ledger:lifi));
    const row=await round()(perps(25));
    assert.equal(row.status,expected);
    assert.deepEqual(paths,['/info','/v1/status']);
  }
});

test('024 and 025 surface failures from an implicit 018 without losing either check',async t=>{
  for (const id of [perps(24),perps(25)]) {
    for (const [ledger,expected] of [[{},'failed'],[{code:32},'failed'],[[], 'skipped'],[403,'blocked']]) {
      const {round,paths}=await fixture(t,path=>{
        if (path!=='/info') return Response.json(bridge);
        return ledger===403 ? new Response(null,{status:403}) : Response.json(ledger);
      });
      const row=await round({selectedIds:[id]})(id);
      assert.equal(row.status,expected);
      assert.deepEqual(row.steps.map(s=>s.status),[expected,expected==='skipped'?'skipped':'blocked']);
      if (expected==='failed') assert.ok(row.reason.includes(row.steps[0].detail));
      assert.deepEqual(paths,id===perps(24)?['/info']:['/info','/v1/status']);
    }
  }
});

test('explicit 018 reports its own failure only once regardless of receipt order',async t=>{
  for (const selectedIds of [[18,24,25],[25,24,18]].map(ids=>ids.map(perps))) {
    const {round,paths}=await fixture(t,path=>Response.json(path==='/info'?{code:32}:bridge));
    const execute=round({selectedIds});
    const rows=[];
    for (const id of selectedIds) rows.push(await execute(id));
    assert.deepEqual(rows.filter(row=>row.status==='failed').map(row=>row.id),[perps(18)]);
    for (const row of rows.filter(row=>row.id!==perps(18))) {
      assert.equal(row.status,'blocked');
      assert.deepEqual(row.steps.map(s=>s.status),['failed','blocked']);
    }
    assert.deepEqual(paths,['/info','/v1/status']);
  }
});

test('the scheduled reader keeps 018 as the sole result for a broken ledger',async t=>{
  const {dir,fetchImpl,paths}=await fixture(t,(path,q)=>{
    if (path==='/info') return Response.json(q.type==='userAbstraction'?'default':{code:32});
    return path===status ? ok({state:'pending'}) : Response.json(bridge);
  });
  const rows=await runScheduledPerps({dir,fetchImpl,readBody:response=>response.json(),
    requests:[],snapshots:new Map()});
  assert.deepEqual(rows.filter(r=>r.status==='failed').map(r=>r.id),[perps(18)]);
  assert.deepEqual(rows.filter(r=>r.status==='blocked').map(r=>r.id),[perps(24),perps(25)]);
  assert.deepEqual(paths,['/info','/info',status,status,'/v1/status']);
});

test('LI.FI NOT_FOUND still validates matching ledger entries before skipping 025',async t=>{
  const entry=delta=>({...inbound,delta:{...inbound.delta,...delta}});
  for (const [ledger,expected] of [
    [[entry({token:'USDT'})],'failed'],[[entry({destination:other,user:recipientAddress})],'failed'],
    [[inbound,inbound],'failed'],[[inbound],'skipped'],[[native],'skipped'],
  ]) {
    const {round,paths}=await fixture(t,(path,q)=>Response.json(path==='/info'?
      ledger.map(row=>({...row,time:q.endTime})):{status:'NOT_FOUND'}));
    const row=await round()(perps(25));
    assert.equal(row.status,expected);
    assert.deepEqual(paths,['/info','/v1/status']);
  }
});
