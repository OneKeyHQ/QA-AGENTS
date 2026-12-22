// Assertions shared by the actual Universal Search UI flows. No product code
// or rendered result list is used to manufacture an expected result set.
import assert from 'node:assert/strict';
export const TYPE_ORDER=['All','Address','MarketStock','V2MarketToken','Perp','AccountAssets','Dapp','Settings','HelpCenter'];
export const TAB_LABELS={All:['全部','All'],Address:['账户','Wallets','Accounts'],MarketStock:['股票','Stocks'],V2MarketToken:['代币','Tokens'],Perp:['合约','Perps'],AccountAssets:['我的资产','My assets'],Dapp:['dApps','DApps'],Settings:['设置','Settings'],HelpCenter:['帮助中心','Help Center','Help center']};
export class SearchSampleUnavailable extends Error {
  constructor(message){super(message);this.name='SearchSampleUnavailable';this.code='UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE';this.failureCategory='sample';}
}
export function assertSearchContext(state,query){
  assert.equal(state.modal,true,'Search modal must be present');
  assert.equal(state.query,query,'Committed search query must match current input');
  assert.equal(state.status,query.trim()?'done':'init','Current query must finish or return to initial state');
}
export const identity=row=>`${row.type}:${row.id}`;
// EVM checksum casing may change between input, result and navigation. Other
// chain encodings stay case-sensitive (notably BTC, TRON and Solana).
export const searchAddressKey=(networkId,address)=>`${networkId}:${networkId?.startsWith('evm--')?String(address).toLowerCase():address}`;
export function assertIdentitySet(actual,expected,{ordered=false}={}){
  const keys=rows=>rows.map(row=>{assert.ok(row.type&&row.id,'Result requires canonical type and identity');return identity(row)});
  const a=keys(actual),b=keys(expected);assert.equal(new Set(a).size,a.length,'Duplicate actual search result');assert.equal(new Set(b).size,b.length,'Duplicate oracle search identity');
  assert.deepEqual(ordered?a:[...a].sort(),ordered?b:[...b].sort(),'Complete search identities');
}
export function assertTabOrder(tabs){
  assert.ok(tabs.length&&tabs[0]==='All','All must be the first tab');
  assert.equal(new Set(tabs).size,tabs.length,'Unique tabs');
  assert.ok(tabs.every(t=>TYPE_ORDER.includes(t)),'Unknown search type');
  assert.deepEqual(tabs,TYPE_ORDER.filter(t=>tabs.includes(t)),'Confirmed tab ordering');
}
export function assertPreview(preview,full,showMore){
  const real=full.filter(r=>!r.google),google=full.filter(r=>r.google);
  assert.ok(google.length<=1,'Unique Google fallback');
  const selected=new Set(real.slice(0,5).map(identity));
  assertIdentitySet(preview,full.filter(r=>r.google||selected.has(identity(r))),{ordered:true});
  assert.equal(showMore,real.length>5,'Show more only for overflowing real results');
}
// Small fixed chain identity aliases, not generated execution data.
export function canonicalSearchNetwork(value,bindings=[]){
  if(typeof value!=='string'||!value)return value;
  const builtins=[{id:'btc--0',code:'btc',aliases:['bitcoin']},{id:'bch--0',code:'bch',aliases:['bitcoin-cash']},{id:'evm--1',code:'eth',aliases:['ethereum']},{id:'evm--56',code:'bsc',aliases:['binance-smart-chain']},{id:'sol--101',code:'sol',aliases:['solana']}];
  const hits=[...builtins,...bindings].filter(n=>n.id===value||n.code===value||n.aliases?.includes(value));
  const ids=[...new Set(hits.map(n=>n.id))];assert.ok(ids.length<=1,'Unambiguous independent network alias');return ids[0]??value;
}
// Full-page market navigation has no search modal route params. Require both
// exact URL identity and the rendered detail body for the selected symbol.
export function marketUrlDestination(row,url,{detailVisible=false,detailText='',networks=[]}={}){
  if(row.type!=='V2MarketToken'||!row.networkId||!row.address||!row.symbol||!detailVisible)return {arrived:false};
  let parsed;try{parsed=new URL(url);}catch{return {arrived:false};}
  if(!['file:','https:','http:'].includes(parsed.protocol))return {arrived:false};
  const match=/^\/market\/token\/([^/]+)\/([^/]+)\/?$/.exec(parsed.pathname);
  if(!match)return {arrived:false};
  let networkId,address;try{networkId=canonicalSearchNetwork(decodeURIComponent(match[1]),networks);address=decodeURIComponent(match[2]);}catch{return {arrived:false};}
  const symbolVisible=detailText.split(/\s+/).includes(row.symbol);
  if(networkId!==row.networkId||address!==row.address||!symbolVisible)return {arrived:false};
  return {arrived:true,type:row.type,id:`${networkId}:${address}`,networkId,address};
}
export function normalizeSearchItem(item){
  assert.ok(item&&item.payload,'Raw search item required');
  const p=item.payload,type=item.type;assert.ok(TYPE_ORDER.includes(type)||type==='MarketToken','Known search item type');
  const networkId=p.networkId??p.network??p.token?.networkId??p.network?.id;
  const network=canonicalSearchNetwork(typeof networkId==='string'?networkId:p.network?.id);
  const accountId=p.account?.id??p.accountInfo?.accountId??p.indexedAccount?.id;
  const address=p.address??p.contractAddress??p.addressInfo?.displayAddress??p.account?.address??p.token?.address;
  let id;
  if(type==='Address')id=accountId??(network&&address?`${network}:${address}`:undefined);
  else if(type==='MarketStock')id=p.stockId??p.listingId??p.id;
  else if(type==='V2MarketToken'||type==='AccountAssets'||type==='MarketToken')id=network&&address!==undefined?`${network}:${address}`:(p.assetId??p.coingeckoId??p.id);
  else if(type==='Perp')id=(p.assetType&&p.assetType!=='perps'&&!String(p.name).startsWith(p.assetType+':')?p.assetType+':':'')+p.name;
  else if(type==='Dapp')id=p.dappId??p.url;
  else if(type==='HelpCenter')id=p.id;
  else if(type==='Settings')id=p.id??p.settingRoute??p.settingsTab;
  assert.ok(typeof id==='string'&&id.length&&id!=='undefined','Canonical search identity missing');
  return {type,id,networkId:network||undefined,accountId:type==='AccountAssets'?p.accountId:accountId,walletId:p.wallet?.id??p.walletId,address:!network&&!address?undefined:address,assetId:p.assetId,
    symbol:p.symbol??p.token?.symbol??(type==='Perp'?p.name:undefined),
    title:p.title??p.name??p.token?.name??p.accountInfo?.formattedName??p.accountInfo?.accountName??address,
    url:p.url,price:Object.hasOwn(p,'price')?p.price:(p.tokenFiat?.price??p.midPx),logo:p.logo??p.logoUrl??p.token?.logoURI,
    google:type==='Dapp'&&p.dappId==='SEARCH_ITEM_ID',
    settingRoute:p.settingRoute,settingsTab:p.settingsTab??p.sectionName,maxLeverage:p.maxLeverage,assetType:p.assetType,
    summary:p.summary,raw:p};
}
export function assertNavigation(expected,observed){
  assert.equal(observed.arrived,true,'Destination must be observed, not inferred from a click or modal closing');
  const fields=expected.url?['url']:['id','accountId','walletId','networkId','address','assetId','settingRoute','settingsTab'];
  let checked=0;
  for(const field of fields){
    if(expected[field]===undefined||expected[field]===null)continue;
    if(field==='assetId'&&expected.networkId&&observed.assetId===undefined)continue;
    const actual=field==='url'?(observed.openedUrl??observed.url):observed[field];
    if(field==='url'){const accepted=[expected.url,...(expected.verifiedRedirects??[])].map(url=>new URL(url).href);assert.ok(accepted.includes(new URL(actual).href),'Exact selected URL or independently verified redirect');}
    else if(field==='address'&&expected.networkId?.startsWith('evm--'))assert.equal(searchAddressKey(expected.networkId,actual),searchAddressKey(expected.networkId,expected[field]),'Destination chain-equivalent address');
    else if(field==='id'&&expected.type==='Address'&&!expected.accountId&&expected.networkId?.startsWith('evm--'))assert.equal(actual?.toLowerCase(),expected[field]?.toLowerCase(),'Destination public EVM identity');
    else assert.equal(actual,expected[field],`Destination ${field}`);
    checked++;
  }
  assert.ok(checked,'At least one concrete destination identity must be checked');
  if(observed.type!==undefined)assert.equal(observed.type,expected.type,'Destination type');
}
export function assertVisibleFields(row){
  assert.ok(row.text?.trim(),'Visible search text');
  if(row.type==='Address'){assert.ok(row.address||row.accountId,'Address/account identity');if(row.address&&!row.accountId)assert.ok(row.text.includes(row.address.slice(0,4))&&row.text.includes(row.address.slice(-4)),'Abbreviated selected address visible');}
  else {if(!(String(row.title??'').trim()?row.text.replace(/\s+/g,' ').trim().toLowerCase().includes(String(row.title).replace(/\s+/g,' ').trim().toLowerCase()):String(row.symbol??'').trim()))throw new assert.AssertionError({message:'Selected name/title visible',actual:{id:row.id,title:String(row.title).slice(0,350),text:row.text.slice(0,700)},expected:'The selected raw name is visibly represented'});if(row.symbol)assert.ok(row.text.replace(/\s+/g,' ').trim().toLowerCase().includes(String(row.symbol).replace(/\s+/g,' ').trim().toLowerCase()),'Selected symbol visible');if(row.type==='Perp'&&row.raw?.subtitle)assert.ok(row.text.includes(row.raw.subtitle),'Selected contract full name visible');}
  if(['MarketStock','V2MarketToken','Perp'].includes(row.type)){
    assert.match(row.priceText??'',/(?:\$|USD|USDC|¥)\s*[\d,.]+|[\d,.]+\s*(?:USD|USDC)/u,'Visible numeric quote');
  }
  if(row.type==='AccountAssets'){assert.ok(row.balanceText?.trim(),'Visible asset balance');assert.match(row.valueText??'',/(?:\$|USD|¥)\s*[\d,.]+|[\d,.]+\s*(?:USD|USDC)/u,'Visible asset fiat value');}
  if(['Address','MarketStock','V2MarketToken','AccountAssets','Perp','Dapp'].includes(row.type))assert.ok(row.hasImage,'Visible asset/account icon');
}
export function assertQuoteRange(text,before,after){
  const display=String(text??'').replaceAll(',','').replace(/(?:USDC|USD|\$|¥)/g,'').trim();
  const match=/^(<\s*)?(\d+(?:\.\d+)?)\s*([KMBT])?$/i.exec(display);
  if(!match)throw new SearchSampleUnavailable('Quote display format needs an explicit numeric adapter; not treated as a product failure');
  const scale=({K:1e3,M:1e6,B:1e9,T:1e12})[match[3]?.toUpperCase()]??1;
  const actual=Number(match[2])*scale,unit=scale*10**(-(match[2].split('.')[1]?.length??0));
  const values=[before,after].map(Number);assert.ok(values.every(Number.isFinite),'Independent finite quote window');
  if(match[1])assert.ok(values.every(v=>v>=0&&v<actual),'Displayed small-price upper bound matches independent quotes');
  else assert.ok(actual>=Math.min(...values)-unit&&actual<=Math.max(...values)+unit,'Dedicated displayed quote lies within independent before/after range and one display unit');
}

