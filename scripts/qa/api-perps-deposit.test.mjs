import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { createDashboardQueries } from '../../src/tests/api/dashboard-queries.mjs';
import { createReader, parseScope, runDaily } from '../../src/tests/api/daily.mjs';
import { writeReport } from '../../src/tests/api/report.mjs';
import { depositCases, scheduledChecks } from '../../src/tests/api/perps-deposit.mjs';
import { cases } from '../../src/tests/api/modules/index.mjs';
import { networks } from '../../src/tests/api/modules/wallet-networks.mjs';
import { recipientAddress } from '../../src/tests/api/modules/perps-recipient.mjs';
import { addressQuery } from '../../src/tests/api/modules/perps-address.mjs';
import { quoteQuery } from '../../src/tests/api/modules/perps-wallet-deposit.mjs';
import { bridgeReceipt, directReceipt, receiptQuery } from '../../src/tests/api/modules/perps-receipts.mjs';
import { NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';

export const displayName='Perps 充值专项的执行隔离、防重与脱敏报告';
const scope='perps-deposit';
const dailyReadIds=['market','perps'].flatMap(module=>cases.filter(c=>c.module===module).map(c=>c.id))
  .concat(scheduledChecks.map(c=>c.id));
const dailyActionIds=['API-PERPS-020','API-PERPS-021'];
const address='/wallet/v1/perp/unifold/deposit-address';
const quote='/swap/v1/perp-deposit-quote';
const status='/swap/v1/perp-deposit-order-status';
const txId=n=>'0x'+n.repeat(64);
const orders=[
  {networkId:'evm--42161',txId:txId('1'),isArbUSDCToken:true},
  {networkId:'evm--56',txId:txId('2'),isArbUSDCToken:false,orderId:'sample-order'},
];
const full={orders,requestAddress:true,quote:true,approvalId:'client-test'};
const token=network=>({networkId:network.id,contractAddress:network.usdc,decimals:6,symbol:'USDC',
  name:'USD Coin',logoURI:'',isNative:false});
const source={symbol:'USDC',name:'USD Coin',icon_url:'',is_stablecoin:true,is_newly_added:false,
  chains:['1','42161'].map(chain_id=>({chain_id,chain_type:'ethereum',chain_name:'EVM '+chain_id,icon_url:'',
    token_address:'fixture',decimals:6,minimum_deposit_amount_usd:5,estimated_processing_time:1,
    max_slippage_percent:0,estimated_price_impact_percent:0}))};
const wallet='0x'+'ef'.repeat(20);
const ok=data=>Response.json({code:0,data});
function reply({path,params}) {
  if(path==='/info') return Response.json(params.type==='userAbstraction'?'unifiedAccount':
    [{time:params.endTime,hash:txId('3'),delta:{type:'deposit',usdc:'3.25'}}]);
  if(path.endsWith('/perp-config')) return ok({referrerConfig:{configVersion:2},
    commonConfig:{unifoldDepositEnabled:true},depositTokensByNetwork:{'evm--1':[token(NETWORKS.ethereum)]}});
  if(path.endsWith('/supported-assets')) return ok([source]);
  if(path.endsWith('/activation-status')) return ok({userExists:true,activationFee:'0',isSanctioned:false,sponsored:false});
  if(path.endsWith('/deposit-executions')) return ok([]);
  if(path===address) return ok({depositWalletId:'wallet-id',sessionId:'fixture-session',
    depositAddress:wallet,sourceChainType:'ethereum',echo:params,wallets:[{chainType:'ethereum',address:wallet,isPrimary:true}]});
  if(path===quote) return ok({tx:{to:wallet,data:'0x1234',value:'0'},result:{fromAmount:'20',toAmount:'19',
    fromTokenInfo:token(NETWORKS.ethereum),toTokenInfo:{...token(NETWORKS.arbitrum),networkId:'evm--1337'},
    info:{provider:'p',providerName:'provider'}}});
  if(path===status) return ok({state:'success',txId:params.txId});
  throw Error('unexpected path');
}
async function setup(t,intercept=()=>undefined){
  const dir=await mkdtemp(join(tmpdir(),'perps-only-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  const fetchImpl=async(url,options)=>{
    const params=options.body?JSON.parse(options.body):Object.fromEntries(url.searchParams);
    const call={host:url.host,path:url.pathname,params,options};
    calls.push(call);
    return intercept(call)??reply(call);
  };
  return {dir,calls,fetchImpl,run:deposit=>runDaily(scope,{dir,environment:'production',fetchImpl,deposit})};
}
const row=(report,n)=>report.rows.find(r=>r.id==='API-PERPS-'+n);

test('the perps-deposit scope keeps its separate opt-ins for ad hoc production checks',async t=>{
  const {run,calls}=await setup(t);
  assert.equal(parseScope(['--production',scope,'--check-orders']),scope);
  assert.equal(parseScope(['--production',scope,'--deposit-quote','--approval-id=one']),scope);
  for(const args of [['--test',scope],['--production','perps','--deposit-quote'],
    ['--production',scope,'--request-address'],['--production',scope,'--approval-id=x'],
    ['--production',scope,'--deposit-quote','--approval-id=../other']]) assert.throws(()=>parseScope(args));
  for(const patch of [{quote:'true'},{approvalId:undefined},{orders:[]},{orders:[orders[0],orders[0]]},
    {orders:[{...orders[0],recipientAddress:'other'}]},{orders:[{...orders[0],networkId:'evm--56'}]}]) {
    await assert.rejects(run({...full,...patch}));
  }
  assert.equal(calls.length,0);
  const r=await run({});
  assert.equal(r.summary.skipped,5);
  assert.ok(calls.every(c=>c.options.method==='GET'||c.path==='/info'));
  assert.ok(cases.every(tc=>![address,quote,status,'/info'].includes(tc.path)));
});

test('one address handles both network combinations, receipts are separate from new quotes, and reports match actual attempts',async t=>{
  const {dir,calls,run}=await setup(t);
  const r=await run(full);
  assert.deepEqual(r.rows.map(x=>x.id),depositCases.map(c=>c.id));
  assert.deepEqual(r.summary,{passed:10,failed:0,blocked:0,skipped:1,recovered:0});
  assert.equal(calls.length,11);
  assert.ok(calls.every(c=>c.options.redirect==='error' && c.options.credentials==='omit' &&
    !/cookie|authorization/i.test(JSON.stringify(c.options.headers))));
  for(const c of calls) {
    assert.equal(c.host,c.path==='/info'?'api.hyperliquid.xyz':c.path.split('/')[1]+'.onekeycn.com');
    assert.equal(c.options.method,[address,quote,'/info'].includes(c.path)?'POST':'GET');
    if(c.path==='/info') assert.deepEqual(Object.keys(c.options.headers),['content-type']);
  }
  assert.deepEqual(calls.find(c=>c.path===address).params,addressQuery('unifiedAccount'));
  assert.deepEqual(calls.find(c=>c.path===quote).params,quoteQuery());
  assert.equal(row(r,'020').coverage.length,2);
  assert.equal(row(r,'015').reason,'Unifold 执行记录为空');
  const history=calls.filter(c=>c.path===status);
  assert.deepEqual(history.map(c=>c.params.isArbUSDCToken),['true','false']);
  assert.deepEqual(history.map(c=>c.params.txId),orders.map(x=>x.txId));
  assert.ok(history.every(c=>c.params.receivedAddress===recipientAddress));
  const opts={dir,outputDir:dir,perpsDeposit:true,since:r.startedAt};
  const report=await writeReport(opts);
  assert.deepEqual(report.missing,[]);
  const html=await readFile(report.file,'utf8');
  assert.match(html,/地址组合通过 2 \/ 2/);
  assert.match(html,/账户历史与充值明细/);
  assert.doesNotMatch(html+JSON.stringify(r),/0x[a-f0-9]{40}|sample-order|fixture-session|wallet-id/i);
  await assert.rejects(writeReport({...opts,marketPerps:true}));
  for(const patch of [{rows:r.rows.slice(1)},{requests:r.requests.slice(1)},
    {rows:r.rows.map(x=>x.id.endsWith('020')?{...x,coverage:[]}:x)}]){
    await writeFile(join(dir,'latest-production-perps-deposit.json'),JSON.stringify({...r,...patch}));
    assert.deepEqual((await writeReport(opts)).missing,['production-perps-deposit']);
  }
});

test('standalone deposit cannot request a quote or address without a validated account mode',async t=>{
  for (const response of [Response.json('other'), new Response(null,{status:503})]) {
    const {run,calls}=await setup(t,c=>c.params.type==='userAbstraction'?response:undefined);
    const result=await run(full);
    assert.notEqual(row(result,'019').status,'passed');
    for (const id of ['020','021']) assert.equal(row(result,id).status,'blocked');
    assert.ok(!calls.some(c=>[address,quote].includes(c.path)));
  }
});

test('address creation requires the live target, switch, permission and its validated catalog',async t=>{
  for(const intercept of [
    c=>c.params.type==='userAbstraction'?Response.json('other'):undefined,
    c=>c.path.endsWith('/perp-config')?ok({referrerConfig:{configVersion:1}}):undefined,
    c=>c.path.endsWith('/activation-status')?ok({userExists:true,sponsored:false,isSanctioned:true,activationFee:'0'}):undefined,
    c=>c.path.endsWith('/supported-assets')&&c.params.destinationTokenAddress===addressQuery('unifiedAccount').destinationTokenAddress?ok([]):undefined,
  ]) {
    const {run,calls}=await setup(t,intercept);
    const r=await run({...full,quote:false});
    assert.equal(row(r,'020').status,'blocked');
    assert.ok(!calls.some(c=>[address,quote].includes(c.path)));
  }
  const {run,calls}=await setup(t,c=>c.params.type==='userAbstraction'?Response.json('portfolioMargin'):undefined);
  const r=await run({...full,quote:false});
  assert.equal(row(r,'020').status,'passed');
  assert.deepEqual(calls.find(c=>c.path===address).params,addressQuery('portfolioMargin'));
});

test('transport uncertainty never resends the same approval or the same operation that day',async t=>{
  const {run,calls,dir}=await setup(t,c=>{
    if([quote,address].includes(c.path)) throw new DOMException('timeout','TimeoutError');
  });
  for(const opts of [full,full,{...full,approvalId:'another'}]){
    const r=await run(opts);
    assert.equal(row(r,'020').status,'blocked');
    assert.equal(row(r,'021').status,'blocked');
  }
  for(const p of [address,quote]) assert.equal(calls.filter(c=>c.path===p).length,1);
  assert.ok((await readdir(dir)).some(path=>path.includes('approval-client-test')));
});

test('order recheck has two GETs, no address or quote and preserves first results',async t=>{
  const {dir,run,calls}=await setup(t);
  const base=await run(full);
  const config={dir,environment:'production',deposit:{orders},fetchImpl:async (url,options)=>{
    assert.equal(options.method,'GET');
    assert.equal(url.pathname,status);
    const params=Object.fromEntries(url.searchParams);
    return params.isArbUSDCToken==='false'?ok({state:'failed',stateDetail:'Tx-State invalid orderId'}):ok({state:'success'});
  }};
  await assert.rejects(runDaily('perps-orders',{...config,deposit:full}));
  assert.throws(()=>parseScope(['--production','perps-orders','--request-address']));
  const check=await runDaily('perps-orders',config);
  assert.equal(check.sourceStartedAt,base.startedAt);
  assert.equal(check.requests.length,2);
  assert.equal(calls.length,11);
  assert.equal(row(check,'022').status,'passed');
  assert.equal(row(check,'023').status,'blocked');
  const opts={dir,outputDir:dir,since:base.startedAt,perpsDeposit:true,orderCheck:true};
  const out=await writeReport(opts);
  assert.deepEqual(out.counts,{total:11,passed:9,skipped:1,blocked:1,failed:0});
  const html=await readFile(out.file,'utf8');
  assert.match(html,/Tx-State invalid orderId/);
  assert.match(html,/首轮 · /);
  assert.ok(!html.includes(orders[1].txId));
  assert.ok(!html.includes(orders[1].orderId));
  await writeFile(join(dir,'latest-production-perps-orders.json'),JSON.stringify({...check,sourceStartedAt:'wrong'}));
  assert.deepEqual((await writeReport(opts)).missing,['production-perps-orders']);
});

const destinationHash=txId('6');
const inbound={hash:destinationHash,delta:{type:'send',token:'USDC',amount:'4.1234560',
  user:wallet,destination:recipientAddress,fee:'0'}};
const lifi={status:'DONE',substatus:'COMPLETED',fromAddress:recipientAddress,toAddress:recipientAddress,
  sending:{txHash:orders[1].txId,chainId:56},receiving:{txHash:destinationHash,chainId:1337,amount:'4123456',
    token:{address:NETWORKS.arbitrum.usdc,decimals:6,symbol:'USDC'}}};

async function actionFixture(t,intercept) {
  const {dir:root,calls,fetchImpl}=await setup(t,c=>{
    if (!c.path.endsWith('/perp-config') && !c.path.includes('/unifold/') &&
        ![quote,status,'/info'].includes(c.path)) return new Response('',{status:503});
    return intercept?.(c);
  });
  const dir=join(root,'shared/results/api/daily');
  const since=new Date().toISOString();
  const run=()=>runDaily('market-perps-daily',{dir,environment:'production',withPerpsActions:true,
    dailySince:since,fetchImpl});
  const render=extra=>writeReport({dir,outputDir:dir,since,withPerpsActions:true,dailyMarketPerps:true,...extra});
  const save=batch=>writeFile(join(dir,'latest-production-market-perps-daily.json'),JSON.stringify(batch));
  return {run,render,save,calls,since,dir,root};
}

test('日报按编号和实际操作分别统计 Perps，单独只读报告不可混入写入项',async t=>{
  const {run,render,calls,since,dir}=await actionFixture(t);
  const first=await run();
  assert.deepEqual(first.rows.map(r=>r.id),[...dailyReadIds,...dailyActionIds]);
  assert.deepEqual(first.requests.slice(-2).map(r=>[r.route,r.method]),dailyActionIds.map(id=>[id,'POST']));
  assert.equal(first.dailySince,since);
  assert.equal(first.withPerpsActions,true);
  const summary=await render({details:true});
  assert.deepEqual(summary.missing,[]);
  assert.equal(summary.counts.total,first.rows.length);
  const [html,md]=await Promise.all([summary.file,summary.detailFile].map(p=>readFile(p,'utf8')));
  for (const text of [html,md]) {
    assert.match(text,/Perps 申请地址 1 次 · 通过/);
    assert.match(text,/Perps 询价与构建 1 次 · 通过/);
    assert.doesNotMatch(text,/仅统计本轮只读请求|0x[a-f0-9]{40}|sample-order|fixture-session|wallet-id/i);
  }
  assert.match(html,/地址组合通过 2 \/ 2/);
  const old=await render({withPerpsActions:false});
  assert.deepEqual(old.missing,['production-market-perps-daily']);
  assert.notEqual(old.file,summary.file);
  await assert.rejects(render({dailyMarketPerps:false}));
  await assert.rejects(render({dailyMarketPerps:false,perpsDeposit:true}));
  const second=await run();
  const repeat=await render();
  assert.deepEqual(repeat.missing,[]);
  assert.equal(repeat.counts.total,second.rows.length);
  const repeatHtml=await readFile(repeat.file,'utf8');
  assert.match(repeatHtml,/Perps 申请地址 0 次 · 同日防重/);
  assert.match(repeatHtml,/Perps 询价与构建 0 次 · 同日防重/);
  for (const path of [address,quote]) assert.equal(calls.filter(c=>c.path===path).length,1);
  await runDaily('market-perps-daily',{dir,environment:'production',fetchImpl:async()=>new Response('',{status:403})});
  assert.deepEqual((await render()).missing,['production-market-perps-daily']);
  assert.deepEqual((await render({withPerpsActions:false})).missing,[]);
});

test('Perps 动作超时和结果未知必须在概览单列，失败响应只在本地脱敏详情出现',async t=>{
  const {run,render,calls}=await actionFixture(t,c=>{
    if (c.path===address) throw new DOMException('timeout','TimeoutError');
    if (c.path===quote) return Response.json({code:1,orderId:'sample-order',message:'fixture-problem',
      tx:{to:wallet,data:'private-value'},sessionId:'fixture-session'});
  });
  const first=await run();
  assert.ok(first.rows.slice(-2).every(r=>r.sent && r.orderUnknown));
  const {file,detailFile,missing}=await render({details:true});
  assert.deepEqual(missing,[]);
  const [html,md]=await Promise.all([file,detailFile].map(p=>readFile(p,'utf8')));
  const overview=html.split('</article>')[0];
  for (const text of [overview,md]) {
    assert.match(text,/Perps.*结果未知.*禁止补发/);
    assert.match(text,/未重试/);
  }
  assert.match(html,/POST \/swap\/v1\/perp-deposit-quote/);
  assert.match(html,/fixture-problem/);
  assert.doesNotMatch(overview,/fixture-problem/);
  assert.doesNotMatch(html+md,/0x[a-f0-9]{40}|sample-order|private-value|fixture-session|wallet-id|构建请求已发出。按失败用例/i);
  await run();
  const second=await render();
  const held=await readFile(second.file,'utf8');
  assert.match(held,/Perps 询价与构建 0 次 · 前次结果待核实/);
  assert.match(held,/结果未知.*未重试.*禁止补发/);
  for (const path of [address,quote]) assert.equal(calls.filter(c=>c.path===path).length,1);
});

test('动作日报校验本轮配置和唯一请求，拒绝错批、漏项、变序、冒充已发或已通过',async t=>{
  const {run,render,save}=await actionFixture(t);
  const base=await run();
  for (const change of [
    b=>{delete b.withPerpsActions;},
    b=>{b.environment='test';},
    b=>{b.dailySince='2020-01-01T00:00:00.000Z';},
    b=>{b.rows.pop();b.summary.passed--;b.requests.pop();},
    b=>{b.rows.splice(-2,2,...b.rows.slice(-2).reverse());},
    b=>{b.requests.splice(-2,2,...b.requests.slice(-2).reverse());},
    b=>{b.requests.push(b.requests.at(-1));},
    b=>{b.requests.at(-1).method='GET';},
    b=>{b.requests.at(-1).status='TIMEOUT';},
    b=>{b.requests.at(-1).id='API-PERPS-020';},
    b=>{b.rows.at(-1).attempts=2;},
    b=>{b.rows.at(-1).sent=false;},
    b=>{b.rows.at(-1).orderUnknown=true;},
    b=>{b.rows.at(-2).coverage=[];},
    b=>{b.rows.at(-2).coverage[0].status='failed';},
    b=>{row(b,'014').status='failed';b.summary.failed++;b.summary.passed--;},
  ]) {
    const batch=structuredClone(base);
    change(batch);
    await save(batch);
    const invalid=await render();
    assert.deepEqual(invalid.missing,['production-market-perps-daily'],change.toString());
    assert.equal(invalid.counts.total,0);
  }
});

test('完整五组 CLI 只合并标记匹配的充值行动，Swap 与 Perps 分开计数且不重复发送',async t=>{
  const {root,dir,since,run,calls,save}=await actionFixture(t);
  const third=await run();
  for (const [scope,module] of [['borrow','borrow'],['swap-panel','swap']]) {
    const id=module+'-sample';
    await writeFile(join(dir,'latest-production-'+scope+'.json'),JSON.stringify({
      scope,project:'3790406',environment:'production',startedAt:since,finishedAt:since,
      summary:{passed:1,failed:0,skipped:0,blocked:0},exitCode:0,stages:{buildsSent:0},
      rows:[{id,scope:module,status:'passed',attempts:1,reason:'ok',build:'not-applicable'}],
      requests:[{id,route:module==='swap'?'quote':'markets',status:200,ms:1}],
    }));
  }
  const config={dir,environment:'production',dailySince:since,pauseWallet:true,fetchImpl:async()=>assert.fail()};
  const wallet=await runDaily('wallet',config);
  const defi=await runDaily('defi',{...config,pauseEarn:true});
  const api=join(await realpath(root),'src/tests/api');
  await cp(new URL('../../src/tests/api/',import.meta.url),api,{recursive:true});
  const invoke=(...extra)=>spawnSync(process.execPath,[join(api,'report.mjs'),'--since',since,
    '--with-market-perps','--with-wallet','--with-defi','--with-perps-actions',...extra],{cwd:root,encoding:'utf8'});
  const result=invoke();
  assert.equal(result.status,0,result.stderr);
  const full=JSON.parse(result.stdout);
  const others=2+wallet.rows.length+defi.rows.length;
  assert.deepEqual(full.missing,[]);
  assert.equal(full.counts.total,others+third.rows.length);
  const html=await readFile(full.file,'utf8');
  assert.match(html,/6 个模块/);
  assert.match(html,/Swap 未发出构建/);
  assert.match(html,/Perps 询价与构建 1 次 · 通过/);
  assert.doesNotMatch(html,/仅统计本轮只读请求|fixture-session|wallet-id|0x[a-f0-9]{40}/i);
  assert.equal(invoke('--with-perps-actions').stdout,'');
  await save({...third,dailySince:undefined});
  const partial=JSON.parse(invoke().stdout);
  assert.deepEqual(partial.missing,['production-market-perps-daily']);
  assert.equal(partial.counts.total,others);
  assert.match(await readFile(partial.file,'utf8'),/报告不完整.*含充值操作，禁止补发/);
  for (const path of [address,quote]) assert.equal(calls.filter(c=>c.path===path).length,1);
});

test('第三组 CLI 将 Wallet 服务暂停标志同时写入摘要和本轮文件',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'daily-wallet-signal-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const api=join(root,'src/tests/api');
  await cp(new URL('../../src/tests/api/',import.meta.url),api,{recursive:true});
  for (const [status,expected] of [[403,true],[503,false]]) {
    const stub=`globalThis.fetch=async url=>Response.json({},{
      status:new URL(url).hostname==='wallet.onekeycn.com'?${status}:403})`;
    const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),
      join(api,'daily.mjs'),'--production','market-perps-daily'],{cwd:root,encoding:'utf8'});
    const cli=JSON.parse(result.stdout);
    const saved=JSON.parse(await readFile(join(root,'shared/results/api/daily/latest-production-market-perps-daily.json'),'utf8'));
    assert.equal(cli.walletPaused,expected);
    assert.equal(saved.walletPaused,expected);
    assert.equal(cli.startedAt,saved.startedAt);
    assert.equal(cli.exitCode,result.status);
    assert.ok(!('rows' in cli) && !('requests' in cli));
    if (expected) {
      const walletRun=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),
        join(api,'daily.mjs'),'--production','wallet','--daily-since='+cli.startedAt,'--pause-wallet'],
        {cwd:root,encoding:'utf8'});
      const fourth=JSON.parse(walletRun.stdout);
      assert.equal(fourth.dailySince,cli.startedAt);
      assert.equal(fourth.summary.skipped,10);
      assert.equal(fourth.summary.blocked,cases.filter(c=>c.module==='wallet').length-10);
      assert.equal(walletRun.status,2);
      assert.ok(!('rows' in fourth) && !('requests' in fourth));
      const batch=JSON.parse(await readFile(join(root,'shared/results/api/daily/latest-production-wallet.json'),'utf8'));
      assert.equal(batch.dailySince,fourth.dailySince);
      assert.deepEqual(batch.requests,[]);
      assert.equal(fourth.walletPaused,true);
      const invoke=(...args)=>spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),
        join(api,'daily.mjs'),'--production',...args],{cwd:root,encoding:'utf8'});
      const borrow=JSON.parse(invoke('borrow').stdout);
      assert.equal(borrow.earnPaused,true);
      const fifth=invoke('defi','--daily-since='+cli.startedAt,'--pause-wallet','--pause-earn');
      const summary=JSON.parse(fifth.stdout);
      const defi=JSON.parse(await readFile(join(root,'shared/results/api/daily/latest-production-defi.json'),'utf8'));
      assert.equal(fifth.status,2);
      assert.equal(summary.dailySince,fourth.dailySince);
      assert.equal(defi.dailySince,summary.dailySince);
      assert.equal(summary.summary.blocked,cases.filter(c=>c.module==='defi').length);
      assert.deepEqual(defi.requests,[]);
      assert.ok(!('rows' in summary) && !('requests' in summary));
    }
  }
});

