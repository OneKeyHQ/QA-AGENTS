// Real UI adapter for confirmed Universal Search cases (2026-11-30).
// Read-only committed React metadata identifies rows; clicks use Playwright.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync} from 'node:fs';
import {instrumentProjection} from '../perps/instrument-readiness.mjs';
import {projectReactAll} from '../perps/react-projection.mjs';
import {committedFiber} from '../perps/react-projection.mjs';
import {clickSidebarTab} from '../../helpers/components.mjs';
import {fillChainSelectorSearch,clickChainSelectorResult} from '../../helpers/chain-selector.mjs';
import {openLanguage,changeLocale} from '../perps/language-settings.mjs';
import {projectLanguageSettings} from '../perps/language-settings-projection.mjs';
import {TAB_LABELS,SearchSampleUnavailable,normalizeSearchItem,assertSearchContext,assertNavigation,identity,canonicalSearchNetwork,assertSearchRowScope,marketUrlDestination,searchAddressKey} from './universal-search-contract.mjs';
import {publicSearchOracle,observePublicSearchQuotes} from './universal-search-oracle.mjs';
import {prepareDesktopBrowser,captureDesktopBrowser,claimDesktopBrowserTab,restoreDesktopBrowser,resolvePublicRedirect,isSearchChallengeFor} from './universal-search-browser.mjs';
import {projectSearchRows} from './universal-search-rows.mjs';
import {assertNoSearchApproval,unlockSearchWalletIfNeeded,openUniversalSearchTrigger} from './universal-search-platform.mjs';
import {routeAddressValidationFault,observeAddressValidation} from './universal-search-address-transport.mjs';
const elements=JSON.parse(readFileSync(new URL('../../../../shared/ui-semantic-map.json',import.meta.url))).elements;
const selector=key=>{assert.ok(elements[key]?.primary,`Registered search locator ${key}`);return elements[key].primary};
export async function waitSearch(read,matches,description,{timeout=12000}={}){
  const end=Date.now()+timeout;let actual;
  do{try{actual=await read();}catch(error){if(error.code!=='UNIVERSAL_SEARCH_SURFACE_NOT_READY'&&!/Uncommitted React node|Detached React|React child absent|Inconsistent React branches/.test(error.message))throw error;actual={adapterPending:error.message};await new Promise(r=>setTimeout(r,100));continue;}if(await matches(actual))return actual;await new Promise(r=>setTimeout(r,100));}while(Date.now()<end);
  throw Object.assign(new assert.AssertionError({message:description,actual,expected:'business result ready'}),{code:'UNIVERSAL_SEARCH_WAIT_TIMEOUT',failureCategory:'timing'});
}
// This projection serializes only search/identity fields, never wallet secrets.
export function projectSearchSurface(root,{resolveSource,rowSelector,tabSelector,rowsSource}){
  const resolve=Function(`return (${resolveSource})`)();
  const visible=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
  const fiber=e=>{const key=Object.keys(e).find(k=>k.startsWith('__reactFiber$'));return key?resolve(e[key]):null};
  const known=new Set(['Address','MarketToken','V2MarketToken','MarketStock','AccountAssets','Dapp','Perp','Settings','HelpCenter']);
  const input=[...root.querySelectorAll('input')].find(visible);if(!input)return {modal:false};
  const lifecycle=[];
  for(let f=fiber(input);f;f=f.return){
    const hooks=[];for(let h=f.memoizedState,n=0;h&&n++<160;h=h.next)hooks.push(h.memoizedState);
    for(let i=0;i<hooks.length-3;i++){
      if(Array.isArray(hooks[i])&&['init','loading','done'].includes(hooks[i+1])&&Array.isArray(hooks[i+2])&&typeof hooks[i+3]==='string'){
        const valid=hooks[i].every(s=>s&&typeof s.title==='string'&&known.has(s.type)&&Array.isArray(s.data));
        if(valid)lifecycle.push({query:hooks[i+3],status:hooks[i+1]});
      }
    }
  }
  const unique=[...new Map(lifecycle.map(v=>[JSON.stringify(v),v])).values()];
  if(unique.length!==1)throw Error('Unique committed UniversalSearch lifecycle unavailable');
  const filtered=Function(`return (${rowsSource})`)()(root,{resolve,rowSelector});
  const pagers=[],visitedPagers=new WeakSet();
  for(const el of [root,...root.querySelectorAll('[data-sentry-component]')].filter(visible)){
    for(let f=fiber(el),n=0;f&&n++<30;f=f.return){const r=f.memoizedProps?.result;if(r&&visitedPagers.has(r))break;if(Array.isArray(r?.items)&&typeof r.canLoadMore==='boolean'&&r.items.every(v=>typeof v.stockId==='string')){visitedPagers.add(r);pagers.push({count:r.items.length,ids:r.items.map(v=>v.stockId),total:r.total,loading:!!(r.isLoading||r.isLoadingMore||r.isRevalidatingFirstPage),canLoadMore:r.canLoadMore,error:!!(r.isError||r.isLoadMoreError)});break;}}
  }
  const paging=[...new Map(pagers.map(p=>[JSON.stringify(p),p])).values()];
  if(paging.length>1)throw Error('Ambiguous stock paging state');
  const busy=!filtered.length&&[...root.querySelectorAll('[data-sentry-component*="Skeleton"], [data-sentry-component="Spinner"]')].some(visible);
  const tabs=[...root.querySelectorAll(tabSelector)].filter(visible).map(e=>({label:e.innerText.trim(),selected:(()=>{if(e.getAttribute('aria-selected')==='true')return true;const focus=[];for(const node of [e,...e.querySelectorAll('span,div')].filter(visible)){for(let f=fiber(node),n=0;f&&n++<20;f=f.return){const p=f.memoizedProps;if(p?.name===e.innerText.trim()&&typeof p.isFocused==='boolean')focus.push(p.isFocused);}}const unique=[...new Set(focus)];if(unique.length===1)return unique[0];throw Error('Committed tab focus is not readable');})()}));
  return {modal:true,...unique[0],status:busy?'loading':unique[0].status,input:input.value,tabs,rows:filtered,paging:paging[0],text:root.innerText};
}
function typeOf(label){return Object.entries(TAB_LABELS).find(([,labels])=>labels.includes(label))?.[0]}
export class UniversalSearchPage{
  constructor(page,{platform='desktop',triggerFn,resetToHome,config={},env=process.env}={}){this.page=page;this.platform=platform;this.triggerFn=triggerFn;this.resetToHome=resetToHome;this.config=config;this.env=env;this.createdPages=new Set();this.browserOwned=[];this.urlProofs=new Map();this.lastQuery='';this.quoteObserver=observePublicSearchQuotes(page);this.publicApiHeaders={};this.publicRequestHeaders=new Map();this.localeObserver=request=>{const headers=request.headers?.()??{},locale=headers['x-onekey-request-locale'];if(locale)this.observedLocale=locale;const url=request.url?.();if(url&&/\/(?:utility|wallet)\/.*(?:search|perpsAsset|perp-config)/.test(new URL(url).pathname)){this.publicApiHeaders=Object.fromEntries(Object.entries(headers).filter(([key])=>/^x-onekey-request-(?:locale|currency|platform|version|build-number)$/.test(key)));const u=new URL(url),type=u.pathname.endsWith('/help-center/search')?'HelpCenter':u.pathname.endsWith('/stocks/search')?'MarketStock':u.pathname.endsWith('/market/search')?'V2MarketToken':u.pathname.endsWith('/perpsAsset')?'Perp':null;if(type){this.publicRequestHeaders.set(JSON.stringify([type,u.searchParams.get(type==='HelpCenter'?'keyword':'query')]),this.publicApiHeaders);if(this.publicRequestHeaders.size>64)this.publicRequestHeaders.delete(this.publicRequestHeaders.keys().next().value);}}};this.page.on('request',this.localeObserver);}
  input(){return this.page.locator(selector('global.universal-search-input')).filter({visible:true});}
  modal(){return this.page.locator(selector('global.modal.container')).filter({visible:true}).filter({has:this.input()});}
  async open(){
    await unlockSearchWalletIfNeeded(this.page);
    if(await this.modal().count()===1)return;
    await (this.triggerFn??(p=>openUniversalSearchTrigger(p,this.platform)))(this.page);
    await this.modal().waitFor({state:'visible',timeout:10000});assert.equal(await this.input().count(),1,'One active search input');
  }
  async read(){return waitSearch(()=>this.readSurface(),()=>true,'Committed search surface',{timeout:5000});}
  async readSurface(){
    if(await this.modal().count()!==1)return {modal:false,rows:[],tabs:[]};
    let raw;try{raw=await this.modal().evaluate(projectSearchSurface,{resolveSource:committedFiber.toString(),rowSelector:selector('global.universal-search-result'),tabSelector:selector('global.universal-search-tab'),rowsSource:projectSearchRows.toString()})}
    catch(e){if(/Uncommitted React node|Detached React|React child absent|Inconsistent React branches/.test(e.message))throw Object.assign(new Error('Search render has not committed yet'),{code:'UNIVERSAL_SEARCH_SURFACE_NOT_READY',cause:e});throw new SearchSampleUnavailable(`Search metadata adapter unavailable: ${e.message}`)}
    if(!raw.modal)return {modal:false,rows:[],tabs:[]};
    const tabs=raw.tabs.map(t=>{const type=typeOf(t.label);assert.ok(type,`Unknown visible search tab ${t.label}`);return type});
    const selected=raw.tabs.filter(t=>t.selected);assert.ok(selected.length<=1,'Unique active search tab');
    return {...raw,tabLabels:raw.tabs.map(t=>({type:typeOf(t.label),label:t.label})),tabs,selectedType:selected.length?typeOf(selected[0].label):(tabs.length<=1&&raw.status==='done'?'All':undefined),rows:raw.rows.map(r=>({...normalizeSearchItem(r.item),text:r.text,priceText:r.priceText,priceNumericText:r.priceNumericText,valueText:r.valueText,balanceText:r.balanceText,domOccurrence:r.domOccurrence,domIndex:r.domIndex,bindingKey:r.bindingKey,hasImage:r.hasImage,hasBadge:r.hasBadge,domId:r.domId,index:r.index}))};
  }
  async search(query){
    await this.open();await this.input().click();await this.input().evaluate(e=>e.select());await this.input().press('Backspace');
    if(query)await this.input().pressSequentially(query,{delay:10});
    assert.equal(await this.input().inputValue(),query,'Actual input must retain typed text');this.lastQuery=query;
    return waitSearch(()=>this.read(),s=>s.modal&&s.query===query&&s.status===(query.trim()?'done':'init'),'Current committed search result');
  }
  async waitForPublicTail(query){
    // The base lifecycle can report done before dApps/help append their tabs.
    // Public positive flows require the Google fallback and any independently
    // available help results before taking the list of categories to assert.
    const help=await this.inputRows('HelpCenter',query)??await this.oracle('HelpCenter',query);
    const required=['Dapp',...(help.length?['HelpCenter']:[])];
    return waitSearch(()=>this.read(),state=>state.query===query&&state.status==='done'&&required.every(type=>state.tabs.includes(type)),'Public dApps/help categories have joined the current query');
  }
  async selectType(type){
    let state=await this.read();assertSearchContext(state,this.lastQuery);
    if(type!=='All'&&!state.tabs.includes(type))state=await waitSearch(()=>this.read(),s=>s.modal&&s.query===this.lastQuery&&s.status==='done'&&s.tabs.includes(type),`Expected ${type} results must finish for this query`);
    if(type==='All'&&!state.tabs.length&&state.status==='done')return state;
    if(!state.tabs.includes(type))assert.fail(`Expected ${type} tab for current query; observed ${state.tabs.join(',')}`);
    const tabs=this.modal().locator(selector('global.universal-search-tab'));
    const label=state.tabLabels.find(t=>t.type===type)?.label;
    const target=tabs.filter({has:this.page.getByText(label,{exact:true})});assert.equal(await target.count(),1,`Unique ${type} tab`);await target.click();
    return waitSearch(()=>this.read(),s=>s.selectedType===type&&s.query===this.lastQuery,`Selected ${type} must commit`);
  }
  async waitForListPaint(){
    const ready=await this.page.evaluate(()=>new Promise(resolve=>{let done=false;const timer=setTimeout(()=>{done=true;resolve(false)},10000);requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!done){done=true;clearTimeout(timer);resolve(true);}}));}));
    if(!ready)throw new SearchSampleUnavailable('Search list did not paint; cannot verify a virtualized result window');
  }
  async scan(type,{target}={}){
    const state=await this.read();
    if(state.status!=='init'&&state.selectedType!==type)await this.selectType(type);
    await this.waitForListPaint();
    const handle=await this.modal().evaluateHandle(root=>[root,...root.querySelectorAll('*')].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+2&&e.clientHeight>100).sort((a,b)=>b.clientHeight-a.clientHeight)[0]??null);
    const scrollable=await handle.evaluate(e=>!!e);const seen=new Map();
    try{
      if(scrollable&&await handle.evaluate(e=>{const changed=e.scrollTop!==0;e.scrollTop=0;return changed;}))await this.waitForListPaint();
      for(let round=0;round<160;round++){
        if(scrollable&&(await this.read()).rows.length)await waitSearch(()=>handle.evaluate((root,rowSelector)=>[...root.querySelectorAll(rowSelector)].some(e=>{const b=root.getBoundingClientRect(),r=e.getBoundingClientRect();return e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&r.bottom>b.top&&r.top<b.bottom}),selector('global.universal-search-result')),Boolean,'Visible rows after actual list scroll',{timeout:5000});
        const current=await this.read();assertSearchContext(current,this.lastQuery);
        if(current.status!=='init')assert.equal(current.selectedType,type);
        if(type==='MarketStock'){if(!current.paging)throw new SearchSampleUnavailable('Committed stock paging/end state is not readable on this build');assert.equal(new Set(current.paging.ids).size,current.paging.ids.length,'No duplicate stock rows across loaded pages');assert.equal(current.paging.error,false,'Stock page loading did not fail');}
        if(type!=='All')assert.ok(current.rows.every(r=>r.type===type),'Selected category must not leak other result types');
        const rows=current.rows;const keys=rows.map(identity);assert.equal(new Set(keys).size,keys.length,'No duplicate simultaneously visible results');
        for(const row of rows)seen.set(identity(row),row);
        if(target){const hits=rows.filter(r=>identity(r)===identity(target));assert.ok(hits.length<=1);if(hits.length)return hits;}
        if(!scrollable){if(type==='MarketStock'&&(current.paging.loading||current.paging.canLoadMore))throw new SearchSampleUnavailable('Stock list has another page but no readable scroll owner');return target?[]:[...seen.values()];}
        const info=await handle.evaluate(e=>({top:e.scrollTop,end:e.scrollTop+e.clientHeight>=e.scrollHeight-2}));
        if(info.end){
          if(type==='MarketStock'&&(current.paging.loading||current.paging.canLoadMore)){
            await this.modal().locator(selector('global.universal-search-result')).last().scrollIntoViewIfNeeded();
            await this.page.mouse.wheel(0,300);
            await waitSearch(()=>this.read(),s=>s.paging&&(s.paging.error||s.paging.count>current.paging.count||(!s.paging.canLoadMore&&!s.paging.loading)),'Stock next page loads or confirms actual end',{timeout:15000});
            await this.waitForListPaint();continue;
          }
          return target?[]:[...seen.values()];
        }
        await handle.evaluate(e=>{e.scrollTop+=Math.max(1,e.clientHeight/2)});
        await waitSearch(()=>handle.evaluate(el=>el.scrollTop),top=>top>info.top,'Actual list scroll progresses',{timeout:3000});await this.waitForListPaint();
      }
      throw new SearchSampleUnavailable('Search list exceeds bounded complete scan');
    }finally{await handle.dispose()}
  }
  async collect(type){return this.scan(type)}
  async reveal(row){
    const found=await this.scan(row.type,{target:row});
    if(!found.length)throw new SearchSampleUnavailable(`Result ${identity(row)} no longer exists in this query window`);
    const target=found[0];
    if(target.bindingKey){const handle=await this.modal().evaluateHandle((root,{source,resolveSource,rowSelector,key})=>{const project=Function(`return (${source})`)();const rows=project(root,{rowSelector,resolveSource});const matches=rows.filter(r=>r.bindingKey===key);if(matches.length!==1)throw Error('Selected search row cannot be uniquely rebound');return root.querySelectorAll(rowSelector)[matches[0].domIndex];},{source:projectSearchRows.toString(),resolveSource:committedFiber.toString(),rowSelector:selector('global.universal-search-result'),key:target.bindingKey});const element=handle.asElement();if(!element){await handle.dispose();throw new SearchSampleUnavailable('Selected result detached before click');}return element;}
    if(target.domId)return this.modal().getByTestId(target.domId).filter({visible:true}).nth(target.domOccurrence??0);
    return this.modal().locator(selector('global.universal-search-result')).filter({visible:true}).nth(target.index);
  }
  async rapidSearch(queries){
    assert.ok(queries.length>1);await this.open();
    for(const query of queries){await this.input().click();await this.input().evaluate(e=>e.select());await this.input().press('Backspace');await this.input().pressSequentially(query,{delay:1});assert.equal(await this.input().inputValue(),query);}
    this.lastQuery=queries.at(-1);return waitSearch(()=>this.read(),s=>s.modal&&s.query===this.lastQuery&&s.status==='done','Latest rapid query commits');
  }
  async moreButton(type){
    const buttons=this.modal().locator(selector('global.universal-search-more-buttons')).filter({visible:true});
    const owners=await buttons.evaluateAll((es,{labels,source,rowsSource,rowSelector,moreSelector,rootSelector})=>{
      const resolve=Function(`return (${source})`)();const root=es[0]?.closest(rootSelector);const raw=root?Function(`return (${rowsSource})`)()(root,{rowSelector,resolve}):[];const hosts=root?[...root.querySelectorAll(rowSelector)]:[];return es.map(e=>{
        if(e.dataset.testid==='market-token-selector-stock-search-show-more')return 'MarketStock';
        if(e.dataset.testid==='market-token-selector-market-search-show-more')return 'V2MarketToken';
        const key=Object.keys(e).find(k=>k.startsWith('__reactFiber$'));if(!key)return null;
        for(let f=resolve(e[key]),n=0;f&&n++<30;f=f.return){const p=f.memoizedProps??{};
          for(const s of [p.section,p.leadingSection,p.trailingSection,p.item])if(s?.type&&Object.hasOwn(labels,s.type))return s.type;
          const title=p.title??p.section?.title;const type=Object.entries(labels).find(([,values])=>values.includes(title))?.[0];if(type)return type;
        }
        // Generic footer closures have no section prop. Bind the nearest actual
        // DOM group only if it contains one canonical row type and one footer.
        for(let parent=e.parentElement;parent&&parent!==root;parent=parent.parentElement){
          if(parent.querySelectorAll(moreSelector).length!==1)continue;
          const types=[...new Set(raw.filter(r=>parent.contains(hosts[r.domIndex])).map(r=>r.item.type))];
          if(types.length===1)return types[0];if(types.length>1)break;
          const headings=[...parent.querySelectorAll('[data-sentry-component="MarketSearchSectionTitle"]')].filter(node=>node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
          if(headings.length===1){const heading=headings[0].innerText.trim();const type=Object.entries(labels).find(([,values])=>values.includes(heading))?.[0];if(type)return type;}

        }
        return null;
      });
    },{labels:TAB_LABELS,source:committedFiber.toString(),rowsSource:projectSearchRows.toString(),rowSelector:selector('global.universal-search-result'),moreSelector:selector('global.universal-search-more-buttons'),rootSelector:selector('global.modal.container')});
    const matches=owners.flatMap((owner,index)=>owner===type?[index]:[]);assert.ok(matches.length<=1,'One more button per canonical type');
    if(!matches.length&&owners.includes(null))throw new SearchSampleUnavailable(`Unidentified show-more ownership prevents proving absence for ${type}; ids=${(await buttons.evaluateAll(es=>es.map(e=>e.dataset.testid))).join('|')}; owners=${owners.join('|')}`);
    return matches.length?buttons.nth(matches[0]):null;
  }
  async showMoreAvailable(type){return !!await this.moreButton(type)}
  async showMore(type){const button=await this.moreButton(type);assert.ok(button,`Show-more exists for ${type}`);const query=this.lastQuery;await button.click();return waitSearch(()=>this.read(),s=>s.selectedType===type&&s.query===query,`Show-more target ${type}`)}
  async clickRecent(article){
    const rows=this.modal().locator(selector('global.universal-search-recent-item')).filter({visible:true});
    const found=await rows.evaluateAll((es,{id,source})=>{const resolve=Function(`return (${source})`)();return es.flatMap((e,index)=>{const key=Object.keys(e).find(k=>k.startsWith('__reactFiber$'));if(!key)return [];for(let f=resolve(e[key]),n=0;f&&n++<25;f=f.return){const item=f.memoizedProps?.item;if(item?.id===`help-center-${id}`)return [index];}return []})},{id:article.id,source:committedFiber.toString()});
    assert.equal(found.length,1,'Unique recently opened article');await rows.nth(found[0]).click();const state=await waitSearch(()=>this.read(),s=>s.modal&&s.input?.trim()&&s.query===s.input&&s.status==='done','Recent search input and query commit together');this.lastQuery=state.input;return state;
  }
  async recentItems(){
    const state=await this.read();assert.equal(state.status,'init','History is read only from the initial search state');
    const rows=this.modal().locator(selector('global.universal-search-recent-item')).filter({visible:true});
    const items=await rows.evaluateAll((es,source)=>{
      const resolve=Function(`return (${source})`)();return es.map(e=>{const key=Object.keys(e).find(k=>k.startsWith('__reactFiber$'));if(!key)return null;
        for(let f=resolve(e[key]),n=0;f&&n++<25;f=f.return){const item=f.memoizedProps?.item;if(item?.id&&typeof item.text==='string')return {id:item.id,type:item.type,text:item.text,fillText:typeof item.extra?.autoFillText==='string'&&item.extra.autoFillText?item.extra.autoFillText:item.text};}return null;
      });
    },committedFiber.toString());
    if(items.some(v=>!v))throw new SearchSampleUnavailable('Recent-item metadata unavailable; truncated chip text cannot prove the full article title');return items;
  }
  async clearRecent(){
    if(!this.config.isolated)throw new SearchSampleUnavailable('Clear history requires an isolated profile');
    await assertNoSearchApproval(this.page);const button=this.modal().locator(selector('global.universal-search-clear-recent-btn')).filter({visible:true});assert.equal(await button.count(),1,'Unique clear-history control');await button.click();
    return waitSearch(()=>this.recentItems(),rows=>rows.length===0,'History cleared in the current initial search state');
  }
  async prepareBrowserRestore(){
    const search=await this.read();
    try{
      await this.close();const before=await prepareDesktopBrowser(this.page);
      if(!this.browserBaseline)this.browserBaseline=before;
      const known=[...this.browserBaseline.tabs,...this.browserOwned];
      assert.ok(before.tabs.every(t=>known.some(v=>v.id===t.id&&v.url===t.url&&v.pinned===t.pinned)),'No unowned internal tabs appeared between search steps');
      return before;
    }finally{
      if(this.resetToHome)await this.resetToHome(this.page);
      await this.search(search.input??this.lastQuery);if(search.selectedType&&(await this.read()).tabs.includes(search.selectedType))await this.selectType(search.selectedType);
    }
  }
  async click(row){
    assertSearchRowScope(row,this.config);
    if(row.url){this.urlProofs??=new Map();const key=new URL(row.url).href;if(!this.urlProofs.has(key))this.urlProofs.set(key,await resolvePublicRedirect(key));row={...row,verifiedRedirects:[this.urlProofs.get(key)]};}
    await assertNoSearchApproval(this.page);
    if(row.type==='Perp'&&!this.restoringMarket){await this.preparePerpRestore();this.marketChanged=true;}
    const browserBefore=this.platform==='desktop'&&row.url?await this.prepareBrowserRestore():null;let browserVerified=false;
    const claimBrowser=async()=>{const after=await captureDesktopBrowser(this.page);const active=after.tabs.find(t=>t.id===after.activeId);// Ownership and destination correctness are separate: a unique new active
    // tab from this click must also be cleaned up when its URL is wrong.
    const accepted=active?.url??row.url;const claim=claimDesktopBrowserTab(browserBefore,after,accepted);if(claim&&!this.browserOwned.some(v=>v.id===claim.id))this.browserOwned.push(claim);browserVerified=true;};
    const before=new Set(this.page.context().pages()),opened=[],transitions=[];const frameListener=f=>{if(f===this.page.mainFrame())transitions.push(f.url())};this.page.on('framenavigated',frameListener);const listener=p=>{if(!before.has(p))opened.push(p)};
    this.page.on('popup',listener);let target;
    try{
      target=await this.reveal(row);if(typeof target.count==='function')assert.equal(await target.count(),1);else assert.equal(await target.isVisible(),true);await target.click();if(['Settings','V2MarketToken','MarketStock','Address'].includes(row.type))this.lastResultRow=row;
      return await waitSearch(async()=>{
        if(this.platform==='desktop'&&await this.modal().count())return {arrived:false,stage:'search-dismiss'};const nav=await this.destination(row);if(browserBefore&&nav.arrived&&nav.navigationMode==='internal'){try{await claimBrowser()}catch(e){if(e.fatalRestore)throw e;return {...nav,arrived:false};}}for(const p of opened){const url=p.url();if(row.url&&new URL(url).href===new URL(row.url).href&&await p.opener()===this.page){this.createdPages.add(p);return {...nav,arrived:true,url,openedUrl:url,navigationMode:'external',transitions:[...transitions],newPages:opened.length}}}
        return {...nav,transitions:[...transitions],newPages:opened.length};
      },nav=>{if(nav.environmentChallenge&&row.url&&isSearchChallengeFor(row.url,nav.url))return true;try{assertNavigation(row,nav);return true}catch{return false}},`Exact destination ${identity(row)}`);
    }finally{if(target?.dispose)await target.dispose();this.page.off('popup',listener);this.page.off('framenavigated',frameListener);if(browserBefore&&!browserVerified){try{await claimBrowser()}catch(e){if(e.fatalRestore)throw e;}}}
  }
  async destination(row){
    if(row.type==='V2MarketToken'){
      const detail=this.page.locator(selector('market.market-detail-page')).filter({visible:true});
      if(await detail.count()===1){const observed=marketUrlDestination(row,this.page.url(),{detailVisible:true,detailText:await detail.innerText(),networks:this.config.networks??[]});if(observed.arrived)return observed;}
    }
    if(row.url&&this.platform==='desktop'){const state=await captureDesktopBrowser(this.page),active=state.tabs.find(t=>t.id===state.activeId);const accepted=[row.url,...(row.verifiedRedirects??[]),this.urlProofs?.get(new URL(row.url).href)].filter(Boolean).map(url=>new URL(url).href);const challenge=!!active?.url&&isSearchChallengeFor(row.url,active.url);return {arrived:!state.home&&!!active?.url&&(accepted.includes(new URL(active.url).href)||challenge),url:active?.url,navigationMode:'internal',internalTabId:state.activeId,environmentChallenge:challenge?'Google CAPTCHA':undefined};}
    if(row.type==='Perp'){const form=this.page.locator(selector('perps.form.root')).filter({visible:true});if(await form.count()!==1)return {arrived:false};const projected=(await projectReactAll(form,instrumentProjection))[0];const coins=[...new Set(projected.instruments.map(v=>v.coin))];return {arrived:coins.length===1&&coins[0]===row.id&&projected.instruments.every(v=>v.mode==='perp')&&projected.native.length>0&&projected.native.every(v=>v===row.id),type:'Perp',id:coins.length===1?coins[0]:undefined};}
    const state=await this.page.evaluate(({source,modalSelector,scopeModal})=>{
      const resolve=Function(`return (${source})`)();
      const visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
      const urls=[...document.querySelectorAll('webview,iframe')].filter(visible).map(e=>e.src).filter(Boolean);
      const address=[...document.querySelectorAll('input')].filter(visible).find(e=>/discovery-search-input/.test(e.dataset.testid??''))?.value;
      const pair=[...document.querySelectorAll('[data-testid="perp-token-selector"]')].filter(visible).map(e=>e.innerText.split('\n')[0]);
      const routes=[],modals=scopeModal?[...document.querySelectorAll(modalSelector)].filter(visible):[],root=modals.length===1?modals[0]:document;let retiredOwners=0;
      for(const el of [...root.querySelectorAll('[data-sentry-component]')].filter(visible)){
        const key=Object.keys(el).find(k=>k.startsWith('__reactFiber$'));if(!key)continue;
        let owner;try{owner=resolve(el[key]);}catch(error){if(modals.length===1&&/Uncommitted React node|Detached React|React child absent|Inconsistent React branches/.test(error.message)){retiredOwners++;continue;}throw error;}
        for(let f=owner,i=0;f&&i++<15;f=f.return){const r=f.memoizedProps?.route;if(r?.name)routes.push({name:r.name,params:r.params??{}})}
      }
      return {urls,address,pair,routes,url:location.href,retiredOwners};
    },{source:committedFiber.toString(),modalSelector:selector('global.modal.container'),scopeModal:this.platform==='desktop'});
    if(row.url){const candidates=[state.address,...state.urls,state.url].filter(Boolean);const url=candidates.find(u=>{try{return new URL(u).href===new URL(row.url).href}catch{return false}});return {arrived:!!url,url,navigationMode:url?'internal':undefined};}
    const net=value=>canonicalSearchNetwork(value,[...(this.config.networks??[]),...(this.config.addressCatalog?.networks??[])]);
    const params=state.routes.flatMap(r=>[r.params,r.params?.params]).filter(Boolean).map(p=>({...p,networkId:p.networkId===undefined?undefined:net(p.networkId),network:p.network===undefined?undefined:net(p.network)}));
    const matching=params.filter(p=>{
      if(row.type==='Perp')return p.coin===row.id||p.tokenName===row.id;
      if(row.type==='MarketStock')return p.stockId===row.id||p.token?.stockId===row.id;
      if(row.type==='V2MarketToken')return row.networkId?(p.networkId??p.network??net(p.token?.networkId))===net(row.networkId)&&(p.address??p.tokenAddress??p.token?.address)===row.address:!!row.assetId&&p.marketTokenId===row.assetId;
      if(row.type==='AccountAssets')return p.networkId===row.networkId&&(p.tokenInfo?.address??p.address??p.token?.address)===row.address;
      if(row.type==='Settings')return state.routes.some(r=>r.name===row.settingRoute||r.name===row.settingsTab);
      return false;
    });
    if(row.type==='Address'&&!row.accountId){const p=params.find(p=>p.networkId===row.networkId&&searchAddressKey(p.networkId,p.address)===searchAddressKey(row.networkId,row.address));return {arrived:!!p,type:'Address',id:p?`${p.networkId}:${p.address}`:undefined,networkId:p?.networkId,address:p?.address};}
    if(row.type==='Address'){const wallet=await this.walletContext();return {...wallet,type:'Address',id:row.id,arrived:!!wallet&&(row.accountId?wallet.accountId===row.accountId:wallet.address===row.address)};}
    return {arrived:matching.length>0,type:row.type,id:matching.length?(row.type==='MarketStock'?(matching[0].stockId??matching[0].token?.stockId):row.type==='V2MarketToken'?(row.networkId?`${matching[0].networkId??matching[0].network??net(matching[0].token?.networkId)}:${matching[0].address??matching[0].tokenAddress??matching[0].token?.address}`:matching[0].marketTokenId):row.type==='AccountAssets'?`${matching[0].networkId}:${matching[0].tokenInfo?.address??matching[0].address??matching[0].token?.address}`:row.id):undefined,accountId:matching[0]?.accountId,walletId:matching[0]?.walletId,networkId:matching[0]?.networkId??matching[0]?.network??matching[0]?.token?.networkId,address:matching[0]?.address??matching[0]?.tokenAddress??matching[0]?.tokenInfo?.address??matching[0]?.token?.address,assetId:matching[0]?.marketTokenId,settingRoute:matching.length?row.settingRoute:undefined,settingsTab:matching.length?row.settingsTab:undefined};
  }
  async assertDestination(row,observed){const actual=observed??await this.destination(row);if(actual.environmentChallenge&&row.url&&isSearchChallengeFor(row.url,actual.url))throw new SearchSampleUnavailable('Google验证页阻塞：原查询已核对，本轮不完成CAPTCHA，目标标签仍按本次归属恢复');const expected=row.url?{...row,verifiedRedirects:[this.urlProofs?.get(new URL(row.url).href)].filter(Boolean)}:row;assertNavigation(expected,actual);if(row.type==='HelpCenter')assert.equal(actual.navigationMode,this.platform==='desktop'?'internal':'external','Help destination follows platform browser policy');return `Exact ${identity(row)} destination`}
  async close(){
    await assertNoSearchApproval(this.page);
    if(await this.modal().count()){
      await this.page.keyboard.press('Escape');await this.modal().waitFor({state:'hidden',timeout:5000});return;
    }
    if(this.addressAccountSelectorOwned){
      const wallets=this.page.locator(selector('wallet.account.selector.wallet_list')).filter({visible:true}),accounts=this.page.locator(selector('wallet.account.selector.list')).filter({visible:true});
      if(await wallets.count()||await accounts.count()){await this.page.keyboard.press('Escape');await wallets.waitFor({state:'hidden',timeout:5000});await accounts.waitFor({state:'hidden',timeout:5000});this.addressAccountSelectorOwned=false;return;}
      this.addressAccountSelectorOwned=false;
    }
    const languageControl=this.page.locator(selector('settings.setting-language')).filter({visible:true});
    if(this.languageSettingsOwned&&await languageControl.count()===1){
      await assertNoSearchApproval(this.page);await this.page.keyboard.press('Escape');await languageControl.waitFor({state:'hidden',timeout:5000});
      await this.page.locator(selector('global.modal.backdrop')).filter({visible:true}).waitFor({state:'hidden',timeout:5000});this.languageSettingsOwned=false;this.lastResultRow=undefined;return;
    }
    const backdrop=this.page.locator(selector('global.modal.backdrop')).filter({visible:true});
    if(this.lastResultRow&&await backdrop.count()){
      await waitSearch(()=>this.destination(this.lastResultRow),s=>s.arrived,'Owned search-result modal identity before dismissal');
      const close=this.page.locator(selector('global.nav.close')).filter({visible:true});const count=await close.count();assert.ok(count<=1,'Unique close control on the owned result modal');
      await assertNoSearchApproval(this.page);if(count===1)await close.click();else{assert.equal(this.lastResultRow.type,'Settings','Only the positively identified Settings shell uses Escape dismissal');await this.page.keyboard.press('Escape');}await backdrop.waitFor({state:'hidden',timeout:5000});
    }
    if(this.lastResultRow?.type==='Address'&&!this.lastResultRow.accountId){
      const navigation=await this.navigationContext();
      if(navigation?.path?.some(name=>/urlaccount/i.test(name))){
        await waitSearch(()=>this.destination(this.lastResultRow),s=>s.arrived,'Own public address page before Back');
        const back=this.page.locator(selector('global.nav.back')).filter({visible:true});assert.equal(await back.count(),1,'Unique Back on the owned public address page');
        await assertNoSearchApproval(this.page);await back.click();await waitSearch(()=>this.navigationContext(),s=>s&&!s.path?.some(name=>/urlaccount/i.test(name)),'Public address page dismissed');
      }
    }
    this.lastResultRow=undefined;
  }
  async walletContext(){return waitSearch(()=>this.readWalletContext(),()=>true,'Committed wallet context');}
  async readWalletContext(){
    const trigger=this.page.locator(selector('global.universal-search-wallet-trigger')).filter({visible:true});if(await trigger.count()!==1)return null;
    return trigger.evaluate((el,source)=>{
      const resolve=Function(`return (${source})`)(),key=Object.keys(el).find(k=>k.startsWith('__reactFiber$'));if(!key)return null;
      const found=[];
      const take=v=>{for(const value of [v,...(Array.isArray(v)?v.slice(0,1):[])]){const a=value?.activeAccount??value;const accountId=a?.account?.id??a?.indexedAccount?.id;if(accountId&&a?.network?.id)found.push({accountId,...(a.indexedAccount?.id?{indexedAccountId:a.indexedAccount.id}:{}),networkId:a.network.id,networkName:a.network.name,address:a.account?.address,walletId:a.wallet?.id,walletName:a.wallet?.name,accountName:a.accountName??a.indexedAccount?.name??a.account?.name});}};
      for(let f=resolve(el[key]),i=0;f&&i++<35;f=f.return){take(f.memoizedProps);for(let h=f.memoizedState,n=0;h&&n++<100;h=h.next)take(h.memoizedState)}
      const values=[...new Map(found.map(v=>[JSON.stringify(v),v])).values()];if(values.length!==1)return null;return values[0];
    },committedFiber.toString());
  }
  async navigationContext(){return waitSearch(()=>this.readNavigationContext(),()=>true,'Committed navigation context');}
  async readNavigationContext(){
    if(this.platform==='web')return {url:this.page.url()};
    const selectors=['home','market','perps','browser','defi'].map(k=>elements[`global.sidebar.${k}`]?.primary).filter(Boolean).join(',');
    const nodes=this.page.locator(selectors).filter({visible:true});
    const contexts=await nodes.evaluateAll((es,source)=>{
      const resolve=Function(`return (${source})`)();
      return es.flatMap(el=>{const key=Object.keys(el).find(k=>k.startsWith('__reactFiber$'));if(!key)return [];
        let selected=el.getAttribute('aria-current')==='page'||!!el.querySelector('[aria-current="page"]'),tab=el.dataset.testid,state;
        for(let f=resolve(el[key]),n=0;f&&n++<45;f=f.return){const p=f.memoizedProps??{};if(p.testID===tab&&p.selected===true)selected=true;if(p.state?.routes&&Number.isInteger(p.state.index)&&p.state.routes.some(r=>r.name?.toLowerCase()===tab))state??=p.state;}
        if(!selected)return [];const path=[];let depth=0;
        for(let st=state,n=0;st&&n++<12;){if(n>1)depth+=st.index??0;const r=st.routes?.[st.index??0];if(!r)break;path.push(r.name);st=r.state;}
        return [{tab,path,depth}];
      });
    },committedFiber.toString());
    const unique=[...new Map(contexts.map(v=>[JSON.stringify(v),v])).values()];
    if(unique.length!==1)return null;
    const state=unique[0];
    if(state.tab==='home'&&state.depth===0&&state.path.length===1&&state.path[0]==='Home'&&await this.page.locator(selector('wallet.home-more-button')).filter({visible:true}).count()===1&&await this.page.locator(selector('global.nav.back')).filter({visible:true}).count()===0&&await this.walletContext())state.path.push('TabHome');
    return state;
  }
  async instrument(){
    const form=this.page.locator(selector('perps.form.root')).filter({visible:true});if(await form.count()!==1)return null;
    const state=(await projectReactAll(form,instrumentProjection))[0];const values=[...new Map(state.instruments.map(v=>[`${v.mode}:${v.coin}`,v])).values()];
    return values.length===1?values[0]:null;
  }
  async preparePerpRestore(){
    if(this.marketBaseline!==undefined){if(this.marketBaseline.mode!=='perp')throw new SearchSampleUnavailable('Original spot instrument is not safely restorable by this batch');return;}
    const search=await this.read();
    try{
      await this.close();
      const button=this.page.locator(selector('global.sidebar.perps')).filter({visible:true});
      if(await button.count()===1)await button.click();
      else if(this.platform==='web')await this.page.goto(new URL('/perps',this.page.url()).href,{waitUntil:'domcontentloaded'});
      else throw new SearchSampleUnavailable('No verified Perps navigation entry to preserve the original instrument');
      this.marketBaseline=await waitSearch(()=>this.instrument(),Boolean,'Original Perps instrument is readable');
      if(this.marketBaseline.mode!=='perp')throw new SearchSampleUnavailable('Original instrument is spot; this search batch cannot yet restore a spot selection safely');
    }finally{
      if(this.resetToHome)await this.resetToHome(this.page);
      await this.search(search.input??this.lastQuery);if(search.selectedType&&(await this.read()).tabs.includes(search.selectedType))await this.selectType(search.selectedType);
    }
  }
  async restoreMarket(){
    if(!this.marketChanged)return;
    this.restoringMarket=true;
    try{
      if(this.resetToHome)await this.resetToHome(this.page);
      await this.search(this.marketBaseline.coin.split(':').at(-1));await this.selectType('Perp');
      const row=(await this.collect('Perp')).find(r=>r.id===this.marketBaseline.coin);assert.ok(row,'Original Perps instrument is independently found');
      await this.click(row);assert.deepEqual(await this.instrument(),this.marketBaseline,'Original Perps instrument restored');this.marketChanged=false;
    }finally{this.restoringMarket=false;}
  }
  async snapshot(){
    const state=await this.read();return {url:this.page.url(),searchOpen:state.modal,query:state.modal?state.input:'',type:state.selectedType,wallet:await this.walletContext(),navigation:await this.navigationContext(),pages:new Set(this.page.context().pages())};
  }
  async restore(before,{dispose=true}={}){
    try{await assertNoSearchApproval(this.page);await this.restoreContext(before)}catch(error){error.diagnostics={...error.diagnostics,originalContext:{url:before.url,wallet:before.wallet,navigation:before.navigation,searchOpen:before.searchOpen,query:before.query,type:before.type},browserBaseline:this.browserBaseline,browserOwned:this.browserOwned};throw error;}finally{if(dispose)this.dispose();for(const p of this.createdPages)if(!before.pages.has(p)&&!p.isClosed())await p.close();this.createdPages.clear();}
  }
  dispose(){this.page.off('request',this.localeObserver);this.quoteObserver?.dispose();}
  async restoreContext(before){
    await this.close();if(this.browserBaseline)await restoreDesktopBrowser(this.page,this.browserBaseline,this.browserOwned);await this.restoreMarket();
    if(before.wallet&&this.resetToHome)await this.resetToHome(this.page);
    if(before.wallet){
      let current=await waitSearch(()=>this.walletContext(),s=>!!s,'Wallet header renders after returning home');
      if(this.addressAccountChanged&&this.config.allowAccountSwitch&&(current.accountId!==before.wallet.accountId||current.walletId!==before.wallet.walletId||current.networkId!==before.wallet.networkId)){
        await this.selectAddressFixture({...before.wallet,network:{id:before.wallet.networkId,name:before.wallet.networkName}});current=await this.walletContext();
      }
      const sameOwner=current.walletId===before.wallet.walletId&&(!before.wallet.indexedAccountId||current.indexedAccountId===before.wallet.indexedAccountId);
      if(this.networkChanged&&current.networkId!==before.wallet.networkId&&(sameOwner||!this.config.allowAccountSwitch)){
        if(!this.config.allowAccountSwitch&&(current.walletId!==before.wallet.walletId||before.wallet.indexedAccountId&&current.indexedAccountId!==before.wallet.indexedAccountId))throw Object.assign(Error('Wallet owner changed outside this network-only batch; stop without switching it back'),{fatalRestore:true});
        await this.setNetwork({id:before.wallet.networkId,name:before.wallet.networkName});current=await this.walletContext();
      }
      if(current?.accountId!==before.wallet.accountId){
        if(!this.config.allowAccountSwitch)throw Object.assign(Error('Original account changed outside this public batch; preserve current account and stop'),{fatalRestore:true});
        await this.open();await this.search(before.wallet.accountName??before.wallet.address);await this.selectType('Address');
        const row=(await this.collect('Address')).find(r=>r.accountId===before.wallet.accountId&&(!before.wallet.walletId||r.walletId===before.wallet.walletId));
        assert.ok(row,'Original wallet account must be independently found');await this.click(row);
      }
      if((await this.walletContext())?.networkId!==before.wallet.networkId)await this.setNetwork({id:before.wallet.networkId,name:before.wallet.networkName});
      const restored=await this.walletContext();assert.equal(restored?.walletId,before.wallet.walletId,'Original wallet restored');assert.equal(restored?.accountId,before.wallet.accountId);assert.equal(restored?.networkId,before.wallet.networkId);
      this.networkChanged=false;
      this.addressAccountChanged=false;
    }
    if(before.navigation?.tab){const button=this.page.getByTestId(before.navigation.tab).filter({visible:true});assert.equal(await button.count(),1,'Original sidebar entry is unique');await button.click();}
    if(this.page.url()!==before.url){
      const url=new URL(before.url);
      if(url.protocol==='file:'){
        const route=url.pathname.toLowerCase(),tab=route.includes('perp')?'Perps':route.includes('market')?'Market':route.includes('discovery')?'Browser':'Wallet';
        await clickSidebarTab(this.page,tab);
      }else await this.page.goto(before.url,{waitUntil:'domcontentloaded'});
    }
    assert.equal(this.page.url(),before.url,'Original route restored');
    if(before.navigation)await waitSearch(()=>this.navigationContext(),state=>isDeepStrictEqual(state,before.navigation),'Original visible navigation state restored');
    if(before.searchOpen){await this.search(before.query);if(before.type&&(await this.read()).tabs.includes(before.type))await this.selectType(before.type)}
    else await this.close();
    assert.equal((await this.read()).modal,before.searchOpen,'Original search open state restored');
  }
  async setNetwork(network){
    await this.close();await unlockSearchWalletIfNeeded(this.page);
    if(!network?.id||!network?.name)throw new SearchSampleUnavailable('Network fixture requires exact id and visible name');
    const before=await this.walletContext();if(before?.networkId===network.id)return;
    if(!this.config.allowAccountSwitch&&!before?.indexedAccountId&&!before?.networkId?.startsWith('evm--'))throw new SearchSampleUnavailable('跨网络前缺少可读的原indexedAccount身份；请先选择本批EVM网络或可读账户，不能冒险修改后猜测恢复');
    this.networkChanged=true;
    const trigger=this.page.locator(selector('global.universal-search-network-trigger')).filter({visible:true});assert.equal(await trigger.count(),1);await trigger.click();
    await fillChainSelectorSearch(this.page,network.name);const clicked=await clickChainSelectorResult(this.page,network.name);assert.ok(clicked.clicked,'Exact network result clicked');
    await waitSearch(()=>this.walletContext(),v=>v?.networkId===network.id,'Selected network identity');
  }
  async selectAccount(fixture){
    if(!this.config.allowAccountSwitch)throw new SearchSampleUnavailable('Account switching requires explicit batch authorization and UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH=1');
    if(!fixture?.accountId||!fixture?.accountName)throw new SearchSampleUnavailable('Account fixture requires exact accountId and accountName');
    if(fixture.network)await this.setNetwork(fixture.network);
    await this.search(fixture.accountName);await this.selectType('Address');
    const matches=(await this.collect('Address')).filter(r=>r.accountId===fixture.accountId&&(!fixture.walletId||r.walletId===fixture.walletId));
    assert.equal(matches.length,1,'Configured account must resolve uniquely');await this.click(matches[0]);
    const actual=await this.walletContext();assert.equal(actual?.accountId,fixture.accountId);if(fixture.network)await this.setNetwork(fixture.network);
  }
  async selectAddressFixture(fixture){
    // Use the actual wallet/account picker. Searching the fixture's address
    // here would warm the validation cache immediately before fault injection.
    if(!this.config.allowAccountSwitch||this.config.accountIndependentOnly)throw new SearchSampleUnavailable('本批未授权已有账户切换');
    if(!fixture.walletName||!fixture.walletId||!fixture.accountName||!fixture.accountId||!fixture.network?.id||!fixture.network?.name)throw new SearchSampleUnavailable('地址故障前置需完整的钱包名/ID、账户名/ID及网络名/ID');
    await this.close();if(this.resetToHome)await this.resetToHome(this.page);
    const current=await this.walletContext();if(current?.accountId===fixture.accountId&&current?.walletId===fixture.walletId&&current?.networkId===fixture.network.id)return;
    this.addressAccountChanged=true;
    await unlockSearchWalletIfNeeded(this.page);const trigger=this.page.locator(selector('global.universal-search-wallet-trigger')).filter({visible:true});assert.equal(await trigger.count(),1,'One account-picker trigger');
    this.addressAccountSelectorOwned=true;await trigger.click();
    const wallets=this.page.locator(selector('wallet.account.selector.wallet_list')).filter({visible:true});await wallets.waitFor({state:'visible',timeout:8000});const wallet=await this.findAddressPickerLabel(wallets,fixture.walletName);await unlockSearchWalletIfNeeded(this.page);await wallet.click();
    const accounts=this.page.locator(selector('wallet.account.selector.list')).filter({visible:true});await accounts.waitFor({state:'visible',timeout:8000});const account=await this.findAddressPickerLabel(accounts,fixture.accountName);await unlockSearchWalletIfNeeded(this.page);await account.click();await unlockSearchWalletIfNeeded(this.page);
    await wallets.waitFor({state:'hidden',timeout:8000});await accounts.waitFor({state:'hidden',timeout:8000});this.addressAccountSelectorOwned=false;
    await waitSearch(()=>this.walletContext(),s=>s?.walletId===fixture.walletId&&s?.accountName===fixture.accountName,'Picker selected exact wallet/account before changing its network');
    await this.setNetwork(fixture.network);const actual=await this.walletContext();assert.equal(actual.accountId,fixture.accountId);assert.equal(actual.walletId,fixture.walletId);assert.equal(actual.networkId,fixture.network.id);
  }
  async findAddressPickerLabel(container,label){
    const target=container.getByText(label,{exact:true});const scroller=await container.evaluateHandle(root=>[root,...root.querySelectorAll('*')].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+2&&e.clientHeight>40).sort((a,b)=>b.clientHeight-a.clientHeight)[0]??null);
    try{
      const hasScroll=await scroller.evaluate(e=>!!e);if(hasScroll){await scroller.evaluate(e=>{e.scrollTop=0;});await this.waitForListPaint();}
      for(let round=0;round<80;round++){
        const count=await target.count();assert.ok(count<=1,'Unique authorized name within the current picker list');if(count===1){await target.scrollIntoViewIfNeeded();await target.waitFor({state:'visible',timeout:5000});return target;}
        if(!hasScroll)break;const done=await scroller.evaluate(e=>{if(e.scrollTop+e.clientHeight>=e.scrollHeight-2)return true;e.scrollTop+=Math.max(30,e.clientHeight*0.8);return false;});if(done)break;await this.waitForListPaint();
      }
      throw new SearchSampleUnavailable(`本批账户选择器未找到唯一名称 ${label}；缺样本/选择器适配不能计为产品通过`);
    }finally{await scroller.dispose();}
  }
  async language(){return this.openLanguageSettings();}
  async enterBrowserSearch(){
    if(this.platform!=='desktop')throw new SearchSampleUnavailable('Browser blank-page adapter is Desktop-only');
    await this.close();await unlockSearchWalletIfNeeded(this.page);
    const wallet=await this.walletContext();if(wallet)this.browserSearchWalletContext=wallet;
    const before=await prepareDesktopBrowser(this.page);this.browserBaseline??=before;
    const entry=this.page.locator(selector('global.sidebar.browser')).filter({visible:true});await entry.click();
    const home=this.page.locator(selector('browser.bar.home')).filter({visible:true});assert.equal(await home.count(),1,'One real browser blank-page entry');await home.click();
    await waitSearch(()=>captureDesktopBrowser(this.page),s=>s.home,'Actual browser blank page is selected');
    const trigger=this.page.locator(selector('global.home-header-search-btn')).filter({visible:true});
    if(await trigger.count()!==1)throw new SearchSampleUnavailable('本包浏览器空白页没有已核实的通用搜索入口；不回钱包页冒充浏览器入口');
    await unlockSearchWalletIfNeeded(this.page);await trigger.click();try{await this.modal().waitFor({state:'visible',timeout:5000});}catch{throw new SearchSampleUnavailable('浏览器搜索未暴露当前通用搜索适配面，需实机补适配；不能按钱包搜索记通过');}
  }
  async openLanguageSettings(){
    if(this.platform!=='desktop'){
      const control=this.page.locator(selector('settings.setting-language')).filter({visible:true}),menu=this.page.locator(selector('settings.desktop-more-menu')).filter({visible:true});
      if(!await control.count()&&!await menu.count())throw new SearchSampleUnavailable('No verified Preferences entry for this platform/window');
      const state=await openLanguage(this.page,{unlock:unlockSearchWalletIfNeeded});this.languageSettingsOwned=true;return state;
    }
    const setting=this.page.locator(selector('settings.setting-language')).filter({visible:true});
    if(await setting.count()&&!this.languageSettingsOwned)throw new SearchSampleUnavailable('Existing Preferences dialog is not owned by this language flow');
    if(!await setting.count()){
      await this.close();if(this.resetToHome)await this.resetToHome(this.page);
      const english=(this.config.locale??this.observedLocale??'').startsWith('en');let selected;
      for(const query of english?['language','语言']:['语言','language']){
        await this.search(query);try{await this.selectType('Settings');}catch(error){if(error.code==='UNIVERSAL_SEARCH_WAIT_TIMEOUT')continue;throw error;}
        const row=(await this.collect('Settings')).find(item=>item.id==='language');if(!row)continue;
        await this.click(row);await setting.waitFor({state:'visible',timeout:10000});this.languageSettingsOwned=true;selected=true;break;
      }
      if(!selected)throw new SearchSampleUnavailable('No verified language Settings search entry in this build');
    }
    const values=await waitSearch(()=>projectReactAll(setting,projectLanguageSettings),rows=>rows.length===1&&!!rows[0],'Committed actual language selector');assert.equal(values.length,1);assert.ok(values[0],'Readable actual language selector');return values[0];
  }
  async setLanguage(locale){
    await this.close();await changeLocale(this.page,locale,{open:()=>this.openLanguageSettings(),unlock:unlockSearchWalletIfNeeded,navigate:async()=>{this.config.locale=locale==='system'?undefined:locale;this.publicRequestHeaders.clear();await unlockSearchWalletIfNeeded(this.page);if(this.resetToHome)await this.resetToHome(this.page)},reload:async()=>{const settings=this.page.locator(selector('settings.setting-language')).filter({visible:true});if(await settings.count()){this.languageSettingsOwned=true;await this.close();}else if(await this.page.locator(selector('global.modal.backdrop')).filter({visible:true}).count())throw new SearchSampleUnavailable('Unidentified modal after locale change; do not click through backdrop');if(this.resetToHome)await this.resetToHome(this.page)}});
    this.config.locale=locale==='system'?undefined:locale;this.publicRequestHeaders.clear();
  }
  async renameAccount(name){
    if(!this.config.allowAccountSwitch||this.env.UNIVERSAL_SEARCH_ALLOW_RENAME!=='1')throw new SearchSampleUnavailable('Renaming requires explicit batch permission and UNIVERSAL_SEARCH_ALLOW_RENAME=1');
    const current=await this.walletContext();if(!current?.accountName)throw new SearchSampleUnavailable('Original account name must be readable before rename');
    await this.close();
    const more=this.page.locator(selector('wallet.home-more-button')).filter({visible:true});await more.click();
    const rename=this.page.getByText(/^(重命名|重命名账户|Rename|Rename account)$/i).filter({visible:true});assert.equal(await rename.count(),1,'Unique account rename entry');await rename.click();
    const input=this.page.locator(selector('wallet.account-manager-account-rename-input')).filter({visible:true});await input.fill(name);
    await this.page.locator(selector('wallet.account-manager-account-rename-confirm')).filter({visible:true}).click();
    await waitSearch(()=>this.walletContext(),v=>v?.accountName===name,'Renamed account name commits');
    return current.accountName;
  }
  async inputRows(type,query){
    const input=await this.quoteObserver.forQueryInput(type,query);if(!input)return null;
    if(type==='HelpCenter'&&this.config.locale){
      const actual=input.headers['x-onekey-request-locale'];if(!actual)return null;
      const desired=this.config.locale.toLowerCase(),observed=actual.toLowerCase();
      const matches=desired.startsWith('en')?observed==='en'||observed.startsWith('en-'):['zh-cn','zh-hans'].includes(desired)?['zh-cn','zh-hans'].includes(observed):observed===desired;
      if(!matches){if(!this.publicRequestHeaders.has(JSON.stringify([type,query])))return null;assert.fail('Help request uses a different language from the independently selected UI setting');}
    }
    return input.rows;
  }
  async quotes(type,query){return this.quoteObserver.forQuery(type,query);}
  async oracle(type,query){const locale=this.env.UNIVERSAL_SEARCH_LOCALE??this.config.locale??this.observedLocale;if(type==='HelpCenter'&&!locale)throw new SearchSampleUnavailable('Help oracle needs the actual app locale: observed request header or UNIVERSAL_SEARCH_LOCALE');const captured=this.publicRequestHeaders.get(JSON.stringify([type,query]));const headers={...(captured??this.publicApiHeaders)};if(type==='HelpCenter'&&!captured&&locale)headers['x-onekey-request-locale']=locale==='en'?'en-US':locale;return publicSearchOracle(this.page,type,query,{env:this.env,locale:locale??'en-US',headers});}
  async faultAddressValidation(mode,options){return routeAddressValidationFault(this.page,mode,options);}
  observeAddressValidation(query){return observeAddressValidation(this.page,query);}
  async fault(type,mode='abort',{query}={}){
    assert.equal(typeof query,'string','Fault injection must bind the intended query');
    const paths={HelpCenter:'**/utility/v1/help-center/search*',MarketStock:'**/utility/v1/stocks/search*',V2MarketToken:'**/utility/v2/market/search*'};assert.ok(paths[type]);
    let release;const gate=new Promise(resolve=>{release=resolve});
    const pending=new Set();
    const handler=async route=>{const url=new URL(route.request().url());if(url.searchParams.get(type==='HelpCenter'?'keyword':'query')!==query||(type==='MarketStock'&&url.searchParams.has('cursor'))){await route.fallback();return;}record.hits++;const work=(async()=>{if(mode==='delay')await gate;if(mode==='abort')await route.abort('failed');else await route.continue()})();pending.add(work);try{await work}finally{pending.delete(work)}};
    const record={hits:0,release:()=>release(),restore:async()=>{try{release();await this.page.unroute(paths[type],handler);await Promise.all([...pending])}catch(error){throw Object.assign(error,{fatalRestore:true})}}};
    await this.page.route(paths[type],handler);return record;
  }
}
