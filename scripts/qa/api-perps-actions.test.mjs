import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {cp,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {parseScope,runDaily} from '../../src/tests/api/daily.mjs';
import {runDashboard} from '../../src/tests/api/dashboard-run.mjs';
import {cases} from '../../src/tests/api/modules/index.mjs';
import {perpsActions,scheduledChecks} from '../../src/tests/api/perps-deposit.mjs';
import {NETWORKS} from '../../src/tests/api/swap/data/fixtures.mjs';

export const displayName='Perps 生产充值动作与跨入口防重';
const scope='market-perps-daily';
const environment='production';
const cli=['--production',scope,'--with-perps-actions'];
const actionIds=perpsActions.map(tc=>tc.id);
const [address,quote]=perpsActions.map(tc=>tc.path);
const reads=[...cases.filter(tc=>['market','perps'].includes(tc.module)),...scheduledChecks];
const identifier=n=>'API-PERPS-'+String(n).padStart(3,'0');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(Date.now());
const ok=data=>Response.json({code:0,data});
const token=network=>({networkId:network.id,contractAddress:network.usdc,decimals:6,symbol:'USDC',
  name:'USD Coin',logoURI:'',isNative:false});
const wallet='0x'+'ab'.repeat(20);
function reply({path,params}) {
  if (path==='/info') return Response.json(params.type==='userAbstraction'?'unifiedAccount':[]);
  if (path.endsWith('/perp-config')) return ok({referrerConfig:{configVersion:2},
    commonConfig:{unifoldDepositEnabled:true},depositTokensByNetwork:{'evm--1':[token(NETWORKS.ethereum)]}});
  if (path.endsWith('/activation-status')) return ok({userExists:true,sponsored:false,isSanctioned:false,activationFee:'0'});
  if (path.endsWith('/supported-assets')) return ok([{name:'USD Coin',symbol:'USDC',icon_url:'',
    is_stablecoin:true,is_newly_added:false,chains:[{chain_type:'ethereum',chain_id:'1',chain_name:'Ethereum',
      token_address:'fixture',icon_url:'',decimals:6,minimum_deposit_amount_usd:5,estimated_processing_time:1,
      max_slippage_percent:0,estimated_price_impact_percent:0}]}]);
  if (path===address) return ok({depositAddress:wallet,depositWalletId:'wallet-id',sessionId:'fixture-session',
    echo:params,sourceChainType:'ethereum',wallets:[{chainType:'ethereum',address:wallet,isPrimary:true}]});
  if (path===quote) return ok({tx:'unsigned-fixture',result:{fromAmount:'20',toAmount:'19',
    fromTokenInfo:token(NETWORKS.ethereum),toTokenInfo:{...token(NETWORKS.arbitrum),networkId:'evm--1337'},
    info:{provider:'p',providerName:'provider'}}});
  return new Response(null,{status:503});
}

function plan(numbers,mode='standard') {
  const items=numbers.map(n=>({id:identifier(n),name:'Perps',apiModule:'perps',readOnly:n!==20 && n!==21,
    productionOnly:n>=18,...(n===20 || n===21 ? {perpsAction:true}:{})}));
  return {items,environment,mode,runId:randomUUID(),approvalId:randomUUID(),confirmedDay:today()};
}

async function fixture(t,intercept) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'perps-actions-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'daily');
  const calls=[];
  const fetchImpl=async(url,init)=>{
    const call={host:url.hostname,path:url.pathname,method:init.method,
      params:init.body?JSON.parse(init.body):Object.fromEntries(url.searchParams)};
    calls.push(call);
    return intercept?.(call)??reply(call);
  };
  const options={dir,environment,fetchImpl};
  return {root,dir,calls,options,actions:()=>calls.filter(c=>[address,quote].includes(c.path)).map(c=>c.path),
    daily:extra=>runDaily(scope,{...options,withPerpsActions:true,...extra}),
    panel:(numbers,extra)=>runDashboard(plan(numbers),{...options,...extra})};
}

