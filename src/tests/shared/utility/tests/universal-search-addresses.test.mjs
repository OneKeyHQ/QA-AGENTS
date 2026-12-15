import test from 'node:test';
import assert from 'node:assert/strict';
import * as address from '../universal-search-addresses.mjs';
const networks=[{id:'evm--1',impl:'evm',name:'Ethereum',shortname:'ETH',indexed:true},{id:'evm--204',impl:'evm',name:'opBNB',indexed:false},{id:'tron--0x2b6653dc',impl:'tron',name:'Tron',shortname:'TRON',indexed:true},{id:'neo--3',impl:'neo',name:'Neo N3',indexed:false}];
const config={addressCatalog:{source:'independently verified network config',networks,evmOrderComplete:true}};
const row=(networkId,address,accountId)=>({type:'Address',id:accountId??`${networkId}:${address}`,networkId,address,accountId,text:networkId.startsWith('evm')?'ETH 0xabcd...ef01':'TRON TABCD...EF01',hasImage:true,raw:{}});
test('完整地址结果不能先过滤：额外网络、重复、错链均须失败，EVM大小写可规范化',()=>{
 const expected=[{network:networks[0],address:'0xABCDEF01'}];
 address.assertPublicAddressResults([row('evm--1','0xabcdef01')],expected);
 for(const rows of [[row('evm--1','0xabcdef01'),row('kaspa--0','0xabcdef01')],[row('evm--1','0xabcdef01'),row('evm--1','0xabcdef01')],[row('evm--204','0xabcdef01')]])assert.throws(()=>address.assertPublicAddressResults(rows,expected));
});
test('EVM回退按本批完整有序索引配置，不按搜索行或写死ETH推导',()=>{
 assert.equal(address.expectedEvmNetwork(config,networks[0]).id,'evm--1');
 assert.equal(address.expectedEvmNetwork(config,networks[1]).id,'evm--1');
 const alternate={addressCatalog:{...config.addressCatalog,networks:[{...networks[0],id:'evm--56'},...networks]}};
 assert.equal(address.expectedEvmNetwork(alternate,networks[1]).id,'evm--56');
 assert.throws(()=>address.expectedEvmNetwork({addressCatalog:{...config.addressCatalog,evmOrderComplete:false}},networks[1]),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
 assert.throws(()=>address.addressNetwork({},'evm--1'),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});
test('已有账户既核对身份又排除同地址新网络建议、Neo串链与缺少目标',()=>{
 const fixture={accountId:'account-a',walletId:'wallet-a',accountName:'SUI-watch',walletName:'观察',address:'0xabcdef01',network:networks[0]};
 const owned={...row('evm--1','0xABCDEF01','account-a'),walletId:'wallet-a',text:'观察 SUI-watch 0xabcd...ef01'};
 address.assertOwnedAddressResults([owned],fixture);
 assert.throws(()=>address.assertOwnedAddressResults([owned,row('evm--56','0xabcdef01')],fixture));
 assert.throws(()=>address.assertOwnedAddressResults([{...owned,networkId:'neo--3'}],fixture));
 assert.throws(()=>address.assertOwnedAddressResults([{...owned,walletId:'wallet-b'}],fixture));
 assert.throws(()=>address.assertOwnedAddressResults([],fixture));
});

test('真实校验路由只拦截当前查询，超时和错误有不同错误码，恢复移除同一handler',async()=>{
 const {routeAddressValidationFault}=await import('../universal-search-address-transport.mjs');
 for(const [mode,expected]of [['abort','failed'],['timeout','timedout']]){
  let handler,removed=false;const actions=[];const page={route:async(pattern,fn)=>{handler=fn;},unroute:async(pattern,fn)=>{assert.equal(fn,handler);removed=true;}};
  const fault=await routeAddressValidationFault(page,mode,{query:' test-address '});
  const hit=async(path,query)=>handler({request:()=>({url:()=> 'https://wallet.example'+path,postDataJSON:()=>({accountAddress:query})}),fallback:async()=>actions.push('fallback'),abort:async value=>actions.push(value)});
  await hit('/wallet/v1/account/validate-address-batch','other');await hit('/wallet/v1/account/transfer','test-address');assert.equal(fault.hits,0);
  await hit('/wallet/v1/account/validate-address-batch','test-address');assert.equal(fault.hits,1);assert.deepEqual(actions,['fallback','fallback',expected]);await fault.restore();assert.equal(removed,true);
 }
});
test('恢复证据只接受本轮新发请求的成功响应，迟到旧响应和失败不能自证恢复',async()=>{
 const {EventEmitter}=await import('node:events');const {observeAddressValidation}=await import('../universal-search-address-transport.mjs');
 const page=new EventEmitter(),observer=observeAddressValidation(page,'address');
 const request=()=>({url:()=> 'https://wallet.example/wallet/v1/account/validate-address?accountAddress=address'});
 const response=(req,ok=true,code=0)=>({request:()=>req,ok:()=>ok,json:async()=>({code})});
 page.emit('response',response(request()));assert.equal((await observer.snapshot()).successes,0);
 const fresh=request();page.emit('request',fresh);page.emit('response',response(fresh,true,1));assert.equal((await observer.snapshot()).successes,0);
 page.emit('response',response(fresh));assert.equal((await observer.snapshot()).successes,1);observer.dispose();assert.equal(page.listenerCount('request')+page.listenerCount('response'),0);
});
test('子流程失败仍恢复；恢复失败保留原失败并硬停止，公共批次不借用已有账户',async()=>{
 let restored=0;const ui={snapshot:async()=>({query:'before'}),restore:async(before,opts)=>{assert.equal(before.query,'before');assert.equal(opts.dispose,false);restored++;}};
 await assert.rejects(address.scopedAddressContext(ui,async()=>{throw Error('wrong identity');}),/wrong identity/);assert.equal(restored,1);
 ui.restore=async()=>{throw Error('cannot restore');};await assert.rejects(address.scopedAddressContext(ui,async()=>{throw Error('wrong identity');}),error=>error.fatalRestore===true&&error.diagnostics.originalFailure.message==='wrong identity');
 let touched=false;const restricted={platform:'desktop',search:async()=>{touched=true;}};
 const group=address.addressGroups.find(g=>g.code==='016');await assert.rejects(group.run(restricted,async(name,fn)=>fn(),{accountIndependentOnly:true,allowAccountSwitch:false}),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});assert.equal(touched,false);
});

function flowUi(c,{browserOnly=false}={}){
 let query='',mode='wallet';const clicked=[],restores=[];const wallet={accountId:'original',walletId:'wallet',networkId:'evm--1'};
 const map=new Map(address.ADDRESS_INPUTS.indexed.map(input=>{const n=c.addressCatalog.networks.find(n=>n.id===input.networkId);return[input.address,[{...row(n.id,input.address),text:n.shortname+' '+input.address}]];}));
 return {platform:'desktop',config:c,clicked,restores,
  snapshot:async()=>({mode,query}),restore:async before=>{restores.push(before);mode=before.mode;query=before.query;},
  walletContext:async()=>mode==='wallet'?wallet:null,
  enterBrowserSearch:async function(){mode='browser';this.browserSearchWalletContext=wallet;},
  search:async value=>{if(browserOnly)assert.equal(mode,'browser','Every browser query must start at the target entry');query=value;},
  read:async()=>({modal:true,query,input:query,status:query?'done':'init',tabs:(map.get(query)?.length)?['All','Address']:['All']}),
  selectType:async()=>{},waitForListPaint:async()=>{},collect:async()=>map.get(query)??[],close:async()=>{},
  click:async r=>{clicked.push(r.networkId);return {...r,arrived:true};},assertDestination:async(r,nav)=>{assert.equal(nav.networkId,r.networkId);assert.equal(nav.address,r.address);},
 };
}
function completeConfig(){return {addressCatalog:{...config.addressCatalog,networks:[...networks,{id:'sol--101',name:'Solana',shortname:'SOL',impl:'sol',indexed:true},...['sui--mainnet','aptos--1','bfc--mainnet'].map(id=>({id,name:id,impl:id.split('--')[0],indexed:false}))]}};}
test('新增正向地址组确实逐链操作、点击详情并逐次恢复，不是执行计划索引',async()=>{
 const c=completeConfig(),ui=flowUi(c);await address.addressGroups.find(g=>g.code==='012').run(ui,async(name,work)=>work(),c);
 assert.deepEqual(ui.clicked,['tron--0x2b6653dc','evm--1','sol--101']);assert.equal(ui.restores.length,3);
});
test('浏览器地址组每个查询独立进入浏览器空白页，不复用钱包入口结果',async()=>{
 const c=completeConfig(),ui=flowUi(c,{browserOnly:true});await address.addressGroups.find(g=>g.code==='015').run(ui,async(name,work)=>work(),c);
 assert.deepEqual(ui.clicked,['tron--0x2b6653dc','evm--1']);assert.equal(ui.restores.length,4);
});

test('空参数不能让新增地址组只跑前置和恢复就计通过',async()=>{
 const run=code=>address.addressGroups.find(g=>g.code===code).run({},async(name,work)=>work(),{indexedAddressInputs:[],unindexedAddressInputs:[]});
 for(const code of ['012','013'])await assert.rejects(run(code),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});

test('地址故障组逐一执行错误/超时及地址/名称，移除注入并验证恢复；缺未索引观察账户不算完整',async()=>{
 const c={...completeConfig(),allowAccountSwitch:true},fixture={accountId:'sui-watch',walletId:'watch-wallet',walletName:'Watch',accountName:'SUI-watch',address:'0xowned',network:{id:'sui--mainnet',name:'Sui'},walletType:'watch'};c.accounts=[fixture];
 const run=async config=>{
  const ui=flowUi(config),faults=[];let query='',removed=0,observed=0;
  const isOwned=()=>[fixture.address,fixture.accountName].includes(query);
  // Keep the shared public adapter in sync for the recovery query.
  const publicUi=flowUi(config);
  ui.read=async()=>isOwned()?{modal:true,input:query,query,status:'done',tabs:['All','Address']}:publicUi.read();
  ui.search=async value=>{query=value;await publicUi.search(value);};
  ui.collect=async()=>isOwned()?[{...row(fixture.network.id,fixture.address,fixture.accountId),walletId:fixture.walletId,text:'Watch SUI-watch 0xowned'}]:publicUi.collect();
  ui.selectAddressFixture=async value=>assert.equal(value,config.accounts[0]);
  ui.faultAddressValidation=async(mode,{query})=>{faults.push([mode,query]);return {hits:1,restore:async()=>{removed++;}};};
  ui.observeAddressValidation=()=>({snapshot:async()=>({successes:1}),dispose:()=>{observed++;}});
  await address.addressGroups.find(g=>g.code==='016').run(ui,async(name,work)=>work(),config);
  assert.deepEqual(faults,[['abort',fixture.address],['abort',fixture.accountName],['timeout',fixture.address],['timeout',fixture.accountName]]);
  assert.equal(removed,4);assert.equal(observed,4);assert.equal(ui.restores.length,4);
 };
 await run(c);
 await assert.rejects(run({...c,accounts:[{...fixture,walletType:'hd'}]}),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});
