import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { tsImport } from 'tsx/esm/api';
import { buildCatalog } from '../../src/tests/api/catalog.mjs';
import { requestFor } from '../../src/tests/api/modules/index.mjs';
import { networks } from '../../src/tests/api/modules/wallet-networks.mjs';

export const displayName = '接口面板登记、确认与运行隔离';
const {getTestRegistry} = await tsImport('../../src/dashboard/test-registry.ts',import.meta.url);
const {createApiPlanner} = await tsImport('../../src/dashboard/api-plan.ts',import.meta.url);
const [groups,catalog] = await Promise.all([getTestRegistry('api'),buildCatalog()]);
const planner = await createApiPlanner(groups);
const walletIds=catalog.localCases.filter(tc=>tc.module==='wallet').map(tc=>tc.id);
const defiIds=catalog.localCases.filter(tc=>tc.module==='defi').map(tc=>tc.id);
const defiNetworks=defiIds.map(id=>requestFor(id)).filter(r=>r.path.endsWith('/portfolio/positions') &&
  !r.query.isForceRefresh && typeof r.query.networkId==='string').map(r=>r.query.networkId);
const defiDirectory='API-DEFI-005', aurora='API-DEFI-020';
const withoutAurora=defiNetworks.filter(id=>id!==requestFor(aurora).query.networkId);
const portfolioChains=networkIds=>Response.json({code:0,data:{success:true,networkIds}});
const idle = {queue:[],currentIndex:0,running:false};
const standard = {action:'run',environment:'test',mode:'standard',cases:['API-MARKET-013']};
const prod = {...standard,environment:'production'};

test('every unique registered API is executable with matching module and environment',()=>{
  const cases=groups.flatMap(g=>g.cases);
  const id=c=>c.id;
  assert.equal(cases.length,new Set(cases.map(id)).size);
  assert.ok(cases.every(tc=>tc.executable));
  assert.deepEqual(new Set(cases.filter(c=>c.productionOnly).map(id)),
    new Set([18,19,20,21,22,23,24,25].map(n=>'API-PERPS-0'+n)));
  assert.deepEqual(new Set(cases.filter(c=>!c.readOnly).map(id)),
    new Set([...catalog.swapPanel.map(id),'API-PERPS-020','API-PERPS-021']));
  assert.deepEqual(cases.filter(c=>c.skipBuild).map(id),catalog.swapPanel.filter(c=>c.skipBuild).map(id));
  assert.deepEqual(new Set(cases.map(c=>c.id)),new Set([
    ...catalog.localCases,...catalog.dailyMarketPerps,...catalog.swapPanel
  ].map(c=>c.id).concat('BORROW-01','BORROW-03')));
  assert.deepEqual(planner.options.dailyIds,['BORROW-01','BORROW-03',
    ...catalog.localCases.filter(tc=>tc.module==='borrow').map(id),
    ...catalog.swapPanel.map(c=>c.id),...catalog.dailyMarketPerps.map(c=>c.id),...walletIds,...defiIds]);
  assert.deepEqual(cases.filter(tc=>tc.apiModule==='defi' && tc.readOnly).map(tc=>tc.id),defiIds);
  assert.deepEqual(planner.options.manual.map(c=>c.id),['API-PERPS-020','API-PERPS-021']);
  assert.equal(planner.options.quoteIds.length,3);
  const daily=planner.preview({...prod,mode:'daily',cases:[]},idle);
  const authorized=['borrow','swap','market','perps','wallet','defi'];
  assert.deepEqual(daily.modules,Object.fromEntries(authorized.map(module=>
    [module,cases.filter(tc=>tc.apiModule===module).length])));
  assert.equal(daily.builds,catalog.summary.conditionalBuilds+1);
  assert.match(daily.description,/充值地址.*20 USDC.*禁止重试/);
  assert.deepEqual(cases.filter(tc=>tc.perpsAction).map(id),['API-PERPS-020','API-PERPS-021']);
  const operations={...prod,cases:catalog.dashboard.perpsActions};
  assert.throws(()=>planner.preview({...operations,mode:'readonly'},idle));
  const selected=planner.preview(operations,idle);
  assert.equal(selected.builds,1);
  assert.match(selected.description,/按上海日期防重.*禁止重试/);
  const plan=planner.consume({...operations,token:selected.token},idle);
  assert.ok(plan.approvalId && plan.items.every(tc=>!tc.readOnly && tc.productionOnly && tc.perpsAction));
  assert.equal(new Set(daily.cases).size,catalog.dashboard.daily);
  assert.throws(()=>planner.preview({...prod,mode:'daily',cases:daily.cases.slice(0,-defiIds.length)},idle),/重新预览/);
  assert.equal(planner.preview({...standard,mode:'quotes',cases:[]},idle).builds,0);
});

