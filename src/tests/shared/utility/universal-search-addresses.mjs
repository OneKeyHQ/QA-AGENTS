// Actual address-search UI flows from the confirmed manual cases (2026-12-03).
// Only the small fixed query inputs live here. Network capability/order and
// owned-account identities are supplied independently for the current batch.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {assertIdentitySet,assertSearchContext,assertVisibleFields,SearchSampleUnavailable,searchAddressKey} from './universal-search-contract.mjs';
import {waitSearch} from './universal-search-page.mjs';
const need=(value,message)=>{if(!value)throw new SearchSampleUnavailable(message);return value;};
export const ADDRESS_INPUTS={
 indexed:[
  {networkId:'tron--0x2b6653dc',address:'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1'},
  {networkId:'evm--1',address:'0x5618207d27d78f09f61a5d92190d58c453feb4b7'},
  {networkId:'sol--101',address:'9mAFNvcLLy1DiK7iEoAAFHvABAiV8ZHRo42VUTBRd273'},
 ],
 unindexed:[
  {networkIds:['sui--mainnet','aptos--1','bfc--mainnet'],address:'0x60e800a8839a86be1ca6c0b17ecb10f2a2af8b3b7c5f212bbeb64471c4f00bd8'},
  {networkIds:['near--0'],address:'d7be27229b157122eae4e1329fabe67272dcb4ba186378f5f788f245cc1c10d2'},
  {networkIds:['ton--mainnet'],address:'UQADRchuTBUsiEEtGow4z9Uc33l4dz0nhuNz-7S_8jwCE7oP'},
 ],
};
function catalog(config){
 const value=config.addressCatalog;need(value?.source&&Array.isArray(value.networks)&&value.networks.length,'本批需独立核实的addressCatalog：source与网络id/name/impl/indexed，不能用搜索结果推导索引能力');
 assert.equal(new Set(value.networks.map(n=>n.id)).size,value.networks.length,'Unique independent network IDs');
 for(const n of value.networks)assert.ok(n.id&&n.name&&n.impl&&typeof n.indexed==='boolean'&&(!n.indexed||n.shortname),'Explicit independent network capability and positive UI label');
 return value;
}
export function addressNetwork(config,id){return need(catalog(config).networks.find(n=>n.id===id),`本批网络配置缺少 ${id}`);}
export function expectedEvmNetwork(config,current){
 const value=catalog(config);if(current?.impl==='evm'&&current.indexed)return current;
 need(value.evmOrderComplete===true,'EVM回退必须独立确认完整的EVM网络顺序，不能从搜索首行制造预期');
 return need(value.networks.find(n=>n.impl==='evm'&&n.indexed),'本批没有已索引EVM网络样本');
}
const publicRows=rows=>rows.filter(r=>!r.accountId);
function fresh(rows){need(!rows.some(r=>r.accountId),'本次新地址已被本地账户占用；不能用已有账户结果证明新地址场景');}
export function assertPublicAddressResults(rows,targets){
 fresh(rows);assert.ok(rows.every(r=>r.type==='Address'),'Only Address rows in complete address scan');
 const expected=targets.map(t=>({type:'Address',id:searchAddressKey(t.network.id,t.address)}));
 assertIdentitySet(rows.map(r=>({...r,id:searchAddressKey(r.networkId,r.address)})),expected);
 for(const row of rows){assertVisibleFields(row);const target=targets.find(t=>t.network.id===row.networkId);const labels=[target.network.name,target.network.shortname,target.network.code].filter(Boolean);assert.ok(labels.some(s=>row.text.toLowerCase().includes(s.toLowerCase())),'Independent network label visible');}
}
export function assertOwnedAddressResults(rows,fixture){
 need(fixture.accountId&&fixture.walletId&&fixture.accountName&&fixture.address&&fixture.network?.id,'已有账户样本需完整钱包、账户、地址及网络身份');
 assert.ok(rows.every(r=>r.type==='Address'),'Only Address results');assert.equal(publicRows(rows).length,0,'Local address match suppresses all new-network suggestions');
 const matching=rows.filter(r=>r.accountId===fixture.accountId&&r.walletId===fixture.walletId&&r.networkId===fixture.network.id&&searchAddressKey(r.networkId,r.address)===searchAddressKey(fixture.network.id,fixture.address));
 assert.equal(matching.length,1,'Exact independent wallet/account/network/address');
 if(fixture.network.id.startsWith('tron--'))assert.ok(!rows.some(r=>r.networkId==='neo--3'),'TRON address must not match Neo N3');
 const row=matching[0];assertVisibleFields(row);assert.ok(row.text.includes(fixture.accountName),'Selected account name visible');if(fixture.walletName)assert.ok(row.text.includes(fixture.walletName),'Selected wallet name visible');return row;
}
export async function readAddressRows(ui,query,{positive=false}={}){
 await ui.search(query);if(positive)await ui.selectType('Address');else await ui.waitForListPaint();
 const state=await ui.read();assertSearchContext(state,query);
 const rows=state.tabs.includes('Address')?await ui.collect('Address'):[];
 assertSearchContext(await ui.read(),query);return rows;
}
async function clickAddress(ui,row){if(row.accountId)ui.addressAccountChanged=true;const nav=await ui.click(row);await ui.assertDestination(row,nav);await ui.close();}
async function publicTarget(ui,config,input){
 const configured=addressNetwork(config,input.networkId);need(configured.indexed,`${configured.name}本批未索引，需替换已核实的正向地址样本`);
 const wallet=await ui.walletContext()??ui.browserSearchWalletContext;
 if(configured.impl==='evm')need(wallet?.networkId?.startsWith('evm--'),'公开EVM地址需先准备可读的EVM网络上下文，不能推断非EVM入口的隐含默认网络');
 const network=configured.impl==='evm'?expectedEvmNetwork(config,addressNetwork(config,wallet.networkId)):configured;
 return {network,address:input.displayAddress??input.address};
}
async function preparePublicEvm(ui,config,input){
 if(addressNetwork(config,input.networkId).impl!=='evm')return;
 const wallet=await ui.walletContext();need(wallet,'EVM网络前置需要可读的原钱包/网络身份');
 if(!wallet.networkId.startsWith('evm--')){await returnHome(ui);await ui.setNetwork(addressNetwork(config,input.networkId));}
}
async function verifyPublic(ui,config,input,{browser=false}={}){
 if(!browser)await preparePublicEvm(ui,config,input);
 const target=await publicTarget(ui,config,input);const rows=await readAddressRows(ui,input.address,{positive:true});assertPublicAddressResults(rows,[target]);await clickAddress(ui,rows[0]);return `${target.network.id} / 完整地址和观察详情已核对`;
}
export async function verifyOwnedAddress(ui,fixture,{query=fixture.address}={}){
 const rows=await readAddressRows(ui,query,{positive:true}),row=assertOwnedAddressResults(rows,fixture);await clickAddress(ui,row);return `${fixture.walletName??fixture.walletId} / ${fixture.accountName} / ${fixture.network.id}`;
}
const inputs=c=>{const values=c.indexedAddressInputs??ADDRESS_INPUTS.indexed;need(Array.isArray(values)&&values.length&&values.every(v=>v.networkId&&v.address),'正向地址参数不能为空，且需networkId/address');return values;};
const negatives=c=>{const values=c.unindexedAddressInputs??ADDRESS_INPUTS.unindexed;need(Array.isArray(values)&&values.length&&values.every(v=>v.address&&Array.isArray(v.networkIds)&&v.networkIds.length),'未索引地址参数不能为空，且需address/networkIds');return values;};
function owned(config){need(config.allowAccountSwitch&&!config.accountIndependentOnly,'已有账户地址及校验故障场景需本批账户授权，公共批次不切账户');return need(config.accounts?.filter(a=>a.address&&a.accountId&&a.walletId&&a.network?.id).length&&config.accounts,'配置本批已有账户完整地址及身份');}
async function returnHome(ui){await ui.close();if(ui.resetToHome)await ui.resetToHome(ui.page);}
export async function scopedAddressContext(ui,work){
 const before=await ui.snapshot();let result,error;
 try{result=await work();}catch(e){error=e;if(ui.screenshotDir){try{mkdirSync(ui.screenshotDir,{recursive:true});const file=resolve(ui.screenshotDir,`${ui.testId??'search-address'}-before-restore-${Date.now()}.png`);await ui.page.screenshot({path:file,timeout:5000});e.diagnostics={...e.diagnostics,failureScreenshotBeforeRestore:file};}catch(evidenceError){e.diagnostics={...e.diagnostics,beforeRestoreEvidenceError:evidenceError.message};}}}
 try{await ui.restore(before,{dispose:false});}catch(e){e.fatalRestore=true;if(error)e.diagnostics={...e.diagnostics,originalFailure:{message:error.message,actual:error.actual}};throw e;}
 if(error)throw error;return result;
}
async function verifyAbsent(ui,config,input,{browser=false}={}){
 for(const id of input.networkIds)need(!addressNetwork(config,id).indexed,`${id}现已索引，应更新未索引样本，不能继续断言旧名单`);
 if(browser)await ui.enterBrowserSearch();const rows=await readAddressRows(ui,input.address);fresh(rows);
 assert.ok(!rows.some(r=>input.networkIds.includes(r.networkId)),'Unindexed new-address networks excluded');return '未索引网络未出现在地址结果，当前查询已完成';
}
export const addressGroups=[
 {code:'012',name:'地址：已索引TRON/EVM/Solana与精确观察详情',run:async(ui,step,c)=>{
  for(const input of inputs(c))await step(`已索引新地址 ${input.networkId}`,()=>scopedAddressContext(ui,()=>verifyPublic(ui,c,input)));
  await step('TRON/EVM/Solana正向范围齐备',async()=>{need(['tron--','evm--','sol--'].every(prefix=>inputs(c).some(i=>i.networkId.startsWith(prefix))),'不能通过缩减参数将三链地址场景记为完整通过');return '三链参数均在本组执行范围';});
 }},
 {code:'013',name:'地址：未索引网络不产生新地址建议',run:async(ui,step,c)=>{
  for(const input of negatives(c))await step(`未索引地址 ${input.networkIds.join('/')}`,async()=>{const result=await verifyAbsent(ui,c,input);await ui.search('ETH');assertSearchContext(await ui.read(),'ETH');return result+'，其他内容仍可搜索';});
  await step('未索引参数范围齐备',async()=>{need(negatives(c).length>=3&&new Set(negatives(c).map(v=>v.address)).size>=3,'需保留手动用例的三种未索引地址样本，能力变化时替换而非删减');return '未索引样例未被缩减或重复替代';});
 }},
 {code:'014',name:'地址：当前EVM网络优先与首个已索引网络回退',run:async(ui,step,c)=>{
  const value=catalog(c),indexed=value.networks.filter(n=>n.impl==='evm'&&n.indexed),unindexed=value.networks.filter(n=>n.impl==='evm'&&!n.indexed);
  const address=need(inputs(c).find(i=>addressNetwork(c,i.networkId).impl==='evm'),'需要公开EVM新地址样本').address;
  // Test every supplied positive EVM network, so two indexed chains can
  // distinguish current-chain priority from an implementation pinned to ETH.
  for(const network of [...indexed,...unindexed])await step(`EVM ${network.name} ${network.indexed?'当前网络优先':'回退首个已索引网络'}`,()=>scopedAddressContext(ui,async()=>{
   need(await ui.walletContext(),'需可读的钱包网络头，才能保存和恢复当前网络');await ui.setNetwork(network);
   const expected=expectedEvmNetwork(c,network),rows=await readAddressRows(ui,address,{positive:true});assertPublicAddressResults(rows,[{network:expected,address}]);await clickAddress(ui,rows[0]);return `当前${network.id} → 预期${expected.id}`;
  }));
  await step('EVM正反样本齐备',async()=>{need(indexed.length>=2&&unindexed.length,'需至少两个已索引EVM和一个未索引EVM，才能排除始终固定到首选链的假通过');return '当前网络优先和回退两条分支均有独立对照';});
 }},
 {code:'015',name:'地址：浏览器空白页真实入口与新地址范围',run:async(ui,step,c)=>{
  need(ui.platform==='desktop','本批浏览器空白页适配仅Desktop，其他端单独验证');
  for(const input of inputs(c).filter(i=>i.networkId.startsWith('tron--')||i.networkId.startsWith('evm--')))await step(`浏览器空白页正向 ${input.networkId}`,()=>scopedAddressContext(ui,async()=>{await preparePublicEvm(ui,c,input);await ui.enterBrowserSearch();return verifyPublic(ui,c,input,{browser:true});}));
  const hex=need(negatives(c).find(i=>/^0x[\da-f]{64}$/i.test(i.address)),'需要未索引64位hex新地址样本');
  await step('浏览器空白页未索引64位hex',()=>scopedAddressContext(ui,()=>verifyAbsent(ui,c,hex,{browser:true})));
  await step('浏览器空白页safe.global不产生新地址',()=>scopedAddressContext(ui,async()=>{await ui.enterBrowserSearch();const rows=await readAddressRows(ui,'safe.global');assert.equal(publicRows(rows).length,0,'Domain must not produce a new-network address suggestion');return '真实浏览器入口，无Near等新地址结果';}));
  await step('浏览器正向参数齐备',async()=>{need(['tron--','evm--'].every(prefix=>inputs(c).some(i=>i.networkId.startsWith(prefix))),'浏览器范围需同时包含TRON和EVM，不能只执行负例后计完整通过');return '正反样例均已配置';});
 }},
 {code:'016',name:'地址：校验接口错误/超时、本地匹配及恢复',requiresAccount:true,run:async(ui,step,c)=>{
  const accounts=owned(c);
  let recoveryIndex=0;
  for(const mode of ['abort','timeout'])for(const fixture of accounts)for(const query of [fixture.address,fixture.accountName])await step(`地址校验${mode} ${fixture.accountName} ${query===fixture.address?'完整地址':'名称'}`,()=>scopedAddressContext(ui,async()=>{
   await returnHome(ui);await ui.selectAddressFixture(fixture);await ui.search('XYZZZ999');
   const fault=await ui.faultAddressValidation(mode,{query});let searching,originalError;
   try{
    searching=readAddressRows(ui,query,{positive:true});searching.catch(()=>{});
    try{await waitSearch(()=>fault.hits,n=>n>0,'真实地址校验请求命中故障',{timeout:6000});}catch(error){if(error.code==='UNIVERSAL_SEARCH_WAIT_TIMEOUT'&&!fault.hits)throw new SearchSampleUnavailable('地址校验请求未命中本页注入（缓存或后台通道），故障场景未执行');throw error;}
    await searching;const rows=await ui.collect('Address'),row=assertOwnedAddressResults(rows,fixture);await clickAddress(ui,row);
   }catch(error){originalError=error;throw error;}finally{try{await fault.restore();if(searching)await searching.catch(()=>{});}catch(error){error.fatalRestore=true;if(originalError)error.diagnostics={...error.diagnostics,originalFailure:{message:originalError.message,actual:originalError.actual}};throw error;}}
   // Assert a fresh public query after restoring transport, not cached local
   // rows or a success toast, and verify its real network/address destination.
   await returnHome(ui);const recoveries=c.recoveryAddressInputs??inputs(c),recovery=need(recoveries[recoveryIndex++%recoveries.length],'需要恢复后已索引新地址对照');
   const control=ui.observeAddressValidation(recovery.address);
   try{await verifyPublic(ui,c,recovery);try{await waitSearch(()=>control.snapshot(),s=>s.successes>0,'恢复后新的真实地址校验响应',{timeout:6000});}catch(error){if(error.code==='UNIVERSAL_SEARCH_WAIT_TIMEOUT')throw new SearchSampleUnavailable('恢复查询没有新的成功地址校验响应；缓存/后台不可观测不能证明传输已恢复');throw error;}}finally{control.dispose();}
   return `真实校验请求${fault.hits}次命中；本地匹配与恢复后观察详情均核对`;
  }));
  await step('未索引观察账户故障范围齐备',async()=>{need(accounts.some(a=>a.walletType==='watch'&&!addressNetwork(c,a.network.id).indexed),'本组还需未索引链的已有观察账户，不能仅测已索引EVM账户后计完整通过');return '未索引观察账户的完整地址及名称均已纳入错误/超时两种注入';});
 }},
];
