import test from 'node:test';
import assert from 'node:assert/strict';
import {UniversalSearchPage,waitSearch} from '../universal-search-page.mjs';
function scrollingSearch({foreign=false,duplicate=false}={}){
  const ui=Object.create(UniversalSearchPage.prototype);let loaded=false,disposed=false,scans=0,paintedTop=100;ui.waitForListPaint=async()=>{paintedTop=root.scrollTop;};
  const root={scrollTop:100,clientHeight:100,get scrollHeight(){return loaded?300:200},getBoundingClientRect:()=>({top:0,bottom:100}),querySelectorAll:()=>[{checkVisibility:()=>true,getBoundingClientRect:()=>({top:1,bottom:10})}]};
  const handle={evaluate:async(fn,arg)=>fn(root,arg),dispose:async()=>{disposed=true}};
  ui.lastQuery='A';ui.modal=()=>({evaluateHandle:async()=>handle,locator:()=>({last:()=>({scrollIntoViewIfNeeded:async()=>{}})})});
  ui.page={mouse:{wheel:async()=>{loaded=true}}};
  ui.read=async()=>{scans++;const ids=loaded?['a','b','c','d','e','f']:['a','b','c','d'];const index=Math.floor(paintedTop/50);return {modal:true,query:'A',status:'done',selectedType:'MarketStock',tabs:['All','MarketStock'],rows:ids.slice(index,index+2).map(id=>({type:foreign?'Dapp':'MarketStock',id})),paging:{count:ids.length,ids:duplicate?['a','a']:ids,canLoadMore:!loaded,loading:false,error:false}}};
  return {ui,root,disposed:()=>disposed,scans:()=>scans};
}
test('完整读取从顶部开始，等待滚动窗口真正绘制及追加页，不能只等scrollTop改变',async()=>{
  const {ui,disposed,scans}=scrollingSearch();
  assert.deepEqual((await ui.collect('MarketStock')).map(r=>r.id),['a','b','c','d','e','f']);
  assert.equal(disposed(),true);assert.ok(scans()>3);
});
test('分类泄漏及跨页重复不能先过滤或Map合并后误判通过',async()=>{
  for(const opts of [{foreign:true},{duplicate:true}]){const {ui,disposed}=scrollingSearch(opts);await assert.rejects(ui.collect('MarketStock'));assert.equal(disposed(),true);}
});
test('已提交的空列表不等待不存在的行，也会释放handle',async()=>{
  const ui=Object.create(UniversalSearchPage.prototype);ui.waitForListPaint=async()=>{};let disposed=false;
  ui.lastQuery='empty';ui.read=async()=>({modal:true,query:'empty',status:'done',selectedType:'Dapp',rows:[]});
  ui.modal=()=>({evaluateHandle:async()=>({evaluate:async fn=>fn(null),dispose:async()=>{disposed=true}})});
  assert.deepEqual(await ui.collect('Dapp'),[]);assert.equal(disposed,true);
});
test('相同代码testid用实际行occurrence重定位，不点击其他链的同名代币',async()=>{
  const ui=Object.create(UniversalSearchPage.prototype);const row={type:'V2MarketToken',id:'eth:1',domId:'market-token-row-USDT',domOccurrence:1};
  ui.scan=async()=>[row];ui.modal=()=>({getByTestId:id=>{assert.equal(id,row.domId);return {filter:()=>({nth:n=>({occurrence:n})})}}});
  assert.equal((await ui.reveal(row)).occurrence,1);
});
test('业务等待不接受旧查询或loading，仅在当前结果就绪后继续',async()=>{
  let index=0;const states=[{query:'old',status:'done'},{query:'ETH',status:'loading'},{query:'ETH',status:'done'}];
  const actual=await waitSearch(async()=>states[index++],s=>s.query==='ETH'&&s.status==='done','current query',{timeout:1000});
  assert.deepEqual(actual,states[2]);assert.equal(index,3);
});

