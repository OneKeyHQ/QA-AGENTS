import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {assertBoundaryCommit,assertRecentArticles,withSearchClipboard,boundarySearch,createInputHistoryGroups} from '../universal-search-input-history.mjs';

test('边界允许仅首尾空白归一化，拒绝丢字、旧词、未完成及长文本拼接',()=>{
 const state={modal:true,input:' ETH ',query:'ETH',status:'done',tabs:['All','Perp']};assertBoundaryCommit(state,' ETH ');
 assertBoundaryCommit({...state,input:'',query:'',status:'init',tabs:[]},'');
 for(const bad of [{...state,input:'ETH'},{...state,query:'AAPL'},{...state,status:'loading'}])assert.throws(()=>assertBoundaryCommit(bad,' ETH '));
 assertBoundaryCommit({...state,input:'xxx',query:'xxx'},'x'.repeat(256),{allowTruncation:true});
 assert.throws(()=>assertBoundaryCommit({...state,input:'oldxxx',query:'oldxxx'},'x'.repeat(256),{allowTruncation:true}));
});
test('历史断言拒绝错文章、截断标题回填和只存在另一篇记录；不假定去重策略',()=>{
 const articles=[{id:'a',title:'First full title'},{id:'b',title:'第二篇完整标题'}];
 const rows=articles.map(a=>({id:`help-center-${a.id}`,text:a.title,fillText:a.title}));assertRecentArticles(rows,articles);assertRecentArticles([...rows,rows[0]],articles);
 assert.throws(()=>assertRecentArticles(rows.slice(0,1),articles));assert.throws(()=>assertRecentArticles([{...rows[0],fillText:'First...'},rows[1]],articles));
 assert.throws(()=>assertRecentArticles([{...rows[0],text:articles[1].title},rows[1]],articles));
});
function clipboardPage({failRestore=false,denyRead=false}={}){
 class Item{constructor(data){this.data=data;this.types=Object.keys(data);}getType(type){return Promise.resolve(this.data[type]);}static supports(){return true;}}
 let data=[new Item({'text/plain':new Blob(['original']),'text/html':new Blob(['<b>original</b>'])})],writes=0,disposed=0;
 const context={ClipboardItem:Item,Blob,Uint8Array,navigator:{clipboard:{read:async()=>{if(denyRead)throw Error('denied');return data;},write:async value=>{writes++;if(failRestore&&writes===2)throw Error('restore rejected');data=value;}}}};
 const evaluate=(fn,arg)=>vm.runInNewContext(`(${fn.toString()})(argument)`,{...context,argument:arg?.saved??arg});
 return {writes:()=>writes,disposed:()=>disposed,text:()=>data[0].getType('text/plain').then(b=>b.text()),page:{evaluate,evaluateHandle:async fn=>({saved:await evaluate(fn),dispose:async()=>{disposed++;}})}};
}
test('真实粘贴直接替换选中的原关键词，不先清空后冒充替换场景',async()=>{
 const clip=clipboardPage();let value='AAPL',selected=false;
 const ui={page:clip.page,open:async()=>{},input:()=>({click:async()=>{},evaluate:async()=>{selected=true;},press:async key=>{
  if(key==='Backspace'){value='';selected=false;return;}
  assert.equal(key,'Meta+v');assert.equal(value,'AAPL','Old keyword must still be present at the actual paste');assert.equal(selected,true);value=await clip.text();
 },inputValue:async()=>value}),read:async()=>({modal:true,input:value,query:value,status:'done',tabs:['All','Perp']})};
 await boundarySearch(ui,'ETH',{paste:true});assert.equal(value,'ETH');assert.equal(await clip.text(),'original');
});
test('粘贴中途失败仍还原多格式剪贴板并释放句柄；恢复失败硬停止，读取拒绝不写入',async()=>{
 const ok=clipboardPage();await assert.rejects(withSearchClipboard(ok.page,'ETH',async()=>{assert.equal(await ok.text(),'ETH');throw Error('paste assertion failed');}),/paste assertion failed/);assert.equal(await ok.text(),'original');assert.equal(ok.writes(),2);assert.equal(ok.disposed(),1);
 const bad=clipboardPage({failRestore:true});await assert.rejects(withSearchClipboard(bad.page,'ETH',async()=>{throw Error('original assertion');}),e=>e.fatalRestore&&e.diagnostics.originalFailure.message==='original assertion');assert.equal(bad.disposed(),1);
 const denied=clipboardPage({denyRead:true});await assert.rejects(withSearchClipboard(denied.page,'ETH',async()=>assert.fail()),{code:'UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE'});assert.equal(denied.writes(),0);
});

