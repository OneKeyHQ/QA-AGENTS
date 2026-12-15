// Actual Desktop input/history flows; no analytics or product-state writes.
import assert from 'node:assert/strict';
import {waitSearch} from './universal-search-page.mjs';
import {assertIdentitySet,assertTabOrder,SearchSampleUnavailable} from './universal-search-contract.mjs';
import {scopedAddressContext} from './universal-search-addresses.mjs';

const need=(ok,message)=>{if(!ok)throw new SearchSampleUnavailable(message);};
export const MIXED_SEARCH_INPUTS=['比特ETH','ETH比特','备份backup','backup😂','😂'];
export const LONG_SEARCH_INPUTS=[256,1024].map(n=>'x'.repeat(n)); // robustness samples, not maximum-length requirements

export function assertBoundaryCommit(state,requested,{allowTruncation=false}={}){
 assert.equal(state.modal,true);assert.equal(typeof state.input,'string');
 if(allowTruncation)assert.ok(state.input.length>0&&requested.startsWith(state.input),'Long-input echo must be an intact prefix, not unrelated content');
 else assert.equal(state.input,requested,'Input echo preserves the actual text');
 assert.ok([state.input,state.input.trim()].includes(state.query),'Only surrounding whitespace may differ from committed query');
 assert.equal(state.status,state.input.trim()?'done':'init');
 if(!state.input.trim())assert.equal(state.tabs.length,0,'Cleared input has no result tabs');else if(state.tabs.length)assertTabOrder(state.tabs);
}

// Capture all browser-supported clipboard formats in memory and restore them.
// Permission/read/write failures block before paste; never clear a user clipboard
// or persist its previous contents in logs, fixtures or screenshots.
export async function withSearchClipboard(page,value,work){
 let snapshot;
 try{snapshot=await page.evaluateHandle(async()=>{
  if(!navigator.clipboard?.read||!navigator.clipboard?.write)throw Error('Clipboard read/write unavailable');
  const saved=await navigator.clipboard.read();if(!saved.length)throw Error('Empty clipboard cannot be restored losslessly with this adapter');
  if(saved.some(item=>item.types.some(type=>ClipboardItem.supports&&!ClipboardItem.supports(type))))throw Error('Clipboard has unsupported formats');
  return Promise.all(saved.map(async item=>Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await item.getType(type)])))));
 });}catch{throw new SearchSampleUnavailable('本包无法无损保存剪贴板，未执行真实粘贴；需可读写剪贴板环境');}
 let attempted=false,originalError;
 try{
  attempted=true;
  await page.evaluate(async text=>navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'})})]),value);
  return await work();
 }catch(error){originalError=error;throw error;}
 finally{
  try{if(attempted)await page.evaluate(async saved=>{
   await navigator.clipboard.write(saved.map(types=>new ClipboardItem(types)));
   const current=await navigator.clipboard.read();if(current.length!==saved.length)throw Error('Clipboard item count was not restored');
   for(let i=0;i<saved.length;i++){
    const types=Object.keys(saved[i]).sort();if(JSON.stringify([...current[i].types].sort())!==JSON.stringify(types))throw Error('Clipboard formats were not restored');
    for(const type of types){const a=new Uint8Array(await saved[i][type].arrayBuffer()),b=new Uint8Array(await(await current[i].getType(type)).arrayBuffer());if(a.length!==b.length||a.some((v,j)=>v!==b[j]))throw Error('Clipboard content was not restored');}
   }
  },snapshot);}catch(error){error.fatalRestore=true;if(originalError)error.diagnostics={originalFailure:{message:originalError.message}};throw error;}
  finally{await snapshot.dispose();}
 }
}

export async function boundarySearch(ui,text,{paste=false,allowTruncation=false}={}){
 await ui.open();const input=ui.input();await input.click();await input.evaluate(e=>e.select());if(!paste)await input.press('Backspace');
 const action=()=>input.press(paste?'Meta+v':'Backspace');
 if(paste)await withSearchClipboard(ui.page,text,action);
 else if(text)await input.pressSequentially(text,{delay:text.length>128?0:10});
 const echoed=await input.inputValue();
 const state=await waitSearch(()=>ui.read(),s=>s.modal&&s.input===echoed&&[echoed,echoed.trim()].includes(s.query)&&s.status===(echoed.trim()?'done':'init'),'Current boundary input commits');
 assertBoundaryCommit(state,text,{allowTruncation});ui.lastQuery=state.query;return state;
}

export function assertRecentArticles(rows,articles){
 for(const article of articles){
  const hits=rows.filter(r=>r.id===`help-center-${article.id}`);assert.ok(hits.length,'The exact clicked article has a recent item');
  for(const hit of hits){assert.equal(hit.text,article.title,'History retains the clicked full title independently of chip truncation');assert.equal(hit.fillText,article.title,'Recent fill is the independent clicked title');}
 }
}

