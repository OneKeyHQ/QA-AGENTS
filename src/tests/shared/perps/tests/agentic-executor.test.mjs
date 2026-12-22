import test from 'node:test';
import assert from 'node:assert/strict';
import * as executor from '../agentic-executor.mjs';

function fixture(overrides={}) {
  let selected=false,calls=0;
  return {goal:'Set public favorite and verify it',required:['star','list'],
    skills:{favorite:{validate:args=>{assert.deepEqual(Object.keys(args),['enabled']);assert.equal(typeof args.enabled,'boolean');},run:async args=>{selected=args.enabled;return {enabled:selected};}}},
    observe:async()=>({selected}),verify:async()=>selected?[{id:'star',detail:'solid'},{id:'list',detail:'fresh list'}]:[],
    decide:async()=>{calls++;return {actions:[{skill:'favorite',args:{enabled:true}}],finish:true};},
    ...overrides};
}
test('AI-selected actions still require all deterministic check results',async()=>{
  assert.equal(typeof executor.runAgenticGoal,'function');
  const result=await executor.runAgenticGoal(fixture());
  assert.equal(result.status,'passed');assert.equal(result.modelCalls,1);assert.equal(result.checks.length,2);
});
test('a premature model finish, forged check result or omitted assertion cannot pass',async()=>{
  for(const reply of [{actions:[],finish:true},{actions:[],finish:true,checks:[{id:'star',status:'passed'}]}])
    await assert.rejects(executor.runAgenticGoal(fixture({decide:async()=>reply})),/missing|Unknown|Invalid/i);
  await assert.rejects(executor.runAgenticGoal(fixture({verify:async()=>[{id:'star',detail:'solid'}]})),/missing/i);
});
test('validate the complete batch before any mutation and reject unknown/trading operations',async()=>{
  let mutated=0;
  for(const actions of [
    [{skill:'favorite',args:{enabled:true}},{skill:'submit_order',args:{}}],
    [{skill:'favorite',args:{enabled:true,address:'secret'}}],
  ]) {
    await assert.rejects(executor.runAgenticGoal(fixture({skills:{favorite:{validate:a=>assert.deepEqual(Object.keys(a),['enabled']),run:async()=>mutated++}},decide:async()=>({actions,finish:true})})));
  }
  assert.equal(mutated,0);
});
test('assertion failures stop immediately, never ask the model to repair the expected value',async()=>{
  let calls=0;
  await assert.rejects(executor.runAgenticGoal(fixture({decide:async()=>{calls++;return {actions:[{skill:'favorite',args:{enabled:true}}]};},verify:async()=>{assert.equal('wrong','expected');}})),/expected/);
  assert.equal(calls,1);
});
test('model/action budgets and duplicate/unknown evidence IDs are rejected',async()=>{
  await assert.rejects(executor.runAgenticGoal(fixture({maxModelCalls:1,decide:async()=>({actions:[],finish:false})})),/budget/i);
  await assert.rejects(executor.runAgenticGoal(fixture({maxActions:1,decide:async()=>({actions:[{skill:'favorite',args:{enabled:false}},{skill:'favorite',args:{enabled:true}}]})})),/budget/i);
  await assert.rejects(executor.runAgenticGoal(fixture({verify:async()=>[{id:'fake',detail:'invented'}]})),/Unknown/i);
  await assert.rejects(executor.runAgenticGoal(fixture({verify:async()=>[{id:'star',detail:'one'},{id:'star',detail:'duplicate'}]})),/Duplicate/i);
});
test('cached paths are revalidated and still run every real check without a model call',async()=>{
  const result=await executor.runAgenticGoal(fixture({cachedActions:[{skill:'favorite',args:{enabled:true}}],decide:async()=>{throw Error('No model needed');}}));
  assert.equal(result.status,'passed');assert.equal(result.modelCalls,0);assert.equal(result.cacheHit,true);
});

test('identity guard and exhausted time budget stop before any model or UI operation',async()=>{
 let touched=0;
 const decide=async()=>{touched++;throw Error('Must not request actions');};
 await assert.rejects(executor.runAgenticGoal(fixture({decide,guard:async()=>{throw Error('account changed');}})),/account changed/);
 await assert.rejects(executor.runAgenticGoal(fixture({decide,timeout:-1})),/time budget/);
 assert.equal(touched,0);
});
