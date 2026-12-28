// Authentication is supplied solely by the verified company OAuth session.
const RAW=Symbol('originalSnapshot');
const MAX=4*1024*1024;
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
function failure(code,message){const e=new Error(message);e.status=code;throw e}
function str(v,max,required=false){if(typeof v!=='string'||v.length>max||(required&&!v.trim()))failure(400,'字段格式无效');return v}
function id(v){return str(v,180,true)}
function unpackResult(r){return r?{...r,checks:JSON.parse(r.checks)}:r}
function scenarioIds(snapshot,requireNonemptyCases=false){const cases=snapshot?.cases;if(!Array.isArray(cases)||!cases.length||cases.length>250)failure(400,'快照缺少用例');const ids=[];for(const c of cases){if(!Array.isArray(c.scenarios)||(requireNonemptyCases&&c.scenarios.length===0)||c.scenarios.length>5000)failure(400,'场景列表无效');for(const s of c.scenarios)ids.push(id(s.id))}if(ids.length===0||ids.length>10000||new Set(ids).size!==ids.length)failure(400,'场景 ID 缺失或重复');return ids}
function caseKey(c){return id(c?.key??c?.id)}
function caseMap(cases){const map=new Map();for(const c of cases){const key=caseKey(c);if(map.has(key))failure(400,'大用例 ID 重复');map.set(key,c)}return map}
function historyOf(run){return caseMap([...JSON.parse(run.case_archive||'[]'),...(run[RAW]||run.snapshot).cases].filter((c,i,all)=>all.findLastIndex(x=>caseKey(x)===caseKey(c))===i))}
// D1 limits each row/bound string to 2 MB. Keep a compact scenario index in
// the run row and store oversized immutable library snapshots as gzip parts.
// All parts and the parent row are committed together; existing inline runs
// remain readable without migration or rewriting any execution history.
const INLINE_SNAPSHOT_LIMIT=1900000, SNAPSHOT_LIMIT=24*1024*1024, PART_SIZE=500000, PACKED_LIMIT=6*1024*1024;
async function snapshotFromRow(db,row,indexOnly=false){
 const index=JSON.parse(row.snapshot);
 if(index.storage!=='gzip-v1'||indexOnly)return index;
 const parts=(await db.prepare('SELECT part,document FROM run_snapshot_parts WHERE run_id=? ORDER BY part').bind(row.id).all()).results;
 if(parts.length!==index.parts||parts.some((p,i)=>p.part!==i))failure(503,'任务正文暂不可用，请刷新后重试');
 const bytes=Uint8Array.from(atob(parts.map(p=>p.document).join('')),c=>c.charCodeAt(0));
 const raw=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
 const snapshot=JSON.parse(raw);
 if(snapshot.origin!=='library'||snapshot.cases.length!==index.cases.length)failure(503,'任务正文读取异常，请刷新后重试');
 return snapshot;
}
async function saveLibraryRun(db,runId,title,snapshot,uid,now,assignee,tags){
 scenarioIds(snapshot,true);
 const encoded=JSON.stringify(snapshot),bytes=new TextEncoder().encode(encoded);
 const insert=(value)=>db.prepare('INSERT INTO runs(id,title,snapshot,created_by,created_at,assignee_id,run_category,hardware_models) VALUES(?,?,?,?,?,?,?,?)').bind(runId,title,value,uid,now,assignee,tags.category,tags.models);
 if(bytes.length<=INLINE_SNAPSHOT_LIMIT){await insert(encoded).run();return}
 if(bytes.length>SNAPSHOT_LIMIT)failure(413,'任务正文超过 24 MB，请减少选择的用例');
 const compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 // Encode without spreading large buffers onto the call stack.
 let binary='';for(let i=0;i<compressed.length;i+=16384)binary+=String.fromCharCode(...compressed.subarray(i,i+16384));
 const packed=btoa(binary);
 if(packed.length>PACKED_LIMIT)failure(413,'任务正文存储容量不足，请减少选择的用例');
 const parts=[];for(let i=0;i<packed.length;i+=PART_SIZE)parts.push(packed.slice(i,i+PART_SIZE));
 const index=JSON.stringify({origin:'library',storage:'gzip-v1',parts:parts.length,cases:snapshot.cases.map(c=>({key:caseKey(c),scenarios:c.scenarios.map(s=>({id:s.id,...(s.nonApplicable?{nonApplicable:true}:{}),...(s.sourceScenarioId?{sourceScenarioId:s.sourceScenarioId}:{})}))}))});
 if(new TextEncoder().encode(index).length>INLINE_SNAPSHOT_LIMIT)failure(413,'任务场景索引过大，请减少选择的用例');
 await db.batch([insert(index),...parts.map((part,i)=>db.prepare('INSERT INTO run_snapshot_parts(run_id,part,document) VALUES(?,?,?)').bind(runId,i,part))]);
}
async function loadRun(db,runId,scenarioId,indexOnly=false){const r=await db.prepare('SELECT * FROM runs WHERE id=?').bind(id(runId)).first();if(!r)failure(404,'任务不存在');if(r.deleted_at)failure(410,'任务已移入回收站');const snapshot=await snapshotFromRow(db,r,indexOnly);if(scenarioId&&!scenarioIds(snapshot).includes(id(scenarioId)))failure(400,'场景不属于任务快照');return {...r,snapshot}}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
function executionValue(c,scene){const content={...scene};for(const k of ['id','source','priority','sourcePriority','priorityDefaulted','sourceScenarioId'])delete content[k];return {preconditions:c.preconditions,notes:c.notes,scene:content}}
function execution(c,scene){return stable(executionValue(c,scene))}
async function projectScene(old,current,scene,previous){let sid=scene.id;
 // Identical execution values need neither key sorting nor a digest. Stable fallback preserves historical IDs for all reordered/changed data.
 if(!previous||JSON.stringify(executionValue(old,previous))!==JSON.stringify(executionValue(current,scene))){const content=execution(current,scene);if(!previous||execution(old,previous)!==content){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scene.id+'\n'+content));const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');sid=scene.id.slice(0,140)+'~'+hash.slice(0,32)}}
 return {...scene,id:sid,sourceScenarioId:scene.id};
}
async function projectCases(cases,catalog){return Promise.all(cases.filter(c=>catalog.has(caseKey(c))).map(async old=>{
 const current=catalog.get(caseKey(old)),prior=new Map((old.scenarios||[]).map(s=>[s.id,s]));
 return {...current,scenarios:await Promise.all(current.scenarios.map(scene=>projectScene(old,current,scene,prior.get(scene.id))))};}));}
// Prefixes only shortlist candidates. Authorization requires the FULL computed ID
// (including content digest) and membership in a currently selected, existing case.
async function projectSelectedScene(raw,catalog,requested){
 for(const old of raw.cases){const current=catalog.get(caseKey(old));if(!current)continue;
 for(const scene of current.scenarios){const prefix=scene.id.slice(0,140)+'~';
 if(requested!==scene.id&&!(requested.startsWith(prefix)&&/^[a-f0-9]{32}$/.test(requested.slice(prefix.length))))continue;
 const projected=await projectScene(old,current,scene,(old.scenarios||[]).find(s=>s.id===scene.id));
 if(projected.id===requested)return {...raw,cases:[{...current,scenarios:[projected]}]};
 }}failure(400,'场景不属于当前任务版本');
}
async function runState(db,runId){const r=await db.prepare('SELECT id,version,deleted_at FROM runs WHERE id=?').bind(id(runId)).first();if(!r)failure(404,'任务不存在');if(r.deleted_at)failure(410,'任务已移入回收站');return r}
async function publicRun(run,catalog){if(!catalog||run.snapshot?.origin==='library')return {...run,case_archive:undefined,selected_case_keys:run.snapshot.cases.map(caseKey),archived_cases:JSON.parse(run.case_archive||'[]')};
 const raw=run[RAW]||run.snapshot;return {...run,snapshot:run[RAW]?run.snapshot:{...raw,cases:await projectCases(raw.cases,catalog)},case_archive:undefined,selected_case_keys:raw.cases.map(caseKey),archived_cases:await projectCases(JSON.parse(run.case_archive||'[]'),catalog)};
}
function allowedResult(scene,status,checks,scope){
 const source=scene.sourceScenarioId||scene.id,overlay=scope?.scenarios?.[source];
 if(scene.nonApplicable||overlay?.nonApplicable)failure(400,'场景不属于本轮执行范围');
 // Whole-card verdicts no longer require coverage checkboxes. Historical checks remain data.
}