test('故障注入只作用于本页、对应查询和股票首屏，不把无关请求算命中',async()=>{
  const ui=Object.create(UniversalSearchPage.prototype);let handler,removed=false;
  ui.page={route:async(pattern,fn)=>{handler=fn},unroute:async(pattern,fn)=>{assert.equal(fn,handler);removed=true}};
  const inject=await ui.fault('MarketStock','abort',{query:'A'}),actions=[];
  const request=async query=>handler({request:()=>({url:()=> 'https://utility.example/utility/v1/stocks/search?'+query}),fallback:async()=>actions.push('fallback'),abort:async()=>actions.push('abort')});
  await request('query=ETH');await request('query=A&cursor=second');assert.equal(inject.hits,0);
  await request('query=A');assert.equal(inject.hits,1);assert.deepEqual(actions,['fallback','fallback','abort']);
  await inject.restore();assert.equal(removed,true);
});
test('其他分类有显示更多，不等于当前不溢出的分类缺样本',async()=>{
  const ui=Object.create(UniversalSearchPage.prototype);
  ui.modal=()=>({locator:()=>({filter:()=>({evaluateAll:async()=>['V2MarketToken'],nth:index=>({index})})})});
  assert.equal(await ui.showMoreAvailable('Address'),false);assert.equal(await ui.showMoreAvailable('V2MarketToken'),true);
});

test('目的地网络短码转换且正确处理可选assetId、asset-only与账户身份',async()=>{
  const {normalizeSearchItem}=await import('../universal-search-contract.mjs');
  const ui=Object.create(UniversalSearchPage.prototype);ui.config={};ui.platform='web';let params;
  ui.page={evaluate:async()=>({routes:[{name:'Detail',params}],urls:[]}),locator:()=>({filter:()=>({count:async()=>0})})};
  const address=normalizeSearchItem({type:'Address',payload:{networkId:'btc--0',address:'1ABC'}});
  params={networkId:'btc',address:'1ABC'};await ui.assertDestination(address,await ui.destination(address));
  params={networkId:'bch',address:'1ABC'};await assert.rejects(ui.assertDestination(address,await ui.destination(address)));
  const native=normalizeSearchItem({type:'V2MarketToken',payload:{network:'evm--1',address:'',assetId:'optional-enrichment'}});
  params={network:'eth',tokenAddress:''};await ui.assertDestination(native,await ui.destination(native));
  const asset=normalizeSearchItem({type:'V2MarketToken',payload:{network:'',address:'',assetId:'asset-1'}});
  params={network:'sol',tokenAddress:'resolved-variant',marketTokenId:'asset-1'};await ui.assertDestination(asset,await ui.destination(asset));
  params={...params,marketTokenId:'asset-2'};await assert.rejects(ui.assertDestination(asset,await ui.destination(asset)));
  const owned={type:'AccountAssets',id:'evm--1:0x1',networkId:'evm--1',address:'0x1',accountId:'account-A'};
  params={networkId:'evm--1',tokenInfo:{address:'0x1'},accountId:'account-B'};await assert.rejects(ui.assertDestination(owned,await ui.destination(owned)));
});

test('基础done不能漏掉延后出现的帮助与dApps，按独立正向结果等待分类',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);let reads=0;
 ui.inputRows=async()=>[{type:'HelpCenter',id:'help'}];ui.oracle=async()=>{throw Error('Captured real response should be used');};
 ui.read=async()=>({query:'ETH',status:'done',tabs:++reads<2?['All','V2MarketToken']:['All','V2MarketToken','Dapp','HelpCenter']});
 assert.deepEqual((await ui.waitForPublicTail('ETH')).tabs,['All','V2MarketToken','Dapp','HelpCenter']);assert.ok(reads>=2);
});

