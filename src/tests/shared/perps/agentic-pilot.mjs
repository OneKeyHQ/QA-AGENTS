import { favoriteStarState } from './favorite-state.mjs';
import { snapshotFinancialState } from './order-observation.mjs';
import { desktopConfigRequestHeaders } from './desktop-config-headers.mjs';
// Desktop pilot: approved manual goals are read at runtime; proofs stay in code.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { runAgenticGoal } from './agentic-executor.mjs';
import { createAgentDecider } from './agentic-model.mjs';
import { verifySelectorResults, collectSearchRows, revealSearchMarket } from './desktop-search-boundaries.mjs';
import { snapshotSelectorPreferences, restoreSelectorPreferences } from './selector-preferences.mjs';
import { snapshotNonOrderForm, restoreNonOrderForm } from './non-order-ui.mjs';
import { waitForFavoriteSync } from './favorite-sync.mjs';
import { markRestoreFailure } from './runtime.mjs';
import { locator, currentPair, openPairs, closePairs, pairPopover, clickPairTab, searchPairs, favoriteSnapshot, restoreFavorites, setFavorite } from '../../helpers/perps-ui.mjs';
import { PerpsPage } from '../../helpers/pages/perps.mjs';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { RESULTS_DIR } from '../../helpers/constants.mjs';