test('Wallet 多链查询可独立只读执行，每日生产巡检沿用同一份完整清单',()=>{
  const cases=groups.flatMap(g=>g.cases).filter(c=>c.apiModule==='wallet').map(c=>c.id);
  assert.deepEqual(cases,walletIds);
  assert.deepEqual(planner.options.dailyIds.filter(id=>id.startsWith('API-WALLET-')),cases);
  const input={...standard,mode:'readonly',cases};
  const plan=planner.preview(input,idle);
  assert.deepEqual(plan.modules,{wallet:walletIds.length});
  assert.equal(plan.builds,0);
  assert.deepEqual(planner.consume({...input,token:plan.token},idle).cases,cases);
});

test('每日巡检从 Wallet 恢复时只发登记的生产只读请求，保留健康检查与目录顺序',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-daily-wallet-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...prod,mode:'daily',cases:planner.options.dailyIds};
  const full=planner.consume({...input,token:planner.preview(input,idle).token},idle);
  const offset=full.cases.indexOf('API-WALLET-001');
  assert.equal(offset,full.cases.length-walletIds.length-defiIds.length);
  const state={queue:full.items,currentIndex:offset,running:false,apiRun:full};
  const resume={...input,action:'resume'};
  const preview=planner.preview(resume,state);
  assert.deepEqual(preview.modules,{wallet:walletIds.length,defi:defiIds.length});
  assert.equal(preview.builds,0);
  const plan=planner.consume({...resume,token:preview.token},state);
  assert.ok(plan.items.slice(offset).every(tc=>tc.readOnly && ['wallet','defi'].includes(tc.apiModule)));
  const sent=[],historyNetworks=[];
  let stop=false;
  const {rows}=await runDashboard(plan,{dir,offset,shouldStop:()=>stop,
    onResult:row=>{stop=row.id===walletIds.at(-1);},fetchImpl:async(url,init)=>{
    sent.push([url.origin,init.method,url.pathname]);
    if (url.pathname.endsWith('/network/list/all')) {
      const data=networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
      return Response.json({code:0,data});
    }
    const body=init.body && JSON.parse(init.body);
    if (body?.allNetworkAccounts) historyNetworks.push(...body.allNetworkAccounts.map(a=>a.networkId));
    return Response.json({code:0,message:'ok',data:url.pathname.endsWith('/health')?'ok':{balance:0,balanceParsed:0}});
  }});
  assert.deepEqual(rows.map(row=>row.id),walletIds);
  assert.deepEqual(rows.slice(0,2).map(row=>[row.id,row.status]),
    [['API-WALLET-001','passed'],['API-WALLET-011','passed']]);
  assert.equal(rows.find(row=>row.id==='API-WALLET-322').status,'passed');
  const skipped=rows.filter(r=>!r.requestCount);
  assert.equal(skipped.length,10);
  assert.ok(skipped.every(r=>r.status==='skipped'));
  assert.equal(skipped.filter(r=>r.reason.includes('Monero')).length,5);
  assert.equal(skipped.filter(r=>r.reason.includes('Nostr')).length,5);
  assert.ok(historyNetworks.includes('ada--0'));
  assert.ok(!historyNetworks.includes('nostr--0') && !historyNetworks.includes('xmr--0'));
  assert.equal(sent.length,walletIds.length-skipped.length);
  assert.deepEqual(sent,rows.filter(row=>row.requestCount).map(row=>{
    const {method='GET',path}=requestFor(row.id);
    return ['https://wallet.onekeycn.com',method,path];
  }));
});

