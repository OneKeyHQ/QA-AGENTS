import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, cp, mkdir, symlink, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { tsImport } from 'tsx/esm/api';

export const displayName='接口面板依赖更新与确认隔离';

async function panel(t) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'qa-api-sync-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all([
    ...['src/dashboard','src/tests/api','src/tests/helpers','package.json'].map(p=>cp(resolve(p),join(root,p),{recursive:true})),
    symlink(await realpath(resolve('node_modules')),join(root,'node_modules'),'dir'),mkdir(join(root,'shared')),
  ]);
  const client=globalThis.fetch;
  const calls=[];
  let release;
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push([url.hostname,url.pathname,url.searchParams.get('symbol')]);
    if (url.searchParams.get('symbol')==='wait') await new Promise(resolve=>{release=resolve;});
    return Response.json({code:0});
  });
  const {server}=await tsImport(pathToFileURL(join(root,'src/dashboard/server.ts')).href,import.meta.url);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{release?.();server.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  async function call(route,body,status=200) {
    const res=await client(origin+'/api/'+route,body===undefined?{}:{
      method:'POST', headers:{origin,'content-type':'application/json'},body:JSON.stringify(body),
    });
    const data=await res.json();
    assert.equal(res.status,status,route+' '+(data.error??''));
    return data;
  }
  const file=join(root,'src/tests/api/modules/earn.mjs');
  const source=await readFile(file,'utf8');
  const add=(symbol,module='defi',status='passed')=>writeFile(file,source+
    "\ncases.push({...cases[2],id:'API-DEFI-SYNC-PROBE',module:'"+module+"',name:'只读样本',sourceIds:[],"+
    "query:{...cases[2].query,symbol:'"+symbol+"'},check:()=>({status:'"+status+"',reason:'验证规则'})});\n");
  async function until(predicate) {
    for (let i=0;i<250;i++) {
      const state=await call('run-state');
      if (predicate(state)) return state;
      await delay(10);
    }
    assert.fail('队列未到达预期状态');
  }
  return {root,add,call,calls,release:()=>release(),until,restore:()=>writeFile(file,source),
    invalid:()=>writeFile(file,source+'\ncases.push(cases[0]);')};
}

const sample='API-DEFI-SYNC-PROBE';
const ids=groups=>groups.flatMap(g=>g.cases.map(c=>c.id));
const input={action:'run',mode:'readonly',environment:'test',cases:[sample]};
const daily={action:'run',mode:'daily',environment:'production',cases:[]};

test('正在运行的服务自动发现依赖增删、参数与断言变化，旧确认失效，未授权模块不自动巡检',async t=>{
  const {call,add,restore,invalid,calls,until}=await panel(t);
  const initial=await call('api-sync?version=');
  assert.deepEqual(await call('api-sync?version='+initial.version),{version:initial.version});
  const original=await call('api-preview',daily);
  await add('first');
  const [changed,registry,options]=await Promise.all([
    call('api-sync?version='+initial.version),call('tests?platform=api'),call('api-options'),
  ]);
  assert.notEqual(changed.version,initial.version);
  assert.deepEqual(registry,changed.groups);
  assert.deepEqual(options,changed.options);
  const previousIds=new Set(ids(initial.groups));
  assert.deepEqual(ids(registry).filter(id=>!previousIds.has(id)),[sample]);
  assert.deepEqual(options.dailyIds.filter(id=>!original.cases.includes(id)),[sample]);
  assert.equal(options.dailyIds.filter(id=>id===sample).length,1);
  const added=await call('api-preview',daily);
  assert.equal(added.builds,original.builds);
  assert.equal(added.modules.defi,original.modules.defi+1);
  await call('api-preview',{...input,version:initial.version},400);
  const old=await call('api-preview',{...input,version:changed.version});
  await add('other','defi','failed');
  await call('run?readOnly=1',{...input,token:old.token},400);
  assert.equal(calls.length,0);
  const fresh=await call('api-sync?version='+changed.version);
  assert.notEqual(fresh.version,changed.version);
  const current=await call('api-preview',{...input,version:fresh.version});
  await call('run?readOnly=1',{...input,token:current.token});
  assert.equal((await until(s=>s.state==='finished')).queue[0].status,'failed');
  assert.deepEqual(calls,[['earn.onekeytest.com','/earn/v1/apy/history','other']]);

  await add('new','localprobe');
  const extra=await call('api-sync?version='+fresh.version);
  assert.ok(extra.groups.some(g=>g.cases.some(c=>c.id===sample && c.apiModule==='localprobe')));
  assert.deepEqual(extra.options.dailyIds,original.cases);
  assert.deepEqual((await call('api-preview',input)).modules,{localprobe:1});
  await invalid();
  await call('api-sync?version='+extra.version,undefined,409);
  await call('api-preview',input,400);
  await restore();
  const removed=await call('api-sync?version='+extra.version);
  assert.deepEqual(ids(removed.groups),ids(initial.groups));
  assert.deepEqual(removed.options.dailyIds,original.cases);
  await call('api-preview',input,400);
  assert.equal(calls.length,1);
});