test('历史实际编排先校验空历史再清空，逐篇点击回填并恢复上下文；非隔离不清用户记录',async()=>{
 const articles=[{type:'HelpCenter',id:'a',title:'First full title'},{type:'HelpCenter',id:'b',title:'第二篇完整标题'}];
 async function run(isolated){
  let records=isolated?[]:[{id:'user-history',text:'mine',fillText:'mine'}],query='',cleared=0,restored=0;const fills=[],skips=[];
  const ui={config:{isolated},snapshot:async()=>({}),restore:async()=>{restored++;},close:async()=>{},open:async()=>{},selectType:async()=>{},read:async()=>({modal:true,status:query?'done':'init',input:query,query,tabs:[]}),input:()=>({inputValue:async()=>query}),recentItems:async()=>records,
   clearRecent:async()=>{assert.equal(isolated,true);assert.ok(records.length);records=[];cleared++;},
   clickRecent:async a=>{assertRecentArticles(records,[a]);query=a.title;fills.push(a.id);}};
  const helpers={backToSearch:async(ui,q)=>{query=q;},matchingType:async(ui,type,q)=>{query=q;return type==='HelpCenter'?{actual:articles,expected:articles}:{actual:[{id:'ETH'}]};},clickAndVerify:async(ui,a)=>{records=[{id:`help-center-${a.id}`,text:a.title,fillText:a.title},...records.filter(r=>r.id!==`help-center-${a.id}`)];}};
  const step=async(name,work)=>{try{return await work();}catch(e){if(e.code!=='UNIVERSAL_SEARCH_SAMPLE_UNAVAILABLE')throw e;skips.push(name);}};
  await createInputHistoryGroups(helpers).find(g=>g.code==='018').run(ui,step,{isolated,allowLocalPreferences:true});
  assert.deepEqual(fills,['a','b','a']);assert.equal(restored,2);assert.equal(cleared,isolated?1:0);assert.equal(skips.length,isolated?0:1);if(!isolated)assert.ok(records.some(r=>r.id==='user-history'));
 }
 await run(true);await run(false);
});

test('输入组逐个执行空格、混输、真实粘贴、长文本及关闭重开，每次核对新词并恢复',async()=>{
 const clip=clipboardPage();let input='',restores=0,pastes=0,recoveries=0,closed=0;const typed=[];
 const rows=query=>query==='ETH'?[{type:'Perp',id:'ETH'}]:query==='AAPL'?[{type:'Perp',id:'AAPL'}]:[];
 const ui={page:clip.page,snapshot:async()=>({input}),restore:async before=>{input=before.input;restores++;},open:async()=>{},close:async()=>{closed++;},
  input:()=>({click:async()=>{},evaluate:async()=>{},press:async key=>{if(key==='Meta+v'){pastes++;input=await clip.text();}else input='';},pressSequentially:async value=>{typed.push(value);input=value;},inputValue:async()=>input}),
  read:async()=>({modal:true,input,query:input.trim(),status:input.trim()?'done':'init',tabs:input.trim()?['All',...(rows(input.trim()).length?['Perp']:[])]:[]}),
  search:async q=>{input=q;},oracle:async(type,q)=>rows(q),collect:async()=>rows(input.trim()),};
 const matchingType=async(ui,type,q)=>{await ui.search(q);if(q==='ETH')recoveries++;return {actual:rows(q),expected:rows(q)};};
 await createInputHistoryGroups({matchingType}).find(g=>g.code==='017').run(ui,async(name,work)=>work(),{allowLocalPreferences:true});
 assert.equal(restores,12);assert.equal(pastes,1);assert.equal(closed,1);assert.equal(recoveries,13);assert.ok(typed.includes(' ETH ')&&typed.includes('backup😂')&&typed.some(v=>v.length===1024));assert.equal(await clip.text(),'original');
});