test('每日巡检从 DeFi 继续时只查询已登记的生产 Earn 和钱包持仓，分别遵守服务暂停状态',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-daily-defi-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...prod,mode:'daily',cases:planner.options.dailyIds};
  for (const pause of [null,'earn','wallet']) {
    const full=planner.consume({...input,token:planner.preview(input,idle).token},idle);
    const offset=full.cases.indexOf('API-DEFI-001');
    const state={queue:full.items,currentIndex:offset,running:false,apiRun:full};
    const resume={...input,action:'resume'};
    const preview=planner.preview(resume,state);
    assert.deepEqual(preview.modules,{defi:defiIds.length});
    assert.equal(preview.builds,0);
    const plan=planner.consume({...resume,token:preview.token},state);
    const stopped=new Map(pause ? [[pause,'访问受限']] : []);
    const sent=[];
    const {rows}=await runDashboard(plan,{dir,offset,stopped,fetchImpl:async(url,init)=>{
      sent.push([url.origin,init.method,url.pathname]);
      if (url.pathname.endsWith('/portfolio/chains')) return portfolioChains(defiNetworks);
      return Response.json({code:1},{status:503});
    }});
    const active=defiIds.filter(id=>requestFor(id).service!==pause);
    assert.deepEqual(rows.map(row=>row.id),defiIds);
    assert.deepEqual(rows.filter(row=>row.requestCount===1 && row.status===(row.id===defiDirectory?'passed':'failed'))
      .map(row=>row.id),active);
    assert.ok(rows.filter(row=>!row.requestCount).every(row=>row.status==='blocked' && /暂停/.test(row.reason)));
    assert.deepEqual(sent,active.map(id=>{
      const {service,method='GET',path}=requestFor(id);
      return ['https://'+service+'.onekeycn.com',method,path];
    }));
  }
});

test('生产面板按钱包与 DeFi 各自目录过滤，选中目录在后也只读一次，保留批量实际请求证据',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-mixed-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch='API-DEFI-055', wallet='API-WALLET-110';
  const cases=[aurora,wallet,batch];
  for (const selected of [false,true]) {
    const input={...prod,mode:'readonly',cases:selected?[...cases,defiDirectory,'API-WALLET-011']:cases};
    const preview=planner.preview(input,idle);
    assert.deepEqual(preview.cases,input.cases);
    assert.match(preview.description,selected?/已选.*API-DEFI-005/:/额外.*API-DEFI-005/);
    assert.match(preview.description,/API-WALLET-011/);
    const plan=planner.consume({...input,token:preview.token},idle);
    const calls=[];
    const result=await planner.runDashboard(plan,{dir,fetchImpl:async(url,init)=>{
      calls.push([url.pathname,init.body?JSON.parse(init.body).networkId:url.searchParams.get('networkId')]);
      if (url.pathname.endsWith('/portfolio/chains')) return portfolioChains(withoutAurora);
      if (url.pathname.endsWith('/network/list/all')) {
        return Response.json({code:0,data:networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}))});
      }
      if (url.pathname.endsWith('/validate-address')) return Response.json({code:0,message:'ok',data:{isValid:true}});
      return Response.json({code:1});
    }});
    const filtered=requestFor(batch).query.networkId.filter(id=>id!=='evm--1313161554');
    assert.deepEqual(calls,[
      ['/wallet/v1/portfolio/chains',null],['/wallet/v1/network/list/all',null],
      ['/wallet/v1/account/validate-address','evm--1313161554'],['/wallet/v1/portfolio/positions',filtered],
    ]);
    assert.deepEqual(result.rows.map(r=>r.id),input.cases);
    assert.deepEqual(result.rows.slice(0,3).map(r=>[r.status,r.requestCount]),[['skipped',0],['passed',1],['failed',1]]);
    assert.deepEqual(result.evidence.get(batch)[0].query.networkId,filtered);
    assert.equal(result.rows.reduce((n,r)=>n+r.requestCount,0)+(result.defiDirectory?.requestCount??0)+
      (result.walletDirectory?.requestCount??0),calls.length);
    assert.equal((selected?result.rows[3]:result.defiDirectory).status,'passed');
  }
});

