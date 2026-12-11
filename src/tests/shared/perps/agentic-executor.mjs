// Bounded AI coordination. Only trusted adapters operate UI and produce proofs.
import assert from 'node:assert/strict';
export async function runAgenticGoal({goal,required,skills,observe,verify,decide,cachedActions,
  maxModelCalls=3,maxActions=20,timeout=180000,onEvent=()=>{},guard=async()=>{}}) {
  assert.ok(typeof goal==='string' && goal.length>0,'Goal required');
  assert.ok(required.length>0 && new Set(required).size===required.length,'Unique required checks');
  const proofs=new Map(),history=[],successful=[],started=Date.now(),deadline=started+timeout;
  let modelCalls=0,actionCount=0,cacheHit=false,lastError;
  const checkBudget=()=>{if(Date.now()>=deadline)throw Error('Agentic time budget exhausted');};
  function validateBatch(reply) {
    assert.ok(reply && typeof reply==='object' && !Array.isArray(reply),'Invalid AI response');
    assert.ok(Object.keys(reply).every(k=>['actions','finish'].includes(k)),'Unknown AI response fields');
    assert.ok(Array.isArray(reply.actions),'Invalid actions');
    assert.ok(reply.finish===undefined || typeof reply.finish==='boolean','Invalid finish flag');
    assert.ok(actionCount+reply.actions.length<=maxActions,'Action budget exhausted');
    for(const action of reply.actions) {
      assert.ok(action && Object.keys(action).every(k=>['skill','args'].includes(k)),'Invalid action fields');
      assert.ok(Object.hasOwn(skills,action.skill),`Unknown skill ${action.skill}`);
      assert.ok(action.args && typeof action.args==='object' && !Array.isArray(action.args),'Invalid action arguments');
      skills[action.skill].validate(action.args);
    }
  }
  async function execute(reply) {
    validateBatch(reply); // Entire batch checked before the first UI action.
    for(const action of reply.actions) {
      checkBudget();await guard();actionCount++;
      onEvent({type:'action',action,index:actionCount});
      let effect;
      try {effect=await skills[action.skill].run(action.args);}
      catch(error) {
        if(error.code!=='AGENTIC_LOCATOR_MISSING' || !skills[action.skill].retryable)throw error;
        lastError={skill:action.skill,category:'locator',message:'Verified UI entry unavailable'};
        onEvent({type:'locator-block',...lastError});return false;
      }
      await guard();
      successful.push(structuredClone(action));
      const event={action,effect};history.push(event);
      const evidence=await verify(event,history);
      assert.ok(Array.isArray(evidence),'Trusted verifier must return evidence');
      const ids=new Set();
      for(const proof of evidence) {
        assert.ok(required.includes(proof.id),`Unknown evidence ${proof.id}`);
        assert.ok(!ids.has(proof.id),`Duplicate evidence ${proof.id}`);ids.add(proof.id);
        assert.ok(typeof proof.detail==='string' && proof.detail.length>0,'Evidence detail required');
        if(!proofs.has(proof.id)) {
          const result={...proof,status:'passed',at:new Date().toISOString()};proofs.set(proof.id,result);
          onEvent({type:'check',...result});
        }
      }
      if(proofs.size===required.length)return true;
    }
    if(reply.finish)assert.equal(proofs.size,required.length,`AI finished with missing checks: ${required.filter(id=>!proofs.has(id)).join(', ')}`);
    return false;
  }
  if(cachedActions) {
    cacheHit=true;
    if(await execute({actions:cachedActions}))return result();
    cacheHit=false;onEvent({type:'cache-invalidated'});
  }
  while(modelCalls<maxModelCalls) {
    checkBudget();await guard();
    const state=await observe();modelCalls++;
    onEvent({type:'model-request',number:modelCalls});
    const reply=await decide({goal,required:[...required],remaining:required.filter(id=>!proofs.has(id)),state,
      skills:Object.entries(skills).map(([name,s])=>({name,description:s.description,input:s.input})),
      recent:history.slice(-5).map(e=>({action:e.action})),lastError,
      limits:{remainingActions:maxActions-actionCount,remainingMs:Math.max(0,deadline-Date.now())}});
    if(await execute(reply))return result();
  }
  throw Error(`Model-call budget exhausted; missing checks: ${required.filter(id=>!proofs.has(id)).join(', ')}`);
  function result(){return {status:'passed',checks:[...proofs.values()],actions:successful,modelCalls,actionCount,cacheHit,duration:Date.now()-started};}
}
