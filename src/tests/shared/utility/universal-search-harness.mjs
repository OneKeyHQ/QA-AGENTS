import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createStepTracker,safeStep} from '../../helpers/components.mjs';
import {RESULTS_DIR} from '../../helpers/constants.mjs';
import {assertTargetPage} from '../../helpers/platform-session.mjs';
import {assertNoSearchApproval,unlockSearchWalletIfNeeded} from './universal-search-platform.mjs';
import {UniversalSearchPage} from './universal-search-page.mjs';
import {SearchSampleUnavailable} from './universal-search-contract.mjs';
export function searchFixtureConfig(config={},env=process.env){
  let fixtures={};
  if(env.UNIVERSAL_SEARCH_FIXTURES){fixtures=JSON.parse(readFileSync(resolve(env.UNIVERSAL_SEARCH_FIXTURES),'utf8'));}
  const accountIndependentOnly=env.UNIVERSAL_SEARCH_ACCOUNT_INDEPENDENT_ONLY==='1';
  return {...fixtures,...config,accountIndependentOnly,allowAccountSwitch:!accountIndependentOnly&&env.UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH==='1',isolated:env.UNIVERSAL_SEARCH_ISOLATED==='1',allowLocalPreferences:env.UNIVERSAL_SEARCH_ALLOW_LOCAL_PREFERENCES==='1'};
}
export function createSearchHarness({prefix,platform='desktop',triggerFn,resetToHome,config={},screenshotDir=resolve(process.env.UNIVERSAL_SEARCH_EVIDENCE_DIR??resolve(RESULTS_DIR,'universal-search')),groups,env=process.env,source='confirmed Universal Search 2026-11-30',sourceFile}){
  const configured=searchFixtureConfig(config,env),cache=new WeakMap();
  const sourceSha256=sourceFile?createHash('sha256').update(readFileSync(new URL('../../../../'+sourceFile,import.meta.url))).digest('hex'):undefined;
  screenshotDir=resolve(env.UNIVERSAL_SEARCH_EVIDENCE_DIR??screenshotDir);
  async function setup(page){
    if(!cache.has(page)){
      assertTargetPage(page,platform,env);
      cache.set(page,{canRun:true,shouldSkip:()=>false});
    }
    return cache.get(page);
  }
  const testCases=groups.map(group=>({id:group.id??`${prefix}-${group.code}`,name:group.name,fn:async page=>{
    const t=createStepTracker(group.id??`${prefix}-${group.code}`),ui=new UniversalSearchPage(page,{platform,triggerFn,resetToHome,config:configured,env});
    ui.testId=t.testId;ui.screenshotDir=screenshotDir;
    let before,fatalRestore=false;
    const step=async(name,fn)=>{
      if(fatalRestore)throw Object.assign(Error('Earlier restoration failed; later UI steps stopped'),{fatalRestore:true});
      let result;
      try{result=await fn();}
      catch(error){
        if(error.fatalRestore){fatalRestore=true;await safeStep(page,t,name,async()=>{throw error},screenshotDir);throw error;}
        if(error instanceof SearchSampleUnavailable||error.code==='UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'){t.skip(name,error.message);return undefined;}
        await safeStep(page,t,name,async()=>{throw error},screenshotDir);return undefined;
      }
      await safeStep(page,t,name,async()=>typeof result==='string'?result:'完成实际操作与断言',screenshotDir);
      return result;
    };
    try{
      await setup(page);
      await assertNoSearchApproval(page);await unlockSearchWalletIfNeeded(page);
      before=await ui.snapshot();
      if(!before.navigation||before.navigation.depth>0||before.navigation.path?.some(n=>/detail|urlaccount/i.test(n))){before=undefined;throw new SearchSampleUnavailable('Start from a readable main tab root; deep navigation cannot yet be restored by this search batch');}
      const ready=await step('前置：确认平台与独立搜索入口',async()=>{
        assertTargetPage(page,platform,env);if(resetToHome)await resetToHome(page);
        if(!before.wallet)before.wallet=await ui.walletContext();
        if(group.requiresAccount&&(!configured.allowAccountSwitch||!before.wallet))throw new SearchSampleUnavailable('This account scenario requires this batch account authorization and independently readable original identity');
        await ui.open();return `${platform} / 不执行交易或授权`;
      });
      if(ready!==undefined)await group.run(ui,step,configured);
    }catch(error){if(error.fatalRestore){fatalRestore=true;if(!t.errors.length)await safeStep(page,t,'用例安全前置',async()=>{throw error},screenshotDir);}else await step('用例执行',async()=>{throw error});}
    finally{
      if(!before)ui.dispose();
      if(before){const restored=await safeStep(page,t,'恢复原入口、查询、账户与网络并读回',async()=>{await ui.restore(before);return '本轮修改的可见上下文恢复'},screenshotDir);fatalRestore=fatalRestore||!restored;}
    }
    return {...t.result(),fatalRestore,source,...(sourceFile?{sourceFile,sourceSha256}:{}),coverageClaim:'仅实际完成的断言；缺样本和未验证均不计完整通过'};
  }}));
  return {testCases,setup};
}