test('生产持仓目录可单独查询，继续执行时重新核对目录，已移除的链跳过',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-resume-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const single={...prod,mode:'readonly',cases:[defiDirectory]};
  const only=planner.consume({...single,token:planner.preview(single,idle).token},idle);
  const catalogOnly=await planner.runDashboard(only,{dir,fetchImpl:async()=>portfolioChains(withoutAurora)});
  assert.deepEqual(catalogOnly.rows.map(r=>[r.id,r.status,r.requestCount]),[[defiDirectory,'passed',1]]);
  assert.equal(catalogOnly.defiDirectory,undefined);
  const input={...prod,cases:[defiDirectory,aurora]};
  const preview=planner.preview(input,idle);
  assert.doesNotMatch(preview.description,/API-DEFI-005/);
  const plan=planner.consume({...input,token:preview.token},idle);
  let stop=false;
  const calls=[];
  const options={dir,stopped:new Map(),session:{},fetchImpl:async url=>{
    calls.push(url.pathname);
    return portfolioChains(calls.length===1?defiNetworks:withoutAurora);
  }};
  const first=await planner.runDashboard(plan,{...options,shouldStop:()=>stop,onResult:()=>{stop=true;}});
  assert.deepEqual(first.rows.map(r=>[r.id,r.status]),[[defiDirectory,'passed']]);
  const state={queue:plan.items,currentIndex:1,running:false,apiRun:plan};
  const resume={...input,action:'resume'};
  const next=planner.preview(resume,state);
  assert.match(next.description,/额外.*API-DEFI-005/);
  const resumed=planner.consume({...resume,token:next.token},state);
  const last=await planner.runDashboard(resumed,{...options,offset:1});
  assert.deepEqual(last.rows.map(r=>[r.id,r.status,r.requestCount]),[[aurora,'skipped',0]]);
  assert.deepEqual(calls,['/wallet/v1/portfolio/chains','/wallet/v1/portfolio/chains']);
});

test('生产 DeFi 隐式目录异常时保留脱敏证据，不向持仓接口发送请求',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-evidence-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const input={...prod,cases:[aurora]};
  const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
  const calls=[];
  const result=await planner.runDashboard(plan,{dir,fetchImpl:async url=>{
    calls.push(url.pathname);
    return Response.json({apiKey:'private-token'},{status:503});
  }});
  assert.deepEqual(calls,['/wallet/v1/portfolio/chains']);
  assert.equal(result.defiDirectory.status,'failed');
  assert.deepEqual(result.rows.map(r=>[r.status,r.requestCount,r.evidence]),[['blocked',0,true]]);
  assert.equal(result.evidence.get(aurora)[0].status,503);
  assert.match(result.rows[0].steps[0].detail,/API-DEFI-005/);
  assert.doesNotMatch(await readFile(join(dir,'dashboard',plan.runId+'.json'),'utf8'),/private-token/);
});

test('旧清单不能通过面板恢复已下线的 Wallet 网络或 DeFi B² 请求',()=>{
  const slots=[5,6,7,8,16,28,31,34,40,45,50,54,57,59,64,94,99,103];
  const retired=[100,250,400,550,700].flatMap(base=>slots.map(slot=>'API-WALLET-'+(base+slot)));
  for (const template of [standard,prod]) {
    for (const id of [...retired,'API-DEFI-031']) {
      assert.throws(()=>planner.preview({...template,mode:'readonly',cases:[id]},idle));
    }
  }
});