test('账户上下文读取已提交useMemo包装及聚合账户，不将缺失network account误判为空钱包',async()=>{
  const ui=Object.create(UniversalSearchPage.prototype);
  const root={tag:3,memoizedProps:{},stateNode:{},return:null};root.stateNode.current=root;
  const value={activeAccount:{indexedAccount:{id:'indexed-1',name:'old'},accountName:'Current Name',wallet:{id:'wallet-1',name:'Product'},network:{id:'all--0',name:'All networks'}}};
  const fiber={return:root,memoizedState:{memoizedState:[value,[value.activeAccount]],next:null}};
  const el={__reactFiber$test:fiber};
  const trigger={count:async()=>1,evaluate:async(fn,arg)=>fn(el,arg)};
  ui.page={locator:()=>({filter:()=>trigger})};
  assert.deepEqual(await ui.walletContext(),{accountId:'indexed-1',indexedAccountId:'indexed-1',networkId:'all--0',networkName:'All networks',address:undefined,walletId:'wallet-1',walletName:'Product',accountName:'Current Name'});
});

test('搜索重绘暂未提交时继续等业务结果，普通断言异常不允许重试吞掉',async()=>{
  let reads=0;
  const actual=await waitSearch(async()=>{if(!reads++)throw Error('page.evaluate: Uncommitted React node');return {query:'语言',status:'done'}},s=>s.status==='done','committed query',{timeout:1000});
  assert.equal(actual.query,'语言');assert.equal(reads,2);
  await assert.rejects(waitSearch(async()=>{throw new assert.AssertionError({message:'wrong row identity'})},()=>true,'must not swallow'),/wrong row identity/);
});

test('关闭本次搜索打开的设置弹窗后才恢复首页，不能直接点被遮挡的侧栏',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);let closed=0;
 ui.lastResultRow={type:'Settings',id:'alignment',settingRoute:'SettingAlignPrimaryAccount'};
 ui.modal=()=>({count:async()=>0});ui.destination=async()=>({arrived:true});
 ui.page={url:()=> 'file:///',locator:selector=>({filter:()=>({count:async()=>selector.includes('app-modal-stacks-backdrop')?1:selector.includes('nav-header-close')?1:0,click:async()=>{closed++},waitFor:async()=>{}})})};
 await ui.close();assert.equal(closed,1);assert.equal(ui.lastResultRow,undefined);
});

test('弹窗输入节点在重绘间消失时返回过渡态，不读取不存在的tabs',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);ui.modal=()=>({count:async()=>1,evaluate:async()=>({modal:false})});
 assert.deepEqual(await ui.read(),{modal:false,rows:[],tabs:[]});
});
test('已知正向分类等待延后到达的Tab，不因先返回其他类型而立即失败',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);ui.lastQuery='钱包';let reads=0,clicked=false;
 ui.read=async()=>({modal:true,query:'钱包',status:'done',tabs:++reads>1?['All','Settings']:['All','V2MarketToken'],tabLabels:[{type:'Settings',label:'设置'}],selectedType:clicked?'Settings':'All'});
 ui.page={getByText:()=>({})};ui.modal=()=>({locator:()=>({filter:()=>({count:async()=>1,click:async()=>{clicked=true}})})});
 await ui.selectType('Settings');assert.equal(clicked,true);assert.ok(reads>=3);
});
test('桌面点击详情必须等待原搜索弹窗退出，避免下一次输入被旧导航异步关闭',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);ui.config={};ui.platform='desktop';ui.createdPages=new Set();let modalChecks=0;
 ui.modal=()=>({count:async()=>++modalChecks>=3?0:1});
 ui.page={url:()=> 'file:///',locator:()=>({filter:()=>({count:async()=>0})}),context:()=>({pages:()=>[]}),on:()=>{},off:()=>{}};
 const row={type:'MarketStock',id:'AAPL'};ui.reveal=async()=>({count:async()=>1,click:async()=>{}});ui.destination=async()=>({...row,arrived:true});
 await ui.click(row);assert.ok(modalChecks>=3);
});


