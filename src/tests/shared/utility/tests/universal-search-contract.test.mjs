import test from 'node:test';
import assert from 'node:assert/strict';
import {assertSearchContext,assertIdentitySet,assertNavigation,assertTabOrder,assertPreview,normalizeSearchItem,assertVisibleFields,assertQuoteRange,searchLanguageTargets,canonicalSearchNetwork} from '../universal-search-contract.mjs';

test('空态必须有当前已提交查询与有效弹窗，拒绝旧查询或丢失弹窗',()=>{
  const state={modal:true,query:'REQ',status:'done',rows:[]};assertSearchContext(state,'REQ');
  for(const bad of [{...state,modal:false},{...state,query:'ETH'},{...state,status:'loading'}])assert.throws(()=>assertSearchContext(bad,'REQ'));
});
test('规范身份集拒绝漏项、重复、错误类型与顺序，不能只看数量',()=>{
  const a={type:'Address',id:'btc:a'},b={type:'Address',id:'bch:a'};assertIdentitySet([a,b],[a,b],{ordered:true});
  for(const rows of [[a],[a,a],[a,{...b,type:'Dapp'}],[b,a]])assert.throws(()=>assertIdentitySet(rows,[a,b],{ordered:true}));
});
test('目的地须绑定账户、网络、地址或资产身份，点击/关闭不能通过',()=>{
  const target={type:'Address',accountId:'a1',networkId:'btc--0',address:'1ABC'};
  assertNavigation(target,{...target,arrived:true});
  for(const observed of [{arrived:true},{...target,arrived:true,networkId:'bch--0'},{...target,arrived:true,accountId:'a2'},{...target,arrived:true,address:'1WRONG'}])assert.throws(()=>assertNavigation(target,observed));
  assertNavigation({type:'Dapp',url:'https://googl.com/'},{arrived:true,url:'https://googl.com/'});
  assert.throws(()=>assertNavigation({type:'Dapp',url:'https://googl.com/'},{arrived:true,url:'https://google.com/'}));
});
test('Tab保持动态有序，全部首位；未知类型不能静默忽略',()=>{
  assertTabOrder(['All','Address','MarketStock','V2MarketToken','Perp','HelpCenter']);
  for(const tabs of [['Address','All'],['All','Perp','V2MarketToken'],['All','All'],['All','Unknown']])assert.throws(()=>assertTabOrder(tabs));
});
test('预览逐身份对应前五项，dApps额外谷歌项不挤占真实结果',()=>{
  const data=Array.from({length:7},(_,i)=>({type:'Dapp',id:String(i)}));const google={type:'Dapp',id:'google',google:true};
  assertPreview([...data.slice(0,5),google],[...data,google],true);
  assertPreview([google,...data.slice(0,5)],[google,...data],true);
  assert.throws(()=>assertPreview([...data.slice(1,6),google],[...data,google],true));
  assert.throws(()=>assertPreview(data.slice(0,5),[...data,google],true));
});
test('原始搜索对象保留类型和链上/股票/账户身份，缺身份拒绝',()=>{
  assert.equal(normalizeSearchItem({type:'MarketStock',payload:{stockId:'AAPL',symbol:'AAPL',name:'Apple'}}).id,'AAPL');
  assert.equal(normalizeSearchItem({type:'V2MarketToken',payload:{networkId:'evm--1',address:'0x1',symbol:'USDT',name:'Tether'}}).id,'evm--1:0x1');
  assert.throws(()=>normalizeSearchItem({type:'V2MarketToken',payload:{symbol:'USDT'}}));
});

test('行情字段不能用同一行成交量或其他美元数字代替',()=>{
  const row={type:'V2MarketToken',id:'eth:1',title:'Token',symbol:'TOK',text:'TOK Token volume $100',priceText:'NaN',hasImage:true};
  assert.throws(()=>assertVisibleFields(row));
  assertVisibleFields({...row,priceText:'$1.23'});
  assert.throws(()=>assertVisibleFields({...row,priceText:'--'}));
});