test('anonymous entrypoints cannot import standalone UI runners during registry discovery',async t=>{
  const root=await mkdtemp(join(tmpdir(),'qa-anonymous-registry-'));
  t.after(()=>rm(root,{force:true,recursive:true}));
  const {mkdir,writeFile,symlink}=await import('node:fs/promises');
  const {pathToFileURL}=await import('node:url');
  const ts=(await import('typescript')).default;
  const file=join(root,'dashboard','test-registry.mjs');
  const [source,loader]=await Promise.all(['test-registry','api-source'].map(name=>
    readFile(new URL('../../src/dashboard/'+name+'.ts',import.meta.url),'utf8')));
  await Promise.all(['dashboard','tests/web','tests/api'].map(name=>mkdir(join(root,name),{recursive:true})));
  await Promise.all([
    symlink(new URL('../../node_modules',import.meta.url),join(root,'node_modules'),'dir'),
    writeFile(join(root,'package.json'),'{"type":"module"}'),
    writeFile(join(root,'dashboard','api-source.js'),ts.transpileModule(loader,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText),
    writeFile(file,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText),
    writeFile(join(root,'tests/web/marker.test.mjs'),"import {writeFileSync} from 'node:fs'; writeFileSync(new URL('../../ran',import.meta.url),'');"),
  ]);
  const fixture=await import(pathToFileURL(file).href);
  const argv=process.argv;
  try {
    process.argv=[argv[0]];
    await assert.rejects(fixture.getTestRegistry(),/独立脚本入口/);
    assert.deepEqual(await fixture.getTestRegistry('api'),[]);
    assert.equal((await readdir(root)).includes('ran'),false);
  } finally {process.argv=argv;}
});

test('rejects stale, duplicate, mixed and unconfirmed plans before dispatch',async()=>{
  const one=planner.options.quoteIds[0];
  for(const plan of [{...standard,cases:[]},{...standard,cases:['stale']},
    {...standard,cases:['API-PERPS-018']},{...standard,cases:['API-PERPS-020']},
    {...standard,mode:'daily',cases:[]},{...prod,mode:'manual',cases:['API-PERPS-020','API-PERPS-021']},
    {...prod,mode:'readonly',cases:[...prod.cases,one]},{...prod,cases:[one,one]},
    {...prod,mode:'daily'},{...standard,environment:'prod'}]) {
    assert.throws(()=>planner.preview(plan,idle));
  }
  assert.throws(()=>planner.consume(prod,idle));
  const manual={...prod,mode:'manual',cases:['API-PERPS-021']};
  const first=planner.preview(manual,idle);
  assert.equal(first.builds,1);
  assert.equal(planner.preview({...manual,cases:['API-PERPS-020']},idle).builds,0);
  assert.match(first.description,/20 USDC/);
  assert.throws(()=>planner.consume({...manual,cases:['API-PERPS-020'],token:first.token},idle));
  const next=planner.preview(manual,idle);
  const confirmed={...manual,token:next.token};
  assert.equal(planner.consume(confirmed,idle).mode,'manual');
  assert.throws(()=>planner.consume(confirmed,idle));
  await assert.rejects(createApiPlanner([...groups,groups[0]]));
  await assert.rejects(createApiPlanner(groups.slice(1)));
});

test('locked dashboard uses original environment and only exposes redacted current-run evidence',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-api-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const calls=[],rows=[];
  const plan=planner.consume({...prod,token:planner.preview(prod,idle).token},idle);
  await assert.rejects(runDashboard({...plan,confirmedDay:'2000-01-01'},{
    dir,fetchImpl:async()=>{calls.push(['unexpected']);},
  }),/跨上海日期/);
  assert.equal(calls.length,0);
  const result=await runDashboard(plan,{dir,fetchImpl:async (url,options)=>{
    calls.push([url.hostname,url.pathname,options.method]);
    return Response.json({code:0,data:{},password:'secret-leak'});
  },onResult:row=>rows.push(row)});
  assert.deepEqual(calls,[['utility.onekeycn.com','/utility/v2/market/token/kline','GET']]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].status,'failed');
  assert.match(rows[0].expected,/HTTP 200/);
  assert.ok(rows[0].evidence);
  assert.doesNotMatch(JSON.stringify(rows),/secret-leak|password/);
  const traces=result.evidence.get(standard.cases[0]);
  assert.match(traces[0].body,/已脱敏/);
  assert.doesNotMatch(JSON.stringify(traces),/secret-leak/);
  assert.equal((await readdir(dir)).some(f=>f.startsWith('latest-')||f==='running.lock'),false);
  const file=join(dir,'dashboard',plan.runId+'.json');
  assert.doesNotMatch(await readFile(file,'utf8'),/secret-leak/);
});

