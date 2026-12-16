import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, realpath, rm, symlink, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { tsImport } from 'tsx/esm/api';

export const displayName='接口执行面板本机路由与队列';

// Run the real server against an empty project root. Only the test client can
// use HTTP to loopback. All application transports, including worker RPC, are fake.
test('preview, cancel, replay, stop, resume and evidence stay scoped to one API queue', {timeout:30000},async t=>{
  const root=await mkdtemp(join(tmpdir(),'qa-dashboard-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all([
    ...['src/dashboard','src/tests/api','src/tests/helpers','package.json','docs/qa/rules/swap-network-features.md']
      .map(path=>cp(resolve(path),join(root,path),{recursive:true})),
    symlink(await realpath(resolve('node_modules')),join(root,'node_modules'),'dir'),mkdir(join(root,'shared')),
  ]);
  const client=globalThis.fetch;
  let pause;
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {hostname,pathname}=new URL(url);
    calls.push([hostname,pathname,options.method]);
    if (pause) await pause;
    if (pathname.endsWith('/health')) return Response.json({code:0,message:'ok',data:'ok'});
    return Response.json({code:0,data:{},apiKey:'must-never-appear'});
  });
  const {server}=await tsImport(pathToFileURL(join(root,'src/dashboard/server.ts')).href,import.meta.url);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  async function request(route,data,expected=200,source=origin) {
    const response=await client(origin+'/api/'+route, data===undefined ? {} : {
      method:'POST',headers:{origin:source,'Content-Type':'application/json'},body:JSON.stringify(data),
    });
    const json=await response.json();
    assert.equal(response.status,expected,route+' '+(json.error??''));
    return json;
  }
  async function waitFor(predicate) {
    for (let i=0;i<400;i++) {
      const state=await request('run-state');
      if (predicate(state)) return state;
      await delay(10);
    }
    assert.fail('队列未按时到达预期状态');
  }
  const done=()=>waitFor(s=>s.state==='finished');
  const registry=await request('tests?platform=api');
  const registered=registry.flatMap(g=>g.cases);
  assert.equal(registered.length,new Set(registered.map(tc=>tc.id)).size);
  const defi=registered.filter(tc=>tc.apiModule==='defi').map(tc=>tc.id);
  assert.ok(defi.includes('API-DEFI-014'));
  assert.ok(registered.some(tc=>tc.id==='API-WALLET-015' && tc.readOnly));
  const options=await request('api-options');
  const wallet=registered.filter(tc=>tc.apiModule==='wallet').map(tc=>tc.id);
  const scheduled=registered.filter(c=>['borrow','swap','market','perps','wallet','defi'].includes(c.apiModule));
  assert.deepEqual(new Set(options.dailyIds),new Set(scheduled.map(c=>c.id)));
  assert.equal(options.dailyIds.length,scheduled.length);
  assert.deepEqual(options.dailyIds.slice(-wallet.length-defi.length),[...wallet,...defi]);
  const daily=await request('api-preview',{action:'run',mode:'daily',environment:'production',cases:[]});
  assert.deepEqual(daily.cases,options.dailyIds);
  assert.equal(daily.modules.wallet,wallet.length);
  assert.equal(daily.modules.defi,defi.length);
  assert.equal(daily.builds,scheduled.filter(c=>c.apiModule==='swap' && !c.skipBuild).length+1);
  assert.equal(calls.length,0);
  const input={action:'run',mode:'readonly',environment:'production',cases:['API-MARKET-013','API-WALLET-001']};
  await request('run',{cases:input.cases},409);
  await request('api-preview',input,403,'http://example.invalid');
  await request('api-preview',{...input,cases:[...input.cases,options.quoteIds[0]]},400);
  await request('checklists',{platform:'api',name:'bad',items:[{label:'manual',caseIds:[options.manual[0].id]}]},400);
  const preview=async p=>({...p,...await request('api-preview',p)});
  const canceled=await preview(input);
  const first=await preview(input);
  await request('run?readOnly=1',canceled,400);
  await request('run?readOnly=1',first,400);
  assert.equal(calls.length,0);
  let release;
  pause=new Promise(r=>{ release=r; });
  const {apiRun}=await request('run?readOnly=1',await preview(input));
  await waitFor(()=>calls.length===1);
  await request('stop',{});
  const stopping=await request('run-state');
  assert.equal(stopping.running,true);
  assert.equal(stopping.stopRequested,true);
  release();
  pause=null;
  const stopped=await waitFor(s=>s.state==='stopped');
  assert.equal(stopped.currentIndex,1);
  assert.equal(stopped.queue[1].status,'pending');
  assert.equal(stopped.queue[0].status,'failed');
  assert.equal(stopped.queue[0].evidence,true);
  assert.doesNotMatch(JSON.stringify(stopped),/must-never-appear|apiKey/);
  const detail='api-evidence?runId='+apiRun.runId+'&id='+input.cases[0];
  const {traces}=await request(detail);
  assert.match(traces[0].body,/已脱敏/);
  assert.doesNotMatch(JSON.stringify(traces),/must-never-appear/);
  await request('api-preview',{...input,action:'resume',environment:'test'},400);
  const resume=await preview({...input,action:'resume'});
  assert.deepEqual(resume.modules,{wallet:1});
  await request('resume?readOnly=1',resume);
  const finished=await done();
  assert.deepEqual(finished.queue.map(r=>r.status),['failed','passed']);
  assert.equal(finished.apiRun.runId,apiRun.runId);
  assert.deepEqual(calls.map(([host])=>host),['utility.onekeycn.com','wallet.onekeycn.com']);
  await request('restart',resume,400);
  await request('run',await preview({...input,mode:'quotes',environment:'test',cases:[]}));
  const quotes=await done();
  assert.deepEqual(quotes.queue.map(r=>r.id),options.quoteIds);
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1)[0],'swap.onekeytest.com');
  await request(detail,undefined,404);

  await request('run',await preview({...input,mode:'standard',environment:'test',cases:[options.quoteIds[0]]}));
  const swap=await done();
  assert.equal(swap.queue.length,1);
  assert.equal(swap.queue[0].requestCount,1);
  assert.equal(calls.length,4);
  assert.ok(calls.every(row=>row[2]==='GET'));
  const dir=join(root,'shared/results/api/daily');
  assert.equal((await readdir(dir)).some(f=>f.startsWith('latest-')||f==='running.lock'),false);
});
