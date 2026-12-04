import test from 'node:test';import assert from 'node:assert/strict';
import {runAgenticBatch} from '../agentic-batch.mjs';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {createAgentDecider} from '../agentic-model.mjs';
const action=id=>({skill:id,args:{}}),passed={status:'passed',steps:[{name:'fixed assertion and restore',status:'passed',detail:'real proof'}]};
const task=(id,run=async()=>passed)=>({id,sourceId:id,name:id,run});
const base={observe:async()=>({engine:'native'})};
test('only trusted full evidence passes; ordinary failures continue to independent scenarios',async()=>{
 const r=await runAgenticBatch({...base,tasks:[task('A'),task('B',async()=>({status:'failed',steps:[{status:'failed',detail:'wrong'}]})),task('C')],decide:async()=>({actions:['A','B','C'].map(action),finish:true})});
 assert.equal(r.passed,2);assert.equal(r.failed,1);assert.equal(r.status,'failed');assert.equal(r.notRun.length,0);
});
test('whole batch validates before mutation; no trading, foreign arguments, repeats or fabricated results',async()=>{
 let touched=0;
 for(const decision of [{actions:[action('A'),action('submit_order')]},{actions:[{skill:'A',args:{expect:'pass'}}]},{actions:[action('A'),action('A')]},{actions:[action('A')],results:[passed]}]){
  const r=await runAgenticBatch({...base,tasks:[task('A',async()=>{touched++;return passed;})],decide:async()=>decision});assert.equal(r.passed,0);assert.equal(r.notRun.length,1);
 }
 assert.equal(touched,0);
});
test('partial, missing, legacy skipped and incomplete rows cannot be reported as full passes',async()=>{
 for(const result of [{status:'passed',steps:[]},{...passed,steps:[{status:'passed',detail:'SKIP: missing'}]},{...passed,rowResults:[{status:'passed',complete:false}]}]){
  const r=await runAgenticBatch({...base,tasks:[task('A',async()=>result)],decide:async()=>({actions:[action('A')],finish:true})});assert.equal(r.passed,0);assert.equal(r.skipped,1);
 }
});
test('restoration failure stops later UI, cache reruns all fixed assertions without requesting AI',async()=>{
 let touched=0;
 const r=await runAgenticBatch({...base,tasks:[task('A',async()=>({...passed,fatalRestore:true,status:'failed'})),task('B',async()=>{touched++;return passed;})],cachedActions:['A','B'].map(action),decide:async()=>{throw Error('No model');}});
 assert.equal(r.fatalRestore,true);assert.equal(r.notRun.length,1);assert.equal(touched,0);
 const cached=await runAgenticBatch({...base,tasks:[task('A',async()=>{touched++;return passed;})],cachedActions:[action('A')],decide:async()=>{throw Error('No model');}});
 assert.equal(touched,1);assert.equal(cached.modelCalls,0);assert.equal(cached.status,'passed');
});
test('early finish and exhausted budgets leave explicit unexecuted scenarios',async()=>{
 const r=await runAgenticBatch({...base,tasks:[task('A'),task('B')],decide:async()=>({actions:[action('A')],finish:true})});assert.equal(r.status,'skipped');assert.equal(r.notRun[0].id,'B');
 const timed=await runAgenticBatch({...base,tasks:[task('A')],timeout:-1,decide:async()=>{throw Error('Must not request');}});assert.equal(timed.notRun.length,1);assert.match(timed.error,/budget/);
});
test('a changed identity after the final scenario invalidates its result and cache eligibility',async()=>{
 let checks=0;
 const r=await runAgenticBatch({...base,tasks:[task('A')],guard:async()=>{if(++checks===3)throw Object.assign(Error('account changed'),{fatalRestore:true});},decide:async()=>({actions:[action('A')],finish:true})});
 assert.equal(r.status,'failed');assert.equal(r.passed,0);assert.equal(r.fatalRestore,true);
});


test('a stop signal waits for active restoration and guard, then leaves later scenarios unexecuted',async()=>{
 const controller=new AbortController(),events=[];
 const r=await runAgenticBatch({...base,signal:controller.signal,tasks:[task('A',async()=>{
  controller.abort();events.push('asserted');await Promise.resolve();events.push('restored');return passed;
 }),task('B',async()=>{throw Error('must not touch later UI');})],
 guard:async()=>{events.push('guard');},decide:async()=>({actions:['A','B'].map(action),finish:true})});
 assert.equal(r.stopped,true);assert.equal(r.passed,1);assert.equal(r.notRun.length,1);assert.equal(r.notRun[0].id,'B');
 assert.deepEqual(events.slice(-3),['asserted','restored','guard']);assert.equal(r.fatalRestore,false);
});

test('AI provider and corrupt cache are rejected before navigation mutates the picker',async()=>{
 const source=readFileSync(new URL('../agentic-regression.mjs',import.meta.url),'utf8').split('export async function runAgenticRegression')[1];
 for(const kind of ['provider','cache']){
  let navigated=0;
  const run=vm.runInNewContext('(async function runAgenticRegression'+source+')',{
   REGRESSION_ID:'AI',RESULTS_DIR:'/tmp',resolve,createHash,randomUUID,assert,JSON,AbortController,
   mkdirSync:()=>{},writeFileSync:()=>{},readFileSync:()=>'{invalid',existsSync:()=>kind==='cache',
   createStepTracker:()=>({}),loadAgenticCatalog:async()=>({tasks:[{id:'A'}],excluded:[]}),desktopConfigRequestHeaders:async()=>({}),
   pairPopover:()=>({count:async()=>1,locator:()=>({inputValue:async()=> 'BTC'})}),
   safeStep:async(_p,_t,_name,work)=>{await work();return true;},
   PerpsPage:class{async navigate(){navigated++;}},snapshotFinancialState:async()=>({account:'0x'+'1'.repeat(40)}),snapshotSelectorPreferences:async()=>({}),
   sourceFingerprint:()=> 'source',createAgentDecider,runAgenticBatch,process:{once(){},removeListener(){}},
  });
  await assert.rejects(run({}, {env:{PERPS_AGENT_PROVIDER:'unsupported'}}),kind==='cache'?e=>e.name==='SyntaxError':/Unsupported agent provider/);
  assert.equal(navigated,0,`${kind} must be validated before any navigation`);
 }
});
