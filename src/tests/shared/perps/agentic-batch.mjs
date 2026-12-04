// Scenario-level coordination: trusted skills execute their existing complete
// UI assertions and finally restoration. Model output is never a test result.
import assert from 'node:assert/strict';
import {mustStopAfterResult,summarizeCaseResults} from '../../helpers/execution-policy.mjs';
export async function runAgenticBatch({tasks,decide,observe,guard=async()=>{},cachedActions,
  onEvent=()=>{},signal,maxModelCalls=24,maxBatch=16,timeout=45*60*1000}) {
  assert.ok(tasks.length && new Set(tasks.map(t=>t.id)).size===tasks.length,'Unique nonempty scenario skills required');
  const allowed=new Map(tasks.map(t=>[t.id,t])),done=new Map(),actions=[],started=Date.now();
  let modelCalls=0,cacheHit=Boolean(cachedActions),fatalRestore=false;
  const remaining=()=>tasks.filter(t=>!done.has(t.id));
  const budget=()=>{if(signal?.aborted)throw Object.assign(Error('Scenario queue stopped after completed restoration; remaining scenarios not run'),{code:'PERPS_QUEUE_STOPPED'});if(Date.now()-started>=timeout)throw Error('AI scenario queue time budget exhausted');};
  function validate(reply,limit=maxBatch) {
    assert.ok(reply && Object.keys(reply).every(k=>['actions','finish'].includes(k)),'Unknown model response fields');
    assert.ok(Array.isArray(reply.actions)&&reply.actions.length>0&&reply.actions.length<=limit,'Invalid scenario batch size');
    assert.ok(reply.finish===undefined||typeof reply.finish==='boolean');
    const seen=new Set();
    for(const a of reply.actions) {
      assert.deepEqual(Object.keys(a).sort(),['args','skill']);
      assert.ok(allowed.has(a.skill)&&!done.has(a.skill)&&!seen.has(a.skill),'Unknown, blocked or repeated scenario skill');
      assert.deepEqual(a.args,{});seen.add(a.skill);
    }
  }
  async function execute(reply) {
    for(const action of reply.actions) {
      budget();await guard();const task=allowed.get(action.skill);
      onEvent({type:'action',action});const at=Date.now();let result;
      try {result=await task.run();}
      catch(e){result={status:e.code==='PERPS_SAMPLE_UNAVAILABLE'?'skipped':'failed',error:e.message,fatalRestore:Boolean(e.fatalRestore),steps:[]};}
      // The trusted script must provide actual step evidence. Missing, partial,
      // failed, legacy "SKIP:" and incomplete row results never become passes.
      if(!result||!['passed','failed','skipped'].includes(result.status))result={status:'failed',error:'Scenario returned no valid result',steps:[]};
      if(result.status==='passed'&&(task.complete===false||!result.steps?.length||result.steps.some(s=>s.status!=='passed'||/^SKIP:/u.test(s.detail??''))||result.rowResults?.some(r=>r.status!=='passed'||r.complete===false)))
        result={...result,status:'skipped',partial:true,error:'Missing or incomplete fixed assertion evidence'};
      if(result.steps?.some(s=>s.status==='failed'))result={...result,status:'failed'};
      try{await guard();}catch(e){result={...result,status:'failed',fatalRestore:true,error:e.message,steps:[...(result.steps??[]),{name:'恢复后身份核对',status:'failed',detail:e.message}]};}
      if(mustStopAfterResult(result))result={...result,status:'failed'};
      const record={...result,skill:task.id,sourceId:task.sourceId,manualIds:task.manualIds??[],duration:Date.now()-at};
      done.set(task.id,record);actions.push(action);onEvent({type:'result',result:record});
      if(mustStopAfterResult(record)){fatalRestore=true;return;}
    }
    if(reply.finish&&remaining().length)throw Error('AI finished with unexecuted scenarios');
  }
  let queueError;
  try {
    if(cachedActions){validate({actions:cachedActions},tasks.length);await execute({actions:cachedActions});}
    while(!fatalRestore&&remaining().length){
      budget();assert.ok(modelCalls<maxModelCalls,'AI scenario model-call budget exhausted');await guard();modelCalls++;
      const pending=remaining();
      const decision=await decide({goal:'逐项完成本批Desktop Perps非下单子场景。每个技能自带原业务断言与恢复；不得漏跑或重试已失败场景，不得创建或更改证据。按当前引擎及功能分组选择连续场景，每批最多16项。',
        required:tasks.map(t=>t.id),remaining:pending.map(t=>t.id),state:await observe(),
        skills:pending.map(t=>({name:t.id,description:t.name,input:{}})),
        limits:{remainingActions:Math.min(maxBatch,pending.length),remainingMs:timeout-(Date.now()-started)}});
      validate(decision);await execute(decision);
    }
  }catch(e){queueError=e.message;fatalRestore||=Boolean(e.fatalRestore);}
  const results=[...done.values()];const summary=summarizeCaseResults(results,tasks.length);
  return {...summary,fatalRestore:fatalRestore||summary.fatalRestore,results,actions,modelCalls,cacheHit,
    notRun:remaining().map(t=>({id:t.id,sourceId:t.sourceId,manualIds:t.manualIds??[],reason:queueError??'Earlier restoration failed'})),
    error:queueError,stopped:Boolean(signal?.aborted),duration:Date.now()-started};
}
