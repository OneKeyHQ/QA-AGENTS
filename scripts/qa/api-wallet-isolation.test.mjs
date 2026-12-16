import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {cases,runCase} from '../../src/tests/api/modules/index.mjs';
import {networks} from '../../src/tests/api/modules/wallet-networks.mjs';
import {createReader,runDaily} from '../../src/tests/api/daily.mjs';
import {runDashboard} from '../../src/tests/api/dashboard-run.mjs';
import {loadFailures} from '../../src/tests/api/failure-evidence.mjs';
import {writeReport} from '../../src/tests/api/report.mjs';

export const displayName='Wallet 单链超时隔离及服务暂停';
const wallet=cases.filter(c=>c.module==='wallet');
const item=n=>wallet.find(c=>c.id==='API-WALLET-'+String(n).padStart(3,'0'));
const ok=data=>({status:200,body:{code:0,data,message:'ok'}});
const timeout=()=>{throw Object.assign(new Error('not-public'),{code:'TIMEOUT'});};
const dirFor=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wallet-isolation-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
};
const directory=()=>networks.map(({networkId:id,name})=>({id,name,isTestnet:false,status:id==='evm--61'?'TRASH':'LISTED'}));

test('单链超时查一次健康接口，原用例保持阻塞，下一条链及同链其他接口可继续',async()=>{
  const calls=[],stopped=new Map();
  const read=async id=>{
    calls.push(id);
    if(id===item(306).id)return timeout();
    if(id===item(1).id)return ok('ok');
    if(id===item(456).id)return {status:200,body:{code:40001}};
    return ok({balance:'0'});
  };
  const row=await runCase(item(306),read,stopped);
  assert.deepEqual([row.status,row.attempts,row.walletHealth],['blocked',1,'passed']);
  assert.match(row.reason,/超时.*健康检查通过/);
  assert.equal((await runCase(item(308),read,stopped)).status,'passed');
  assert.equal((await runCase(item(456),read,stopped)).status,'failed');
  assert.equal(stopped.has('wallet'),false);
  assert.deepEqual(calls,[306,1,308,456].map(n=>item(n).id));
});

test('健康检查受限、限频、非成功状态、返回异常、断连或超时均暂停，不递归探测',async()=>{
  for (const probe of [()=>({status:403}),()=>({status:429}),()=>({status:503}),()=>ok('bad'),
    ()=>({status:200,body:{code:20344}}),timeout,()=>{throw new Error('not-public');}]) {
    let sent=0;
    const stopped=new Map(),read=async id=>{sent++;return id===item(1).id?probe():timeout();};
    const first=await runCase(item(306),read,stopped);
    assert.equal(first.walletHealth,'failed');
    const next=await runCase(item(308),read,stopped);
    assert.equal(next.attempts,0);
    assert.match(next.reason,/暂停.*健康检查/);
    assert.doesNotMatch(next.reason,/not-public/);
    assert.equal(sent,2);
  }
});

test('受限、限流、断网及非单链超时不发送任何后续同服务请求',async()=>{
  for (const [n,res] of [[306,()=>({status:401})],[306,()=>({status:403})],[306,()=>({status:429})],
    [306,()=>({status:200,body:{code:20344}})],[306,()=>{throw Object.assign(new Error(),{code:'NETWORK'});}],
    [1,timeout],[11,timeout],[13,timeout],[15,timeout]]) {
    const stopped=new Map();
    let sent=0;
    const read=async()=>{sent++;return res();};
    await runCase(item(n),read,stopped);
    assert.equal((await runCase(item(308),read,stopped)).attempts,0);
    assert.equal(sent,1);
  }
});

test('访问受限后即使响应体读取超时也不再探测或继续',async()=>{
  for (const code of [401,403,429]) {
    let sent=0;
    const stopped=new Map();
    const read=createReader(async()=>{
      sent++;
      return new Response(new ReadableStream({start(controller){
        controller.error(new DOMException('not-public','TimeoutError'));
      }}),{status:code});
    },'test');
    const row=await runCase(item(306),read,stopped);
    assert.match(row.reason,new RegExp('HTTP '+code));
    assert.equal((await runCase(item(308),read,stopped)).attempts,0);
    assert.equal(sent,1);
  }
});

test('生产主网从有效目录消失、被标为 TRASH 或转为测试网时，本轮直接跳过，再次上架后恢复',async()=>{
  const full=directory().map(n=>({...n,status:'LISTED'}));
  for(const data of [directory(),full.filter(n=>n.id!=='evm--61'),
    full.map(n=>n.id==='evm--61'?{...n,isTestnet:true}:n)]) {
    const stopped=new Map(),calls=[];
    let current=data;
    const read=async id=>{calls.push(id);return ok(id===item(11).id?current:{balance:'0'});};
    const list=await runCase(item(11),read,stopped);
    assert.equal(list.status,'skipped');
    assert.deepEqual(list.delisted??list.missingInProduction,['evm--61']);
    const row=await runCase(item(306),read,stopped);
    assert.equal(row.status,'skipped');
    assert.equal(row.attempts,0);
    assert.match(row.reason,/下架|未上架/);
    assert.equal(calls.length,1);
    assert.equal((await runCase(item(308),read,stopped)).status,'passed');
    current=full;
    assert.equal((await runCase(item(11),read,stopped)).status,'passed');
    assert.equal((await runCase(item(306),read,stopped)).status,'passed');
  }
});