test('充值开关只允许生产 Market 与 Perps 日巡，旧只读入口无副作用',async t=>{
  const {daily,calls,actions,options}=await fixture(t);
  const since='--daily-since='+new Date().toISOString();
  assert.equal(parseScope([...cli,since,'--pause-swap']),scope);
  assert.equal(parseScope(['--production',scope,'--pause-swap','--with-perps-actions']),scope);
  for (const args of [['--test',scope,cli[2]],['--production','perps',cli[2]],
    ['--production',scope,since],[...cli,cli[2]],[...cli,since,since],[...cli,'--deposit-quote']]) {
    assert.throws(()=>parseScope(args));
  }
  await assert.rejects(daily({withPerpsActions:'true'}));
  await assert.rejects(daily({environment:'test'}));
  await assert.rejects(runDaily('perps',{...options,withPerpsActions:true}));
  assert.equal(calls.length,0);
  const result=await daily({withPerpsActions:false});
  assert.deepEqual(result.rows.map(r=>r.id),reads.map(tc=>tc.id));
  assert.deepEqual(actions(),[]);
});

test('真实 CLI 在隔离目录记录两次 POST，重跑保留原操作，命令行仅输出摘要',async t=>{
  const {root}=await fixture(t);
  const api=join(root,'src/tests/api');
  await cp(new URL('../../src/tests/api/',import.meta.url),api,{recursive:true});
  const stub=[
    'const NETWORKS='+JSON.stringify({ethereum:NETWORKS.ethereum,arbitrum:NETWORKS.arbitrum}),
    'const token='+token,'const wallet='+JSON.stringify(wallet),'const ok='+ok,
    'const address='+JSON.stringify(address),'const quote='+JSON.stringify(quote),reply.toString(),
    "globalThis.fetch=async (url,init)=>reply({path:url.pathname,params:init.body?JSON.parse(init.body):{}})",
  ].join(';\n');
  const since=new Date().toISOString();
  for (const first of [true,false]) {
    const cmd=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),
      join(api,'daily.mjs'),...cli,'--daily-since='+since],{cwd:root,encoding:'utf8'});
    const summary=JSON.parse(cmd.stdout);
    const json=await readFile(join(root,'shared/results/api/daily/latest-production-market-perps-daily.json'),'utf8');
    const result=JSON.parse(json);
    assert.equal(summary.exitCode,cmd.status);
    assert.equal(summary.withPerpsActions,true);
    assert.equal(summary.dailySince,since);
    assert.ok(!('rows' in summary) && !('requests' in summary));
    assert.doesNotMatch(json+cmd.stdout,/0x[a-f0-9]{40}|fixture-session|wallet-id|unsigned-fixture/i);
    const actions=result.rows.slice(-2);
    assert.deepEqual(actions.map(r=>r.id),actionIds);
    assert.ok(actions.every(r=>first ? r.status==='passed' && r.sent===true : r.status==='blocked' && r.attempts===0 && /当日/.test(r.reason)));
    assert.deepEqual(result.requests.filter(r=>actionIds.includes(r.route)).map(r=>[r.route,r.method]),
      first?actionIds.map(id=>[id,'POST']):[]);
    assert.equal(new Set(result.requests.map(r=>r.route)).size,result.requests.length);
  }
});

test('两项动作可任意顺序混选，公共配置、资格、账户模式、目标目录都只查询一次',async t=>{
  for (const order of [[1,5,6,14,19,20,21],[21,20,1,5,6,14,19]]) {
    const {panel,actions,calls,daily}=await fixture(t);
    const {rows}=await panel(order);
    assert.deepEqual(rows.map(r=>r.id),order.map(identifier));
    assert.ok(rows.every(r=>r.status==='passed'));
    assert.equal(rows.reduce((total,row)=>total+row.requestCount,0),calls.length);
    assert.equal(calls.length,order.length);
    assert.equal(calls.filter(c=>c.params.type==='userAbstraction').length,1);
    assert.equal(calls.filter(c=>c.path.endsWith('/supported-assets')).length,2);
    assert.equal(actions().length,2);
    assert.ok((await daily()).rows.slice(-2).every(r=>r.attempts===0 && /当日/.test(r.reason)));
    assert.equal(actions().length,2);
  }
});