test('a single DeFi selection in Test reports a degraded ETH and Base response with redacted evidence',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const id='API-DEFI-012';
  const input={...standard,mode:'readonly',cases:[id]};
  const preview=planner.preview(input,idle);
  assert.deepEqual(preview.modules,{defi:1});
  assert.equal(preview.builds,0);
  const plan=planner.consume({...input,token:preview.token},idle);
  const path='/wallet/v1/portfolio/positions';
  const networkId=['evm--1','evm--8453'];
  const data={
    success:true,
    meta:{provider:'debank',cached:true,degraded:true,warnings:['fallback'],queriedNetworkIds:networkId},
    data:{positions:{},protocolSummaries:[],totals:{
      totalValue:0,totalDebt:0,totalReward:0,netWorth:0,chains:[],positionCount:0,protocolCount:0,
    }},
  };
  const calls=[];
  const {rows,evidence}=await runDashboard(plan,{dir,fetchImpl:async (url,init)=>{
    const body=JSON.parse(init.body);
    calls.push([url.origin,url.pathname,url.search==='',init.method,body.networkId,
      /^0x[0-9a-f]{40}$/i.test(body.accountAddress)]);
    return Response.json({code:0,data,apiKey:'fixture-api-key',owner:body.accountAddress});
  }});
  assert.deepEqual(calls,[['https://wallet.onekeytest.com',path,true,'POST',networkId,true]]);
  assert.deepEqual(rows.map(r=>[r.id,r.status,r.requestCount,r.evidence]),[[id,'failed',1,true]]);
  assert.match(rows[0].reason,/降级/);
  const traces=evidence.get(id);
  assert.equal(traces.length,1);
  const [trace]=traces;
  assert.deepEqual([trace.method,trace.path,trace.status,trace.query.networkId],['POST',path,200,networkId]);
  const saved=await readFile(join(dir,'dashboard',plan.runId+'.json'),'utf8');
  for (const text of [JSON.stringify({rows,traces}),saved]) {
    assert.ok(!/0x[0-9a-f]{40}|fixture-api-key/i.test(text),'面板结果或证据泄露地址或密钥');
  }
  assert.ok(trace.query.accountAddress==='[已脱敏]','请求地址应已脱敏');
  assert.deepEqual(JSON.parse(trace.body),{code:0,data,apiKey:'[已脱敏]',owner:'[已脱敏]'});
  assert.deepEqual(JSON.parse(saved).evidence,[[id,traces]]);
});

test('a timed-out DeFi POST pauses the next Wallet query without inventing a second trace',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-timeout-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...standard,mode:'readonly',cases:['API-DEFI-012','API-DEFI-014']};
  const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
  const calls=[];
  const {rows,evidence}=await runDashboard(plan,{dir,fetchImpl:async (url,init)=>{
    calls.push([url.hostname,url.pathname,init.method]);
    throw new DOMException('timeout','TimeoutError');
  }});
  assert.deepEqual(calls,[['wallet.onekeytest.com','/wallet/v1/portfolio/positions','POST']]);
  assert.deepEqual(rows.map(r=>[r.id,r.status,r.requestCount,r.evidence]),[
    ['API-DEFI-012','blocked',1,true],['API-DEFI-014','blocked',0,false],
  ]);
  assert.match(rows[0].reason,/超时/);
  assert.match(rows[1].reason,/暂停.*超时/);
  assert.deepEqual([...evidence.keys()],['API-DEFI-012']);
  const [trace]=evidence.get('API-DEFI-012');
  assert.deepEqual([trace.method,trace.status,trace.query.networkId],['POST','TIMEOUT',['evm--1','evm--8453']]);
  assert.ok(trace.query.accountAddress==='[已脱敏]','超时证据中的请求地址应已脱敏');
});

