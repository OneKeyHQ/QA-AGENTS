'use strict';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const automationNames={none:'未标记',arm:'机械臂回归',other:'其他自动化'};
let state={folders:[],cases:[],version:0,canEdit:false},folder=null,selected=new Map(),expanded=new Set(['hw']),user=null;
function notice(message=''){$('notice').textContent=message}
async function api(path,body){
 const r=await fetch(path,{method:body?'POST':'GET',headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},credentials:'same-origin',cache:'no-store',body:body?JSON.stringify(body):undefined});
 if(r.status===401){notice('登录会话已失效，请重新登录后刷新。');$('identity').innerHTML='<a href="/login?return_to=%2Flibrary" target="_top">重新登录</a>';throw Error('请重新登录，未保存的编辑不会自动提交')}
 let j;try{j=await r.json()}catch{throw Error('云端暂不可用（HTTP '+r.status+'）')}if(!r.ok)throw Error(j.error||'请求失败');return j;
}
function path(id){const names=[],visited=new Set();while(id){if(visited.has(id))break;visited.add(id);const f=state.folders.find(x=>x.id===id);if(!f)break;names.unshift(f.name);id=f.parent}return names.join(' / ')}
function descendants(id){const ids=new Set(id?[id]:state.folders.map(f=>f.id));let n;do{n=ids.size;for(const f of state.folders)if(ids.has(f.parent))ids.add(f.id)}while(ids.size!==n);return ids}
function counts(id){const scope=descendants(id);return state.cases.filter(c=>!c.archived&&scope.has(c.folder_id)).length}
function siblings(id){const f=state.folders.find(x=>x.id===id);return f?state.folders.filter(x=>x.parent===f.parent):[]}
function treeRows(parent,folderCounts=null){return state.folders.filter(f=>f.parent===parent).map(f=>{const children=state.folders.some(x=>x.parent===f.id),open=expanded.has(f.id);return '<div><div class="treerow" data-folder-row="'+esc(f.id)+'">'+(children?'<button class="toggle" aria-label="'+(open?'收起':'展开')+esc(f.name)+'" aria-expanded="'+open+'" data-toggle="'+esc(f.id)+'">'+(open?'▾':'▸')+'</button>':'<span class="toggle"></span>')+'<button class="folder '+(folder===f.id?'selected':'')+'" data-folder="'+esc(f.id)+'"'+(state.canEdit?' data-drag-folder="'+esc(f.id)+'"':'')+(children?' aria-expanded="'+open+'"':'')+'><span class="folderName" title="'+esc(f.name)+'">'+esc(f.name)+'</span><strong>'+(folderCounts?folderCounts.get(f.id)||0:counts(f.id))+'</strong></button>'+(state.canEdit?'<button class="folderMenu" data-folder-menu="'+esc(f.id)+'" aria-label="管理文件夹 '+esc(f.name)+'" title="管理文件夹：新增、重命名、删除">⋯</button>':'')+'</div>'+(open?'<div class="children">'+treeRows(f.id,folderCounts)+'</div>':'')+'</div>'}).join('')}
let folderSaving=false,skipFolderClick=null;
function clearDrop(){document.querySelectorAll('.dropBefore,.dropAfter').forEach(el=>el.classList.remove('dropBefore','dropAfter'))}
async function reorderFolder(source,target,position){
 if(!state.canEdit||folderSaving||source===target||!siblings(source).some(f=>f.id===target))return;
 folderSaving=true;const version=state.version;
 try{const next=await api('/api/library/folder',{action:'reorder',id:source,target,position,version});state={...state,...next};render();notice('目录顺序已保存。')}
 catch(e){notice('排序未确认：'+e.message+'，请刷新后重试。')}
 finally{folderSaving=false}
}
function stepFolder(delta){const list=siblings(folder),index=list.findIndex(f=>f.id===folder),target=list[index+delta];if(index!==-1&&target)reorderFolder(folder,target.id,delta<0?'before':'after')}
function bindFolderDrag(){
 if(!state.canEdit)return;
 document.querySelectorAll('[data-drag-folder]').forEach(el=>{
  let gesture=null;
  function targetAt(e){
   const row=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-folder-row]');
   if(!row||!gesture||row.dataset.folderRow===gesture.id||!siblings(gesture.id).some(f=>f.id===row.dataset.folderRow))return null;
   const bounds=row.getBoundingClientRect();
   return {row,id:row.dataset.folderRow,position:e.clientY<bounds.top+bounds.height/2?'before':'after'};
  }
  function finish(e,commit){
   if(!gesture||gesture.pointer!==e.pointerId)return;
   const {id,active}=gesture,target=active&&commit?targetAt(e):null;
   gesture=null;clearDrop();el.classList.remove('folder-dragging');
   if(el.hasPointerCapture?.(e.pointerId))el.releasePointerCapture(e.pointerId);
   if(!active)return;
   e.preventDefault();skipFolderClick=id;
   setTimeout(()=>{if(skipFolderClick===id)skipFolderClick=null},300);
   if(target)reorderFolder(id,target.id,target.position);
  }
  el.onpointerdown=e=>{
   // Touch users can use the accessible move-up/down menu without blocking scrolling.
   if(folderSaving||e.button!==0||e.pointerType==='touch')return;
   gesture={id:el.dataset.dragFolder,pointer:e.pointerId,x:e.clientX,y:e.clientY,active:false};
   el.setPointerCapture?.(e.pointerId);
  };
  el.onpointermove=e=>{
   if(!gesture||gesture.pointer!==e.pointerId)return;
   if(!gesture.active){if(Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<6)return;gesture.active=true;el.classList.add('folder-dragging')}
   e.preventDefault();clearDrop();
   const tree=$('tree'),rect=tree.getBoundingClientRect();
   if(e.clientX>=rect.left&&e.clientX<=rect.right){if(e.clientY<rect.top+24)tree.scrollTop-=12;else if(e.clientY>rect.bottom-24)tree.scrollTop+=12}
   const target=targetAt(e);if(target)target.row.classList.add(target.position==='before'?'dropBefore':'dropAfter');
  };
  el.onpointerup=e=>finish(e,true);
  el.onpointercancel=e=>finish(e,false);
  el.onlostpointercapture=e=>finish(e,false);
 });
}
function scrollCasesTop(){const pane=document.querySelector('main');if(pane)pane.scrollTop=0}
function visible(){const q=$('search').value.trim().toLowerCase(),ids=descendants(folder),automation=$('automation').value,paths=new Map();const folderPath=id=>{if(!paths.has(id))paths.set(id,path(id));return paths.get(id)};return state.cases.filter(c=>ids.has(c.folder_id)&&!c.archived&&(!automation||c.automation===automation)&&(!q||(c.title+' '+(c.jira_key||'')+' '+folderPath(c.folder_id)).toLowerCase().includes(q)))}
function executable(c){return !c.archived&&c.function_count>0}
function toggleBranch(id){
 if(!state.folders.some(f=>f.parent===id))return false;
 expanded.has(id)?expanded.delete(id):expanded.add(id);
 return true;
}
function selectFolder(id){
 folder=id;toggleBranch(id);render();scrollCasesTop();
}
function renderTree(){
 const byId=new Map(state.folders.map(f=>[f.id,f])),folderCounts=new Map();let total=0;
 for(const c of state.cases){if(c.archived)continue;total++;const seen=new Set();let id=c.folder_id;while(id&&byId.has(id)&&!seen.has(id)){seen.add(id);folderCounts.set(id,(folderCounts.get(id)||0)+1);id=byId.get(id).parent}}
 $('total').textContent=total;$('allFolders').classList.toggle('selected',folder===null);$('tree').innerHTML=treeRows(null,folderCounts);
 document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{toggleBranch(b.dataset.toggle);renderTree()});document.querySelectorAll('[data-folder]').forEach(b=>b.onclick=()=>{if(skipFolderClick===b.dataset.folder){skipFolderClick=null;return}selectFolder(b.dataset.folder)});document.querySelectorAll('[data-folder-menu]').forEach(b=>b.onclick=()=>folderActions(b.dataset.folderMenu));bindFolderDrag();
}
function setAllFolders(open){
 expanded.clear();
 if(open)for(const f of state.folders)if(state.folders.some(x=>x.parent===f.id))expanded.add(f.id);
 renderTree();
}
function setDirectoryCollapsed(collapsed){
 $('libraryDirectoryContent').hidden=collapsed;
 $('libraryLayout').classList.toggle('directory-collapsed',collapsed);
 $('directoryToggle').setAttribute('aria-expanded',String(!collapsed));
 const label=collapsed?'展开用例侧边栏':'收起用例侧边栏';
 $('directoryToggle').setAttribute('aria-label',label);
 $('directoryToggle').setAttribute('title',label);
}
function folderName(id){return state.folders.find(f=>f.id===id)?.name||"未分类"}
function caseListRow(c){
 const tag=c.automation&&c.automation!=='none'&&automationNames[c.automation]?'<span class="badge">自动化</span>':'';
 return '<article class="row"><input type="checkbox" aria-label="选择 '+esc(c.title)+'" data-pick="'+esc(c.id)+'" '+(selected.has(c.id)?'checked ':'')+(!executable(c)?'disabled':'')+'><div class="case-list-info"><div class="rowName"><div class="rowTitleLine"><button class="title" title="查看用例" data-open="'+esc(c.id)+'">'+esc(c.title)+'</button>'+tag+'</div><span class="caseJira">'+esc(c.jira_key||'本地用例')+'</span>'+(!c.function_count?'<span class="needsContent">待补充 · 不可执行</span>':'')+'</div><div class="meta"><span>'+esc(folderName(c.folder_id))+'</span></div></div>'+(state.canEdit?'<details class="case-row-actions" name="case-actions"><summary title="更多操作" aria-label="管理用例 '+esc(c.title)+'"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></summary><div class="rowMenu"><button data-edit="'+esc(c.id)+'"><i class="ico move" aria-hidden="true"></i>移动</button><button class="danger" data-archive="'+esc(c.id)+'" title="仅删除看板关联，不删除 Jira 工单"><i class="ico trash" aria-hidden="true"></i>删除</button></div></details>':'')+'</article>';
}
const ROW_BATCH=80;
let renderedRows=[],renderedCount=0,rowObserver=null,visibleIndex=new Map();
function appendRows(more){
 if(!more||more!==$('loadMoreRows')||renderedCount>=renderedRows.length)return;
 const end=Math.min(renderedCount+ROW_BATCH,renderedRows.length);
 more.insertAdjacentHTML('beforebegin',renderedRows.slice(renderedCount,end).map(caseListRow).join(''));
 renderedCount=end;
 if(renderedCount>=renderedRows.length){rowObserver?.disconnect();more.remove()}
}
function drawRows(rows){
 rowObserver?.disconnect();rowObserver=null;renderedRows=rows;visibleIndex=new Map(rows.map(c=>[c.id,c]));renderedCount=Math.min(ROW_BATCH,rows.length);
 $('rows').innerHTML=rows.length?rows.slice(0,renderedCount).map(caseListRow).join('')+(rows.length>renderedCount?'<button type="button" class="loadMoreRows" id="loadMoreRows">加载更多用例</button>':''):'<div class="empty"><strong>'+(state.cases.some(c=>!c.archived)?'没有符合筛选的用例':'用例库暂为空')+'</strong><p>'+(!state.cases.some(c=>!c.archived)?'添加 Jira Test 编号，即可在对应目录查看用例。':'调整搜索或选择其他目录。')+'</p></div>';
 const more=$('loadMoreRows');
 if(more){more.onclick=()=>appendRows(more);if(typeof IntersectionObserver==='function'){rowObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))appendRows(more)},{root:document.querySelector('main'),rootMargin:'300px'});rowObserver.observe(more)}}
}
function render(tree=true){
 if(tree)renderTree();
 const f=state.folders.find(x=>x.id===folder),rows=visible(),total=counts(folder);$('breadcrumb').textContent='Test Repository'+(f?' / '+path(f.id):'');$('heading').textContent=f?f.name:'全部用例';$('summary').textContent='共 '+total+' 条大用例'+(rows.length===total?'':' · 当前显示 '+rows.length+' 条');$('listColumns').classList.toggle('readonly',!state.canEdit);$('addRoot').hidden=!state.canEdit;$('newCase').hidden=!state.canEdit;$('folderPermission').textContent=state.canEdit?'拖动目录名称调整同级顺序，点击 ⋯ 管理。':'只读目录 · 由用例库管理员维护';
 drawRows(rows);updatePicked();
}
$('rows').onclick=e=>{const b=e.target.closest('[data-open],[data-edit],[data-archive]');if(!b)return;if(b.dataset.open)openCase(b.dataset.open,false).catch(err=>notice(err.message));else if(b.dataset.edit)openCase(b.dataset.edit,true).catch(err=>notice(err.message));else if(b.dataset.archive)archiveCase(b.dataset.archive)};
$('rows').onchange=e=>{const b=e.target.closest('[data-pick]'),c=b&&visibleIndex.get(b.dataset.pick);if(!c||!executable(c))return;b.checked?selected.set(c.id,c.version):selected.delete(c.id);updatePicked()};
function updatePicked(){$('selection').hidden=!selected.size;const ready=renderedRows.filter(executable),count=ready.filter(c=>selected.has(c.id)).length;$('selectAll').disabled=!ready.length;$('selectAll').checked=!!ready.length&&count===ready.length;$('selectAll').indeterminate=count>0&&count<ready.length;$('picked').textContent='已选 '+selected.size+' 条大用例';$('createRun').disabled=!selected.size||selected.size>250}
function refreshPickedRows(){document.querySelectorAll('[data-pick]').forEach(b=>b.checked=selected.has(b.dataset.pick));updatePicked()}
async function load(){const fresh=await api('/api/library');state=fresh;if(fresh.user)user=fresh.user;const byId=new Map(state.cases.map(c=>[c.id,c]));let changed=0;for(const [id,version] of selected){const c=byId.get(id);if(!c||!executable(c)||c.version!==version){selected.delete(id);changed++}}if(folder&&!state.folders.some(f=>f.id===folder))folder=null;render();if(changed)notice(changed+' 条已选用例发生变化，已取消选择，请核对。')}
function show(title,content,kind='',fixed=''){
 const dialog=$('dialog');dialog.dataset.kind=kind;
 const heading='<div class="dialoghead"><h2 id="dialogTitle">'+esc(title)+'</h2><button id="closeDialog" aria-label="关闭">×</button></div>';
 const message='<p class="error" id="dialogError" role="status"></p>';
 $('dialogBody').innerHTML=kind==='case-detail'
  ?'<header class="case-detail-header">'+heading+fixed+message+'</header><section class="case-detail-content" aria-label="Jira 正文" tabindex="0">'+content+'</section>'
  :heading+content+message;
 $('closeDialog').onclick=()=>dialog.close();
 let startedOutside=false;
 const onBackdrop=e=>{const r=dialog.getBoundingClientRect();return ['folder-menu','case-detail'].includes(dialog.dataset.kind)&&e.target===dialog&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)};
 dialog.onpointerdown=e=>{startedOutside=onBackdrop(e)};
 dialog.onpointercancel=()=>{startedOutside=false};
 dialog.onclick=e=>{const dismiss=startedOutside&&onBackdrop(e);startedOutside=false;if(dismiss)dialog.close()};
 if(!dialog.open)dialog.showModal();
}
function error(e){if($('dialogError'))$('dialogError').textContent=e.message;else notice(e.message)}
function options(value,includeRoot=false,exclude=new Set()){return (includeRoot?'<option value="">顶层目录</option>':'<option value="" disabled>选择目录</option>')+state.folders.filter(f=>!exclude.has(f.id)).map(f=>'<option value="'+esc(f.id)+'" '+(f.id===value?'selected':'')+'>'+esc(path(f.id))+'</option>').join('')}
function folderActions(id){
 if(!state.canEdit)return;
 const f=state.folders.find(x=>x.id===id);if(!f){notice('文件夹不存在，请刷新');return}
 folder=id;render();scrollCasesTop();
 const nonempty=state.folders.some(x=>x.parent===id)||state.cases.some(c=>c.folder_id===id&&!c.archived);
 const sib=siblings(id),index=sib.findIndex(x=>x.id===id);
 show('文件夹管理','<p class="breadcrumb">'+esc(path(id))+'</p><div class="folderActionList"><button id="menuAdd">＋ 新增子文件夹</button><button id="menuRename">重命名 / 移动</button><button class="danger" id="menuDelete" '+(nonempty?'disabled':'')+'>删除文件夹</button></div><p class="small">'+(nonempty?'文件夹包含子目录或有效用例，请先移出内容，再删除。':'删除空文件夹不会影响已归档用例、Jira 工单或历史执行记录。')+'</p><div class="folderSortActions"><button id="menuUp" '+(index<=0?'disabled':'')+'>上移</button><button id="menuDown" '+(index<0||index>=sib.length-1?'disabled':'')+'>下移</button></div>','folder-menu');
 $('menuAdd').onclick=()=>folderDialog('child',id);
 $('menuRename').onclick=()=>folderDialog('edit',id);
 $('menuDelete').onclick=()=>deleteFolderDialog(id);
 $('menuUp').onclick=()=>{if(index<=0)return;$('dialog').close();stepFolder(-1)};
 $('menuDown').onclick=()=>{if(index<0||index>=sib.length-1)return;$('dialog').close();stepFolder(1)};
}
function deleteFolderDialog(id){
 const f=state.folders.find(x=>x.id===id);if(!state.canEdit||!f)return;
 if(state.folders.some(x=>x.parent===id)||state.cases.some(c=>c.folder_id===id&&!c.archived)){notice('只能删除空文件夹');return}
 const version=state.version;show('删除空文件夹','<p>确认删除 <strong>'+esc(path(id))+'</strong>？已归档用例、Jira 工单和历史执行记录不受影响。</p><div class="dialogactions" id="deleteFolderForm"><button id="cancelDeleteFolder">取消</button><button class="danger" id="confirmDeleteFolder">确认删除</button></div>');
 $('cancelDeleteFolder').onclick=()=>folderActions(id);
 $('confirmDeleteFolder').onclick=()=>submit($('deleteFolderForm'),()=>api('/api/library/folder',{action:'remove',id:f.id,version}));
}
function folderDialog(mode,target=folder){
 if(!state.canEdit)return;
 const f=state.folders.find(x=>x.id===target),editing=mode==='edit';if(mode!=='root'&&!f){notice('请选择有效文件夹');return}
 const parent=editing?f.parent:mode==='root'?null:target,version=state.version;
 show(editing?'重命名 / 移动文件夹':'新增文件夹','<form class="form" id="folderForm"><label>文件夹名称<input id="folderName" maxlength="100" required value="'+esc(editing?f.name:'')+'"></label><label>上级文件夹<select id="parentFolder">'+options(parent,true,editing?descendants(f.id):new Set())+'</select></label><div class="dialogactions"><button type="button" id="cancelFolder">取消</button><button class="primary">保存</button></div></form>');
 $('parentFolder').value=parent||'';
 $('cancelFolder').onclick=()=>mode==='root'?$('dialog').close():folderActions(target);
 $('folderForm').onsubmit=e=>{e.preventDefault();submit(e.currentTarget,()=>api('/api/library/folder',{action:editing?'edit':'add',id:editing?f.id:undefined,name:$('folderName').value,parent:$('parentFolder').value||null,version}))};
}
async function submit(form,operation){const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{await operation();$('dialog').close();try{await load();notice('已保存。')}catch(e){notice('保存已完成，刷新列表失败：'+e.message)}}catch(e){error(e)}finally{buttons.forEach(b=>b.disabled=false)}}
function linkCase(){
 if(!state.canEdit)return;
 const treeVersion=state.version;
 show('添加 Jira 用例','<form class="form" id="caseForm"><label>目录<select id="caseFolder" required>'+options(folder)+'</select></label><label>Jira Test 编号<input id="jiraKey" placeholder="TEST-123" maxlength="32" required autocomplete="off" pattern="[A-Za-z][A-Za-z0-9_]*-[1-9][0-9]*"></label><p class="small">名称、优先级、正文和功能点从 Jira 读取，不在这里编辑。</p>'+(!state.jiraConfigured?'<p class="error">Jira 只读服务尚未配置。接入后即可添加。</p>':'')+'<div class="dialogactions"><button class="primary" '+(!state.jiraConfigured?'disabled':'')+'>读取并添加</button></div></form>','jira-link');
 $('caseFolder').value=folder||'';
 $('caseForm').onsubmit=e=>{e.preventDefault();if(!state.jiraConfigured)return;submit(e.currentTarget,()=>api('/api/library/case',{action:'link',treeVersion,folder_id:$('caseFolder').value,jira_key:$('jiraKey').value.trim().toUpperCase()}))};
}
function moveCaseDialog(row){
 if(!state.canEdit||row.archived)return;
 const treeVersion=state.version;
 show('移动用例','<p>'+esc(row.jira_key||'')+' · '+esc(row.document.title)+'</p><form class="form" id="moveForm"><label>目录<select id="caseFolder" required>'+options(row.folder_id)+'</select></label><div class="dialogactions"><button class="primary">保存</button></div></form>','jira-link');
 $('caseFolder').value=row.folder_id;
 $('moveForm').onsubmit=e=>{e.preventDefault();submit(e.currentTarget,()=>api('/api/library/case',{action:'move',id:row.id,version:row.version,treeVersion,folder_id:$('caseFolder').value}))};
}
// Render the constrained Jira content tree. Text is escaped and only whitelisted
// elements, numeric table spans/widths, hex colors, and HTTP(S) links are emitted.
const richTags=new Set('p h1 h2 h3 h4 h5 h6 table thead tbody tfoot tr td th strong b em i u s del code pre br hr ul ol li blockquote a span div sub sup'.split(' '));
function jiraRichHtml(tree,depth=0){
 if(!Array.isArray(tree)||depth>80)return '';
 return tree.map(n=>{
  if(typeof n==='string')return esc(n);
  if(!Array.isArray(n)||n.length!==3)return '';
  const [tag,attrs,children]=n;
  if(!richTags.has(tag))return '';
  const a=attrs&&typeof attrs==='object'?attrs:{};
  let props='',styles=[];
  if(tag==='a'&&typeof a.href==='string'){
   try{const u=new URL(a.href);if(['https:','http:'].includes(u.protocol))props+=' href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer"'}catch{}
  }
  if(tag==='td'||tag==='th'){
   for(const k of ['rowspan','colspan'])if(Number.isSafeInteger(a[k])&&a[k]>=1&&a[k]<=100)props+=' '+k+'="'+a[k]+'"';
   if(Number.isSafeInteger(a.width)&&a.width>=24&&a.width<=1000)styles.push('width:'+a.width+'px');
  }
  if(tag==='ol'&&Number.isSafeInteger(a.start)&&a.start>=1&&a.start<=100000)props+=' start="'+a.start+'"';
  if(/^#[0-9a-fA-F]{6}$/.test(a.color||''))styles.push('color:'+a.color);
  if(a.kind==='attachment'&&tag==='span')props+=' class="jira-attachment"';
  if(styles.length)props+=' style="'+styles.join(';')+'"';
  if(tag==='br'||tag==='hr')return '<'+tag+'>';
  const result='<'+tag+props+'>'+jiraRichHtml(children,depth+1)+'</'+tag+'>';
  return tag==='table'?'<div class="jira-table-scroll">'+result+'</div>':result;
 }).join('');
}
function beijingTime(value){
 if(!value)return '未知';
 const normalized=String(value).replace(/([+-]\d{2})(\d{2})$/,'$1:$2');
 const date=new Date(normalized);if(!Number.isFinite(date.getTime()))return '未知';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+' '+parts.hour+':'+parts.minute;
}
function caseBody(d){
 const rich=Array.isArray(d.richBody)?jiraRichHtml(d.richBody):'';
 if(rich)return '<h3 class="jira-body-title">Jira 正文</h3><div class="jira-rich">'+rich+'</div>';
 return '<h3>Jira 正文</h3><div class="read">'+esc(d.description||'Jira 正文为空')+'</div>';
}
let detailRequest=0;
async function openCase(id,edit){
 const requestNumber=++detailRequest,uri='/api/library/case?id='+encodeURIComponent(id);
 const selectedCase=state.cases.find(c=>c.id===id);
 if(!edit)show(selectedCase?.title||'用例详情','<div class="empty loading"><strong>正在加载 Jira 正文…</strong></div>','case-detail');
 let response;
 try{
  response=await api(uri);
  if(!response.bodyFormatVersion&&id.startsWith('jira-OK-')&&!response.case?.document?.richBody){
   await new Promise(resolve=>setTimeout(resolve,400));response=await api(uri);
  }
 }catch(e){if(requestNumber===detailRequest&&$('dialog').open)error(e);else if(edit)notice(e.message);return}
 if(requestNumber!==detailRequest||(!edit&&(!$('dialog').open||$('dialog').dataset.kind!=='case-detail')))return;
 const row=response.case;
 if(!edit&&id.startsWith('jira-OK-')&&!row.document.richBody&&!response.bodyFormatVersion){error(Error('页面脚本仍在更新，请刷新用例库后重试。'));return}

 if(edit&&state.canEdit&&!row.archived){moveCaseDialog(row);return}
 const d=row.document;
 const jira= row.jira_key&&state.jiraWebBase?'<a target="_blank" rel="noopener noreferrer" href="'+esc(state.jiraWebBase)+'/browse/'+encodeURIComponent(row.jira_key)+'">'+esc(row.jira_key)+' · 在 Jira 查看</a>':esc(row.jira_key||'历史本地用例');
 const sync=state.canEdit&&row.jira_key&&!row.archived?'<button id="syncCurrent" '+(!state.jiraConfigured?'disabled title="尚未配置 Jira 只读服务授权"':'')+'>'+(!state.jiraConfigured?'同步 Jira（待授权）':'同步 Jira 最新内容')+'</button>':'';
 const meta='<p class="case-detail-meta">'+esc(folderName(row.folder_id))+' · '+esc(d.jiraPriority||d.priority)+' · '+esc(d.jiraStatus||'')+(d.automation&&d.automation!=='none'&&automationNames[d.automation]?' · '+esc(automationNames[d.automation]):'')+'</p><div class="case-detail-links">'+jira+sync+'</div>'+(d.source==='jira'?'<p class="small case-detail-time">Jira 更新时间：'+esc(beijingTime(d.jiraUpdated))+' · 看板更新时间：'+esc(beijingTime(row.updated_at))+'（UTC+8）'+'</p>':'<p class="small case-detail-time">历史快照；后续请在 Jira 管理内容。</p>');
 show(d.title,caseBody(d)+(d.parseWarning?'<p class="error">'+esc(d.parseWarning)+'</p>':''),'case-detail',meta);
 if($('syncCurrent'))$('syncCurrent').onclick=async()=>{const b=$('syncCurrent');b.disabled=true;try{await api('/api/library/case',{action:'sync',id:row.id,version:row.version});await load();if(requestNumber===detailRequest&&$('dialog').open&&$('dialog').dataset.kind==='case-detail')await openCase(id,false);notice('Jira 内容已核对。')}catch(e){if(requestNumber===detailRequest&&$('dialog').open&&$('dialog').dataset.kind==='case-detail')error(e);else notice(e.message);b.disabled=false}};
}
async function archiveCase(id){const c=state.cases.find(x=>x.id===id);if(!c||c.archived||!confirm('移除「'+c.title+'」的用例库关联？Jira 工单和历史任务不受影响，之后可按编号重新添加。'))return;try{await api('/api/library/archive',{id,version:c.version,archived:true});selected.delete(id);await load();notice('已移除关联')}catch(e){notice(e.message)}}
async function createRun(){if(!selected.size)return;const {members}=await api('/api/members');const selectedCases=[...selected.keys()].map(id=>state.cases.find(c=>c.id===id)).filter(Boolean);show('创建回归任务','<form id="runForm" class="form"><p>已选 '+selectedCases.length+' 条大用例 / '+selectedCases.reduce((sum,c)=>sum+c.function_count,0)+' 个功能。保存当前版本快照，结果独立。</p><label>任务名称<input id="runTitle" required maxlength="200"></label>'+QARunCategory.fields('libraryRun',{title:folder?path(folder):''})+'<label>负责人<select id="assignee"><option value="">暂不分配</option>'+members.map(m=>'<option value="'+esc(m.id)+'" '+(m.id===user.id?'selected':'')+'>'+esc(m.name||m.email)+'</option>').join('')+'</select></label><ul>'+selectedCases.map(c=>'<li>'+esc(c.jira_key||'本地用例')+' · '+esc(c.title)+'</li>').join('')+'</ul><div class="dialogactions"><button class="primary">创建并进入执行</button></div></form>');QARunCategory.bind('libraryRun');$('runForm').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;try{const r=await api('/api/library/runs',{title:$('runTitle').value,assignee_id:$('assignee').value||null,...QARunCategory.read('libraryRun'),cases:[...selected].map(([id,version])=>({id,version}))});location.href='/?run='+encodeURIComponent(r.id)}catch(err){error(err);button.disabled=false}}}