test('单独申请或报价各自占用当天的操作，面板和定时任务共用防重',async t=>{
  for (const [n,expected] of [[20,address],[21,quote]]) {
    const {panel,actions,daily}=await fixture(t);
    const first=await panel([n]);
    assert.equal(first.rows[0].status,'passed');
    assert.deepEqual(actions(),[expected]);
    const second=await daily();
    const same=second.rows.find(r=>r.id===identifier(n));
    assert.equal(same.attempts,0);
    assert.match(same.reason,/当日/);
    assert.equal(second.rows.find(r=>r.id===identifier(41-n)).sent,true);
    assert.ok((await panel([21,20])).rows.every(r=>!r.sent));
    assert.deepEqual(actions().sort(),[address,quote].sort());
  }
});

test('原有失败前置不可重发或覆盖，暂停 Swap 只阻止报价',async t=>{
  const missing=await fixture(t,c=>c.params.type==='userAbstraction' ? Response.json('unexpected'):undefined);
  const {rows}=await missing.panel([21,20,19]);
  assert.deepEqual(rows.map(r=>r.status),['blocked','blocked','failed']);
  assert.equal(missing.calls.filter(c=>c.params.type==='userAbstraction').length,1);
  assert.deepEqual(missing.actions(),[]);
  const paused=await fixture(t);
  const result=await paused.daily({pauseSwap:true});
  assert.deepEqual(paused.actions(),[address]);
  assert.equal(result.rows.at(-1).status,'blocked');
  assert.match(result.rows.at(-1).reason,/暂停/);
});

test('同日超时不补发，跨日保留未知操作，同轮另一项独立防重',async t=>{
  const midnight=Date.parse('2026-12-14T16:00:00Z');
  t.mock.timers.enable({apis:['Date'],now:midnight-1000});
  const {daily,actions}=await fixture(t,c=>{
    if (c.path===quote) throw new DOMException('fixture','TimeoutError');
  });
  const first=await daily();
  assert.equal(first.rows.at(-1).orderUnknown,true);
  assert.deepEqual(actions(),[address,quote]);
  assert.ok((await daily()).rows.slice(-2).every(r=>r.attempts===0));
  t.mock.timers.setTime(midnight+1000);
  const next=await daily();
  assert.deepEqual(actions(),[address,quote,address]);
  assert.match(next.rows.at(-1).reason,/未知/);
  const stale=await fixture(t);
  const old=await stale.daily({dailySince:new Date(midnight-1000).toISOString()});
  assert.ok(old.rows.slice(-2).every(r=>r.attempts===0 && /日期/.test(r.reason)));
  assert.deepEqual(stale.actions(),[]);
});

test('面板缺少授权、只读计划、重复项与未确认的生产范围均不发送',async t=>{
  const {options,calls}=await fixture(t);
  for (const input of [plan([20,20]),plan([20],'readonly'),plan([21],'quotes'),{...plan([20]),approvalId:undefined},
    {...plan([21]),environment:'test'},{...plan([21]),items:[{id:identifier(21),apiModule:'perps',readOnly:true}]}]) {
    await assert.rejects(runDashboard(input,options));
  }
  assert.deepEqual(calls,[]);
});