test('只有真实Google兜底marker排除计数，Google网站仍是普通dApp',()=>{
  const row=p=>normalizeSearchItem({type:'Dapp',payload:p});
  assert.equal(row({dappId:'SEARCH_ITEM_ID',url:'https://www.google.com/search?q=eth',name:'Google search'}).google,true);
  assert.equal(row({dappId:'google-drive',url:'https://drive.google.com',name:'Google Drive'}).google,false);
});

test('同地址BTC和BCH结果身份不能合并',()=>{
  const row=networkId=>normalizeSearchItem({type:'Address',payload:{networkId,address:'1ABC'}});
  assertIdentitySet([row('btc--0'),row('bch--0')],[row('btc--0'),row('bch--0')]);
  assert.notEqual(row('btc--0').id,row('bch--0').id);
});

test('价格按独立窗口和显示精度核对，错误金额不能只凭美元符号通过',()=>{
  assertQuoteRange('$1.23','1.231','1.239');assertQuoteRange('$1.23K','1231','1232');
  assert.throws(()=>assertQuoteRange('$12.30','1.231','1.239'));
  assertQuoteRange('< $0.001','0.0002','0.0003');
  assert.throws(()=>assertQuoteRange('< $0.001','0.1','0.2'));
});

test('中英文使用当前真实可选语言值，原设置不可恢复时禁止先修改',()=>{
  const items=['system','en','zh-CN'].map(value=>({value}));
  assert.deepEqual(searchLanguageTargets({rawLocale:'system',items}),[['zh-CN','助记词'],['en','backup']]);
  assert.throws(()=>searchLanguageTargets({rawLocale:'en-US',items}),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});

test('网络别名不把缺失字段映射到未配置code的链',()=>{
  const bindings=[{id:'evm--1',name:'Ethereum'},{id:'all--0',name:'All'}];
  assert.equal(canonicalSearchNetwork(undefined,bindings),undefined);assert.equal(canonicalSearchNetwork('',bindings),'');
  assert.equal(canonicalSearchNetwork('btc',bindings),'btc--0');
  assert.throws(()=>canonicalSearchNetwork('btc',[{id:'wrong',code:'btc'}]),/Unambiguous/);
});

test('公开批次禁止已有账户和资产详情点击，保留公开地址和市场入口',async()=>{
 const {assertSearchRowScope}=await import('../universal-search-contract.mjs');const scope={accountIndependentOnly:true};
 for(const row of [{type:'Address',accountId:'private-account'},{type:'AccountAssets'}])assert.throws(()=>assertSearchRowScope(row,scope),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
 for(const row of [{type:'Address',address:'public-address'},{type:'Perp'},{type:'V2MarketToken'},{type:'Settings'}])assertSearchRowScope(row,scope);
});

test('已安装包的设置sectionName也绑定实际偏好分类，不能只有id而无目标页断言',()=>{
 const row=normalizeSearchItem({type:'Settings',payload:{id:'language',title:'语言',sectionName:'Preferences'}});
 assert.equal(row.settingsTab,'Preferences');assertNavigation(row,{arrived:true,type:'Settings',id:'language',settingsTab:'Preferences'});
 assert.throws(()=>assertNavigation(row,{arrived:true,type:'Settings',id:'language',settingsTab:'Security'}));
});

test('缺报价识别保留真实零价，名称显示允许接口首尾空白',async()=>{
 const {isMissingSearchQuote,assertVisibleFields}=await import('../universal-search-contract.mjs');
 for(const value of [null,undefined,'--',' — ','N/A',''])assert.equal(isMissingSearchQuote(value),true);
 for(const value of [0,'0','0.00','0.000001'])assert.equal(isMissingSearchQuote(value),false);
 assert.doesNotThrow(()=>assertVisibleFields({type:'V2MarketToken',title:' Ethereum',symbol:'ETH ',text:'ETH Ethereum',priceText:'$1.00',hasImage:true}));
 assert.doesNotThrow(()=>assertVisibleFields({type:'V2MarketToken',title:'Bitcoin',text:'Bitcoin',priceText:'$0.00',hasImage:true}));
});

test('用户确认无报价代币可展示零价，仍拒绝错误金额、占位和非代币无依据兜底',async()=>{
 const {assertServerSearchQuote}=await import('../universal-search-contract.mjs');
 const token={type:'V2MarketToken',priceText:'$0.00'};
 for(const price of ['--',null,undefined,0,'0.00'])assert.doesNotThrow(()=>assertServerSearchQuote(token,price));
 for(const priceText of ['$0.01','$1.00','--','NaN'])assert.throws(()=>assertServerSearchQuote({...token,priceText},'--'));
 assert.doesNotThrow(()=>assertServerSearchQuote({...token,priceText:'$1.25'},'1.25'));
 assert.throws(()=>assertServerSearchQuote({...token,priceText:'$0.00'},'1.25'));
 assert.throws(()=>assertServerSearchQuote({...token,type:'Perp'},'--'),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});
});


test('接口空名称的代币仍核对可见代码，不能用不存在的名称阻断其他结果与详情',async()=>{
 const {assertVisibleFields}=await import('../universal-search-contract.mjs');
 assert.doesNotThrow(()=>assertVisibleFields({type:'V2MarketToken',title:'',symbol:'tBTC',text:'tBTC $50',priceText:'$50',hasImage:true}));
 assert.throws(()=>assertVisibleFields({type:'V2MarketToken',title:'',symbol:'tBTC',text:'other $50',priceText:'$50',hasImage:true}),/symbol/);
 assert.throws(()=>assertVisibleFields({type:'V2MarketToken',title:'Bitcoin',symbol:'BTC',text:'BTC $50',priceText:'$50',hasImage:true}),/name\/title/);
});


test('相同文章ID仍独立核对语言URL与标题，不能由行自己的props自证',async()=>{
 const {assertSearchMetadata}=await import('../universal-search-contract.mjs');
 const expected={type:'HelpCenter',id:'article',title:'Backup',url:'https://help.onekey.so/en/articles/1'};
 assert.doesNotThrow(()=>assertSearchMetadata({...expected,title:' Backup '},expected));
 assert.throws(()=>assertSearchMetadata({...expected,url:'https://help.onekey.so/zh-CN/articles/1'},expected),/Independent result url/);
 assert.throws(()=>assertSearchMetadata({...expected,title:'Old'},expected),/Independent result title/);
});


test('USDC后缀先于USD剥离，不能残留C导致合约报价被跳过',async()=>{
 const {assertQuoteRange}=await import('../universal-search-contract.mjs');assert.doesNotThrow(()=>assertQuoteRange('1.25 USDC','1.25','1.25'));
});

test('推荐代币全页详情要求同链同合约、真实可见详情及代码，单有URL不能通过',async()=>{
 const {marketUrlDestination}=await import('../universal-search-contract.mjs');
 const row={type:'V2MarketToken',id:'evm--56:0x123',networkId:'evm--56',address:'0x123',symbol:'EVAA'};
 const url='file:///market/token/bsc/0x123?isNative=false&from=Search';
 const proof={detailVisible:true,detailText:'EVAA EVAA protocol $1.25'};
 assertNavigation(row,marketUrlDestination(row,url,proof));
 for(const [target,state]of [[url.replace('bsc','eth'),proof],[url.replace('0x123','0x124'),proof],[url,{...proof,detailVisible:false}],[url,{...proof,detailText:'Other EVAA2'}],[url.replace('/market/token/','/other/'),proof]])assert.equal(marketUrlDestination(row,target,state).arrived,false);
});
