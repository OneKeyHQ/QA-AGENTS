// Actual continuous UI flows for the confirmed Universal Search cases (2026-12-04).
// Legacy IDs 001/002/004~007 retain their meaning. 003 restores Token coverage.
import assert from 'node:assert/strict';
import {createSearchHarness} from './universal-search-harness.mjs';
import {waitSearch} from './universal-search-page.mjs';
import {addressGroups,assertPublicAddressResults,verifyOwnedAddress,readAddressRows,scopedAddressContext} from './universal-search-addresses.mjs';
import {createInputHistoryGroups} from './universal-search-input-history.mjs';
import {assertIdentitySet,assertTabOrder,assertPreview,assertVisibleFields,assertServerSearchQuote,assertSearchMetadata,isMissingSearchQuote,searchLanguageTargets,SearchSampleUnavailable,identity} from './universal-search-contract.mjs';
export const DEFAULT_CONFIG={btcAddress:'1MPnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ',bchAddress:'bitcoincash:qr0mzmy5ce8g4mlnmuefuhzyr5yzm23ufy6u5s753z',accountNameExact:'Account #1',accountNameFuzzy:'acco'};
export function classifyDynamicTabExpectation({targetTab,availableTabs=[],modalState='unknown'}){
  if(availableTabs.includes(targetTab))return {status:'visible',stepStatus:'passed',detail:`visible; tabs=${availableTabs.join('|')}`};
  if(['results','empty'].includes(modalState))return {status:'hidden',stepStatus:'skipped',detail:`动态隐藏；tabs=${availableTabs.join('|')||'无'}, state=${modalState}`};
  return {status:'invalid',stepStatus:'failed',detail:`搜索态异常；tabs=${availableTabs.join('|')||'无'}, state=${modalState}`};
}
function sample(condition,reason){if(!condition)throw new SearchSampleUnavailable(reason)}
async function backToSearch(ui,query){if(!(await ui.read()).modal)await ui.close();if(!(await ui.read()).modal&&ui.resetToHome)await ui.resetToHome(ui.page);return ui.search(query)}
async function matchingType(ui,type,query,{checkQuotes=true}={}){
  await backToSearch(ui,query);
  const captured=type==='Perp'?null:await ui.inputRows(type,query);
  let expected=captured??await ui.oracle(type,query);sample(expected.length,`Independent ${type} has no sample for ${query}`);
  await waitSearch(()=>ui.read(),s=>s.tabs.includes(type),`Expected ${type} tab for independently available ${query}`);
  const actual=await ui.collect(type);
  if(captured){const complete=await ui.inputRows(type,query);if(type==='MarketStock')expected=complete;else{try{assertIdentitySet(complete,captured);}catch{throw new SearchSampleUnavailable(`Actual ${type} response identity window changed during collection`);}}}
  if(!captured){const after=await ui.oracle(type,query);try{assertIdentitySet(after,expected,{ordered:type==='Perp'});}catch{throw new SearchSampleUnavailable(`Independent ${type} identity window changed during collection`);}}
  try{assertIdentitySet(actual,expected,{ordered:type==='Perp'});}catch(error){if(!captured&&type!=='Perp')throw new SearchSampleUnavailable(`No matching server-input capture for this cached ${type} query; current live identities differ and cannot establish a UI omission`);throw error;}

  for(const row of actual)assertSearchMetadata(row,expected.find(value=>identity(value)===identity(row)));
  if(checkQuotes&&type!=='HelpCenter')await verifyQuotes(ui,type,query,actual);

  return {actual,expected};
}
async function verifyQuotes(ui,type,query,actual){
  const inputQuotes=await ui.quotes(type,query);
  for(const row of actual){
    sample(inputQuotes?.has(row.id),`No matching raw server quote captured for ${identity(row)} / ${query}; cached input cannot be replaced by a current UI value`);
    const price=inputQuotes.get(row.id);
    try{assertServerSearchQuote(row,price);}
    catch(error){error.actual={identity:identity(row),displayPrice:row.priceText,expandedPrice:row.priceNumericText};error.expected={matchedServerInputPrice:price,missingQuote:isMissingSearchQuote(price)};throw error;}
  }
}
async function clickAndVerify(ui,row){const destination=await ui.click(row);await ui.assertDestination(row,destination);return `已独立核对 ${identity(row)} 的目标身份`}
function accountFixtures(config){sample(config.allowAccountSwitch,'Account batch not authorized; set UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH=1 only after target confirmation');sample(Array.isArray(config.accounts)&&config.accounts.length,'Configure this batch accounts in UNIVERSAL_SEARCH_FIXTURES');return config.accounts}
const groups=[
 {code:'001',name:'地址：BTC/BCH、已有账户与无效地址',run:async(ui,step,c)=>{
   await step('完整BTC地址同时展示BTC/BCH，分别跳转并核对全地址与网络',async()=>{
     await backToSearch(ui,c.btcAddress);await ui.selectType('Address');const targets={'btc--0':c.btcAddress,'bch--0':c.bchAddress};sample(c.btcAddress===DEFAULT_CONFIG.btcAddress||c.bchAddress!==DEFAULT_CONFIG.bchAddress,'A custom BTC address needs its independently converted BCH fixture');const rows=await ui.collect('Address');
     sample(!rows.some(r=>r.accountId),'Public BTC address is already an owned account; use a fresh fixture session');
     assertPublicAddressResults(rows,[{network:{id:'btc--0',name:'BTC'},address:c.btcAddress},{network:{id:'bch--0',name:'BCH'},address:c.bchAddress}]);
     assert.equal(rows.length,2,'Exactly BTC and BCH address results');assert.equal(rows.map(r=>r.networkId).sort().join(','),'bch--0,btc--0');
     for(const row of rows){assert.equal(row.address,targets[row.networkId],'Independent per-network public address including BCH CashAddr');assertVisibleFields(row);const networkName=row.raw.network?.shortname??row.raw.network?.name;assert.ok(networkName&&row.text.includes(networkName),'Selected network name visible');assert.ok(row.text.includes(targets[row.networkId].slice(0,4))&&row.text.includes(targets[row.networkId].slice(-4)),'Address display prefix/suffix');await clickAndVerify(ui,row);await backToSearch(ui,c.btcAddress);}
     return 'BTC、BCH各自的网络与完整地址读回一致';
   });
   await step('已有账户完整地址→准确账户及网络',async()=>{
     const accounts=accountFixtures(c);sample(accounts.every(a=>a.address&&a.accountId&&a.walletId&&a.network?.id),'Every owned fixture needs complete wallet/account/network/address identity');
     for(const account of accounts)await scopedAddressContext(ui,()=>verifyOwnedAddress(ui,account));return `${accounts.length}个账户逐项核对，且无同地址新网络建议`;
   });
   await step('同一HD钱包TRON地址不串入Neo N3',async()=>{
     const accounts=accountFixtures(c),tron=accounts.find(a=>a.walletType==='hd'&&a.network?.id==='tron--0x2b6653dc');
     sample(tron&&accounts.some(a=>a.walletId===tron.walletId&&a.network?.id==='neo--3'),'需同一HD钱包的TRON/Neo N3独立账户样本');return scopedAddressContext(ui,()=>verifyOwnedAddress(ui,tron));
   });
   await step('SUI观察账户名称大小写命中并到达准确账户',async()=>{
     const account=accountFixtures(c).find(a=>a.walletType==='watch'&&a.network?.id==='sui--mainnet'&&a.accountName?.toLowerCase()==='sui-watch');sample(account,'需本批SUI-watch观察账户身份，不自动改名或创建');
     for(const query of ['SUI-watch','sui-WATCH'])await scopedAddressContext(ui,()=>verifyOwnedAddress(ui,account,{query}));return '两种大小写分别选中相同SUI观察账户';
   });
   await step('非EVM当前网络下检索BSC观察地址并保留其实际网络',async()=>{
     const accounts=accountFixtures(c),bsc=accounts.find(a=>a.walletType==='watch'&&a.network?.id==='evm--56'),nonEvm=accounts.find(a=>a.network?.id&&!a.network.id.startsWith('evm--')&&!a.network.aggregate);sample(bsc&&nonEvm,'需BSC观察账户及已配置非EVM账户作为当前网络上下文');
     return scopedAddressContext(ui,async()=>{await ui.close();if(ui.resetToHome)await ui.resetToHome(ui.page);await ui.selectAddressFixture(nonEvm);assert.equal((await ui.walletContext()).networkId,nonEvm.network.id);return verifyOwnedAddress(ui,bsc);});
   });
   for(const query of [c.btcAddress.slice(0,25),'1mpnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ'])await step(`地址负例 ${query}`,async()=>{
     const state=await backToSearch(ui,query);const rows=state.tabs.includes('Address')?await ui.collect('Address'):[];
     assert.equal(rows.filter(r=>['btc--0','bch--0'].includes(r.networkId)).length,0,'Wrong/incomplete address cannot create BTC/BCH URL wallet result');return '对应BTC/BCH结果为0，其他类型不误判';
   });
 }},
 {code:'002',name:'账户名：完整集合、网络差异、跨钱包与特殊字符',requiresAccount:true,run:async(ui,step,c)=>{
   const accounts=accountFixtures(c);sample(c.accountInventoryComplete,'Full expected account inventory must be explicitly prepared');sample(c.networks?.length,'Need single-chain and aggregate network fixtures with exact ids/names');
   for(const network of c.networks)await step(`账户名与字段 ${network.name}`,async()=>{
     await ui.setNetwork(network);let lower;
     for(const query of [c.accountNameExact,c.accountNameFuzzy,c.accountNameFuzzy.toUpperCase()]){
       await backToSearch(ui,query);await ui.selectType('Address');const rows=await ui.collect('Address');
       const expected=accounts.filter(a=>a.accountName.toLowerCase().includes(query.toLowerCase())).map(a=>({type:'Address',id:a.accountIds?.[network.id]??a.accountId}));
       sample(expected.length,`Prepared account inventory has no ${query} match`);assertIdentitySet(rows,expected);
       for(const row of rows){assertVisibleFields(row);const account=accounts.find(a=>(a.accountIds?.[network.id]??a.accountId)===row.accountId);assert.ok(account);assert.ok(row.text.includes(account.accountName));if(account.walletName)assert.ok(row.text.includes(account.walletName));assert.match(row.valueText??'',/(?:\$|USD|¥)\s*[\d,.]+/u,'Dedicated visible asset value');
         const addressVisible=!!row.address&&(row.text.includes(row.address.slice(0,6))&&row.text.includes(row.address.slice(-4)));assert.equal(addressVisible,!network.aggregate,'Address field differs by network scope');}
       if(query===c.accountNameFuzzy)lower=rows;
       if(query===c.accountNameFuzzy.toUpperCase())assertIdentitySet(rows,lower);
     }
     return '精确/大小写/完整账户集合与单链/聚合字段逐项对账';
   });
   await step('跨钱包点击后核对当前账户',async()=>{for(const account of accounts){await ui.selectAccount(account);assert.equal((await ui.walletContext())?.accountId,account.accountId);}return `${accounts.length}个配置账户逐项选中`});
   await step('特殊字符临时改名、搜索与恢复',async()=>{
     const account=accounts[0];await ui.selectAccount(account);const name='abcd1234喊腻😂';const original=(await ui.walletContext())?.accountName;sample(original,'Original name must be readable before attempting any rename');let attempted=false;
     try{sample(ui.env.UNIVERSAL_SEARCH_ALLOW_RENAME==='1','Renaming needs explicit UNIVERSAL_SEARCH_ALLOW_RENAME=1');attempted=true;await ui.renameAccount(name);await backToSearch(ui,'abcd1234');await ui.selectType('Address');const rows=await ui.collect('Address');assert.ok(rows.some(r=>r.accountId===account.accountId&&r.text.includes(name)));}
     finally{if(attempted){try{await ui.close();await ui.renameAccount(original);assert.equal((await ui.walletContext())?.accountName,original);}catch(e){throw Object.assign(e,{fatalRestore:true})}}}
     return '临时账户名可检索且原名独立恢复';
   });
 }},
 {code:'003',name:'代币：代码、名称、大小写与无报价',run:async(ui,step,c)=>{
   let upper;
   for(const query of ['BTC','btc','Ethereum','eth'])await step(`代币完整结果与详情 ${query}`,async()=>{
     const {actual}=await matchingType(ui,'V2MarketToken',query,{checkQuotes:false});actual.forEach(r=>assertVisibleFields(r));
     if(query==='BTC')upper=actual;if(query==='btc'&&upper)assertIdentitySet(actual,upper);
     // Preserve the failure but still exercise detail navigation. Reuse this
     // captured result window rather than searching/scanning the list twice.
     await step(`代币独立报价校验 ${query}`,async()=>{await verifyQuotes(ui,'V2MarketToken',query,actual);return '每一行报价与本次公共响应输入对应';});
     await clickAndVerify(ui,actual[0]);return '完整身份集合、独立元数据、可见字段与目标详情已核对；行情结果见子步骤';
   });
   await step('无报价代币仍可查询与进入详情',async()=>{
     const query=c.noPriceTokenQuery??'9999j2A8sXUtHtDoQdk528oVzhaKBsXyRGZ67FKGoi7H';const {actual}=await matchingType(ui,'V2MarketToken',query,{checkQuotes:false});const quotes=await ui.quotes('V2MarketToken',query);
     const row=actual.find(r=>quotes?.has(r.id)&&isMissingSearchQuote(quotes.get(r.id)));sample(row,'Current public response has no unquoted token; supply noPriceTokenQuery');
     // Server-derived display and detail navigation are independent assertions.
     await ui.reveal(row).then(async handle=>{await handle.scrollIntoViewIfNeeded();if(handle.dispose)await handle.dispose();});
     await step('无报价代币按接口缺省值显示零价',async()=>{assertVisibleFields(row);assertServerSearchQuote(row,quotes.get(row.id));return row.id;});
     return clickAndVerify(ui,row);
   });
 }},
 {code:'004',name:'dApps与网站：域名、谷歌与联想目标',run:async(ui,step)=>{
   for(const query of ['baidu.com','googl.com','https://www.baidu.com','safe.global'])await step(`网站与谷歌分别跳转 ${query}`,async()=>{
     if(query==='safe.global'){const addresses=await readAddressRows(ui,query);assert.equal(addresses.filter(r=>!r.accountId).length,0,'safe.global must not create Near or other new-address suggestions');}
     await backToSearch(ui,query);await ui.selectType('Dapp');const rows=await ui.collect('Dapp');const google=rows.filter(r=>r.google),sites=rows.filter(r=>!r.google&&r.url);
     assert.equal(google.length,1);const expected=new URL(query.startsWith('http')?query:'https://'+query);const site=sites.find(r=>new URL(r.url).hostname===expected.hostname);assert.ok(site,'Original input website must remain uncorrected');
     assert.ok(google[0].text.includes(query),'Google label retains original input');assert.equal(new URL(google[0].url).searchParams.get('q'),query);
     await clickAndVerify(ui,{...site,url:expected.href});await backToSearch(ui,query);await ui.selectType('Dapp');const fresh=(await ui.collect('Dapp')).find(r=>r.google);return clickAndVerify(ui,fresh);
   });
   for(const query of ['uniswap','Jupiter','Venus','uni','jup','swap'])await step(`dApp关键词与目标 ${query}`,async()=>{
     await backToSearch(ui,query);await ui.selectType('Dapp');const rows=await ui.collect('Dapp');assert.ok(rows.some(r=>r.google));const matches=rows.filter(r=>!r.google&&r.title?.toLowerCase().includes(query.toLowerCase()));
     assert.ok(matches.length,'Exact/fuzzy dApp suggestions must contain keyword');assert.ok(matches[0].hasImage,'dApp icon');return clickAndVerify(ui,matches[0]);
   });
 }},
 {code:'005',name:'我的资产：地址、代码、名称、详情与账户隔离',requiresAccount:true,run:async(ui,step,c)=>{
   const accounts=accountFixtures(c);sample(new Set(accounts.map(a=>a.accountId)).size>=2,'Need two distinct batch accounts with different asset sets');sample(c.assets?.length,'Need independently prepared asset identity fixtures');sample(c.networks?.some(n=>n.aggregate)&&c.networks?.some(n=>!n.aggregate),'Need both single and aggregate network fixtures');
   for(const account of accounts.slice(0,2))sample(c.assets.some(a=>a.accountId===account.accountId&&a.symbol?.toLowerCase()==='usdt'),'Each account must have prepared positive USDT asset data');
   const assetQueries=['0xdac17f958d2ee523a2206206994597c13d831ec7','usdt','USDT','Tether'];
   const expectedFor=(account,network,query)=>c.assets.filter(a=>a.accountId===account.accountId&&(network.aggregate||a.networkId===network.id)&&[a.address,a.symbol,a.name].some(v=>v?.toLowerCase().includes(query.toLowerCase()))).map(a=>({type:'AccountAssets',id:`${a.networkId}:${a.address}`}));
   sample(c.networks.some(network=>assetQueries.some(query=>{const sets=accounts.slice(0,2).map(a=>expectedFor(a,network,query).map(identity).sort().join('|'));return sets[0]!==sets[1];})),'Need a tested keyword/network whose expected asset identities differ between accounts');
   for(const account of accounts.slice(0,2))sample(c.networks.some(n=>!n.aggregate&&assetQueries.some(q=>expectedFor(account,n,q).length)),'Each account needs a positive tested single-chain asset sample');
   for(const account of accounts.slice(0,2))for(const network of c.networks)await step(`资产检索 ${account.accountName}/${network.name}`,async()=>{
     await ui.selectAccount(account);await ui.setNetwork(network);let lower;
     for(const query of assetQueries){
       const expected=expectedFor(account,network,query);
       const state=await backToSearch(ui,query);const rows=state.tabs.includes('AccountAssets')?await ui.collect('AccountAssets'):[];assertIdentitySet(rows,expected);
       if(query==='usdt')lower=rows;if(query==='USDT')assertIdentitySet(rows,lower);
       for(const row of rows){assertVisibleFields(row);assert.ok(c.assets.some(a=>a.accountId===account.accountId&&`${a.networkId}:${a.address}`===row.id),'No previous-account asset');}
       if(rows.length)await clickAndVerify(ui,{...rows[0],accountId:account.accountIds?.[rows[0].networkId]??account.accountId,walletId:account.walletId});
     }
     return '当前账户/网络完整资产集合与详情已独立核对';
   });
 }},
 {code:'006',name:'合约：代码、别名、排序与不支持资产',run:async(ui,step)=>{
   for(const query of ['比特','eth','黄金','Tsla','et'])await step(`合约完整结果与目标 ${query}`,async()=>{
     const {actual}=await matchingType(ui,'Perp',query);for(const row of actual){assertVisibleFields(row);assert.ok(row.title&&row.symbol);if(row.maxLeverage>0)assert.ok(row.text.split(/\s+/).includes(`${row.maxLeverage}x`),'Visible leverage badge has the independent expected value');if(row.assetType&&row.assetType!=='perps')assert.ok(row.text.toLowerCase().split(/\s+/).includes(row.assetType.toLowerCase()),'Visible market type badge');}
     return clickAndVerify(ui,actual[0]);
   });
   for(const query of ['USDC','REQ'])await step(`未上线合约 ${query}`,async()=>{
     const independent=await ui.oracle('Perp',query);sample(!independent.some(r=>r.symbol?.toUpperCase()===query),'Previously unlisted fixture is now tradable; choose an independently unlisted asset');
     const state=await backToSearch(ui,query);const rows=state.tabs.includes('Perp')?await ui.collect('Perp'):[];assert.equal(rows.filter(r=>r.symbol?.toUpperCase()===query).length,0,'Unsupported exact contract is absent');
     if(state.tabs.includes('V2MarketToken'))await matchingType(ui,'V2MarketToken',query,{checkQuotes:false});return '只排除对应合约，不把其他类型当成错误';
   });
 }},
 {code:'007',name:'设置：关键字与准确设置页面',run:async(ui,step)=>{
   await step('支持端设置搜索、结果身份及目标页面',async()=>{
     sample(ui.platform==='desktop','Confirmed Settings search is App-only; Web/Extension not applicable');
     for(const query of ['钱包','语言']){await backToSearch(ui,query);await ui.selectType('Settings');const rows=await ui.collect('Settings');assert.ok(rows.length);const matches=rows.filter(r=>r.text.includes(query)||r.title?.includes(query));assert.ok(matches.length);await clickAndVerify(ui,matches[0]);}
   });
 }},
 {code:'008',name:'全部：分组顺序、动态类型、前五条及显示更多',run:async(ui,step,c)=>{
   for(const query of ['ETH','wallet','Account'])await step(`Tab顺序、类型隔离与保留查询 ${query}`,async()=>{
     await backToSearch(ui,query);const state=await ui.waitForPublicTail(query);assertTabOrder(state.tabs);for(const type of state.tabs.filter(t=>t!=='All'&&(!c.accountIndependentOnly||!['Address','AccountAssets'].includes(t)))){const rows=await ui.collect(type);assert.ok(rows.every(r=>r.type===type));assert.equal((await ui.read()).input,query);}return state.tabs.join(' → ');
   });
   await step('普通入口账户分组在代币、合约之前',async()=>{
     sample(c.accounts?.some(a=>a.accountName?.toLowerCase().includes('eth')),'Prepare an ETH-named batch account for three-type ordering');const state=await backToSearch(ui,'ETH');await ui.selectType('All');const rows=await ui.collect('All');const order=[...new Set(rows.map(r=>r.type))];assert.ok(order.includes('Address')&&order.includes('V2MarketToken')&&order.includes('Perp'));assertTabOrder(['All',...order]);assert.ok(order.indexOf('Address')<order.indexOf('V2MarketToken'));return order.join(' → ');
   });
   await step('多类型预览前5条、谷歌兜底及显示更多',async()=>{
     const query=c.previewQuery??'ETH';await backToSearch(ui,query);let state=await ui.waitForPublicTail(query);sample(state.tabs.length>2,'Need a multi-type query with at least one >5-result section');await ui.selectType('All');const preview=await ui.collect('All');state=await ui.read();let overflow=0;
     for(const type of state.tabs.filter(t=>t!=='All'&&(!c.accountIndependentOnly||!['Address','AccountAssets'].includes(t))))await step(`分组预览与显示更多 ${type}`,async()=>{
       const full=await ui.collect(type);const real=full.filter(r=>!r.google);await ui.selectType('All');const shown=preview.filter(r=>r.type===type);const more=await ui.showMoreAvailable(type);assertPreview(shown,full,more);
       if(real.length>5){overflow++;await ui.showMore(type);assert.equal((await ui.read()).selectedType,type);assert.equal((await ui.read()).input,query);assertIdentitySet(await ui.collect(type),full,{ordered:true});}return `${type}预览与本次完整集合对应`;
     });
     sample(overflow,'No overflowing section in this sample; show-more scenario not exercised');return `${overflow}类执行显示更多，结果分别见子步骤`;
   });
 }},
 {code:'009',name:'股票：代码、名称、详情与长列表',run:async(ui,step,c)=>{
   let upper;for(const query of ['AAPL','aapl','Apple','TSLA'])await step(`股票完整集合与详情 ${query}`,async()=>{
     const {actual}=await matchingType(ui,'MarketStock',query);actual.forEach(r=>assertVisibleFields(r));if(query==='AAPL')upper=actual;if(query==='aapl'&&upper)assertIdentitySet(actual,upper);return clickAndVerify(ui,actual[0]);
   });
   await step('长列表追加去重并点击后续股票',async()=>{
     const query=c.stockPagingQuery??'co';const {actual,expected}=await matchingType(ui,'MarketStock',query,{checkQuotes:false});sample(expected.length>20,'Need a stock query exceeding one server page');assert.equal(new Set(actual.map(identity)).size,actual.length);return clickAndVerify(ui,actual[20]);
   });
 }},
 {code:'010',name:'帮助中心：文章、语言、最近搜索及失败恢复',run:async(ui,step,c)=>{
   for(const query of ['助记词','备份','backup'])await step(`文章搜索及官方目标 ${query}`,async()=>{
     const {actual}=await matchingType(ui,'HelpCenter',query);for(const row of actual){assert.ok(row.title&&row.text.includes(row.title));if(row.summary?.trim())assert.ok(row.text.includes(row.summary.replace(/\s+/g,' ').trim()));assert.equal(new URL(row.url).origin,'https://help.onekey.so');}return clickAndVerify(ui,actual[0]);
   });
   await step('中英文文章与最近搜索回填标题',async()=>{
     sample(c.isolated||c.allowLocalPreferences,'Language/recent-search requires an isolated profile or this batch local-preferences authorization');const language=await ui.language();const targets=searchLanguageTargets(language);
     try{for(const [locale,query] of targets)await step(`文章语言与标题回填 ${locale}`,async()=>{await ui.setLanguage(locale);const {actual,expected}=await matchingType(ui,'HelpCenter',query);const article=actual[0],source=expected.find(row=>identity(row)===identity(article));assert.ok(source?.title,'Independent selected article title');await clickAndVerify(ui,article);await backToSearch(ui,'');await ui.clickRecent(article);assert.equal(await ui.input().inputValue(),source.title,'Recent search fills the clicked article title');return '当前语言和所点击文章标题均核对';});}
     finally{try{await ui.setLanguage(language.rawLocale);}catch(e){throw Object.assign(e,{fatalRestore:true})}}return '中英文分项结果见子步骤，原语言已恢复';
   });
   for(const mode of ['delay','abort'])await step(`帮助接口${mode}期间其他结果与恢复`,async()=>faultAndRecover(ui,'HelpCenter',mode,c.helpFaultQueries?.[mode]??(mode==='delay'?(c.helpFaultQuery??'wallet'):'recovery')));
 }},
 {code:'011',name:'输入更新：竞态、分类失败恢复与初始态',run:async(ui,step,c)=>{
   await step('快速AAPL→ETH→backup不残留旧词/旧类型',async()=>{
     await ui.rapidSearch(['AAPL','ETH','backup']);const state=await ui.waitForPublicTail('backup');assert.equal(state.query,'backup');assert.equal(state.input,'backup');assertTabOrder(state.tabs);
     for(const type of ['MarketStock','V2MarketToken','HelpCenter'].filter(t=>state.tabs.includes(t))){const expected=await ui.inputRows(type,'backup')??await ui.oracle(type,'backup');assertIdentitySet(await ui.collect(type),expected);}return '最后查询与完整身份集合一致';
   });
   await step('选中类型无结果时回到全部',async()=>{
     await matchingType(ui,'MarketStock','AAPL');await backToSearch(ui,'backup');const state=await ui.waitForPublicTail('backup');if(!state.tabs.includes('MarketStock'))assert.equal(state.selectedType,'All');else throw new SearchSampleUnavailable('backup currently matches stocks, cannot establish disappearing-tab prerequisite');return '原股票Tab消失且已回全部';
   });
   for(const type of ['MarketStock','V2MarketToken'])await step(`${type}失败不阻断其他类型且可恢复`,async()=>faultAndRecover(ui,type,'abort',c.faultQueries?.[type]??(type==='MarketStock'?'co':'chainlink')));
   for(const query of ['','   ','@#$%','XYZZZ999'])await step(`输入边界 ${JSON.stringify(query)}`,async()=>{
     const state=await backToSearch(ui,query);assert.equal(state.input,query);if(!query.trim()){assert.equal(state.status,'init');assert.equal(state.tabs.length,0,'Initial state has no search-type tabs');}
     else{assert.equal(state.status,'done');const rows=state.tabs.includes('All')?await ui.collect('All'):state.rows;assert.ok(rows.every(r=>r.google),'Unmatched types hidden; only Google fallback may remain');}await backToSearch(ui,'ETH');assert.equal((await ui.read()).query,'ETH');return '查询/初始态/兜底及再次输入均核对';
   });
 }}
];
async function faultAndRecover(ui,type,mode,query){
  await backToSearch(ui,query==='ETH'?'BTC':'ETH');
  const expected=await ui.oracle(type,query);sample(expected.length,`Independent ${type} has no sample for fault query`);
  await ui.search('XYZZZ999');
  let injection,searching;
  try{
    injection=await ui.fault(type,mode,{query});
    if(mode==='delay'){
      searching=ui.search(query);searching.catch(()=>{});
      try{await waitSearch(()=>injection.hits,n=>n>0,'Target page request enters the held gate',{timeout:5000});}
      catch(e){if(e.code==='UNIVERSAL_SEARCH_WAIT_TIMEOUT')throw new SearchSampleUnavailable(`${type} request was cached or sent outside this page; delay was not exercised`);throw e;}
      const pending=await waitSearch(()=>ui.read(),s=>s.query===query&&s.rows.some(r=>r.type!==type&&!r.google),'Other results visible while target request remains held',{timeout:6000});
      assert.ok(pending.rows.every(r=>r.type!==type),'No stale target rows while target is pending');
      const other=pending.tabs.find(t=>t!=='All'&&t!==type);
      assert.ok(other,'Another category can be selected before target completes');
      await ui.selectType(other);assert.ok((await ui.collect(other)).length,'Other category usable while target pending');
      injection.release();await searching;
    }else{
      const state=await ui.search(query);
      sample(injection.hits>0,`${type} request was cached or sent outside this page; abort was not exercised`);
      if(state.tabs.includes(type))await ui.selectType(type);
      const target=(await ui.read()).rows.filter(r=>r.type===type);
      assert.equal(target.length,0,'Failed category cannot retain previous-query rows');
      const others=state.tabs.filter(t=>!['All',type].includes(t));sample(others.length,'Need another type to prove failure isolation');
      for(const other of others)assert.ok((await ui.collect(other)).length,'Other completed category remains usable');
    }
  }finally{
    if(injection)await injection.restore();
    if(searching)await searching.catch(()=>{});
  }
  await ui.search('XYZZZ999');const {actual}=await matchingType(ui,type,query);assert.ok(actual.length);
  return `${type}实际请求${injection.hits}次命中本页注入，恢复后独立集合一致`;
}
export function createUniversalSearchTests({prefix,namePrefix='',platform='desktop',triggerFn,resetToHome,config={},testIds,customTests,screenshotDir}={}){
  const available=platform==='desktop'?[...groups,...addressGroups,...createInputHistoryGroups({matchingType,clickAndVerify,backToSearch})]:groups;let selected=available;
  if(testIds)selected=testIds.map(code=>{const group=available.find(g=>g.code===code);assert.ok(group,`Unknown test id ${code}`);return group});
  if(customTests)selected=customTests.map(({id,name,testFn})=>{const group=available.find(g=>g.code===testFn);assert.ok(group,`Unknown testFn key ${testFn}`);return {...group,id,name}});
  return createSearchHarness({prefix,platform,triggerFn,resetToHome,config:{...DEFAULT_CONFIG,...config},screenshotDir,source:'confirmed Universal Search 2026-12-04',sourceFile:'docs/qa/testcases/cases/utility/2026-03-20_通用-通用搜索功能测试.md',groups:selected.map(g=>({...g,name:g.id?g.name:namePrefix+g.name}))});
}