$('dialog').addEventListener('close',()=>{if(!$('dialog').open){detailRequest++;$('dialogBody').replaceChildren();}});
$('directoryToggle').onclick=()=>setDirectoryCollapsed(!$('libraryDirectoryContent').hidden);
$('allFolders').onclick=()=>{folder=null;render();scrollCasesTop()};$('search').oninput=()=>{render(false);scrollCasesTop()};$('automation').onchange=()=>{render(false);scrollCasesTop()};$('reload').onclick=()=>load().catch(e=>notice(e.message));$('addRoot').onclick=()=>folderDialog('root');$('newCase').onclick=()=>linkCase();$('selectAll').onchange=e=>{renderedRows.filter(executable).forEach(c=>e.target.checked?selected.set(c.id,c.version):selected.delete(c.id));refreshPickedRows()};$('clearSelection').onclick=()=>{selected.clear();refreshPickedRows()};$('createRun').onclick=()=>createRun().catch(e=>notice(e.message));
function restoreExecutionLink(){
 let saved;try{saved=JSON.parse(sessionStorage.getItem('onekey-qa-workspace-run')||'null')}catch{}
 $('returnExecution').href=saved?.owner===user?.id&&typeof saved.run==='string'&&saved.run?'/?run='+encodeURIComponent(saved.run):'/';
}
(async()=>{try{await load();if(!user)user=(await api('/api/me')).user;restoreExecutionLink();$('identity').textContent='已登录 · '+(user.name||user.email);const id=new URLSearchParams(location.search).get('case');if(id)await openCase(id,false)}catch(e){notice(e.message)}})();

// Native disclosure keeps both row actions keyboard/touch accessible.
const openedRowMenus=()=>[...document.querySelectorAll('.case-row-actions[open]')];
document.addEventListener('click',event=>{
 for(const open of openedRowMenus())if(!open.contains(event.target)||event.target.closest('[data-edit],[data-archive]'))open.open=false;
});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const open=openedRowMenus().at(-1);
 if(open){open.open=false;open.querySelector('summary').focus()}
});
document.addEventListener('toggle',event=>{
 const menu=event.target;
 if(!menu.open||!menu.matches('.case-row-actions'))return;
 for(const open of openedRowMenus())if(open!==menu)open.open=false;
 const box=menu.getBoundingClientRect(),pane=document.querySelector('main').getBoundingClientRect();
 const height=menu.querySelector('.rowMenu').offsetHeight+8;
 menu.classList.toggle('above',Math.min(innerHeight,pane.bottom)-box.bottom<height&&box.top-Math.max(0,pane.top)>height);
},true);