async function validAssignee(db,value){if(value===null||value===undefined||value==='')return null;id(value);const member=await db.prepare('SELECT id FROM members WHERE id=?').bind(value).first();if(!member)failure(400,'只能分配给已经登录此站点的成员');return member.id}
const RUN_MODELS=['Mini','Classic','Classic 1S','Pure','Touch','Pro','Pro2','Neo','Other'];
function runClassification(b,prior=null){
 if(!Object.hasOwn(b,'run_category')&&!Object.hasOwn(b,'hardware_models'))return {category:prior?.run_category??null,models:prior?.hardware_models??'[]'};
 const category=b.run_category;
 if(!['app','hw','unclassified'].includes(category))failure(400,'任务分类无效');
 const models=b.hardware_models??[];
 if(!Array.isArray(models)||models.length>RUN_MODELS.length||models.some(m=>!RUN_MODELS.includes(m))||new Set(models).size!==models.length)failure(400,'硬件型号无效');
 if(category!=='hw'&&models.length)failure(400,'只有 HW 任务可以选择型号');
 return {category,models:JSON.stringify(RUN_MODELS.filter(m=>models.includes(m)))};
}
async function body(request){
 if(Number(request.headers.get('content-length')||0)>MAX)failure(413,'请求过大');
 if(!request.headers.get('content-type')?.startsWith('application/json'))failure(415,'仅支持 JSON');
 // Count wire bytes while streaming so multibyte text / missing Content-Length
 // cannot bypass the 4 MiB cap or force an unbounded full-body allocation.
 const reader=request.body?.getReader();if(!reader)failure(400,'JSON 格式无效');
 const decoder=new TextDecoder();let length=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX){await reader.cancel();failure(413,'请求过大')}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}finally{reader.releaseLock()}
 try{return JSON.parse(text)}catch{failure(400,'JSON 格式无效')}
}
export async function handleApi(request,env,currentCatalog,deviceScope,auth){try{
const url=new URL(request.url),path=url.pathname,method=request.method;
const uid=auth?.id;if(!uid||!['admin','qa'].includes(auth.role)) return out({error:'请使用公司 Google 账号登录',code:'unauthenticated'},401);
if(!['GET','POST'].includes(method))return out({error:'不支持的方法'},405);
if(method==='POST'){
 const origin=request.headers.get('origin'),fetchSite=request.headers.get('sec-fetch-site');
 if(origin!==url.origin||fetchSite==='cross-site')return out({error:'拒绝跨来源写入'},403);
}
if(path==='/api/health')return out({databaseConfigured:Boolean(env.DB),authenticated:true});
if(!env.DB)return out({error:'共享数据库尚未配置',code:'database_unavailable'},503);
let catalog=null;if(currentCatalog!==undefined){if(!Array.isArray(currentCatalog?.cases))throw new Error('Invalid server catalog');catalog=caseMap(currentCatalog.cases);const all=[];for(const c of catalog.values()){if(!Array.isArray(c.scenarios))throw new Error('Invalid server scenarios');for(const scene of c.scenarios)all.push(id(scene.id))}if(new Set(all).size!==all.length)throw new Error('Duplicate server scenario IDs')}
const getRun=async(db,runId,scenarioId)=>{const run=await loadRun(db,runId,undefined,scenarioId!==undefined);if(catalog&&run.snapshot.origin!=='library'){const raw=run.snapshot;run.snapshot=scenarioId===undefined?{...raw,cases:await projectCases(raw.cases,catalog)}:await projectSelectedScene(raw,catalog,id(scenarioId));run[RAW]=raw}else if(scenarioId!==undefined&&!run.snapshot.cases.flatMap(c=>c.scenarios).some(s=>s.id===id(scenarioId)))failure(400,'场景不属于当前任务版本');return run};
const db=env.DB,now=new Date().toISOString();
const user={id:uid,email:auth.email,name:auth.name,role:auth.role};
if(!((path==='/api/library'||path==='/api/library/case')&&method==='GET'))await memberWrite(db,user,now).run();
// Lightweight task state: the authenticated client already holds the immutable
// library snapshot. Read only its compact index and current execution rows.
if(method==='GET'&&(path.startsWith('/api/run-state/')||path.startsWith('/api/run-scope/'))){
 const scopeOnly=path.startsWith('/api/run-scope/');let runId;
 try{runId=id(decodeURIComponent(path.slice(scopeOnly?'/api/run-scope/'.length:'/api/run-state/'.length)))}catch{failure(400,'任务编号无效')}
 const query=db.prepare('SELECT id,version,deleted_at,snapshot FROM runs WHERE id=?').bind(runId);
 if(scopeOnly){
  const row=await query.first();if(!row)failure(404,'任务不存在');if(row.deleted_at)failure(410,'任务已移入回收站');
  const snap=await snapshotFromRow(db,row,true);
  return out({run_id:row.id,version:row.version,selected_case_keys:snap.cases.map(caseKey)});
 }
 const known=url.searchParams.get('version');
 if(known===null||!/^\d+$/.test(known)||!Number.isSafeInteger(Number(known)))failure(400,'版本号无效');
 const [runRead,r,a,m]=await db.batch([query,db.prepare('SELECT * FROM results WHERE run_id=?').bind(runId),db.prepare('SELECT * FROM assignments WHERE run_id=?').bind(runId),db.prepare('SELECT id,email,name,last_seen FROM members ORDER BY name')]);
 const row=runRead.results[0];if(!row)failure(404,'任务不存在');if(row.deleted_at)failure(410,'任务已移入回收站');
 if(row.version!==Number(known))return out({format:'snapshot-required',run_id:row.id,version:row.version});
 const snapshot=await snapshotFromRow(db,row,true);
 if(snapshot.origin!=='library')return out({format:'snapshot-required',run_id:row.id,version:row.version});
 const active=new Set(scenarioIds(snapshot));
 return out({format:'library-state',run_id:row.id,version:row.version,results:r.results.filter(x=>active.has(x.scenario_id)).map(unpackResult),assignments:a.results.filter(x=>active.has(x.scenario_id)),members:m.results});
}
if(path==='/api/me'&&method==='GET')return out({user});
if(path==='/api/library'||path.startsWith('/api/library/'))return await handleLibrary(path,method,url,request,db,user,now,env);
if(path==='/api/members'&&method==='GET')return out({members:(await db.prepare('SELECT id,email,name,last_seen FROM members ORDER BY name').all()).results});
if(path==='/api/progress'&&method==='GET'){
 const limit=Number(url.searchParams.get('limit')||20),after=url.searchParams.get('after')||'';
 if(!Number.isSafeInteger(limit)||limit<1||limit>50)failure(400,'分页大小应为 1 至 50');
 if(after)id(after);
 // One SQL statement captures task scope, lifecycle, owners and result statuses together.
 // No second read can mix an updated scope with older result statuses.
 const read=await db.prepare(`WITH page AS (SELECT * FROM runs WHERE deleted_at IS NULL AND id>? ORDER BY id LIMIT ?),
 totals AS (SELECT COUNT(*) AS total_active FROM runs WHERE deleted_at IS NULL)
 SELECT totals.total_active,p.id,p.title,p.created_by,p.created_at,p.version,p.assignee_id,p.run_category,p.hardware_models,COALESCE(NULLIF(m.name,''),m.email) AS assignee_name,p.snapshot,
 (SELECT json_group_array(json_object('id',r.scenario_id,'status',r.status)) FROM results r WHERE r.run_id=p.id) AS statuses
 FROM totals LEFT JOIN page p ON 1=1 LEFT JOIN members m ON m.id=p.assignee_id ORDER BY p.id`).bind(after,limit+1).all();
 const entries=read.results.filter(r=>r.id!==null),hasMore=entries.length>limit,selected=entries.slice(0,limit),runs=[];
 for(const row of selected){
  const raw=JSON.parse(row.snapshot),cases=catalog&&raw.origin!=='library'?await projectCases(raw.cases,catalog):raw.cases;
  const statuses=new Map((typeof row.statuses==='string'?JSON.parse(row.statuses):row.statuses||[]).map(r=>[r.id,r.status]));
  const counts={total:0,executable:0,completed:0,pass:0,fail:0,pending:0,blocked:0,na:0,nonApplicable:0,other:0,excluded:0};
  for(const scene of cases.flatMap(c=>c.scenarios||[])){
   counts.total++;
   if(scene.nonApplicable||deviceScope?.scenarios?.[scene.sourceScenarioId||scene.id]?.nonApplicable){counts.nonApplicable++;continue}
   counts.executable++;
   const status=statuses.get(scene.id);
   if(['pass','fail','blocked','na'].includes(status))counts[status]++;else counts.pending++;
  }
  counts.completed=counts.pass+counts.fail;counts.other=counts.blocked+counts.na;counts.excluded=counts.nonApplicable;
  const {snapshot,statuses:ignored,total_active:ignoredTotal,...metadata}=row;runs.push({...metadata,counts});
 }
 const next=hasMore?selected.at(-1).id:null;
 return out({runs,next_cursor:next,as_of:now,consistency:'page_snapshot',page:{limit,next_cursor:next,has_more:hasMore,total_active:read.results[0].total_active,complete:!after&&!hasMore}});
}
if(path==='/api/runs'&&method==='GET'){
 const trash=url.searchParams.get('trash')==='1';
 const query=trash?db.prepare('SELECT id,title,created_by,created_at,version,deleted_at,deleted_by,assignee_id,run_category,hardware_models FROM runs WHERE deleted_at IS NOT NULL AND created_by=? ORDER BY deleted_at DESC LIMIT 200').bind(uid):db.prepare('SELECT id,title,created_by,created_at,version,deleted_at,deleted_by,assignee_id,run_category,hardware_models FROM runs WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200');
 return out({runs:(await query.all()).results});
}
if(['/api/run/delete','/api/run/restore'].includes(path)&&method==='POST'){
 const b=await body(request);id(b.run_id);if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 const existing=await db.prepare('SELECT * FROM runs WHERE id=?').bind(b.run_id).first();if(!existing)failure(404,'任务不存在');if(existing.created_by!==uid)failure(403,'只有任务创建者可以删除或恢复');
 const removing=path==='/api/run/delete';
 const row=await db.prepare(`UPDATE runs SET deleted_at=?,deleted_by=?,version=version+1 WHERE id=? AND created_by=? AND version=? AND deleted_at IS ${removing?'NULL':'NOT NULL'} RETURNING id,title,created_by,created_at,version,deleted_at,deleted_by,assignee_id`).bind(removing?now:null,removing?uid:null,b.run_id,uid,b.version).first();
 if(!row)return out({error:'任务状态已变化，请刷新后重试',code:'conflict'},409);
 return out({run:row});
}
if(path==='/api/run/title'&&method==='POST'){
 const b=await body(request);if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 str(b.title,200,true);const title=b.title.trim();
 const run=await getRun(db,b.run_id);if(run.created_by!==uid)failure(403,'只有任务创建者可以修改任务名称');
 const row=await db.prepare('UPDATE runs SET title=?,version=version+1 WHERE id=? AND created_by=? AND version=? AND deleted_at IS NULL RETURNING *').bind(title,run.id,uid,b.version).first();
 if(!row){await runState(db,run.id);failure(409,'任务已变化，请刷新后重试')}
 return out({run:await publicRun({...row,snapshot:await snapshotFromRow(db,row)},catalog)});
}
if(path==='/api/run/classification'&&method==='POST'){
 const b=await body(request);if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 if(!Object.hasOwn(b,'run_category'))failure(400,'缺少任务分类');
 const run=await loadRun(db,b.run_id,undefined,true);if(run.created_by!==uid)failure(403,'只有任务创建者可以修改分类');
 const tags=runClassification(b);
 const row=await db.prepare('UPDATE runs SET run_category=?,hardware_models=?,version=version+1 WHERE id=? AND created_by=? AND version=? AND deleted_at IS NULL RETURNING id,title,created_by,created_at,version,deleted_at,deleted_by,assignee_id,run_category,hardware_models').bind(tags.category,tags.models,run.id,uid,b.version).first();
 if(!row){await runState(db,run.id);return out({error:'任务已变化，请刷新后重试',code:'conflict'},409)}
 return out({run:row});
}
if(path==='/api/run/assignee'&&method==='POST'){
 const b=await body(request);if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 const run=await getRun(db,b.run_id);if(run.created_by!==uid)failure(403,'只有任务创建者可以修改负责人');
 if(!Object.hasOwn(b,'assignee_id'))failure(400,'缺少负责人字段');const assignee=await validAssignee(db,b.assignee_id);
 const row=await db.prepare('UPDATE runs SET assignee_id=?,version=version+1 WHERE id=? AND created_by=? AND version=? AND deleted_at IS NULL RETURNING id,title,created_by,created_at,version,deleted_at,deleted_by,assignee_id').bind(assignee,run.id,uid,b.version).first();
 if(!row){await runState(db,run.id);return out({error:'任务已变化，请刷新后重试',code:'conflict'},409)}return out({run:row});
}
if(path==='/api/run/cases'&&method==='POST'){
 const b=await body(request);if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 const run=await getRun(db,b.run_id);if(run.created_by!==uid)failure(403,'只有任务创建者可以修改用例范围');
 if(run.version!==b.version)failure(409,'任务已变化，请刷新后重试');
 if(run.snapshot.origin==='library')failure(400,'用例库任务使用创建时的快照；请新建任务变更范围');
 if(!Array.isArray(b.snapshot?.cases)||!b.snapshot.cases.length||b.snapshot.cases.length>250)failure(400,'请选择 1 至 250 条大用例');
 const requested=caseMap(b.snapshot.cases),history=historyOf(run);
 // Never replace a previously selected case's source text or scenario identity.
 const selected=[...requested].map(([key,c])=>{if(catalog&&!catalog.has(key))failure(400,'用例不在当前目录');return catalog?catalog.get(key):(history.get(key)||c)});
 scenarioIds({cases:selected},true);
 const cases=[...requested].map(([key,c])=>history.get(key)||(catalog?catalog.get(key):c));
 if(!catalog)scenarioIds({cases},true);
 const owners=new Map();for(const [key,c] of history)for(const scene of c.scenarios){const old=owners.get(scene.id);if(old&&old!==key)failure(400,'历史场景 ID 冲突');owners.set(scene.id,key)}
 for(const c of cases){for(const scene of c.scenarios){if(owners.has(scene.id)&&owners.get(scene.id)!==caseKey(c))failure(400,'场景 ID 属于其他历史用例');owners.set(scene.id,caseKey(c))}history.set(caseKey(c),c)}
 const snapshot=JSON.stringify({... (run[RAW]||run.snapshot),cases}),archive=JSON.stringify([...history.values()].filter(c=>!requested.has(caseKey(c))));
 // Bound retained source history without silently dropping any previous snapshot.
 if(new TextEncoder().encode(snapshot).byteLength>MAX||new TextEncoder().encode(archive).byteLength>16*1024*1024)failure(413,'任务快照或历史归档过大，请新建任务');
 const row=await db.prepare('UPDATE runs SET snapshot=?,case_archive=?,version=version+1 WHERE id=? AND created_by=? AND version=? AND deleted_at IS NULL RETURNING *').bind(snapshot,archive,run.id,uid,b.version).first();
 if(!row){await runState(db,run.id);failure(409,'任务已变化，请刷新后重试')}
 if(b.view==='ack')return out({run_id:run.id,version:row.version,selected_case_keys:cases.map(caseKey)});
 const visible=await publicRun({...row,snapshot:await snapshotFromRow(db,row)},catalog);return out({run:visible,archived_cases:visible.archived_cases});
}
if(path==='/api/runs'&&method==='POST'){
 const b=await body(request);str(b.title,200,true);caseMap(b.snapshot?.cases||[]);if(catalog)b.snapshot={cases:(b.snapshot?.cases||[]).map(c=>{const current=catalog.get(caseKey(c));if(!current)failure(400,'用例不在当前目录');return current})};scenarioIds(b.snapshot,true);const assignee=await validAssignee(db,b.assignee_id);const tags=runClassification(b);const runId=crypto.randomUUID();await db.prepare('INSERT INTO runs(id,title,snapshot,created_by,created_at,assignee_id,run_category,hardware_models) VALUES(?,?,?,?,?,?,?,?)').bind(runId,b.title.trim(),JSON.stringify(b.snapshot),uid,now,assignee,tags.category,tags.models).run();return out({id:runId},201);
}
if((path==='/api/run'||path.startsWith('/api/run-view/'))&&method==='GET'){
 const compact=path.startsWith('/api/run-view/');
 // Same authenticated task checks as the legacy endpoint; only the response representation differs.
 let runId=url.searchParams.get('id');if(compact){try{runId=decodeURIComponent(path.slice('/api/run-view/'.length))}catch{failure(400,'任务编号无效')}if(!catalog||!currentCatalog?.plan?.catalogRevision)failure(503,'用例目录未就绪，请重新加载');}
 const run=await getRun(db,runId);
 const [r,a,m]=await Promise.all([db.prepare('SELECT * FROM results WHERE run_id=?').bind(run.id).all(),db.prepare('SELECT * FROM assignments WHERE run_id=?').bind(run.id).all(),db.prepare('SELECT id,email,name,last_seen FROM members ORDER BY name').all()]);const latest=await runState(db,run.id);if(latest.version!==run.version)failure(409,'任务状态已变化，请刷新后重试');const visible=await publicRun(run,catalog),active=new Set(visible.snapshot.cases.flatMap(c=>c.scenarios).map(s=>s.id));
 const results=r.results.filter(r=>!catalog||active.has(r.scenario_id)).map(unpackResult),assignments=a.results.filter(a=>!catalog||active.has(a.scenario_id)),members=m.results;
 if(compact&&visible.snapshot.origin==='library'){
  const captures=(env.CAPTURED_DOCUMENTS||new Map());
  visible.snapshot=await hydrateExecutionLayouts(db,visible.snapshot,captures);
  return out({format:'library-snapshot',run:visible,archived_cases:visible.archived_cases,results,assignments,members});
 }
 if(compact){const shape=cases=>cases.map(c=>({key:caseKey(c),scenarios:c.scenarios.map(s=>({id:s.id,sourceScenarioId:s.sourceScenarioId||s.id}))}));const {snapshot,archived_cases,...metadata}=visible;return out({catalogRevision:currentCatalog.plan.catalogRevision,run:{...metadata,snapshot:{cases:shape(snapshot.cases)},archived_cases:shape(archived_cases)},results,assignments,members});}
 return out({run:visible,archived_cases:visible.archived_cases,results,assignments,members});
}
if(path==='/api/results/batch'&&method==='POST'){
 const b=await body(request);if(!['pass','pending'].includes(b.status))failure(400,'批量仅支持通过或重置待执行');
 if(!Number.isSafeInteger(b.run_version)||b.run_version<0)failure(400,'任务版本无效');
 if(!Array.isArray(b.items)||b.items.length<1||b.items.length>10000)failure(400,'每批请选择 1 至 10000 条场景');
 const ids=new Set();for(const item of b.items){id(item.scenario_id);if(ids.has(item.scenario_id)||!Number.isSafeInteger(item.version)||item.version<0)failure(400,'场景重复或版本无效');ids.add(item.scenario_id)}
 const run=await loadRun(db,b.run_id,undefined,true);if(run.version!==b.run_version)failure(409,'任务已变化，请刷新后重试');
 const items=JSON.stringify(b.items.map(i=>({scenario_id:i.scenario_id,version:i.version})));
 // D1 accepts at most 2,000,000 bytes per bound string. Keep headroom and never
 // split a request into independently committed chunks.
 if(new TextEncoder().encode(items).byteLength>1900000)failure(413,'批量场景标识数据过大，整批未修改');
 const previous=(await db.prepare('SELECT scenario_id,checks FROM results WHERE run_id=?').bind(run.id).all()).results;const prior=new Map(previous.map(r=>[r.scenario_id,r]));
 const currentCases=catalog&&run.snapshot.origin!=='library'?await projectCases(run.snapshot.cases,catalog):run.snapshot.cases;
 const scenes=new Map(currentCases.flatMap(c=>c.scenarios).map(scene=>[scene.id,scene]));
 for(const item of b.items){const scene=scenes.get(item.scenario_id);
 if(!scene)failure(400,'场景不属于当前任务版本');allowedResult(scene,b.status,JSON.parse(prior.get(item.scenario_id)?.checks||'[]'),deviceScope);}
 // Both statements share a complete pre-write CAS gate. D1 batch serializes them
 // in one transaction: any stale revision causes neither history nor results writes.
 const gate=`EXISTS(SELECT 1 FROM runs WHERE id=? AND version=? AND deleted_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN results old ON old.run_id=? AND old.scenario_id=json_extract(j.value,'$.scenario_id') WHERE coalesce(old.version,0)<>json_extract(j.value,'$.version'))`;
 const gateArgs=[run.id,b.run_version,items,run.id];
 const archive=db.prepare(`INSERT INTO result_history(run_id,scenario_id,version,status,note,link,checks,actor_id,updated_at,archived_by,archived_at)
 SELECT old.run_id,old.scenario_id,old.version,old.status,old.note,old.link,old.checks,old.actor_id,old.updated_at,?,? FROM json_each(?) j CROSS JOIN results old WHERE old.run_id=? AND old.scenario_id=json_extract(j.value,'$.scenario_id') AND ${gate}`).bind(uid,now,items,run.id,...gateArgs);
 const write=db.prepare(`WITH batch_valid AS MATERIALIZED (SELECT ${gate} AS ok) INSERT INTO results(run_id,scenario_id,status,note,link,checks,version,actor_id,updated_at)
 SELECT ?,json_extract(j.value,'$.scenario_id'),?,coalesce(old.note,''),coalesce(old.link,''),coalesce(old.checks,'[]'),coalesce(old.version,0)+1,?,? FROM json_each(?) j LEFT JOIN results old ON old.run_id=? AND old.scenario_id=json_extract(j.value,'$.scenario_id') WHERE (SELECT ok FROM batch_valid)
 ON CONFLICT(run_id,scenario_id) DO UPDATE SET status=excluded.status,version=excluded.version,actor_id=excluded.actor_id,updated_at=excluded.updated_at RETURNING *`).bind(...gateArgs,run.id,b.status,uid,now,items,run.id);
 const batch=await db.batch([archive,write]);const rows=batch[1].results;
 if(rows.length!==b.items.length){await runState(db,run.id);failure(409,'记录或任务已变化，整批未修改，请刷新后重试')}
 return out({results:rows.map(unpackResult),run_version:run.version});
}
if(path==='/api/result'&&method==='POST'){
 const b=await body(request);const activeRun=await getRun(db,b.run_id,id(b.scenario_id));
 if(!['pending','pass','fail','blocked','na'].includes(b.status))failure(400,'状态无效');
 str(b.note,20000);str(b.link,2000);if(b.link){let u;try{u=new URL(b.link)}catch{failure(400,'缺陷链接无效')}if(!['http:','https:'].includes(u.protocol))failure(400,'缺陷链接仅支持 HTTP/HTTPS')}
 if(['blocked','na'].includes(b.status)&&!b.note.trim())failure(400,'请填写原因');
 if(!Array.isArray(b.checks)||b.checks.length>1000||b.checks.some(x=>!Number.isSafeInteger(x)||x<0)||new Set(b.checks).size!==b.checks.length)failure(400,'覆盖组合无效');
 allowedResult(activeRun.snapshot.cases.flatMap(c=>c.scenarios).find(s=>s.id===b.scenario_id),b.status,b.checks,deviceScope);
 if(!Number.isSafeInteger(b.version)||b.version<0)failure(400,'版本号无效');
 // Both result revision and run lifecycle revision are checked in the same statement.
 // A deletion (even followed by restoration) invalidates any in-flight write.
 let row;
 if(b.version===0)row=await db.prepare(`INSERT INTO results(run_id,scenario_id,status,note,link,checks,version,actor_id,updated_at)
 SELECT ?,?,?,?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM runs WHERE id=? AND deleted_at IS NULL AND version=?)
 ON CONFLICT(run_id,scenario_id) DO NOTHING RETURNING *`).bind(b.run_id,b.scenario_id,b.status,b.note,b.link,JSON.stringify(b.checks),uid,now,b.run_id,activeRun.version).first();
 else {
 const archive=db.prepare('INSERT INTO result_history(run_id,scenario_id,version,status,note,link,checks,actor_id,updated_at,archived_by,archived_at) SELECT run_id,scenario_id,version,status,note,link,checks,actor_id,updated_at,?,? FROM results WHERE run_id=? AND scenario_id=? AND version=? AND EXISTS(SELECT 1 FROM runs WHERE id=? AND deleted_at IS NULL AND version=?)').bind(uid,now,b.run_id,b.scenario_id,b.version,b.run_id,activeRun.version);
 const update=db.prepare('UPDATE results SET status=?,note=?,link=?,checks=?,version=version+1,actor_id=?,updated_at=? WHERE run_id=? AND scenario_id=? AND version=? AND EXISTS(SELECT 1 FROM runs WHERE id=? AND deleted_at IS NULL AND version=?) RETURNING *').bind(b.status,b.note,b.link,JSON.stringify(b.checks),uid,now,b.run_id,b.scenario_id,b.version,b.run_id,activeRun.version);
 const saved=await db.batch([archive,update]);row=saved[1].results[0];
 }
 if(!row){await runState(db,b.run_id);return out({error:'记录或任务已被他人更新，请刷新后重试',code:'conflict'},409)}
 return out(unpackResult(row));
}
if(path==='/api/assign'&&method==='POST'){
 const b=await body(request);const activeRun=await getRun(db,b.run_id,id(b.scenario_id));
 if(b.member_id===null||b.member_id===''){
 await db.prepare('DELETE FROM assignments WHERE run_id=? AND scenario_id=? AND EXISTS(SELECT 1 FROM runs WHERE id=? AND deleted_at IS NULL AND version=?)').bind(b.run_id,b.scenario_id,b.run_id,activeRun.version).run();
 const fresh=await runState(db,b.run_id);if(fresh.version!==activeRun.version)failure(409,'任务状态已变化，请刷新重试');return out({ok:true})}
 const member=await db.prepare('SELECT id FROM members WHERE id=?').bind(id(b.member_id)).first();if(!member)failure(400,'只能分配给已经登录此站点的成员');
 const row=await db.prepare('INSERT INTO assignments(run_id,scenario_id,member_id,assigned_by,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM runs WHERE id=? AND deleted_at IS NULL AND version=?) ON CONFLICT(run_id,scenario_id) DO UPDATE SET member_id=excluded.member_id,assigned_by=excluded.assigned_by,updated_at=excluded.updated_at RETURNING *').bind(b.run_id,b.scenario_id,member.id,uid,now,b.run_id,activeRun.version).first();
 if(!row){await runState(db,b.run_id);failure(409,'任务状态已变化，请刷新重试')}return out({ok:true});
}
return out({error:'接口不存在'},404);
}catch(e){if(e.status)return out({error:e.message},e.status);console.error('QA API failed',e?.message);return out({error:'共享数据读写失败，请稍后重试',code:'database_error'},500)}}
// An empty deployment gets only generic roots. Imported trees remain exact.
const LIBRARY_DEFAULT=[{id:'hw',parent:null,name:'HW'},{id:'hw-app',parent:null,name:'HW & APP'},{id:'app-v5',parent:null,name:'APP'}];
export function initialCompanyFolders(){return LIBRARY_DEFAULT.map(f=>({...f}));}
const libraryOwner=user=>Boolean(user.id)&&user.role==='admin';
function libraryVersion(v){if(!Number.isSafeInteger(v)||v<0)failure(400,'版本号无效');return v}
async function libraryTree(db){
 const row=await db.prepare("SELECT document,version FROM qa_library_tree WHERE id='tree'").first();
 return row?{folders:JSON.parse(row.document),version:row.version}:{folders:initialCompanyFolders(),version:0};
}
function libraryPath(folders,key){
 const path=[],seen=new Set();let current=key;
 while(current!==null){if(seen.has(current)||path.length>=16)failure(400,'目录层级无效');seen.add(current);const f=folders.find(x=>x.id===current);if(!f)failure(400,'目录不存在');path.unshift(f.name);current=f.parent}
 return path.join(' / ');
}
function checkFolders(folders){
 if(folders.length>500)failure(400,'目录上限为 500');
 const seen=new Set();
 for(const f of folders){id(f.id);str(f.name,100,true);if(f.name.includes('/'))failure(400,'目录名称不能包含 /');libraryPath(folders,f.id);const k=JSON.stringify([f.parent,f.name.trim().toLocaleLowerCase()]);if(seen.has(k))failure(400,'同级目录名称重复');seen.add(k)}
}
function libraryCase(row,captures=new Map()){
 const document=JSON.parse(row.document);
 if(!document.richBody&&row.jira_key){
  const match=(captures.get(row.jira_key)||[]).find(d=>Array.isArray(d.richBody)&&d.jiraUpdated===document.jiraUpdated&&d.description===document.description&&d.title===document.title);
  if(match)document.richBody=match.richBody;
 }
 return {...row,document};
}
function libraryDoc(b){
 const title=str(b.title,200,true).trim(),description=str(b.description??'',60000),preconditions=str(b.preconditions??'',30000);
 if(!['none','arm','other'].includes(b.automation))failure(400,'自动化覆盖无效');
 if(!['P0','P1','P2','P3'].includes(b.priority))failure(400,'优先级无效');
 if(!Array.isArray(b.functions)||b.functions.length>250)failure(400,'最多 250 个功能');
 const functions=b.functions.map(f=>({title:str(f.title,200,true).trim(),steps:str(f.steps,30000,true),expected:str(f.expected,30000,true)}));
 const doc={title,description,preconditions,automation:b.automation,priority:b.priority,functions};
 if(new TextEncoder().encode(JSON.stringify(doc)).length>400000)failure(413,'单条用例正文过大');
 return doc;
}
// Jira is the case-content source. Only the server reads the explicitly supplied OK Test key.
// Company service account token with read-only scopes is a hosted secret, never browser data.
function jiraKey(v){const k=str(v,32,true).trim().toUpperCase();if(!/^[A-Z][A-Z0-9_]*-[1-9][0-9]*$/.test(k))failure(400,'请输入有效的 Jira Test 编号');return k}
function jiraText(n){
 if(!n||typeof n!=='object')return '';
 if(n.type==='text'){const text=typeof n.text==='string'?n.text:'';const link=n.marks?.find(m=>m.type==='link')?.attrs?.href;return typeof link==='string'&&link!==text?text+' ('+link+')':text}
 if(n.type==='hardBreak')return '\n';
 if(['inlineCard','blockCard','embedCard'].includes(n.type))return String(n.attrs?.url||'链接请在 Jira 查看');
 if(['media','mediaSingle','mediaGroup'].includes(n.type))return '[附件请在 Jira 查看]';
 if(n.type==='mention')return String(n.attrs?.text||'@成员');
 if(n.type==='emoji')return String(n.attrs?.text||n.attrs?.shortName||'');
 if(n.type==='status')return String(n.attrs?.text||'');
 const nodes=Array.isArray(n.content)?n.content:[];
 if(n.type==='table')return nodes.map(row=>(row.content||[]).map(c=>jiraText(c).trim()).join(' | ')).join('\n');
 const separator=['paragraph','heading','codeBlock','text'].includes(n.type)?'': '\n';
 const result=nodes.map(jiraText).filter(Boolean).join(separator);
 return n.type==='listItem'?'• '+result:result;
}
// ADF is untrusted. Convert to a constrained presentation tree, never raw executable HTML.
function jiraRich(n,depth=0){
 if(!n||depth>80)return [];
 const wrap=(tag,attrs,children)=>[[tag,attrs,children]];
 if(n.type==='text'){
  let v=[String(n.text||'')];
  for(const mark of n.marks||[]){
   const tags={strong:'strong',em:'em',underline:'u',strike:'s',code:'code',subsup:mark.attrs?.type==='sub'?'sub':'sup'};
   if(tags[mark.type])v=wrap(tags[mark.type],{},v);
   else if(mark.type==='link'&&typeof mark.attrs?.href==='string')v=wrap('a',{href:mark.attrs.href},v);
   else if(mark.type==='textColor'&&/^#[0-9a-fA-F]{6}$/.test(mark.attrs?.color||''))v=wrap('span',{color:mark.attrs.color},v);
  }
  return v;
 }
 if(n.type==='hardBreak')return wrap('br',{},[]);
 if(n.type==='rule')return wrap('hr',{},[]);
 if(['media','mediaSingle','mediaGroup','mediaInline'].includes(n.type))return wrap('span',{kind:'attachment'},['[附件请在 Jira 查看]']);
 if(['inlineCard','blockCard','embedCard'].includes(n.type)){
  const href=String(n.attrs?.url||'');return href?wrap('a',{href},[href]):['[链接请在 Jira 查看]'];
 }
 if(['mention','emoji','status'].includes(n.type))return [String(n.attrs?.text||n.attrs?.shortName||'')];
 const children=(n.content||[]).flatMap(c=>jiraRich(c,depth+1));
 const tags={paragraph:'p',table:'table',tableRow:'tr',tableHeader:'th',tableCell:'td',bulletList:'ul',orderedList:'ol',listItem:'li',blockquote:'blockquote',codeBlock:'pre',panel:'div'};
 const tag=n.type==='heading'?'h'+Math.max(1,Math.min(6,Number(n.attrs?.level)||2)):tags[n.type];
 if(!tag)return children;
 const attrs={};
 if(tag==='td'||tag==='th'){
  for(const k of ['rowspan','colspan'])if(Number.isSafeInteger(n.attrs?.[k])&&n.attrs[k]>0&&n.attrs[k]<=100)attrs[k]=n.attrs[k];
  if(Number.isSafeInteger(n.attrs?.colwidth?.[0])&&n.attrs.colwidth[0]>=24&&n.attrs.colwidth[0]<=1000)attrs.width=n.attrs.colwidth[0];
 }
 if(tag==='ol'&&Number.isSafeInteger(n.attrs?.order)&&n.attrs.order>0)attrs.start=n.attrs.order;
 return wrap(tag,attrs,children);
}
const pOrder=['P0','P1','P2','P3'];
function explicitPriority(v){return String(v||'').match(/\bP[0-3]\b/i)?.[0].toUpperCase()||null}
function jiraExecutionPriority(name){return explicitPriority(name)||({highest:'P0',high:'P1',medium:'P2',low:'P3',lowest:'P3'}[String(name).toLowerCase()]||'P1')}
function jiraDocument(issue,requested,testType){
 const f=issue?.fields;
 if(issue?.key!==requested||String(f?.issuetype?.id)!==testType)failure(400,'仅支持配置项目中实际存在的 Jira Test 类型用例');
 // A private Site invite is not a Jira issue-security grant.
 if(f.security!==null)failure(403,'此 Jira 用例有单独的访问限制，不可同步到共享看板');
 const title=str(f.summary,200,true),original=f.description;
 const description=typeof original==='string'?original:jiraText(original);
 if(description.length>60000)failure(413,'Jira 正文较长，请先在 Jira 拆分用例；不会截断同步');
 const jiraPriority=str(String(f.priority?.name||'未设置'),100),priority=jiraExecutionPriority(jiraPriority);
 const labels=Array.isArray(f.labels)?f.labels.filter(l=>typeof l==='string'):[],automation=labels.some(l=>/^(机械臂|机械臂回归|robot[-_ ]?arm|mechanical[-_ ]?arm|arm[-_ ]?automation)$/i.test(l))?'arm':labels.some(l=>/^(自动化|automation|automated)$/i.test(l))?'other':'none';
 let preconditions=[],groups=[],current=null,unsupported=false;
 const finish=()=>{if(current?.rows.length)groups.push(current);current=null};
 if(original?.type==='doc'&&Array.isArray(original.content)){
  for(const node of original.content){
   if(node.type==='heading'){
    finish();const name=jiraText(node).trim();
    current={name,notes:[],rows:[],pre:/^(前置条件|测试数据|准备工作|preconditions?)/i.test(name)};
    if(current.pre)preconditions.push(name);
   }else if(node.type==='table'){
    const rows=(node.content||[]).map(r=>(r.content||[]).map(c=>jiraText(c).trim()));
    const heads=(rows[0]||[]).map(t=>t.replace(/\s+/g,'').toLowerCase());
    const idx=patterns=>heads.findIndex(h=>patterns.some(p=>p.test(h)));
    const steps=idx([/^操作步骤$/, /^测试步骤$/, /^步骤$/, /^steps$/]),expected=idx([/^预期结果$/, /^预期$/, /^expectedresults?$/, /^expected$/]);
    if(steps<0||expected<0){if(!current||current.pre)preconditions.push(jiraText(node));else unsupported=true;continue}
    if(!current)current={name:'测试场景',notes:[],rows:[],pre:false};
    if(current.pre){current.pre=false;current.name='测试场景'}
    const scene=idx([/^场景$/, /^测试场景$/, /^功能点$/, /^scenario$/, /^用例$/]),pr=idx([/^优先级$/, /^priority$/]);
    for(const row of rows.slice(1)){
     if(!row.some(Boolean))continue;
     if(!row[steps]||!row[expected]){unsupported=true;continue}
     current.rows.push({title:scene>=0?row[scene]||'场景 '+(current.rows.length+1):'场景 '+(current.rows.length+1),steps:row[steps],expected:row[expected],priority:pr>=0?explicitPriority(row[pr]):null});
    }
   }else{
    const value=jiraText(node).trim();if(!value)continue;
    if(!current||current.pre)preconditions.push(value);else current.notes.push(value);
   }
  }
  finish();
 }
 const functions=unsupported?[]:groups.map(g=>({
  title:g.name||'测试场景',
  steps:[...g.notes,...g.rows.map((r,i)=>(i+1)+'. '+r.title+(r.priority?' ['+r.priority+']':'')+'\n'+r.steps)].join('\n\n'),
  expected:g.rows.map((r,i)=>(i+1)+'. '+r.title+'\n'+r.expected).join('\n\n'),
  priority:g.rows.map(r=>r.priority).filter(Boolean).sort((a,b)=>pOrder.indexOf(a)-pOrder.indexOf(b))[0]||priority
 }));
 const base=libraryDoc({title,description,preconditions:preconditions.join('\n'),priority,automation,functions});
 return {...base,functions,...(original?.type==='doc'?{richBody:jiraRich(original)}:{}),jiraPriority,jiraStatus:str(String(f.status?.name||'未知'),100),jiraUpdated:str(String(f.updated||''),100),source:'jira',jiraLabel:labels,parseWarning:!functions.length?'Jira 正文未识别出完整的操作步骤与预期结果表格；原文可查看，暂不可创建回归任务。':''};
}
async function jiraRead(env,key){
 if(!env.JIRA_READ_TOKEN||!env.JIRA_API_BASE||!env.JIRA_WEB_BASE||!env.JIRA_TEST_TYPE_ID||!env.JIRA_PROJECT_KEY)failure(503,'Jira 只读服务尚未配置，请由管理员接入后再添加或同步。');
 if(key.split('-')[0]!==env.JIRA_PROJECT_KEY)failure(400,'Jira 项目不在允许范围内');
 const url=env.JIRA_API_BASE+'/rest/api/3/issue/'+encodeURIComponent(key)+'?fields=summary,issuetype,description,priority,status,labels,updated,security';
 let res;
 try{res=await fetch(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+env.JIRA_READ_TOKEN},redirect:'error',signal:AbortSignal.timeout(12000)})}catch{failure(502,'Jira 暂时不可访问，请稍后重试')}
 if(res.status===404)failure(404,'未找到该 Jira 用例或没有读取权限');
 if(res.status===401||res.status===403)failure(502,'Jira 只读服务授权失败，请联系管理员');
 if(res.status===429)failure(429,'Jira 请求频率过高，请稍后重试');
 if(!res.ok)failure(502,'Jira 读取失败，请稍后重试');
 let data;
 try{const reader=res.body.getReader();let size=0;const decoder=new TextDecoder();let text='';try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1500000){await reader.cancel();failure(413,'Jira 用例内容过大，不会截断同步')}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}finally{reader.releaseLock()}data=JSON.parse(text)}catch(e){if(e.status)throw e;failure(502,'Jira 返回内容无法读取')}
 return jiraDocument(data,key,env.JIRA_TEST_TYPE_ID);
}
// Display metadata is derived from the same pinned Jira body as the execution
// snapshot, never from a later revision. Keep the original rich cell boundaries.
function richText(node){if(typeof node==='string')return node;if(!Array.isArray(node)||node.length!==3)return '';return (node[2]||[]).map(richText).join('')}
function executionTableRows(node){
 if(!Array.isArray(node)||node[0]!=='table')return [];
 const rows=[];for(const child of node[2]||[]){if(child?.[0]==='tr')rows.push(child);else if(['thead','tbody','tfoot'].includes(child?.[0]))rows.push(...(child[2]||[]).filter(x=>x?.[0]==='tr'))}return rows;
}
function executionTableHasColumns(node){const row=executionTableRows(node)[0];const labels=(row?.[2]||[]).map(x=>richText(x).replace(/\s+/g,'').toLowerCase());return labels.some(x=>/^(操作步骤|测试步骤|步骤|steps)$/.test(x))&&labels.some(x=>/^(?:预期结果|预期|expectedresults?|expected)(?:[（(].*[）)])?$/.test(x))}
function executionLayout(c,rich){
 if(!Array.isArray(rich)||!rich.length)return null;
 const sections=[];let active={title:'测试场景',start:0,blocks:[]};sections.push(active);
 for(let i=0;i<rich.length;i++){const n=rich[i];if(/^h[1-6]$/.test(n?.[0])){const title=richText(n).trim();if(/^历史用例[（(].*(?:仅供追溯|仅供参考|旧版).*[）)]$/.test(title))break;active={title,start:i,blocks:[]};sections.push(active)}else active.blocks.push(n)}
 const norm=x=>String(x||'').trim().replace(/\s+/g,' ');
 const matched={},titles=new Map(),seen=new Map();let first=rich.length;
 for(const scene of c.scenarios)titles.set(norm(scene.title),(titles.get(norm(scene.title))||0)+1);
 for(const scene of c.scenarios){
  const title=norm(scene.title),candidates=sections.filter(g=>norm(g.title)===title&&g.blocks.some(executionTableHasColumns));
  // Repeated names only map in original order if the occurrence counts agree.
  // Historical reference sections are excluded above, never mistaken for an executable duplicate.
  if(candidates.length!==titles.get(title))continue;
  const i=seen.get(title)||0,g=candidates[i];seen.set(title,i+1);
  if(!g)continue;
  matched[scene.id]=g.blocks;first=Math.min(first,g.start);
 }
 if(!Object.keys(matched).length)return null;
 return {intro:rich.slice(0,first),scenes:matched,complete:Object.keys(matched).length===c.scenarios.length};
}
function snapshotMatchesDocument(c,d){
 // The prior description carries the original flattened Jira source. Check all
 // immutable functions as well as it, not a mere issue key or folder revision.
 return !!d&&c.title===d.title&&JSON.stringify(c.notes||[])===JSON.stringify(d.description?[d.description]:[])&&JSON.stringify(c.preconditions||[])===JSON.stringify(d.preconditions?[d.preconditions]:[])&&c.scenarios.length===d.functions?.length&&c.scenarios.every((s,i)=>{const f=d.functions[i];return s.title===f.title&&s.steps===f.steps&&s.expected===f.expected&&s.priority===(f.priority||d.priority)});
}
function withExecutionLayout(c,d){if(!d?.richBody)return c;const layout=executionLayout(c,d.richBody);return layout?{...c,jiraLayout:layout}:c}
async function hydrateExecutionLayouts(db,snapshot,captures){
 if(snapshot?.origin!=='library')return snapshot;
 const missing=[];
 const cases=snapshot.cases.map(c=>{
  if(c.jiraLayout)return c;
  const candidates=captures.get(c.jiraKey)||[],matched=candidates.find(d=>snapshotMatchesDocument(c,d));
  if(matched)return withExecutionLayout(c,matched);
  if(c.libraryId&&Number.isSafeInteger(c.libraryRevision))missing.push(c);
  return c;
 });
 // Manually linked/synced cases may only have their rich body in D1; query
 // only unmatched IDs, in bounded batches, and never overlay a later version.
 const byId=new Map();
 for(let i=0;i<missing.length;i+=12){const part=missing.slice(i,i+12);const rows=(await db.prepare('SELECT id,jira_key,version,document FROM qa_library_cases WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(part.map(c=>c.libraryId))).all()).results;for(const row of rows)byId.set(row.id,row)}
 return {...snapshot,cases:cases.map(c=>{
  const row=byId.get(c.libraryId);if(c.jiraLayout||!row||row.jira_key!==c.jiraKey||row.version!==c.libraryRevision)return c;
  const d=JSON.parse(row.document);return snapshotMatchesDocument(c,d)?withExecutionLayout(c,d):c;
 })};
}
function snapshotLibraryCase(row,folders,captures,webBase){
 const d=JSON.parse(row.document),path=libraryPath(folders,row.folder_id),key='LIB-'+row.id;
 const source=row.jira_key&&webBase?webBase+'/browse/'+encodeURIComponent(row.jira_key):'/library?case='+encodeURIComponent(row.id);
 const c={key,title:d.title,source,libraryId:row.id,libraryRevision:row.version,jiraKey:row.jira_key,automation:d.automation,preconditions:d.preconditions?[d.preconditions]:[],notes:d.description?[d.description]:[],scenarios:d.functions.map((f,i)=>({id:key+'-V'+row.version+'-F'+(i+1),title:f.title,steps:f.steps,expected:f.expected,priority:f.priority||d.priority,section:path,subsection:'',source}))};
 const matched=d.richBody?d:(captures?.get(row.jira_key)||[]).find(prior=>snapshotMatchesDocument(c,prior));
 return withExecutionLayout(c,matched);
}
const memberWrite=(db,user,now)=>db.prepare('INSERT INTO members(id,email,name,last_seen) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name,last_seen=excluded.last_seen').bind(user.id,user.email,user.name,now);
const LIB_LIST_SQL="SELECT id,folder_id,jira_key,version,archived,updated_at,json_extract(document,'$.title') title,json_extract(document,'$.priority') priority,json_extract(document,'$.jiraPriority') jira_priority,json_extract(document,'$.jiraStatus') jira_status,json_extract(document,'$.jiraUpdated') jira_updated,json_extract(document,'$.automation') automation,json_array_length(document,'$.functions') function_count FROM qa_library_cases ORDER BY updated_at DESC,id";
async function handleLibrary(path,method,url,request,db,user,now,env){
 const owner=libraryOwner(user);
 if(path==='/api/library'&&method==='GET'){
 const result=await db.batch([memberWrite(db,user,now),db.prepare("SELECT document,version FROM qa_library_tree WHERE id='tree'"),db.prepare(LIB_LIST_SQL)]);
 const row=result[1].results?.[0],tree=row?{folders:JSON.parse(row.document),version:row.version}:{folders:initialCompanyFolders(),version:0};
 return out({...tree,cases:result[2].results,canEdit:owner,jiraConfigured:Boolean(env.JIRA_READ_TOKEN&&env.JIRA_API_BASE&&env.JIRA_WEB_BASE&&env.JIRA_TEST_TYPE_ID&&env.JIRA_PROJECT_KEY),jiraWebBase:env.JIRA_WEB_BASE||'',user,bodyFormatVersion:1});
 }
 if(path==='/api/library/case'&&method==='GET'){
  const result=await db.batch([memberWrite(db,user,now),db.prepare('SELECT * FROM qa_library_cases WHERE id=?').bind(id(url.searchParams.get('id')))]);
  const row=result[1].results?.[0];if(!row)failure(404,'用例不存在');
  return out({case:libraryCase(row,env.CAPTURED_DOCUMENTS),canEdit:owner,bodyFormatVersion:1});
 }
 if(path==='/api/library/folder'&&method==='POST'){
  if(!owner)failure(403,'只有用例库管理员可以管理目录');
  const b=await body(request),tree=await libraryTree(db),version=libraryVersion(b.version);
  if(version!==tree.version)failure(409,'目录已变化，请刷新后重试');
  const folders=tree.folders,removing=b.action==='remove';let removed=null;
  if(b.action==='add')folders.push({id:crypto.randomUUID(),parent:b.parent===null?null:id(b.parent),name:str(b.name,100,true).trim()});
  else if(b.action==='edit'){const f=folders.find(x=>x.id===id(b.id));if(!f)failure(404,'目录不存在');f.name=str(b.name,100,true).trim();f.parent=b.parent===null?null:id(b.parent)}
  else if(b.action==='reorder'){
   const from=folders.find(x=>x.id===id(b.id)),target=folders.find(x=>x.id===id(b.target));
   if(!from||!target)failure(404,'目录不存在');
   if(from.id===target.id||from.parent!==target.parent||!['before','after'].includes(b.position))failure(400,'只能调整同级文件夹的顺序');
   folders.splice(folders.indexOf(from),1);
   folders.splice(folders.indexOf(target)+(b.position==='after'?1:0),0,from);
  }
  else if(removing){removed=id(b.id);if(!folders.some(x=>x.id===removed))failure(404,'目录不存在');if(folders.some(x=>x.parent===removed))failure(409,'请先移出子目录');folders.splice(folders.findIndex(x=>x.id===removed),1)}
  else failure(400,'目录操作无效');
  checkFolders(folders);
  // Archived associations retain their original IDs and content even when their former folder is removed. Only active cases block deletion; the same SQL condition guards against concurrent additions/restores.
  const payload=JSON.stringify(folders);
  let row;
  if(version===0)row=await db.prepare("INSERT INTO qa_library_tree(id,document,version) SELECT 'tree',?,1 WHERE NOT EXISTS(SELECT 1 FROM qa_library_cases WHERE folder_id=? AND archived=0) ON CONFLICT(id) DO NOTHING RETURNING version").bind(payload,removed).first();
  else row=await db.prepare("UPDATE qa_library_tree SET document=?,version=version+1 WHERE id='tree' AND version=? AND NOT EXISTS(SELECT 1 FROM qa_library_cases WHERE folder_id=? AND archived=0) RETURNING version").bind(payload,version,removed).first();
  if(!row)failure(409,'目录非空或已变化，请先移动用例并刷新');return out({folders,version:row.version});
 }
 if(path==='/api/library/case'&&method==='POST'){
  if(!owner)failure(403,'只有用例库管理员可以关联和同步 Jira 用例');
  const b=await body(request);
  if(!['link','move','sync'].includes(b.action))failure(400,'用例内容请在 Jira 维护，只能关联编号、移动目录或同步');
  const allowed={link:['action','treeVersion','folder_id','jira_key'],move:['action','treeVersion','folder_id','id','version'],sync:['action','id','version']}[b.action];
  if(Object.keys(b).some(k=>!allowed.includes(k)))failure(400,'用例内容请在 Jira 维护，不接受本地内容编辑');
  const tree=await libraryTree(db);
  const gate="COALESCE((SELECT version FROM qa_library_tree WHERE id='tree'),0)=?";
  let row;
  if(b.action==='link'){
   if(libraryVersion(b.treeVersion)!==tree.version)failure(409,'目录已变化，请刷新后重试');
   const folder=id(b.folder_id);libraryPath(tree.folders,folder);const key=jiraKey(b.jira_key);
   const existing=await db.prepare('SELECT * FROM qa_library_cases WHERE jira_key=?').bind(key).first();
   if(existing&&!existing.archived)failure(409,'该 Jira 编号已关联到 '+libraryPath(tree.folders,existing.folder_id));
   const doc=await jiraRead(env,key),payload=JSON.stringify(doc);
   try{
    if(existing)row=await db.prepare("UPDATE qa_library_cases SET folder_id=?,document=?,archived=0,version=version+1,updated_at=?,updated_by=? WHERE id=? AND archived=1 AND version=? AND "+gate+" RETURNING *").bind(folder,payload,now,user.id,existing.id,existing.version,tree.version).first();
    else row=await db.prepare("INSERT INTO qa_library_cases(id,folder_id,jira_key,document,version,archived,updated_at,updated_by) SELECT ?,?,?,?,1,0,?,? WHERE "+gate+" RETURNING *").bind(crypto.randomUUID(),folder,key,payload,now,user.id,tree.version).first();
   }catch(e){if(/UNIQUE constraint/i.test(e.message))failure(409,'该 Jira 编号已关联，请刷新');throw e}
   if(!row)failure(409,'目录或用例已变化，请刷新后重试');
   return out({case:libraryCase(row,env.CAPTURED_DOCUMENTS)},existing?200:201);
  }
  const prior=await db.prepare('SELECT * FROM qa_library_cases WHERE id=? AND archived=0').bind(id(b.id)).first();
  if(!prior)failure(404,'未找到关联用例');
  if(libraryVersion(b.version)!==prior.version)failure(409,'用例版本已变化，请刷新后重试');
  if(b.action==='move'){
   if(libraryVersion(b.treeVersion)!==tree.version)failure(409,'目录已变化，请刷新后重试');
   const folder=id(b.folder_id);libraryPath(tree.folders,folder);
   row=await db.prepare("UPDATE qa_library_cases SET folder_id=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND archived=0 AND version=? AND "+gate+" RETURNING *").bind(folder,now,user.id,prior.id,prior.version,tree.version).first();
  }else{
   const key=jiraKey(prior.jira_key),doc=await jiraRead(env,key),payload=JSON.stringify(doc);
   if(payload===prior.document){
    row=await db.prepare("SELECT * FROM qa_library_cases WHERE id=? AND archived=0 AND version=?").bind(prior.id,prior.version).first();
   }else row=await db.prepare("UPDATE qa_library_cases SET document=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND archived=0 AND version=? RETURNING *").bind(payload,now,user.id,prior.id,prior.version).first();
  }
  if(!row)failure(409,'用例或目录已变化，请刷新后重试');
  return out({case:libraryCase(row,env.CAPTURED_DOCUMENTS)});
 }
 if(path==='/api/library/archive'&&method==='POST'){
  if(!owner)failure(403,'只有用例库管理员可以归档用例');
  const b=await body(request);if(typeof b.archived!=='boolean')failure(400,'归档状态无效');
  let row;
  if(b.archived){
   row=await db.prepare('UPDATE qa_library_cases SET archived=1,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND archived=0 RETURNING *').bind(now,user.id,id(b.id),libraryVersion(b.version)).first();
  }else{
   // A deleted directory may still be referenced by an archived association.
   // Do not reactivate into a nonexistent folder. Re-linking from Jira allows
   // the administrator to choose a valid new directory, preserving identity.
   const prior=await db.prepare('SELECT * FROM qa_library_cases WHERE id=? AND archived=1').bind(id(b.id)).first(),tree=await libraryTree(db);
   if(!prior||prior.version!==libraryVersion(b.version))failure(409,'用例已变化，请刷新后重试');
   if(!tree.folders.some(f=>f.id===prior.folder_id))failure(409,'原文件夹已删除，请通过添加 Jira 用例重新选择目录');
   row=await db.prepare("UPDATE qa_library_cases SET archived=0,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND archived=1 AND COALESCE((SELECT version FROM qa_library_tree WHERE id='tree'),0)=? RETURNING *").bind(now,user.id,id(b.id),prior.version,tree.version).first();
  }
  if(!row)failure(409,'用例或目录已变化，请刷新后重试');return out({case:libraryCase(row,env.CAPTURED_DOCUMENTS)});
 }
 if(path==='/api/library/runs'&&method==='POST'){
  const b=await body(request);str(b.title,200,true);const assignee=await validAssignee(db,b.assignee_id);
  let snapshot,prior=null;
  if(b.copy_run_id){
   prior=await loadRun(db,b.copy_run_id);if(prior.snapshot.origin!=='library')failure(400,'不是用例库任务');snapshot=await hydrateExecutionLayouts(db,prior.snapshot,(env.CAPTURED_DOCUMENTS||new Map()));
  }else{
   if(!Array.isArray(b.cases)||!b.cases.length||b.cases.length>250)failure(400,'请选择 1 至 250 条大用例');
   const wanted=new Map();for(const c of b.cases){id(c.id);if(wanted.has(c.id))failure(400,'用例重复');wanted.set(c.id,libraryVersion(c.version))}
   const tree=await libraryTree(db);
   const rows=(await db.prepare('SELECT * FROM qa_library_cases WHERE archived=0 AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...wanted.keys()])).all()).results;
   if(rows.length!==wanted.size||rows.some(r=>r.version!==wanted.get(r.id)))failure(409,'所选用例已更新或归档，请刷新并重新选择');
   const byId=new Map(rows.map(r=>[r.id,r]));const captures=(env.CAPTURED_DOCUMENTS||new Map());snapshot={origin:'library',cases:[...wanted.keys()].map(k=>snapshotLibraryCase(byId.get(k),tree.folders,captures,env.JIRA_WEB_BASE))};
  }
  const tags=runClassification(b,prior);const runId=crypto.randomUUID();await saveLibraryRun(db,runId,b.title.trim(),snapshot,user.id,now,assignee,tags);return out({id:runId},201);
 }
 return out({error:'接口不存在'},404);
}