test('five DeFi batches keep a missed Polygon query separate from four verified empty results',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-defi-batches-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const ids=(start,length)=>Array.from({length},(_,i)=>'API-DEFI-'+String(start+i).padStart(3,'0'));
  const input={...standard,mode:'readonly',cases:ids(55,5)};
  const preview=planner.preview(input,idle);
  assert.deepEqual(preview.modules,{defi:5});
  const plan=planner.consume({...input,token:preview.token},idle);
  const batches=[];
  const {rows,evidence}=await runDashboard(plan,{dir,fetchImpl:async (url,init)=>{
    const {networkId}=JSON.parse(init.body);
    batches.push({host:url.hostname,path:url.pathname,method:init.method,networkId});
    const queriedNetworkIds=batches.length===1 ? networkId.filter(id=>id!=='evm--137') : networkId;
    return Response.json({code:0,data:{
      success:true,
      meta:{provider:'debank',cached:false,degraded:false,warnings:[],requestedNetworkIds:networkId,queriedNetworkIds},
      data:{positions:{},protocolSummaries:[],totals:{
        totalValue:0,totalDebt:0,totalReward:0,netWorth:0,chains:[],positionCount:0,protocolCount:0,
      }},
    }});
  }});
  assert.deepEqual(batches.map(b=>b.networkId.length),[10,10,10,10,5]);
  assert.ok(batches.every(b=>b.host==='wallet.onekeytest.com' &&
    b.path==='/wallet/v1/portfolio/positions' && b.method==='POST'));
  // Rebuild the client ordering from the single-chain samples, excluding the force refresh.
  const singles=[...ids(6,6),...ids(15,16),...ids(32,23)].map(id=>requestFor(id).query.networkId).sort();
  assert.equal(new Set(singles).size,45);
  assert.ok(!singles.includes('evm--223'));
  assert.deepEqual(batches.flatMap(b=>b.networkId),singles);
  assert.ok(batches[0].networkId.includes('evm--137'));
  assert.deepEqual(rows.map(r=>[r.id,r.status,r.requestCount]),
    input.cases.map((id,i)=>[id,i===0?'failed':'skipped',1]));
  assert.match(rows[0].reason,/evm--137\b/);
  for (const row of rows.slice(1)) assert.match(row.reason,/持仓列表为空/);
  assert.deepEqual([...evidence.keys()],['API-DEFI-055']);
  const [trace]=evidence.get('API-DEFI-055');
  assert.deepEqual(trace.query.networkId,batches[0].networkId);
  assert.deepEqual(JSON.parse(trace.body).data.meta.queriedNetworkIds,
    batches[0].networkId.filter(id=>id!=='evm--137'));
  assert.ok(trace.query.accountAddress==='[已脱敏]','批量请求地址应已脱敏');
});