test('daily report isolates the four-module baseline and the production Wallet extension',async t=>{
  const root=await mkdtemp(join(tmpdir(),'scheduled-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'daily'), scope='market-perps-daily', calls=[];
  assert.equal(parseScope(['--production',scope]),scope);
  assert.equal(parseScope(['--production',scope,'--pause-swap']),scope);
  for (const args of [['--test',scope],['--production',scope,'--deposit-quote'],['--production',scope,'--request-address']]) {
    assert.throws(()=>parseScope(args));
  }
  const save=(name,value)=>writeFile(join(root,'perps-deposit-'+name+'.local.json'),JSON.stringify(value));
  await Promise.all([save('orders',[orders[0],{...orders[1],orderId:undefined}]),save('target',{destinationHash})]);
  const options={dir,environment:'production',get:async()=>({status:403}),fetchImpl:async(url,opts)=>{
    calls.push([url.hostname,opts.method,url.pathname]);
    if (url.pathname===status) return ok({state:'success'});
    if (url.pathname==='/v1/status') return Response.json(lifi);
    const {endTime,type}=JSON.parse(opts.body);
    return Response.json(type==='userAbstraction'?'unifiedAccount':[
      {time:endTime-10,delta:{type:'deposit',usdc:'1'},hash:orders[0].txId},{...inbound,time:endTime}]);
  }};
  await assert.rejects(runDaily(scope,{...options,deposit:full}));
  const first=await runDaily(scope,options);
  assert.equal(first.walletPaused,true);
  const dailyFile=join(dir,'latest-production-'+scope+'.json');
  assert.equal(JSON.parse(await readFile(dailyFile,'utf8')).walletPaused,true);
  assert.deepEqual(calls,[['api.hyperliquid.xyz','POST','/info'],['api.hyperliquid.xyz','POST','/info'],
    ['swap.onekeycn.com','GET',status],['li.quest','GET','/v1/status']]);
  assert.deepEqual(first.rows.map(r=>r.id),dailyReadIds);
  assert.deepEqual(dailyReadIds.filter(id=>['018','019','022','023','024','025'].includes(id.slice(-3)) &&
    id.startsWith('API-PERPS-')),['018','019','022','023','024','025'].map(n=>'API-PERPS-'+n));
  assert.ok(dailyActionIds.every(id=>!dailyReadIds.includes(id)));
  assert.equal(row(first,'023').status,'skipped');
  assert.equal(first.summary.passed,5);
  assert.equal(row(first,'024').sourceId,'API-PERPS-018');
  assert.equal(row(first,'024').attempts,0);
  const report={dir,outputDir:dir,since:first.startedAt,withMarketPerps:true};
  const out=await writeReport(report);
  assert.deepEqual(out.missing,['production-borrow','production-swap-panel']);
  assert.equal(out.counts.total,dailyReadIds.length);
  const html=await readFile(out.file,'utf8');
  assert.ok(html.includes('Perps 通过 5 / '+first.rows.filter(r=>r.scope==='perps').length));
  assert.doesNotMatch(html,/0x[a-f0-9]{40}|仅统计本轮只读请求/i);
  for(const k of ['marketPerps','dailyMarketPerps','productionModules','includeModules','perpsDeposit']) {
    await assert.rejects(writeReport({...report,[k]:true}));
  }
  const altered=[...first.requests,{route:'API-PERPS-020',method:'POST',status:200}];
  await writeFile(join(dir,'latest-production-'+scope+'.json'),JSON.stringify({...first,requests:altered}));
  assert.equal((await writeReport(report)).counts.total,0);
  await save('orders',orders);
  calls.length=0;
  const paused=await runDaily(scope,{...options,pauseSwap:true});
  assert.ok(!calls.some(c=>c[2]===status));
  assert.equal(row(paused,'023').status,'blocked');
  assert.equal(row(paused,'025').status,'passed');
  // A denial by Utility alone must not pause the independent Wallet service.
  const complete=await runDaily(scope,{...options,get:async id=>({
    status:cases.find(tc=>tc.id===id)?.path.startsWith('/wallet/') ? 503 : 403,
  })});
  assert.equal(complete.walletPaused,false);
  assert.equal(complete.summary.passed,6);
  assert.equal(calls.filter(c=>c[2]===status).length,2);
  const alone=await writeReport({...report,withMarketPerps:false,dailyMarketPerps:true});
  assert.deepEqual(alone.missing,[]);
  assert.equal(alone.counts.total,dailyReadIds.length);
  const saveGroup=(name,scope)=>writeFile(join(dir,'latest-production-'+name+'.json'),JSON.stringify({
    ...complete,scope:name,startedAt:first.startedAt,finishedAt:first.finishedAt,
    summary:{passed:1,skipped:0,failed:0,blocked:0},exitCode:0,stages:{buildsSent:0},
    rows:[{scope,id:scope+'-ok',status:'passed',reason:'ok',attempts:1,build:'not-applicable'}],
    requests:[{id:scope+'-ok',route:scope==='swap'?'quote':'markets',ms:1,status:200}]}));
  await Promise.all([saveGroup('borrow','borrow'),saveGroup('swap-panel','swap')]);
  const combined=await writeReport(report);
  assert.deepEqual(combined.missing,[]);
  assert.equal(combined.counts.total,dailyReadIds.length+2);
  const dashboard=await readFile(combined.file,'utf8');
  assert.match(dashboard,/4 个模块/);
  assert.match(dashboard,/Swap 询价 1 条/);
  assert.doesNotMatch(dashboard,/仅统计本轮只读请求/);
  const fullDaily={...report,withWallet:true,details:true};
  const before=await writeReport(fullDaily);
  assert.deepEqual(before.missing,['production-wallet']);
  assert.notEqual(before.file,combined.file);
  assert.equal(before.counts.total,combined.counts.total);
  const sent=[];
  const wallet=await runDaily('wallet',{dir,environment:'production',dailySince:fullDaily.since,pauseWallet:complete.walletPaused,fetchImpl:async(url,init)=>{
    assert.equal(url.hostname,'wallet.onekeycn.com');
    const params=init.body?JSON.parse(init.body):Object.fromEntries(url.searchParams);
    sent.push(params);
    if(url.pathname.endsWith('/health')) return Response.json({code:0,message:'ok',data:'ok'});
    if(url.pathname.endsWith('/network/list/all')) {
      return ok(networks.map(({networkId:id,name})=>({id,name,isTestnet:false,status:'LISTED'})));
    }
    if(url.pathname.endsWith('/get-account') && params.networkId==='evm--61') {
      throw new DOMException('timeout','TimeoutError');
    }
    return ok({balance:'0'});
  }});
  const walletSize=cases.filter(c=>c.module==='wallet').length;
  assert.equal(wallet.rows.length,walletSize);
  assert.deepEqual(wallet.rows.filter(r=>r.attempts===0).map(r=>r.id).sort(),
    [210,218,360,368,510,518,660,668,810,818].map(n=>'API-WALLET-'+n));
  assert.ok(wallet.rows.filter(r=>!r.attempts).every(r=>r.status==='skipped' && /Monero|Nostr/.test(r.reason)));
  assert.ok(sent.every(q=>!['xmr--0','nostr--0'].includes(q.networkId)));
  assert.ok(sent.find(q=>q.allNetworkAccounts).allNetworkAccounts.every(a=>!['xmr--0','nostr--0'].includes(a.networkId)));
  assert.equal(sent.length,walletSize-10+1);
  const combinedWallet=await writeReport(fullDaily);
  assert.deepEqual(combinedWallet.missing,[]);
  assert.equal(combinedWallet.counts.total,combined.counts.total+walletSize);
  const overview=await readFile(combinedWallet.file,'utf8');
  assert.match(overview,/5 个模块/);
  assert.match(overview,/生产 · Wallet/);
  assert.match(overview,/额外健康检查 1 次.*通过 1 次/);
  assert.match(overview,/API-WALLET-306/);
  assert.doesNotMatch(overview,/Wallet 多网络接口报告|0x[a-f0-9]{40}/i);
  // A recovered Wallet timeout should not suppress the subsequent portfolio checks.
  assert.equal(wallet.walletPaused,false);
  const defi=await runDaily('defi',{dir,environment:'production',dailySince:fullDaily.since,
    pauseWallet:wallet.walletPaused,fetchImpl:async()=>Response.json({code:20344})});
  assert.deepEqual(defi.requests.map(r=>r.route),['API-DEFI-001','API-DEFI-005']);
  const dailyDefi=await writeReport({...fullDaily,withDefi:true});
  assert.deepEqual(dailyDefi.missing,[]);
  assert.equal(dailyDefi.counts.total,combinedWallet.counts.total+defi.rows.length);
  assert.equal(dailyDefi.counts.blocked,combinedWallet.counts.blocked+defi.rows.length);
  const overviewWithDefi=await readFile(dailyDefi.file,'utf8');
  assert.match(overviewWithDefi,/6 个模块/);
  assert.ok(overviewWithDefi.includes('DeFi 通过 0 / '+defi.rows.length));
  assert.match(overviewWithDefi,/生产 · DeFi/);
  assert.match(overviewWithDefi,/Swap 询价 1 条/);
  assert.doesNotMatch(overviewWithDefi,/报告不完整|0x[a-f0-9]{40}/i);
  assert.equal((await writeReport(report)).counts.total,combined.counts.total);
  await assert.rejects(writeReport({...fullDaily,withMarketPerps:false}));
  for(const k of ['wallet','productionWallet','productionModules','includeModules','perpsDeposit']) {
    await assert.rejects(writeReport({...fullDaily,[k]:true}));
  }
  const wfile=join(dir,'latest-production-wallet.json');
  // Older third-group files did not contain the explicit pause flag.
  await writeFile(dailyFile,JSON.stringify({...complete,walletPaused:undefined}));
  assert.deepEqual((await writeReport(fullDaily)).missing,[]);
  for (const invalid of [{dailySince:undefined},{dailySince:'2020-01-01T00:00:00.000Z'},
    {environment:'test'},{startedAt:'2020-01-01T00:00:00Z'},{rows:wallet.rows.slice(1)},
    {startedAt:first.finishedAt,finishedAt:complete.startedAt}]) {
    await writeFile(wfile,JSON.stringify({...wallet,...invalid}));
    assert.deepEqual((await writeReport(fullDaily)).missing,['production-wallet']);
  }
  assert.equal(parseScope(['--production','wallet','--pause-wallet']),'wallet');
  const tag='--daily-since='+fullDaily.since;
  assert.equal(parseScope(['--production','wallet',tag,'--pause-wallet']),'wallet');
  for (const flags of [[tag,tag],[tag,'--deposit-quote'],['--daily-since='],['--daily-since=invalid']]) {
    assert.throws(()=>parseScope(['--production','wallet',...flags]));
  }
  for(const args of [['--test','wallet'],['--production','market'],['--production','swap-panel']]) {
    assert.throws(()=>parseScope([...args,'--pause-wallet']));
  }
  const denied=await runDaily(scope,options);
  assert.equal(denied.walletPaused,true);
  const held=await runDaily('wallet',{dir,environment:'production',dailySince:fullDaily.since,pauseWallet:denied.walletPaused,fetchImpl:async()=>assert.fail()});
  assert.equal(held.requests.length,0);
  assert.equal(held.summary.blocked,walletSize-10);
  assert.equal(held.summary.skipped,10);
  assert.deepEqual((await writeReport(fullDaily)).missing,[]);
  await save('orders',[{...orders[0],txId:txId('7')},orders[1]]);
  assert.equal(row(await runDaily(scope,options),'024').status,'skipped');
  assert.deepEqual((await writeReport(report)).missing,[]);
  await save('orders',orders);
  const emptyLedger = {...options,fetchImpl:async(url,opts)=>url.pathname==='/info' &&
    JSON.parse(opts.body).type==='userNonFundingLedgerUpdates'?Response.json([]):options.fetchImpl(url,opts)};
  const empty=await runDaily(scope,emptyLedger);
  assert.equal(row(empty,'024').status,'skipped');
  assert.equal(row(empty,'025').status,'skipped');
  assert.equal(row(empty,'025').attempts,1);
  assert.deepEqual((await writeReport(report)).missing,[]);
  const wrongDirection={...emptyLedger,fetchImpl:async(url,opts)=>{
    if (url.pathname!=='/info' || JSON.parse(opts.body).type==='userAbstraction') return options.fetchImpl(url,opts);
    return Response.json([{time:JSON.parse(opts.body).endTime,delta:{type:'withdraw',usdc:'1',fee:'0'},hash:orders[0].txId}]);
  }};
  assert.equal(row(await runDaily(scope,wrongDirection),'024').status,'failed');
  const failHtml=await readFile((await writeReport(report)).file,'utf8');
  assert.match(failHtml,/复用本轮账本/);
  assert.match(failHtml,/POST \/info/);
  assert.doesNotMatch(failHtml,/0x[a-f0-9]{40}/i);
  const hidden=await runDaily(scope,{...options,fetchImpl:async(url,opts)=>{
    if (url.pathname!=='/info' || JSON.parse(opts.body).type==='userAbstraction') return options.fetchImpl(url,opts);
    return Response.json([{time:JSON.parse(opts.body).endTime,delta:{type:'spotTransfer'},hash:orders[0].txId}]);
  }});
  assert.equal(row(hidden,'018').status,'skipped');
  assert.equal(row(hidden,'024').status,'failed');
  const preserved=await writeReport({...report,withMarketPerps:false,dailyMarketPerps:true});
  assert.equal(preserved.counts.total,dailyReadIds.length);
  assert.equal(preserved.counts.failed,1);
  assert.ok((await readFile(preserved.file,'utf8')).includes(row(hidden,'024').reason));
  await save('orders',[]);
  const missing=await runDaily(scope,options);
  assert.deepEqual(missing.rows.map(r=>r.id),dailyReadIds);
  assert.equal(row(missing,'022').status,'blocked');
  assert.equal(row(missing,'025').status,'blocked');
});

test('independent receipt matching checks both ends, the direction and all fractional digits',()=>{
  const map=new Map(orders.map(o=>[o.isArbUSDCToken,o]));
  const q=receiptQuery(map,destinationHash);
  for(const target of ['',orders[0].txId,orders[1].txId,'invalid'])assert.throws(()=>receiptQuery(map,target));
  const check=(b,entries)=>bridgeReceipt(b,q,destinationHash,entries).status;
  assert.equal(check(lifi,[inbound]),'passed');
  assert.equal(check(lifi,undefined),'blocked');
  for (const patch of [{destination:wallet},{user:recipientAddress},{type:'deposit'},{token:'USDT'},
    {amount:'4.1234561'},{amount:'4.123455'},{amount:'4.123456000000000001'}]) {
    assert.equal(check(lifi,[{...inbound,delta:{...inbound.delta,...patch}}]),'failed');
  }
  for (const patch of [{status:'PENDING'},{toAddress:wallet},{fromAddress:wallet},{sending:{chainId:56,txHash:txId('5')}},
    {receiving:{...lifi.receiving,txHash:orders[0].txId}},{receiving:{...lifi.receiving,chainId:42161}}]) {
    assert.equal(check({...lifi,...patch},[inbound]),'failed');
  }
  assert.equal(directReceipt([inbound],destinationHash).status,'failed');
  assert.equal(check(lifi,[inbound,inbound]),'failed');
});

test('opt-in receipt reconciliation never forwards OneKey headers or sends write operations',async t=>{
  const {dir,run}=await setup(t);
  const base=await run(full);
  const methods=[];
  const fetchImpl=async(url,options)=>{
    const path=url.pathname;
    methods.push([options.method,path]);
    if (path===status) return ok({state:'success'});
    assert.ok(!JSON.stringify(options.headers).includes('onekey'));
    if(path==='/info'){
      const {endTime,type}=JSON.parse(options.body);
      assert.equal(type,'userNonFundingLedgerUpdates');
      return Response.json([{time:endTime-5,hash:orders[0].txId,delta:{type:'deposit',usdc:'6'}},{...inbound,time:endTime}]);
    }
    assert.equal(url.hostname,'li.quest');
    assert.equal(url.searchParams.get('txHash'),orders[1].txId);
    assert.ok(!url.href.includes(recipientAddress) && !url.href.includes(destinationHash));
    return Response.json(lifi);
  };
  const check=await runDaily('perps-orders',{dir,environment:'production',deposit:{orders,destinationHash},fetchImpl});
  assert.equal(check.summary.passed,4);
  assert.deepEqual(methods,[['GET',status],['GET',status],['POST','/info'],['GET','/v1/status']]);
  const report=await writeReport({dir,outputDir:dir,perpsDeposit:true,orderCheck:true,since:base.startedAt});
  assert.equal(report.counts.total,13);
  assert.doesNotMatch((await readFile(report.file,'utf8'))+JSON.stringify(check),/0x[a-f0-9]{40}/i);
});

test('rate limits halt the matching service, independently supplied direct receipts may also appear in the ledger',async t=>{
  for(const code of [20344,403,429]){
    const {run,calls}=await setup(t,c=>c.path===status?
      (code===20344?Response.json({code}):new Response('',{status:code})):undefined);
    const r=await run({orders});
    assert.equal(calls.filter(c=>c.path===status).length,1);
    assert.equal(row(r,'022').status,'blocked');
    assert.equal(row(r,'023').attempts,0);
  }
  const {run,calls}=await setup(t);
  const r=await run({orders:[{...orders[0],txId:txId('3')}]});
  assert.equal(row(r,'022').status,'passed');
  assert.equal(calls.filter(c=>c.path===status).length,1);
  assert.equal(row(r,'023').status,'skipped');
});

async function manualFixture(t,intercept) {
  const {dir,calls,fetchImpl}=await setup(t,intercept);
  const create=(manualId,approvalId,options={})=>createDashboardQueries({
    dir,environment:'production',startedAt:new Date().toISOString(),approvalId,manualId,fetchImpl,
    requests:[],snapshots:new Map(),readBody:r=>r.json(),read:createReader(fetchImpl,'production'),
    stopped:new Map(),shouldStop:()=>false,...options,
  });
  return {dir,calls,create,fetchImpl};
}

test('dashboard manual writes are isolated, single-use, and share daily duplicate protection',async t=>{
  const {create,calls}=await manualFixture(t);
  const addr='API-PERPS-020', build='API-PERPS-021';
  const execute=create(addr,'once');
  const [first,duplicate]=await Promise.all([execute(addr),execute(addr)]);
  assert.equal(first.status,'passed');
  assert.equal(first.sent,true);
  assert.equal(duplicate.status,'blocked');
  assert.equal((await execute(build)).status,'blocked');
  assert.equal((await create(addr,'other')(addr)).status,'blocked');
  assert.equal(calls.filter(c=>c.path===address).length,1);
  assert.ok(!calls.some(c=>c.path===quote || c.path===status || c.params.type==='userNonFundingLedgerUpdates'));
  assert.equal((await create(build,'once')(build)).status,'blocked');
  assert.equal((await create(build,'different')(build)).status,'passed');
  assert.equal(calls.filter(c=>c.path===quote).length,1);
  assert.equal(calls.filter(c=>c.path===address).length,1);
  assert.doesNotMatch(JSON.stringify(first),/0x[a-f0-9]{40}|wallet-id|fixture-session/i);
});

test('两个独立执行器同时使用同一授权时只有一项能发送',async t=>{
  const id='API-PERPS-021';
  const {create,calls}=await manualFixture(t);
  const rows=await Promise.all([create(id,'parallel')(id),create(id,'parallel')(id)]);
  assert.deepEqual(rows.map(row=>row.status).sort(),['blocked','passed']);
  assert.match(rows.find(row=>row.status==='blocked').reason,/授权已使用/);
  assert.equal(calls.filter(c=>c.path===quote).length,1);
});

test('failed prerequisites consume the dashboard approval, even if the same request is restarted', async t=>{
  const id='API-PERPS-021';
  const {create,calls}=await manualFixture(t,c=>c.params.type==='userAbstraction'?Response.json('bad-mode'):undefined);
  const row=await create(id,'reserved')(id);
  assert.equal(row.status,'blocked');
  assert.ok(row.steps.some(s=>s.status==='failed'));
  const before=calls.length;
  assert.equal((await create(id,'reserved')(id)).status,'blocked');
  assert.equal(calls.length,before);
  assert.ok(!calls.some(c=>c.path===address || c.path===quote));
});

test('stop and Shanghai midnight during prerequisites suppress both dashboard writes', async t=>{
  const now=Date.parse('2026-12-14T15:59:58Z');
  t.mock.timers.enable({apis:['Date'],now});
  for (const id of ['API-PERPS-020','API-PERPS-021']) {
    for (const reason of ['stopped','midnight']) {
      let stopped=false;
      t.mock.timers.setTime(now);
      const {create,calls}=await manualFixture(t,call=>{
        if(call.path.endsWith('/activation-status')) {
          if(reason==='stopped') stopped=true;
          else t.mock.timers.setTime(now+3000);
        }
      });
      const row=await create(id,'once',{shouldStop:()=>stopped})(id);
      assert.equal(row.status,'blocked');
      assert.match(row.reason,reason==='midnight'?/跨日|换日|日期/:/停止/);
      assert.ok(!calls.some(c=>c.path===address || c.path===quote));
    }
  }
});

test('a confirmed outcome permits a new day, while timeouts, invalid responses or broken claims survive rollover',async t=>{
  const now=Date.parse('2026-12-14T15:59:58Z');
  t.mock.timers.enable({apis:['Date'],now});
  for (const kind of ['success','timeout','malformed','damaged','incomplete']) {
    t.mock.timers.setTime(now);
    const id='API-PERPS-021';
    const {create,calls,dir}=await manualFixture(t,c=>{
      if(c.path===quote && kind==='timeout') throw new DOMException('timeout','TimeoutError');
      if(c.path===quote && kind==='malformed') return ok({});
    });
    const first=await create(id,'first')(id);
    if(kind==='timeout' || kind==='malformed') {
      assert.equal(first.orderUnknown,true);
      assert.match(first.reason,/未知/);
    }
    if(kind==='damaged') await writeFile(join(dir,'production-'+id+'-day-2026-12-14.claim'),'{');
    if(kind==='incomplete') {
      const file=join(dir,'production-'+id+'-day-2026-12-14.claim');
      const [claim,record]=(await readFile(file,'utf8')).trim().split('\n');
      await writeFile(file,claim+'\n'+JSON.stringify({...JSON.parse(record),status:undefined}));
    }
    t.mock.timers.setTime(now+3000);
    const second=await create(id,'second')(id);
    assert.equal(second.status,kind==='success'?'passed':'blocked');
    assert.equal(calls.filter(c=>c.path===quote).length,kind==='success'?2:1);
    if(kind!=='success') assert.match(second.reason,/未知|防重记录/);
  }
});

test('dashboard rejects an unresolved CLI claim after a process restart or a different date',async t=>{
  const id='API-PERPS-020';
  const {create,calls,dir}=await manualFixture(t);
  const prior={id,startedAt:'2024-01-01T12:00:00.000Z'};
  await writeFile(join(dir,'production-'+id+'-day-2024-01-01.claim'),JSON.stringify(prior));
  const result=await create(id,'new')(id);
  assert.equal(result.status,'blocked');
  assert.match(result.reason,/未知/);
  assert.ok(!calls.some(c=>c.path===address));
});

test('a stop after persisting a claim prevents sending and requires a new confirmation',async t=>{
  const id='API-PERPS-021';
  const {dir,calls,create}=await manualFixture(t);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format();
  const path=join(dir,'production-'+id+'-day-'+today+'.claim');
  const first=await create(id,'stop',{shouldStop:()=>existsSync(path)})(id);
  assert.equal(first.status,'blocked');
  assert.match(first.reason,/停止/);
  assert.ok(!calls.some(c=>c.path===quote));
  assert.equal((await create(id,'stop')(id)).status,'blocked');
  assert.equal((await create(id,'fresh')(id)).status,'passed');
  assert.equal(calls.filter(c=>c.path===quote).length,1);
});

test('real dashboard runner reuses CLI protection and never exposes manual replies',async t=>{
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const {dir,calls,fetchImpl}=await manualFixture(t);
  const id='API-PERPS-020';
  const plan={runId:'11111111-2222-4333-8444-555555555555',environment:'production',mode:'manual',
    confirmedDay:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(Date.now()),
    approvalId:'manual-round',items:[{id,apiModule:'perps'}]};
  const output=await runDashboard(plan,{dir,fetchImpl});
  assert.equal(output.rows[0].status,'passed');
  assert.equal(output.rows[0].sent,true);
  assert.equal(output.rows[0].requestCount,5);
  assert.doesNotMatch(await readFile(join(dir,'dashboard',plan.runId+'.json'),'utf8'),/0x[a-f0-9]{40}|fixture-session|wallet-id/i);
  const cli=await runDaily(scope,{dir,environment:'production',fetchImpl,
    deposit:{approvalId:'cli-round',requestAddress:true}});
  assert.equal(row(cli,'020').status,'blocked');
  assert.match(row(cli,'020').reason,/当日/);
  assert.equal(calls.filter(c=>c.path===address).length,1);
  assert.equal(calls.filter(c=>c.path===quote).length,0);
});