export function createInputHistoryGroups({matchingType,clickAndVerify,backToSearch}){
 async function recover(ui){const {actual}=await matchingType(ui,'Perp','ETH');assert.ok(actual.length);return '清空/替换后ETH独立完整集合已核对';}
 async function articles(ui,c){
  const query=c.historyArticleQuery??'backup';const {actual,expected}=await matchingType(ui,'HelpCenter',query);
  const selected=actual.filter((v,i,a)=>a.findIndex(x=>x.id===v.id)===i).slice(0,2);need(selected.length===2,'历史组合需要同一语言的两篇不同文章');
  const chosen=selected.map(a=>{const source=expected.find(v=>v.id===a.id);assert.ok(source?.title);return {...a,title:source.title};});
  for(const article of chosen){await backToSearch(ui,query);await ui.selectType('HelpCenter');await clickAndVerify(ui,article);}
  await backToSearch(ui,'');await waitSearch(()=>ui.recentItems(),rows=>chosen.every(a=>rows.some(r=>r.id===`help-center-${a.id}`)),'Both clicked article identities recorded');
  assertRecentArticles(await ui.recentItems(),chosen);return chosen;
 }
 return [
  {code:'017',name:'输入边界：空白、中英混输、Emoji、粘贴与长文本恢复',run:async(ui,step,c)=>{
   for(const query of [' ETH','ETH ',' ETH '])await step(`首尾空格 ${JSON.stringify(query)}`,()=>scopedAddressContext(ui,async()=>{
    const expected=await ui.oracle('Perp','ETH');need(expected.length,'需要独立ETH合约正向结果');await boundarySearch(ui,query);assertIdentitySet(await ui.collect('Perp'),expected,{ordered:true});return recover(ui);
   }));
   for(const query of MIXED_SEARCH_INPUTS)await step(`混输/Emoji ${query}`,()=>scopedAddressContext(ui,async()=>{
    const expected=await ui.oracle('Perp',query);const state=await boundarySearch(ui,query),rows=state.tabs.includes('Perp')?await ui.collect('Perp'):[];assertIdentitySet(rows,expected,{ordered:true});return recover(ui);
   }));
   await step('真实粘贴替换原词并恢复剪贴板',()=>scopedAddressContext(ui,async()=>{
    need(c.isolated||c.allowLocalPreferences,'粘贴需本批本地偏好授权或隔离环境');await ui.search('AAPL');const expected=await ui.oracle('Perp','ETH');need(expected.length,'需要ETH合约样本');await boundarySearch(ui,'ETH',{paste:true});assertIdentitySet(await ui.collect('Perp'),expected,{ordered:true});return recover(ui);
   }));
   for(const query of LONG_SEARCH_INPUTS)await step(`长文本${query.length}字符后清空重搜`,()=>scopedAddressContext(ui,async()=>{
    await boundarySearch(ui,query,{allowTruncation:true});await boundarySearch(ui,'');return recover(ui);
   }));
   await step('有结果时关闭重开，再替换新词不残留旧结果',()=>scopedAddressContext(ui,async()=>{
    await matchingType(ui,'Perp','ETH');await ui.close();await ui.open();await matchingType(ui,'Perp','AAPL');return recover(ui);
   }));
  }},
  {code:'018',name:'最近记录：多篇文章、重复访问、关闭重开与清空',run:async(ui,step,c)=>{
   await step('空历史隔离环境：创建记录、清空并重开',()=>scopedAddressContext(ui,async()=>{
    need(c.isolated,'清空历史仅允许隔离配置，不能删除用户原记录');await backToSearch(ui,'');need((await ui.recentItems()).length===0,'清空场景须从空历史隔离配置单独执行；不删除其他场景留下的记录');
    let originalError;
    try{await articles(ui,c);await ui.clearRecent();await ui.close();await backToSearch(ui,'');assert.deepEqual(await ui.recentItems(),[]);return recover(ui);}
    catch(error){originalError=error;throw error;}
    finally{try{await backToSearch(ui,'');if((await ui.recentItems()).length)await ui.clearRecent();assert.deepEqual(await ui.recentItems(),[]);}catch(error){error.fatalRestore=true;if(originalError)error.diagnostics={originalFailure:{message:originalError.message}};throw error;}}
   }));
   await step('同语言两篇文章分别回填，重复访问后不串标题',()=>scopedAddressContext(ui,async()=>{
    need(c.isolated||c.allowLocalPreferences,'历史需本批本地偏好授权或隔离环境');const chosen=await articles(ui,c);
    for(const article of chosen){await ui.close();await backToSearch(ui,'');assertRecentArticles(await ui.recentItems(),chosen);await ui.clickRecent(article);assert.equal(await ui.input().inputValue(),article.title);}
    await backToSearch(ui,c.historyArticleQuery??'backup');await ui.selectType('HelpCenter');await clickAndVerify(ui,chosen[0]);await backToSearch(ui,'');assertRecentArticles(await ui.recentItems(),chosen);await ui.clickRecent(chosen[0]);assert.equal(await ui.input().inputValue(),chosen[0].title);return '两篇文章独立标题与重复访问后回填已核对；不假定历史去重或上限';
   }));
  }},
 ];
}