test('面板暂停继续时复用本轮前置和防重，已执行的首项不再发送',async t=>{
  const {options,actions,calls}=await fixture(t);
  const selection=plan([20,21],'daily');
  const session={},stopped=new Map();
  let pause=false;
  const first=await runDashboard(selection,{...options,session,stopped,
    shouldStop:()=>pause,onResult:()=>{pause=true;}});
  assert.deepEqual(first.rows.map(r=>r.status),['passed']);
  assert.deepEqual(actions(),[address]);
  const approvalId=randomUUID();
  const second=await runDashboard({...selection,approvalId},{...options,session,stopped,
    offset:1,shouldStop:()=>false});
  assert.deepEqual(second.rows.map(r=>r.status),['passed']);
  assert.deepEqual(actions(),[address,quote]);
  assert.equal(calls.length,6);
  const used=(id,approval)=>existsSync(join(options.dir,'production-'+identifier(id)+'-approval-'+approval+'.claim'));
  assert.ok(used(20,selection.approvalId));
  assert.ok(used(21,approvalId));
  assert.ok(!used(21,selection.approvalId));
});

test('充值前置失败的脱敏证据随顺序和暂停复用，实际请求只计一次',async t=>{
  for (const order of [[20,19,21],[19,21,20]]) {
    const {options,actions,calls}=await fixture(t,c=>c.params.type==='userAbstraction'
      ? Response.json({error:'unexpected',apiKey:'do-not-share'}):undefined);
    const selection=plan(order);
    const session={},stopped=new Map();
    let pause=false;
    const first=await runDashboard(selection,{...options,session,stopped,
      shouldStop:()=>pause,onResult:()=>{pause=true;}});
    const second=await runDashboard({...selection,approvalId:randomUUID()},{...options,session,stopped,offset:1});
    const rows=[...first.rows,...second.rows];
    const evidence=new Map([...first.evidence,...second.evidence]);
    assert.equal(calls.filter(c=>c.params.type==='userAbstraction').length,1);
    assert.equal(rows.reduce((sum,r)=>sum+r.requestCount,0),calls.length);
    for (const row of rows) {
      assert.equal(row.status,row.id===identifier(19)?'failed':'blocked');
      assert.ok(row.evidence);
      const traces=evidence.get(row.id).filter(trace=>trace.path==='/info');
      assert.equal(traces.length,1);
      assert.match(traces[0].body,/unexpected/);
      assert.doesNotMatch(JSON.stringify(traces),/do-not-share|0x[a-f0-9]{40}/i);
    }
    assert.deepEqual(actions(),[]);
  }
});

test('首项已提交后网络断开，停止本段，跨日继续不能重发或沿用过期前置',async t=>{
  const midnight=Date.parse('2026-12-14T16:00:00Z');
  t.mock.timers.enable({apis:['Date'],now:midnight-1000});
  let stop=false;
  const {options,actions}=await fixture(t,c=>{
    if (c.path===address) {
      stop=true;
      throw new TypeError('disconnected');
    }
  });
  const selection=plan([20,21]);
  const session={},stopped=new Map();
  const first=await runDashboard(selection,{...options,session,stopped,shouldStop:()=>stop});
  assert.equal(first.rows[0].orderUnknown,true);
  assert.deepEqual(actions(),[address]);
  stop=false;
  t.mock.timers.setTime(midnight+1000);
  const second=await runDashboard({...selection,approvalId:randomUUID(),confirmedDay:today()},
    {...options,session,stopped,offset:1});
  assert.equal(second.rows[0].status,'blocked');
  assert.match(second.rows[0].reason,/日期/);
  assert.deepEqual(actions(),[address]);
});

test('继续时按当前段停止信号取消已落盘尚未发送的动作',async t=>{
  const {options,actions,dir}=await fixture(t);
  const selection=plan([1,21]);
  const session={},stopped=new Map();
  let pause=false;
  await runDashboard(selection,{...options,session,stopped,shouldStop:()=>pause,onResult:()=>{pause=true;}});
  pause=false;
  const claim=join(dir,'production-API-PERPS-021-day-'+today()+'.claim');
  const resumed=await runDashboard({...selection,approvalId:randomUUID()},{...options,session,stopped,
    offset:1,shouldStop:()=>existsSync(claim)});
  assert.equal(resumed.rows[0].status,'blocked');
  assert.match(resumed.rows[0].reason,/停止/);
  assert.deepEqual(actions(),[]);
});
