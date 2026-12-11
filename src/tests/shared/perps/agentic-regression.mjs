import {isDeepStrictEqual} from 'node:util';
import {snapshotSelectorPreferences,restoreSelectorPreferences} from './selector-preferences.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {loadAgenticCatalog,sourceFingerprint} from './agentic-catalog.mjs';
import {runAgenticBatch} from './agentic-batch.mjs';
import {createAgentDecider} from './agentic-model.mjs';
import {snapshotFinancialState} from './order-observation.mjs';
import {desktopConfigRequestHeaders} from './desktop-config-headers.mjs';
import {createStepTracker,safeStep} from '../../helpers/components.mjs';
import {RESULTS_DIR} from '../../helpers/constants.mjs';
import {PerpsPage} from '../../helpers/pages/perps.mjs';
import {mode} from './non-order-ui.mjs';
import {locator,currentPair,pairPopover,searchPairs,closePairs} from '../../helpers/perps-ui.mjs';
export const REGRESSION_ID='PERPS-AGENTIC-REGRESSION-001';
export async function runAgenticRegression(page,{env=process.env}={}) {
  const t=createStepTracker(REGRESSION_ID),directory=resolve(RESULTS_DIR,'perps-agentic-regression',`${Date.now()}-${randomUUID().slice(0,8)}`);
  mkdirSync(directory,{recursive:true});
  const scope=env.PERPS_AGENT_SCOPE??'public';
  if(scope==='account')assert.match(env.PERPS_AGENT_ACCOUNT??'',/^0x[\da-f]{40}$/iu,'Explicit batch observation account required');
  const modules=env.PERPS_AGENT_MODULES?.split(',').filter(Boolean);
  const skills=env.PERPS_AGENT_SKILLS===undefined?undefined:env.PERPS_AGENT_SKILLS.split(',').filter(Boolean);
  const {tasks,excluded}=await loadAgenticCatalog(page,{scope,modules,skills});
  const metadata=await desktopConfigRequestHeaders(page);let identity,financialBaseline,selectorBaseline;
  const fingerprint=createHash('sha256').update(sourceFingerprint()+JSON.stringify({scope,ids:tasks.map(s=>s.id),metadata})).digest('hex');
  const cachePath=resolve(RESULTS_DIR,'perps-agentic-regression',`cache-${scope}-${createHash('sha256').update(tasks.map(s=>s.id).join()).digest('hex').slice(0,12)}.json`);
  let cachedActions;
  if(env.PERPS_AGENT_CACHE!=='0'&&existsSync(cachePath)){const c=JSON.parse(readFileSync(cachePath));if(c.fingerprint===fingerprint)cachedActions=c.actions;}
  const persist=(path,value)=>writeFileSync(resolve(directory,path),JSON.stringify(value,null,2),{mode:0o600});
  persist('scope.json',{scope,fingerprint,tasks:tasks.map(({run,...s})=>s),excluded});
  const decide=tasks.length?createAgentDecider({directory,env}):undefined;
  const pickerWasOpen=await pairPopover(page).count()>0,queryBefore=pickerWasOpen?await pairPopover(page).locator('input').inputValue():'';
  const digest=value=>createHash('sha256').update(value.toLowerCase()).digest('hex');
  const ready=await safeStep(page,t,'前置：固定本批范围、构建与身份保护',async()=>{
    await new PerpsPage(page).navigate();
    financialBaseline=await snapshotFinancialState(page);selectorBaseline=await snapshotSelectorPreferences(page);
    const {account}=financialBaseline;assert.match(account,/^0x[\da-f]{40}$/iu);
    if(scope==='account')assert.equal(account.toLowerCase(),env.PERPS_AGENT_ACCOUNT.toLowerCase(),'Explicit batch account must match UI');
    identity=digest(account);return `${tasks.length}个可执行技能；${excluded.length}个明确排除项；账户数据不发送模型`;
  },directory);
  let batch;
  if(ready&&tasks.length){
    const guard=async()=>{
      const state=await snapshotFinancialState(page);
      if(digest(state.account)!==identity)throw Object.assign(Error('Perps account changed; stop UI, do not restore another account'),{fatalRestore:true});
      if(!isDeepStrictEqual(state,financialBaseline))throw Object.assign(Error('Financial baseline no longer matches; stop UI without attributing the cause'),{fatalRestore:true});
    };
    const stop=new AbortController(),onStop=()=>stop.abort();
    process.once('SIGINT',onStop);process.once('SIGTERM',onStop);
    try {batch=await runAgenticBatch({tasks,cachedActions,signal:stop.signal,decide,guard,
      observe:async()=>({engine:(await locator(page,'perps.chart.engine').innerText()).includes('TradingView')?'tradingView':'native',market:await currentPair(page),orderMode:await mode(page),pickerOpen:await pairPopover(page).count()>0}),
      onEvent:event=>{
        if(event.type==='action')console.log(`AI_SCENARIO ${event.action.skill}`);
        if(event.type==='result'){
          persist(`${event.result.skill}.json`,event.result);console.log(`AI_SCENARIO_RESULT ${event.result.skill} ${event.result.status}`);
          t.add(`${event.result.sourceId} ${event.result.manualIds.join(',')}`,event.result.status,event.result.error??`${event.result.steps?.length??0}个原始步骤；保留全部断言与恢复结果`);
        }
      }});
    } finally {process.removeListener('SIGINT',onStop);process.removeListener('SIGTERM',onStop);}
    for(const item of batch.notRun)t.skip(`未执行 ${item.id}`,item.reason);
    if(batch.error){if(batch.stopped)t.skip('测试队列已停止',batch.error);else t.add('AI编排队列','failed',batch.error);}
    if(batch.fatalRestore)t.add('恢复安全边界','failed','恢复或身份保护失败，已停止后续UI队列');

  }else if(!tasks.length)t.skip('本批无可执行技能','范围中的场景均被授权或账户前置排除');
  let contextRestored=false;
  if(ready&&selectorBaseline&&!batch?.fatalRestore)contextRestored=await safeStep(page,t,'恢复本批原搜索上下文并核对金融基线',async()=>{
    assert.ok(isDeepStrictEqual(await snapshotFinancialState(page),financialBaseline),'Refuse context writes after financial baseline changed');
    await restoreSelectorPreferences(page,selectorBaseline);await searchPairs(page,queryBefore);if(!pickerWasOpen)await closePairs(page);
    assert.deepEqual(await snapshotSelectorPreferences(page),selectorBaseline,'Independent batch selector restoration');
    assert.equal(await pairPopover(page).count()>0,pickerWasOpen,'Original picker open state restored');
    if(pickerWasOpen)assert.equal(await pairPopover(page).locator('input').inputValue(),queryBefore,'Original picker query restored');
    assert.ok(isDeepStrictEqual(await snapshotFinancialState(page),financialBaseline),'Financial baseline unchanged after context restoration');
    return '原分类、排序、输入与开闭状态恢复；完整金融基线前后独立一致';
  },directory);
  if(batch?.status==='passed'&&!batch.notRun.length&&contextRestored)writeFileSync(cachePath,JSON.stringify({fingerprint,actions:batch.actions},null,2),{mode:0o600});
  const result={...t.result(),fatalRestore:Boolean(batch?.fatalRestore||(ready&&!contextRestored)),batch,excluded,evidenceDirectory:directory,sourceFingerprint:fingerprint,context:{version:metadata['X-Onekey-Request-Version'],build:metadata['X-Onekey-Request-Build-Number']},
    coverageClaim:'编排入口不增加原手动用例覆盖；按sourceId/manualIds聚合，partial/skipped/blocked/notRun不算完整通过'};
  persist('result.json',result);console.log(`AI_BATCH_RESULT ${resolve(directory,'result.json')}`);return result;
}