test('生产完整目录无效时不推断下线，不向未确认的网络发送请求',async()=>{
  const valid=directory();
  for(const bad of [ok([]),ok([...valid,valid[0]]),ok(valid.map(n=>({...n,status:'TRASH'}))),
    ok([{}]),{status:503},{status:200,body:{code:40001,data:valid}}]) {
    let sent=0;
    const stopped=new Map(), read=async()=>{sent++;return bad;};
    const result=await runCase(item(11),read,stopped);
    assert.equal(result.status,'failed');
    for(const id of [306,308,13,14,15]) {
      const row=await runCase(item(id),read,stopped);
      assert.equal(row.status,'blocked');
      assert.equal(row.attempts,0);
      assert.match(row.reason,/目录/);
    }
    assert.equal(sent,1);
  }
});

test('生产目录变化逐链过滤，增量目录不改变发送范围，报告可核验未发送依据',async t=>{
  const dir=await dirFor(t);
  const list=directory().filter(n=>!['evm--137','dot--hydration','sol--101'].includes(n.id));
  const evm=networks.filter(n=>n.serverEvm).map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
  for (const added of [false,true]) {
    const seen=new Set(), batches=[];
    const run=await runDaily('wallet',{dir,environment:'production',fetchImpl:async(url,init)=>{
      if(url.pathname.endsWith('/list/all')) return Response.json(ok(added?[...list,{...list[0],id:'evm--99999999'}]:list).body);
      if(url.pathname.endsWith('/network/list')) return Response.json(ok(evm.filter(n=>n.id!=='evm--1')).body);
      const q=init.body?JSON.parse(init.body):Object.fromEntries(url.searchParams);
      if(q.networkId) seen.add(q.networkId);
      if(q.networkIdList) batches.push(q.networkIdList);
      if(q.allNetworkAccounts) batches.push(q.allNetworkAccounts.map(a=>a.networkId));
      return Response.json(ok({balance:'0'}).body);
    }});
    const results=new Map(run.rows.map(r=>[r.id,r]));
    assert.equal(results.get(item(11).id).status,added?'failed':'skipped');
    assert.equal(results.get(item(12).id).status,'skipped');
    assert.equal(batches.length,3);
    assert.ok(seen.has('evm--1') && seen.has('dot--bifrost'));
    for(const id of ['evm--137','dot--hydration','evm--61','sol--101','evm--99999999']) {
      assert.ok(!seen.has(id) && batches.every(b=>!b.includes(id)));
      for(const tc of wallet.filter(tc=>tc.query.networkId===id)) {
        const row=results.get(tc.id);
        assert.equal(row.attempts,0);
        assert.equal(row.status,'skipped');
      }
    }
    const opts={dir,outputDir:dir,since:run.startedAt,productionWallet:true};
    assert.deepEqual((await writeReport(opts)).missing,[]);
    delete results.get(item(11).id).missingInProduction;
    await writeFile(join(dir,'latest-production-wallet.json'),JSON.stringify(run));
    assert.deepEqual((await writeReport(opts)).missing,['production-wallet']);
  }
});

test('全量目录先于以太坊旧编号，下架后未发单链请求，报告拒绝无目录依据的跳过',async t=>{
  const dir=await dirFor(t);
  const list=directory().map(n=>({...n,status:n.id==='evm--1'?'TRASH':'LISTED'}));
  const run=await runDaily('wallet',{dir,environment:'test',fetchImpl:async url=>{
    return Response.json(ok(url.pathname.endsWith('/list/all')?list:{balance:'0'}).body);
  }});
  assert.deepEqual(run.rows.slice(0,2).map(r=>r.id),[item(1).id,item(11).id]);
  const skipped=run.rows.filter(r=>!r.attempts && !/Monero|Nostr/.test(r.reason));
  assert.equal(skipped.length,wallet.filter(c=>c.query.networkId==='evm--1').length);
  assert.ok(skipped.every(r=>r.status==='skipped' && !run.requests.some(q=>q.route===r.id)));
  assert.ok(run.requests.some(q=>q.route===item(13).id));
  const opts={dir,outputDir:dir,since:run.startedAt,wallet:true};
  assert.deepEqual((await writeReport(opts)).missing,[]);
  delete run.rows.find(r=>r.id===item(11).id).delisted;
  await writeFile(join(dir,'latest-test-wallet.json'),JSON.stringify(run));
  assert.deepEqual((await writeReport(opts)).missing,['test-wallet']);
});