test('公开地址页使用已核对目标的返回按钮，不把观察页上下文误判成账户被切换',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);let back=0;
 ui.lastResultRow={type:'Address',id:'bch--0:cashaddr',address:'cashaddr',networkId:'bch--0'};
 ui.modal=()=>({count:async()=>0});ui.destination=async()=>({arrived:true});
 ui.navigationContext=async()=>({path:back?['Home','TabHome']:['Home','TabHomeUrlAccountPage']});
 ui.page={url:()=> 'file:///',locator:selector=>({filter:()=>({count:async()=>selector.includes('nav-header-back')?1:0,click:async()=>{back++}})})};
 await ui.close();assert.equal(back,1);assert.equal(ui.lastResultRow,undefined);
});

test('独立帮助对账使用该类型/查询的语言头，不被后台旧语言行情请求覆盖',async()=>{
 const listeners=new Map(),page={on:(name,fn)=>{const list=listeners.get(name)??[];list.push(fn);listeners.set(name,list)},off:()=>{},evaluate:async()=> 'https://utility.example'};
 const ui=new UniversalSearchPage(page,{platform:'desktop'}),request=(path,locale)=>({url:()=> 'https://utility.example'+path,headers:()=>({'x-onekey-request-locale':locale,'authorization':'not-forwarded'})});
 const originalFetch=globalThis.fetch;
 try{
  for(const listener of listeners.get('request'))listener(request('/utility/v1/help-center/search?keyword=backup','en-US'));
  for(const listener of listeners.get('request'))listener(request('/wallet/v1/proxy/hyperliquid/perpsAsset?query=btc','zh-cn'));
  globalThis.fetch=async(url,options)=>{assert.equal(options.headers['x-onekey-request-locale'],'en-US');assert.equal(options.headers.authorization,undefined);return {ok:true,json:async()=>({code:0,data:[{id:'one',title:'Backup',url:'https://help.onekey.so/en/articles/1'}]})}};
  const result=await ui.oracle('HelpCenter','backup');assert.equal(result[0].title,'Backup');
 }finally{globalThis.fetch=originalFetch;ui.dispose();}
});

test('默认子路由省略时由实际钱包首页控件确认，不能把公开地址页或深层页当首页',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);ui.platform='desktop';let context={tab:'home',path:['Home'],depth:0},hasBack=false;
 ui.walletContext=async()=>({accountId:'original'});
 ui.page={locator:selector=>({filter:()=>({evaluateAll:async()=>[structuredClone(context)],count:async()=>selector.includes('home-more-button')?1:selector.includes('nav-header-back')?Number(hasBack):0})})};
 assert.deepEqual((await ui.navigationContext()).path,['Home','TabHome']);
 hasBack=true;assert.deepEqual((await ui.navigationContext()).path,['Home']);
 hasBack=false;context={tab:'home',path:['Home','TabHomeUrlAccountPage'],depth:0};assert.deepEqual((await ui.navigationContext()).path,context.path);
});

test('本次语言流程拥有的Preferences按实际控件关闭；非本次弹层不自动关闭',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype);let escapes=0;
 ui.modal=()=>({count:async()=>0});ui.languageSettingsOwned=false;ui.lastResultRow=undefined;
 ui.page={url:()=> 'file:///',keyboard:{press:async()=>{escapes++}},locator:selector=>({filter:()=>({count:async()=>selector.includes('setting-language')?1:0,waitFor:async()=>{}})})};
 await ui.close();assert.equal(escapes,0);
 ui.languageSettingsOwned=true;ui.destination=async()=>{throw Error('Search route is not the menu Preferences route')};await ui.close();assert.equal(escapes,1);assert.equal(ui.languageSettingsOwned,false);
});