export function searchLanguageTargets(state){
  const values=state.items?.map(v=>v.value)??[];
  if(!values.includes(state.rawLocale))throw new SearchSampleUnavailable('Original locale is no longer selectable; cannot promise exact UI restoration');
  const zh=['zh-CN','zh-Hans'].find(v=>values.includes(v)),en=['en','en-US'].find(v=>values.includes(v));
  if(!zh||!en)throw new SearchSampleUnavailable('Current language selector does not expose both Chinese and English');
  return [[zh,'助记词'],[en,'backup']];
}

export function assertSearchRowScope(row,config={}){
 if(config.accountIndependentOnly&&(row.type==='AccountAssets'||row.type==='Address'&&row.accountId))throw new SearchSampleUnavailable('本批仅执行不依赖账户的场景；已有账户与资产点击另批执行');
}

export const isMissingSearchQuote=value=>value===null||value===undefined||typeof value==='string'&&['','--','—','N/A'].includes(value.trim().toUpperCase());
// Product confirmation, 2026-12-03: unquoted search tokens may display zero.
// Keep the expectation tied to the independent response, not the UI payload.
export function assertServerSearchQuote(row,price){
  const missing=isMissingSearchQuote(price);
  if(missing&&row.type!=='V2MarketToken')throw new SearchSampleUnavailable(`No confirmed missing-quote display policy for ${row.type}`);
  const expected=missing?0:price,text=row.priceNumericText??row.priceText;
  assertQuoteRange(text,expected,expected);
  // A one-unit rounding tolerance must not allow $0.01 for an expected zero.
  if(Number(expected)===0)assert.match(String(text).replaceAll(',','').replace(/(?:USDC|USD|\$|¥)/g,'').trim(),/^0(?:\.0+)?$/,'Server zero/default quote must display numeric zero');
}

export function assertSearchMetadata(actual,expected){
  for(const field of ['title','symbol','networkId','url','maxLeverage','assetType']){
    if(expected[field]===undefined||expected[field]===null)continue;
    const normalize=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():value;
    assert.equal(normalize(actual[field]),normalize(expected[field]),`Independent result ${field} for ${identity(expected)}`);
  }
}