export const PILOT_ID='PERPS-AGENTIC-001';
const queries=['比特','以太','BTC',''];
const required=['SEARCH_ZH_BTC','SEARCH_ZH_ETH','ADD_STAR_LEFT','ADD_LIST','ADD_TOP','REOPEN_STAR','REMOVE_STAR','REMOVE_LIST','REMOVE_TOP'];
const root=resolve(import.meta.dirname,'../../../..');
function manualGoal() {
  const search=readFileSync(resolve(root,'docs/qa/testcases/cases/perps/2026-02-03_Perps-搜索功能.md'),'utf8');
  const favorites=readFileSync(resolve(root,'docs/qa/testcases/cases/perps/2026-01-20_Perps-收藏功能测试.md'),'utf8');
  const row=(text,scene)=>text.split('\n').find(line=>line.startsWith('|') && line.split('|')[2]?.trim()===scene);
  const chinese=row(search,'中文关键词'),add=row(favorites,'代币未收藏'),remove=row(favorites,'代币已收藏');
  assert.ok(chinese?.includes('BTC') && chinese.includes('ETH') && add?.includes('数量+1') && remove?.includes('数量-1'),
    'Confirmed manual rows changed or unavailable; review the fixed checks before running');
  return {goal:`执行Desktop Perps试点：${chinese}；${add}。使用BTC验证收藏、关闭并重新打开后保留、再取消收藏。${remove}中的取消行为在本试点使用BTC。只执行给定技能；所有预期由执行器核对。`,
    fingerprint:createHash('sha256').update(search+favorites).digest('hex')};
}
const publicTop=page=>page.locator('[data-rbd-droppable-id="favorites-bar"]:visible').locator('[data-rbd-draggable-id]');
const topNames=page=>publicTop(page).evaluateAll(es=>es.map(e=>e.innerText.split('\n')[0].trim()));
async function identity(page) {
  const {account}=await snapshotFinancialState(page);
  assert.match(account,/^0x[\da-f]{40}$/i,'Full active Perps account required for interference guard');
  return createHash('sha256').update(account.toLowerCase()).digest('hex');
}
async function nativeBtcRow(page,raw) {
  const row=await revealSearchMarket(page,{coin:'BTC',name:'BTC',spot:false},{raw});
  return row.evaluate((el,readStar)=>{
    const favoriteStarState=Function(`return (${readStar})`)();
    const star=el.querySelector('[data-testid="perp-already-favorite-icon-btn"]');
    const label=[...el.querySelectorAll('span')].find(e=>e.textContent.trim()==='BTC'&&!e.querySelector('span'));
    if(!star || !label)throw Error('BTC name/star UI evidence missing');
    const a=star.getBoundingClientRect(),b=label.getBoundingClientRect();
    return {selected:favoriteStarState(star.querySelector('svg')),
      starOnLeft:a.width>0 && a.height>0 && a.right<=b.left+1};
  },favoriteStarState.toString());
}
const favoriteKeys=items=>items.map(item=>`${item.id}:${item.name}`);
export async function runPerpsAgenticPilot(page,{env=process.env}={}) {
  const contract=manualGoal(),t=createStepTracker(PILOT_ID);
  const directory=resolve(RESULTS_DIR,'perps-agentic',`${Date.now()}-${randomUUID().slice(0,8)}`);
  mkdirSync(directory,{recursive:true});
  const build=await desktopConfigRequestHeaders(page);
  const events=[];let activeCatalog,before,form,preferences,originalQuery,wasOpen,account,pair,baseline,agentResult,epoch=0,addEpoch=-1,everClosedAfterAdd=false,reopenVerified=false,initialGuard=false,restoreError;
  const guard=async()=>{
    if(await identity(page)!==account || await currentPair(page)!==pair)
      throw Object.assign(Error('Wallet/market changed during local-preference pilot; stop UI and retain restore evidence'),{fatalRestore:true});
  };
  const ready=await safeStep(page,t,'前置：进入合约并记录可恢复基线',async()=>{
    await new PerpsPage(page).navigate();account=await identity(page);pair=await currentPair(page);initialGuard=true;
    form=await snapshotNonOrderForm(page);wasOpen=await pairPopover(page).count()>0;
    originalQuery=wasOpen?await pairPopover(page).locator('input').inputValue():'';
    preferences=await snapshotSelectorPreferences(page);
    before=await favoriteSnapshot(page);await closePairs(page);
    writeFileSync(resolve(directory,'before.json'),JSON.stringify({form,preferences,favorites:before,identityHash:account},null,2),{mode:0o600});
    return `已记录原收藏${before.length}项；模型不接收钱包、地址或表单数据`;
  },directory);
  const cachePath=resolve(RESULTS_DIR,'perps-agentic','verified-path.json');
  const digest=files=>createHash('sha256').update(files.map(f=>readFileSync(f,'utf8')).join('\n')).digest('hex');
  const fingerprint=build['X-Onekey-Request-Version']+':'+build['X-Onekey-Request-Build-Number']+':'+digest([new URL('./agentic-pilot.mjs',import.meta.url),new URL('./agentic-executor.mjs',import.meta.url),new URL('./favorite-state.mjs',import.meta.url),new URL('./selector-preferences.mjs',import.meta.url),new URL('../../helpers/perps-ui.mjs',import.meta.url),new URL('../../../../shared/ui-semantic-map.json',import.meta.url)])+contract.fingerprint;
  try {
    if(ready) {
    await guard();
    await setFavorite(page,{id:'perp-token-selector-row-btc',name:'BTC'},false);baseline=await favoriteSnapshot(page);await closePairs(page);
    assert.ok(!baseline.some(item=>item.id==='perp-token-selector-row-btc'),'Native BTC must start unfavorited');
    const noArgs=args=>assert.deepEqual(Object.keys(args),[]);
    const input={query:{enum:queries}};
    const skills={
      open_picker:{description:'打开币种选择器；已打开时可复用',input:{},validate:noArgs,retryable:true,run:async()=>{
        const open=await pairPopover(page).count()>0;await openPairs(page);if(!open)epoch++;return {epoch};}},
      close_picker:{description:'关闭币种选择器；验证关闭后可重新打开',input:{},validate:noArgs,run:async()=>{
        const open=await pairPopover(page).count()>0;await closePairs(page);if(open && addEpoch>=0)everClosedAfterAdd=true;return {closed:open};}},
      search_perp:{description:'在永续/全部输入给定词；自动核对完整集合。先做比特、以太中文搜索，BTC用于收藏',input,validate:args=>{
        assert.deepEqual(Object.keys(args),['query']);assert.ok(queries.includes(args.query),'Query outside pilot');},retryable:true,run:async args=>{
          const open=await pairPopover(page).count()>0;await openPairs(page);if(!open)epoch++;
          await clickPairTab(page,'永续合约');await locator(page,'perps.selector.secondary_tabs').getByText('全部',{exact:true}).click();
          await searchPairs(page,args.query);
          const search=await verifySelectorResults(page,{primary:'永续合约',secondary:'全部',query:args.query});
          activeCatalog=search.catalog;
          const labels=args.query==='比特'||args.query==='以太'?await collectSearchRows(page,{raw:activeCatalog}):[];
          const btc=args.query==='BTC'?await nativeBtcRow(page,activeCatalog):null;
          return {query:args.query,search,labels,btc,epoch};
        }},
      favorite_btc:{description:'将原生BTC设为收藏或取消；只允许本地收藏，不选择币种、不下单',input:{enabled:{type:'boolean'}},validate:args=>{
        assert.deepEqual(Object.keys(args),['enabled']);assert.equal(typeof args.enabled,'boolean');},run:async args=>{
          assert.ok(await pairPopover(page).count(),'Search BTC in the picker before changing its star');
          assert.equal(await pairPopover(page).locator('input').inputValue(),'BTC','Explicit BTC search required');
          if(!args.enabled)assert.ok(reopenVerified,'Observe persistence after close/reopen before cancelling');
          const prior=await nativeBtcRow(page,activeCatalog);
          assert.equal(prior.selected,!args.enabled,'A real favorite state transition is required');
          await setFavorite(page,{id:'perp-token-selector-row-btc',name:'BTC'},args.enabled);
          const star=await nativeBtcRow(page,activeCatalog); // fresh independent DOM after mutation
          const favorites=await favoriteSnapshot(page);await closePairs(page);
          if(addEpoch>=0)everClosedAfterAdd=true;
          const expected=args.enabled?[...baseline,{id:'perp-token-selector-row-btc',name:'BTC'}]:baseline;
          const top=await waitForFavoriteSync(()=>topNames(page),expected.map(item=>item.name));
          // Return to BTC search so further actions remain composable.
          await openPairs(page);epoch++;await clickPairTab(page,'永续合约');await searchPairs(page,'BTC');
          await nativeBtcRow(page,activeCatalog);
          return {prior,star,favorites,top,enabled:args.enabled,expected,epoch};
        }},
    };
    const verify=async(event)=>{
      const {action,effect}=event,proof=[];
      const add=(id,detail)=>proof.push({id,detail});
      if(action.skill==='search_perp') {
        if(effect.query==='比特'||effect.query==='以太') {
          const coin=effect.query==='比特'?'BTC':'ETH',label=effect.query==='比特'?'比特币':'以太坊';
          const own=effect.labels.find(row=>row.coin===coin);assert.ok(own,'Chinese target missing');
          assert.ok(own.text.split('\n').includes(label),'Confirmed Chinese subtitle required');
          add(coin==='BTC'?'SEARCH_ZH_BTC':'SEARCH_ZH_ETH',`${effect.query}→${coin}/${label};独立完整集合${effect.search.count}项`);
        }
        if(effect.query==='BTC' && !reopenVerified && addEpoch>=0 && everClosedAfterAdd && effect.epoch>addEpoch) {
          assert.equal(effect.btc.selected,true,'BTC must remain favorite after a real close/reopen');
          reopenVerified=true;
          add('REOPEN_STAR','关闭并重新打开后的独立BTC行仍为实心星');
        }
      }
      if(action.skill==='favorite_btc') {
        const enabled=effect.enabled;
        assert.equal(effect.star.selected,enabled,'Fresh star must equal requested favorite state');
        if(enabled) {
          assert.equal(effect.prior.selected,false,'Add must observe a real false→true change');
          assert.equal(effect.star.starOnLeft,true,'Favorite star must precede asset label');
          addEpoch=effect.epoch;everClosedAfterAdd=false;
          add('ADD_STAR_LEFT','BTC空心→实心；收藏按钮位于名称左侧');
        } else {
          assert.ok(addEpoch>=0,'Cancel must follow this pilot’s successful addition');
          assert.equal(effect.prior.selected,true,'Remove must observe true→false');
          add('REMOVE_STAR','BTC实心→空心');
        }
        assert.deepEqual(favoriteKeys(effect.favorites),favoriteKeys(effect.expected),'Exact favorite identities/order/delta');
        add(enabled?'ADD_LIST':'REMOVE_LIST',`独立自选列表${effect.favorites.length}项，完整身份及顺序与预期一致`);
        assert.deepEqual(effect.top,effect.expected.map(item=>item.name));
        add(enabled?'ADD_TOP':'REMOVE_TOP','独立顶部收藏列表与预期一致');
      }
      return proof;
    };
    let cachedActions;
    if(env.PERPS_AGENT_CACHE!=='0' && existsSync(cachePath)) {
      try {const cache=JSON.parse(readFileSync(cachePath,'utf8'));if(cache.fingerprint===fingerprint)cachedActions=cache.actions;}catch{}
    }
    await safeStep(page,t,'AI协调搜索、收藏、重开和取消；固定断言逐项验证',async()=>{
      agentResult=await runAgenticGoal({goal:contract.goal,required,skills,guard,cachedActions,
        observe:async()=>({pickerOpen:await pairPopover(page).count()>0,query:await pairPopover(page).count()?queries.includes(await pairPopover(page).locator('input').inputValue())?await pairPopover(page).locator('input').inputValue():'other':'',
          btcAdded:addEpoch>=0,closedAfterAdd:everClosedAfterAdd}),
        decide:createAgentDecider({directory,env}),verify,onEvent:event=>{
          events.push({...event,at:new Date().toISOString()});writeFileSync(resolve(directory,'events.json'),JSON.stringify(events,null,2),{mode:0o600});
          if(event.type==='check')t.add(event.id,'passed',event.detail);
          if(event.type==='action')console.log(`  AI_ACTION ${event.index} ${JSON.stringify(event.action)}`);
        }});
      return `${agentResult.checks.length}/${required.length}固定检查；模型调用${agentResult.modelCalls}次，实际操作${agentResult.actionCount}次`;
    },directory);
    }
  } catch(error) {
    t.add('试点前置或操作异常','failed',error.message);
  } finally {
    try {
      if(initialGuard)await guard();
      if(before)await restoreFavorites(page,before);
      if(form)await restoreNonOrderForm(page,form);
      if(preferences) {
        await restoreSelectorPreferences(page,preferences);
        await searchPairs(page,originalQuery??'');if(!wasOpen)await closePairs(page);
      }
      t.add('恢复并独立读回原收藏、分类、排序、输入和表单','passed',before?'已恢复；未调用交易、签名或交易授权':'基线未完成，尚未修改收藏或表单');
    } catch(error) {
      restoreError=error;
    }
  }
  const base=restoreError?markRestoreFailure(t.result(),restoreError,'恢复AI试点原状态'):t.result();
  const result={...base,agentResult,events,evidenceDirectory:directory,sourceFingerprint:contract.fingerprint,
    coverageClaim:'仅本试点9项固定检查，不计原手动章节完整覆盖；无1秒同步性能、云同步或重启断言'};
  if(result.status==='passed' && agentResult)writeFileSync(cachePath,JSON.stringify({fingerprint,actions:agentResult.actions},null,2),{mode:0o600});
  writeFileSync(resolve(directory,'result.json'),JSON.stringify(result,null,2),{mode:0o600});
  console.log(`AI_RESULT ${resolve(directory,'result.json')}`);return result;
}