test('执行中不切换代码，完成后刷新，旧队列不能直接重放',async t=>{
  const {call,add,release,calls,until}=await panel(t);
  await add('wait');
  const {version}=await call('api-sync?version=');
  const plan={...input,cases:[sample,'API-DEFI-004']};
  const preview=await call('api-preview',plan);
  await call('run?readOnly=1',{...plan,token:preview.token});
  await until(s=>s.running && calls.length===1);
  await call('reset',{},409);
  await add('next');
  assert.deepEqual(await call('api-sync?version='+version),{deferred:true});
  assert.equal((await call('api-sync?version=')).version,version);
  release();
  const state=await until(s=>s.state==='finished');
  assert.deepEqual(state.queue.map(c=>c.id),plan.cases);
  assert.equal(state.queue[0].status,'passed');
  assert.equal(calls.length,2);
  const next=await call('api-sync?version='+version);
  assert.notEqual(next.version,version);
  await call('api-preview',{...plan,action:'restart',version:next.version},400);
  assert.equal(calls.length,2);
});

test('已登记的新增 Borrow 只读项同时出现在面板和对应 CLI 分组，未登记操作不进入预设',async t=>{
  const {root,call,calls}=await panel(t);
  const dir=join(root,'src/tests/api');
  const file=join(dir,'modules/index.mjs');
  const source=await readFile(file,'utf8');
  const initial=await call('api-sync?version=');
  const id='API-BORROW-SYNC-PROBE';
  const path='/earn/v1/borrow/reserves';
  const sample={id,name:'储备查询样本',module:'borrow',path,sourceIds:[],
    query:{networkId:'sol--101',provider:'kamino',marketAddress:'A'.repeat(44)}};
  const fixture=source.replace('...utility,','...utility,{...'+JSON.stringify(sample)+
    ",check:()=>({status:'passed',reason:'本地样本'})},");
  await writeFile(file,fixture);
  await call('api-sync?version='+initial.version,undefined,409);
  await writeFile(file,fixture.replace('const permitted = new Map([',
    "const permitted = new Map([['"+path+"',['networkId','provider','marketAddress']],"));
  const changed=await call('api-sync?version='+initial.version);
  assert.equal(changed.options.dailyIds.filter(key=>key===id).length,1);
  assert.deepEqual(changed.options.dailyIds.filter(key=>key!==id),initial.options.dailyIds);
  assert.deepEqual((await call('api-preview',{...input,cases:[id]})).modules,{borrow:1});
  const {runDaily}=await import(pathToFileURL(join(dir,'daily.mjs')).href);
  const batch=await runDaily('borrow',{dir:join(root,'out'),environment:'production',pins:{}});
  const row=batch.rows.find(r=>r.id===id);
  assert.equal(row.status,'passed');
  assert.equal(batch.requests.filter(r=>r.route===id).length,1);
  assert.deepEqual(calls.at(-1),['earn.onekeycn.com',path,null]);
});