test('未换语言可使用同语言真实缓存响应；跨语言旧响应与本轮错误语言请求必须区分',async()=>{
 const {EventEmitter}=await import('node:events');const page=new EventEmitter(),ui=new UniversalSearchPage(page,{platform:'desktop',config:{locale:'zh-CN'}});
 const send=()=>{const r={url:()=> 'https://utility.example/utility/v1/help-center/search?keyword=backup',headers:()=>({'x-onekey-request-locale':'zh-cn'})};page.emit('request',r);page.emit('response',{request:()=>r,json:async()=>({code:0,data:[{id:'one',title:'备份',url:'https://help.onekey.so/zh-CN/articles/1'}]})});};
 try{send();ui.publicRequestHeaders.clear();assert.equal((await ui.inputRows('HelpCenter','backup')).length,1);ui.config.locale='en';assert.equal(await ui.inputRows('HelpCenter','backup'),null);send();await assert.rejects(ui.inputRows('HelpCenter','backup'),/different language/);}
 finally{ui.dispose();}
});

test('网络场景先还原原网络再比较派生账户，不把自身网络切换误判为外部账户变化',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype),original={accountId:'derived-old',indexedAccountId:'index-a',walletId:'wallet-a',networkId:'evm--1',networkName:'Ethereum'};
 let current={...original,accountId:'derived-other-chain',networkId:'evm--56'},changed=0;ui.config={allowAccountSwitch:false};ui.networkChanged=true;
 ui.close=async()=>{};ui.restoreMarket=async()=>{};ui.walletContext=async()=>current;ui.setNetwork=async n=>{assert.equal(n.id,original.networkId);changed++;current=original;};ui.page={url:()=> 'file:///'};ui.read=async()=>({modal:false});
 await ui.restoreContext({url:'file:///',wallet:original,searchOpen:false});assert.equal(changed,1);assert.equal(ui.networkChanged,false);
 current={...original,walletId:'outside-wallet',networkId:'evm--56'};ui.networkChanged=true;await assert.rejects(ui.restoreContext({url:'file:///',wallet:original,searchOpen:false}),e=>e.fatalRestore===true);assert.equal(changed,1);
 current={...original,indexedAccountId:'outside-index',networkId:'evm--56'};await assert.rejects(ui.restoreContext({url:'file:///',wallet:original,searchOpen:false}),e=>e.fatalRestore===true);assert.equal(changed,1);
});

test('地址故障前置不通过通用搜索预热缓存；已在目标账户直接返回，公共批次拒绝切换',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype),fixture={walletName:'Test',walletId:'wallet',accountName:'Account',accountId:'account',network:{id:'evm--1',name:'Ethereum'}};
 let touched=0;ui.config={allowAccountSwitch:true};ui.close=async()=>{};ui.walletContext=async()=>({accountId:'account',walletId:'wallet',networkId:'evm--1'});ui.search=async()=>{touched++;throw Error('must not warm address validation');};
 await ui.selectAddressFixture(fixture);assert.equal(touched,0);ui.config={accountIndependentOnly:true};await assert.rejects(ui.selectAddressFixture(fixture),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});

test('观察账户跨钱包恢复先选回原钱包，不能把原EVM网络强行切到SUI观察钱包',async()=>{
 const ui=Object.create(UniversalSearchPage.prototype),original={accountId:'original',walletId:'hd',walletName:'HD',accountName:'Account',networkId:'evm--1',networkName:'Ethereum'};
 let current={accountId:'sui-watch',walletId:'watch',networkId:'sui--mainnet'},restored=0;ui.config={allowAccountSwitch:true};ui.addressAccountChanged=true;ui.networkChanged=true;
 ui.close=async()=>{};ui.restoreMarket=async()=>{};ui.walletContext=async()=>current;ui.selectAddressFixture=async fixture=>{assert.equal(fixture.walletId,original.walletId);assert.equal(fixture.network.id,'evm--1');restored++;current=original;};ui.setNetwork=async()=>{throw Error('must not change the SUI wallet network first');};ui.page={url:()=> 'file:///'};ui.read=async()=>({modal:false});
 await ui.restoreContext({url:'file:///',wallet:original,searchOpen:false});assert.equal(restored,1);assert.equal(ui.addressAccountChanged,false);
});