test('full and daily selections keep one verdict per ID when every service denies access',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-daily-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  for (const [mode,cases] of [['daily',planner.options.dailyIds],
    ['standard',groups.flatMap(g=>g.cases.map(c=>c.id))]]) {
    const input={...prod,mode,cases};
    const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
    const calls=[];
    const {rows}=await runDashboard(plan,{dir,fetchImpl:async (url,init)=>{
      const u=new URL(url);
      calls.push([u.hostname,u.pathname,init.method]);
      return Response.json({error:'denied'},{status:403});
    }});
    assert.equal(rows.length,mode==='daily'?catalog.dashboard.daily:catalog.dashboard.regular);
    assert.deepEqual(rows.map(r=>r.id),cases);
    if (mode==='daily') {
      // Perps and Borrow already encountered denials on Wallet and Earn.
      const tail=rows.slice(-walletIds.length-defiIds.length);
      assert.deepEqual(tail.map(r=>r.id),[...walletIds,...defiIds]);
      assert.ok(tail.every(r=>r.requestCount===0));
    }
    // The Swap panel retains the first quote's own 403 verdict. Subsequent
    // calls to that host are suppressed, without rewriting the original case.
    const excluded=rows.filter(r=>r.status==='skipped');
    assert.equal(excluded.length,10);
    assert.ok(excluded.every(r=>!r.requestCount && /Monero|Nostr/.test(r.reason)));
    const failed=rows.filter(r=>r.status!=='blocked' && r.status!=='skipped');
    assert.deepEqual(failed.map(r=>[r.id,r.status,r.reason]),[[catalog.swapPanel[0].id,'failed','quote HTTP 403']]);
    assert.ok(calls.length>3);
    assert.match(rows.find(r=>r.id==='API-MARKET-013').expected,/HTTP 200/);
    assert.equal(new Set(calls.map(c=>c[0])).size,calls.length);
    assert.ok(calls.every(([,path,method])=>method==='GET' || path==='/info'));
    assert.equal(rows.reduce((sum,r)=>sum+r.requestCount,0),calls.length);
  }
});

test('a changed Swap amount or conditional build invalidates the entire approved batch before any request',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-plan-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...prod,cases:['API-MARKET-013',planner.options.quoteIds[0]]};
  for (const diff of [{skipBuild:true},{amount:'100 ETH'}]) {
    const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
    plan.items=plan.items.map((c,i)=>i ? {...c,...diff} : c);
    let sent=0;
    await assert.rejects(runDashboard(plan,{dir,fetchImpl:async()=>{sent++;return new Response('');}}),/Swap.*变化/);
    assert.equal(sent,0);
  }
});

test('stop before first read, then resume a failed prerequisite without a second request or missing evidence',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-segments-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...standard,cases:['BORROW-01','BORROW-03']};
  const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
  let stop=true, sent=0;
  const options={dir,session:{},evidence:new Map(),shouldStop:()=>stop,
    fetchImpl:async()=>{sent++;return Response.json({code:0,data:{}});},
    onResult:()=>{stop=true;}};
  assert.equal((await runDashboard(plan,options)).rows.length,0);
  assert.deepEqual(await readdir(dir),[]);
  stop=false;
  assert.equal((await runDashboard(plan,options)).rows[0].status,'failed');
  stop=false;
  const last=await runDashboard(plan,{...options,offset:1});
  assert.equal(sent,1);
  assert.equal(last.rows[0].status,'failed');
  assert.equal(last.rows[0].requestCount,0);
  assert.equal(last.evidence.get('BORROW-03')[0].path,'/earn/v1/borrow/markets');
  assert.equal((await readdir(join(dir,'dashboard'))).length,2);
});

test('a stopped quote refresh keeps one real snapshot across all three channels on resume',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dash-quote-stop-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const input={...standard,mode:'quotes',cases:planner.options.quoteIds};
  const plan=planner.consume({...input,token:planner.preview(input,idle).token},idle);
  let stop=false, sent=0;
  const options={dir,session:{},shouldStop:()=>stop,
    fetchImpl:async()=>{stop=true;sent++;return Response.json({code:0,data:[]});}};
  const first=await runDashboard(plan,options);
  assert.equal(first.rows[0].requestCount,1);
  stop=false;
  const later=await runDashboard(plan,{...options,offset:1});
  assert.equal(sent,1);
  assert.deepEqual([...first.rows,...later.rows].map(r=>r.status),['skipped','skipped','skipped']);
  assert.ok(later.rows.every(r=>r.requestCount===0));
});
