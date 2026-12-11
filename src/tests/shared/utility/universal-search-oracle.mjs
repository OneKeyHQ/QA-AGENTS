// Public responses only. Expected rows never come from the app's rendered list.
import assert from 'node:assert/strict';
import {normalizeSearchItem,identity,SearchSampleUnavailable} from './universal-search-contract.mjs';
const paths={MarketStock:'/utility/v1/stocks/search',V2MarketToken:'/utility/v2/market/search',HelpCenter:'/utility/v1/help-center/search',Perp:'/wallet/v1/proxy/hyperliquid/perpsAsset'};
export function qualifyPublicSearch(type,data,{metas,aliases={},query=''}={}){
  assert.ok(Array.isArray(data),'Independent raw result array');
  if(type==='HelpCenter')data=data.filter(p=>{try{return p.id&&p.title&&new URL(p.url).origin==='https://help.onekey.so'}catch{return false}});
  if(type==='Perp'){
    assert.ok(Array.isArray(metas),'Independent tradable universe required');
    const tradable=new Map(metas.flatMap(m=>m.universe??[]).filter(p=>!p.isDelisted).map(p=>[p.name,p]));
    const q=query.trim().toLowerCase(),short=/^[a-z0-9]{1,2}$/.test(q);
    data=data.map(p=>({...p,assetType:p.type})).filter(p=>{
      const row=normalizeSearchItem({type,payload:p});
      if(!tradable.has(row.id))return false;
      if(!/^[a-z0-9]{1,3}$/.test(q))return true;
      return p.assetType?.toLowerCase()===q||[p.name,p.subtitle].some(v=>v?.toLowerCase().includes(q))||(aliases[row.id]?.aliases??[]).some(v=>short?v.toLowerCase().startsWith(q):v.toLowerCase().includes(q));
    });
  }
  const rows=data.map(p=>normalizeSearchItem({type,payload:p}));
  assert.equal(new Set(rows.map(identity)).size,rows.length,'Independent result identities unique');return rows;
}
export async function publicSearchOracle(page,type,query,{env=process.env,locale='en-US',headers={},request=fetch}={}){
  const publicHeaders=Object.fromEntries(Object.entries(headers).map(([key,value])=>[key.toLowerCase(),value]).filter(([key])=>/^x-onekey-request-(?:locale|currency|platform|version|build-number)$/.test(key)));
  const path=paths[type];if(!path)throw new SearchSampleUnavailable(`No independent oracle for ${type}`);
  async function baseFor(path){
    const configured=path.startsWith('/wallet')?env.UNIVERSAL_SEARCH_WALLET_API_URL:env.UNIVERSAL_SEARCH_UTILITY_API_URL;
    if(configured||env.UNIVERSAL_SEARCH_API_URL)return configured||env.UNIVERSAL_SEARCH_API_URL;
    const resource=await page.evaluate(path=>performance.getEntriesByType('resource').map(e=>e.name).findLast(n=>n.includes(path)),path);
    if(!resource)throw new SearchSampleUnavailable(`No observed public API origin for ${path}; configure this build's API origin`);
    return new URL(resource).origin;
  }
  async function read(url,options={}){
    let response;try{response=await request(url,{headers:{'x-onekey-request-currency':'usd','x-onekey-request-locale':locale,...publicHeaders},signal:AbortSignal.timeout(12000),...options})}catch(e){throw new SearchSampleUnavailable(`Independent public request unavailable: ${e.message}${e.cause?.code?' / '+e.cause.code:''}`)}
    if(!response.ok)throw new SearchSampleUnavailable(`Independent public HTTP ${response.status}`);
    try{return await response.json();}catch(error){throw new SearchSampleUnavailable(`Independent public response body unavailable: ${error.message}`);}
  }
  const url=new URL(path,await baseFor(path));url.searchParams.set(type==='HelpCenter'?'keyword':'query',query);
  if(type==='MarketStock')url.searchParams.set('limit','100');
  if(type==='HelpCenter')url.searchParams.set('limit','20');
  if(type==='Perp')url.searchParams.set('assetTypeVersion','3');
  const body=await read(url);assert.equal(body.code,0,'Independent public API status');
  const data=Array.isArray(body.data)?body.data:body.data?.items;assert.ok(Array.isArray(data),'Independent raw result array');
  const all=[...data],seen=new Set();let cursor=body.data?.nextCursor;
  while(type==='MarketStock'&&cursor){
    assert.ok(!seen.has(cursor),'Stock cursor progresses');seen.add(cursor);
    if(seen.size>30)throw new SearchSampleUnavailable('Independent stock window exceeds bounded pagination');
    url.searchParams.set('cursor',cursor);const next=await read(url);assert.equal(next.code,0);assert.ok(Array.isArray(next.data?.items));all.push(...next.data.items);cursor=next.data.nextCursor;
  }
  const options={query};
  if(type==='Perp'&&all.length){
    const configUrl=new URL('/utility/v1/perp-config',await baseFor('/utility/v1/perp-config'));configUrl.searchParams.set('assetTypeVersion','3');
    const [metas,config]=await Promise.all([
      read(env.UNIVERSAL_SEARCH_HYPERLIQUID_URL??'https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'allPerpMetas'})}),read(configUrl),
    ]);
    assert.equal(config.code,0);assert.ok(config.data?.tokenSearchAliases,'Independent search alias configuration');options.metas=metas;options.aliases=config.data.tokenSearchAliases;
  }else if(type==='Perp')options.metas=[];
  return qualifyPublicSearch(type,all,options);
}

// Fixed, independently parsed server input for formatting assertions. Never
// use a rendered row's raw prop as its own price expectation.
const quoteCaches=new WeakMap();
export function observePublicSearchQuotes(page){
 let state=quoteCaches.get(page);if(!state){state={entries:new Map(),requests:new WeakMap(),sequence:0};quoteCaches.set(page,state);}
 function identify(request){try{const url=new URL(request.url()),type=Object.entries(paths).find(([,path])=>path===url.pathname)?.[0];if(!type)return null;return {type,query:url.searchParams.get(type==='HelpCenter'?'keyword':'query'),cursor:url.searchParams.get('cursor')};}catch{return null;}}
 function onRequest(request){const info=identify(request);if(!info)return;const key=JSON.stringify([info.type,info.query]);let entry=state.entries.get(key);if(!entry||!info.cursor){entry={generation:++state.sequence,headers:Object.fromEntries(Object.entries(request.headers?.()??{}).filter(([key])=>/^x-onekey-request-(?:locale|currency|platform|version|build-number)$/.test(key))),prices:new Map(),rows:new Map(),pending:[]};state.entries.set(key,entry);if(state.entries.size>64)state.entries.delete(state.entries.keys().next().value);}state.requests.set(request,{...info,key,entry});}
 function onResponse(response){const request=response.request();let info=state.requests.get(request);if(!info){onRequest(request);info=state.requests.get(request);}if(!info)return;
  const work=(async()=>{const body=await response.json();if(body.code!==0)return;const items=Array.isArray(body.data)?body.data:body.data?.items;if(!Array.isArray(items))return;const parsed=info.type==='HelpCenter'?qualifyPublicSearch('HelpCenter',items):items.map(p=>normalizeSearchItem({type:info.type,payload:info.type==='Perp'?{...p,assetType:p.type}:p}));if(state.entries.get(info.key)!==info.entry)return;for(const {raw,...row}of parsed){info.entry.prices.set(row.id,row.price);info.entry.rows.set(row.id,row);}})().catch(error=>{info.entry.error=error.message});info.entry.pending.push(work);
 }
 page.on('request',onRequest);page.on('response',onResponse);
 async function inputFor(type,query){
  const key=JSON.stringify([type,query]);
  for(let attempt=0;attempt<4;attempt++){
   const entry=state.entries.get(key);if(!entry)return null;await Promise.all(entry.pending);
   if(state.entries.get(key)!==entry)continue;
   if(entry.error)throw new SearchSampleUnavailable('Raw public search response unreadable: '+entry.error);
   return {rows:[...entry.rows.values()],headers:{...entry.headers},prices:new Map(entry.prices),generation:entry.generation};
  }
  throw new SearchSampleUnavailable('Public search input generation keeps changing');
 }
 return {forQueryInput:inputFor,async forQueryRows(type,query){return (await inputFor(type,query))?.rows??null;},async forQuery(type,query){return (await inputFor(type,query))?.prices??null;},dispose(){page.off('request',onRequest);page.off('response',onResponse);}};
}