test('全量 CLI 按用例绑定额外健康请求和两段证据，报告拒绝漏记、错配和重复探测',async t=>{
  const dir=await dirFor(t);
  const run=await runDaily('wallet',{dir,environment:'test',fetchImpl:async url=>{
    if(url.pathname.endsWith('/health'))return Response.json(ok('ok').body);
    if(url.pathname.endsWith('/get-account')&&url.searchParams.get('networkId')==='evm--61'){
      throw new DOMException('not-public','TimeoutError');
    }
    return Response.json(ok({balance:'0'}).body);
  }});
  const policySkips=wallet.filter(c=>['xmr--0','nostr--0'].includes(c.query.networkId));
  assert.equal(run.requests.length,wallet.length-policySkips.length+1);
  assert.equal(run.rows.length,wallet.length);
  assert.equal(run.summary.blocked,1);
  const ix=run.requests.findIndex(q=>q.route===item(306).id);
  const q=run.requests[ix+1];
  assert.equal(q.id,item(306).id);
  assert.equal(q.route,item(1).id);
  const failure=(await loadFailures(dir,run)).get(item(306).id);
  assert.deepEqual(failure.map(x=>x.status),['TIMEOUT',200]);
  assert.deepEqual(failure[1].query,{});
  const opts={dir,outputDir:dir,since:run.startedAt,wallet:true};
  const report=await writeReport(opts);
  assert.deepEqual(report.missing,[]);
  assert.equal(report.counts.total,wallet.length);
  const html=await readFile(report.file,'utf8');
  assert.match(html,/健康检查通过/);
  assert.doesNotMatch(html,/not-public/);
  for (const edit of [r=>r.splice(ix+1,1),r=>{r[ix+1].id=item(308).id;},r=>r.splice(ix+1,0,q),
    r=>{r[ix+1].status=403;},r=>{r[ix].status=200;}]){
    const copy=structuredClone(run);
    edit(copy.requests);
    await writeFile(join(dir,'latest-test-wallet.json'),JSON.stringify(copy));
    assert.deepEqual((await writeReport(opts)).missing,['test-wallet']);
  }
  const lost=structuredClone(run);
  delete lost.rows.find(row=>row.id===item(306).id).walletHealth;
  lost.requests.splice(ix+1,1);
  await writeFile(join(dir,'latest-test-wallet.json'),JSON.stringify(lost));
  assert.deepEqual((await writeReport(opts)).missing,['test-wallet']);
});

test('面板在原请求超时后只探测同域名，保留双份证据、不影响下一网络',async t=>{
  const dir=await dirFor(t);
  const items=[306,308].map(n=>({id:item(n).id,apiModule:'wallet',readOnly:true,name:item(n).name}));
  const plan={items,runId:randomUUID(),mode:'readonly',environment:'test'};
  const sent=[];
  const {rows,evidence}=await runDashboard(plan,{dir,fetchImpl:async(url,init)=>{
    sent.push([url.origin,init.method,url.pathname]);
    if(sent.length===1)throw new DOMException('not-public','TimeoutError');
    return Response.json(ok(sent.length===2?'ok':{balance:'0'}).body);
  }});
  assert.deepEqual(rows.map(r=>[r.status,r.requestCount]),[['blocked',2],['passed',1]]);
  assert.deepEqual(sent.map(x=>x[2]),['/wallet/v1/account/get-account','/wallet/v1/health','/wallet/v1/account/get-account']);
  assert.ok(sent.every(([host,method])=>host==='https://wallet.onekeytest.com'&&method==='GET'));
  assert.deepEqual(evidence.get(items[0].id).map(e=>e.status),['TIMEOUT',200]);
});

test('面板请求在途时手动停止，超时后不误记健康检查或阻断确认后的继续执行',async t=>{
  const dir=await dirFor(t);
  const items=[306,308].map(n=>({id:item(n).id,apiModule:'wallet',readOnly:true,name:item(n).name}));
  const plan={items,runId:randomUUID(),mode:'readonly',environment:'test'};
  let stop=false,sent=0;
  const options={dir,session:{},stopped:new Map(),evidence:new Map(),shouldStop:()=>stop,
    fetchImpl:async()=>{
      if(++sent===1) {
        stop=true;
        throw new DOMException('not-public','TimeoutError');
      }
      return Response.json(ok({balance:'0'}).body);
    }};
  const first=await runDashboard(plan,options);
  assert.equal(first.rows.length,1);
  assert.equal(first.rows[0].requestCount,1);
  assert.equal(first.rows[0].status,'blocked');
  assert.match(first.rows[0].reason,/超时.*手动停止.*未.*健康检查/);
  assert.equal(first.evidence.get(items[0].id).length,1);
  assert.equal(options.stopped.has('wallet'),false);
  stop=false;
  const next=await runDashboard(plan,{...options,offset:1});
  assert.equal(next.rows[0].status,'passed');
  assert.equal(sent,2);
});
