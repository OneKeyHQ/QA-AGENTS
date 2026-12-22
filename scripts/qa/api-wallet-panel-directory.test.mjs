import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {tsImport} from 'tsx/esm/api';
import {runDashboard} from '../../src/tests/api/dashboard-run.mjs';
import {networks} from '../../src/tests/api/modules/wallet-networks.mjs';

export const displayName='生产面板 Wallet 动态目录前置';
const {getTestRegistry}=await tsImport('../../src/dashboard/test-registry.ts',import.meta.url);
const {createApiPlanner}=await tsImport('../../src/dashboard/api-plan.ts',import.meta.url);
const planner=await createApiPlanner(await getTestRegistry('api'));
const id=n=>'API-WALLET-'+String(n).padStart(3,'0');
const idle={queue:[],currentIndex:0,running:false};
const input=(numbers,environment='production')=>({action:'run',environment,mode:'readonly',cases:numbers.map(id)});
function confirm(selection,state=idle) {
  const preview=planner.preview(selection,state);
  return planner.consume({...selection,token:preview.token},state);
}
const directory='/wallet/v1/network/list/all';
const list=networks.map(n=>({id:n.networkId,name:n.name,isTestnet:false,status:'LISTED'}));
const ok=data=>Response.json({code:0,message:'ok',data});
async function setup(t,reply) {
  const dir=await mkdtemp(join(tmpdir(),'wallet-panel-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[],stopped=new Map(),session={},evidence=new Map();
  const fetchImpl=async(url,init)=>{
    calls.push({path:url.pathname,params:init.body?JSON.parse(init.body):Object.fromEntries(url.searchParams)});
    if (url.pathname===directory) return reply();
    if (url.pathname.endsWith('/health')) return ok('ok');
    return ok({balance:'0',isValid:true});
  };
  return {calls,options:{dir,fetchImpl,stopped,session,evidence}};
}

test('仅生产网络查询需要只读目录前置，预览不改变编号、排序或构建数',()=>{
  for (const numbers of [[306],[13],[14],[15],[306,11]]) {
    const selection=input(numbers);
    const preview=planner.preview(selection,idle);
    assert.match(preview.description,/API-WALLET-011/);
    assert.deepEqual(preview.cases,selection.cases);
    assert.equal(preview.builds,0);
  }
  for (const item of [input([306],'test'),input([11,306]),input([1,12]),input([210,218])]) {
    assert.doesNotMatch(planner.preview(item,idle).description,/API-WALLET-011/);
  }
});

test('手选和倒序目录只读一次，自动过滤单链、批量和聚合，保留目录原始结论',async t=>{
  const data=list.filter(n=>n.id!=='evm--100').map(n=>n.id==='evm--61'?{...n,status:'TRASH'}:n);
  for (const numbers of [[306,13,14,15,322],[306,13,14,15,322,11],[11,306,13,14,15,322]]) {
    const {calls,options}=await setup(t,()=>ok(data));
    const plan=confirm(input(numbers));
    const {rows,walletDirectory}=await runDashboard(plan,options);
    assert.deepEqual(rows.map(r=>r.id),plan.cases);
    assert.equal(calls[0].path,directory);
    assert.equal(calls.filter(c=>c.path===directory).length,1);
    assert.ok(!JSON.stringify(calls).match(/"(evm--61|evm--100)"/));
    assert.ok(calls.some(c=>c.params.networkIdList?.includes('evm--1')));
    assert.ok(calls.some(c=>c.params.allNetworkAccounts?.some(a=>a.networkId==='ada--0')));
    const byId=n=>rows.find(r=>r.id===id(n));
    assert.equal(byId(306).status,'skipped');
    assert.equal(byId(306).requestCount,0);
    assert.equal(byId(322).status,'passed');
    const record=numbers.includes(11)?byId(11):walletDirectory;
    assert.equal(record.status,'skipped');
    assert.equal(record.requestCount,1);
    assert.equal(rows.reduce((sum,r)=>sum+r.requestCount,0)+(walletDirectory?.requestCount??0),calls.length);
  }
});

test('目录异常保留前置证据，阻塞网络依赖，独立健康检查仍可访问',async t=>{
  for (const selected of [false,true]) {
    const {options,calls}=await setup(t,()=>Response.json({code:0,data:[],apiKey:'private-token'},{status:503}));
    const plan=confirm(input([306,13,1,...(selected?[11]:[])]));
    const {rows,evidence,walletDirectory}=await runDashboard(plan,options);
    assert.deepEqual(calls.map(c=>c.path),[directory,'/wallet/v1/health']);
    assert.deepEqual(rows.slice(0,3).map(r=>[r.status,r.requestCount]),[['blocked',0],['blocked',0],['passed',1]]);
    const record=selected?rows[3]:walletDirectory;
    assert.equal(record.status,'failed');
    assert.match(record.reason,/503/);
    assert.equal(evidence.size,1);
    const [trace]=evidence.get(selected?id(11):id(306));
    assert.equal(trace.path,directory);
    assert.equal(trace.status,503);
    const saved=JSON.parse(await readFile(join(options.dir,'dashboard',plan.runId+'.json'),'utf8'));
    assert.deepEqual(saved.walletDirectory,walletDirectory);
    assert.doesNotMatch(JSON.stringify(saved),/private-token/);
    assert.match(trace.body,/已脱敏/);
  }
});

test('结构可信的新增预警保留目录结论，新增链不会自动进入请求',async t=>{
  const data=list.filter(n=>n.id!=='evm--61').concat({...list[0],id:'evm--999999999'});
  const {options,calls}=await setup(t,()=>ok(data));
  const {rows,walletDirectory}=await runDashboard(confirm(input([306,322,13])),options);
  assert.equal(walletDirectory.status,'failed');
  assert.match(walletDirectory.reason,/新增/);
  assert.deepEqual(rows.slice(0,2).map(r=>r.status),['skipped','passed']);
  assert.equal(calls.length,3);
  assert.doesNotMatch(JSON.stringify(calls),/"(evm--61|evm--999999999)"/);
});

test('单独选择预设跳过网络或服务暂停时，不补发任何前置请求',async t=>{
  const {options,calls}=await setup(t,()=>ok(list));
  const skipped=await runDashboard(confirm(input([210,218])),options);
  assert.ok(skipped.rows.every(r=>r.status==='skipped' && !r.requestCount));
  options.stopped.set('wallet','访问受限');
  const paused=await runDashboard(confirm(input([306,15])),{...options,session:{}});
  assert.ok(paused.rows.every(r=>r.status==='blocked' && !r.requestCount));
  assert.equal(calls.length,0);
});

test('继续与重启重新确认目录，只更新本段网络，旧结果和编号保持不变',async t=>{
  const {options,calls}=await setup(t,()=>ok(calls.length===1 ? list : list.filter(n=>n.id!=='evm--61')));
  const selection={...input([11,306]),mode:'standard'};
  const full=confirm(selection);
  let stop=false;
  const first=await runDashboard(full,{...options,shouldStop:()=>stop,onResult:()=>{stop=true;}});
  assert.deepEqual(first.rows.map(r=>r.id),[id(11)]);
  const state={queue:full.items,currentIndex:1,running:false,apiRun:full};
  const resume={...selection,action:'resume'};
  assert.match(planner.preview(resume,state).description,/额外.*API-WALLET-011/);
  const later=await runDashboard(confirm(resume,state),{...options,offset:1});
  assert.deepEqual(later.rows.map(r=>[r.id,r.status,r.requestCount]),[[id(306),'skipped',0]]);
  const restart=confirm({...selection,action:'restart'},state);
  const again=await runDashboard(restart,{...options,session:{},stopped:new Map()});
  assert.notEqual(full.runId,restart.runId);
  assert.deepEqual(again.rows.map(r=>r.id),selection.cases);
  assert.equal(first.rows[0].status,'passed');
  assert.deepEqual(calls.map(c=>c.path),[directory,directory,directory]);
});

test('目录在途停止时不消费目标用例，前置证据独立保存，继续后重新核对',async t=>{
  let stop=false;
  const {options,calls}=await setup(t,()=>{
    if (calls.length>1) return ok(list);
    stop=true;
    return Response.json({apiKey:'private-token'},{status:503});
  });
  const selection=input([306]);
  const full=confirm(selection);
  const first=await runDashboard(full,{...options,shouldStop:()=>stop});
  assert.deepEqual(first.rows,[]);
  const dest=join(options.dir,'dashboard');
  const [name]=await readdir(dest);
  const record=JSON.parse(await readFile(join(dest,name),'utf8'));
  assert.equal(record.walletDirectory.traces[0].status,503);
  assert.doesNotMatch(JSON.stringify(record),/private-token/);
  stop=false;
  const resume=confirm({...selection,action:'resume'},{queue:full.items,currentIndex:0,running:false,apiRun:full});
  const second=await runDashboard(resume,options);
  assert.deepEqual(second.rows.map(r=>[r.id,r.status,r.requestCount]),[[id(306),'passed',1]]);
  assert.deepEqual(calls.map(c=>c.path),[directory,directory,'/wallet/v1/account/get-account']);
  assert.equal((await readdir(dest)).length,2);
});
