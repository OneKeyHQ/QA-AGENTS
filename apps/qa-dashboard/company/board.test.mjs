import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStorage} from './storage.mjs';
import {handleApi} from '../backend.mjs';
import {importLegacy,tables} from './import-legacy.mjs';
import {loadPrivateContent} from './content.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const origin='https://qa.example.test',owner={id:'owner',email:'owner@example.test',name:'Owner',role:'admin'},qa={id:'qa',email:'qa@example.test',name:'QA',role:'qa'};
const catalog={plan:{catalogRevision:'fixture-catalog'},cases:[]};
const row=(id,folder,doc)=>[id,folder,'TEST-'+id.slice(1),JSON.stringify(doc),1,0,'2026-01-01T00:00:00Z',owner.id];
const rich=[['h2',{},['Synthetic scenario']],['table',{},[['tr',{},[['th',{},['优先级']],['th',{},['场景']],['th',{},['操作步骤']],['th',{},['预期结果']]]],['tr',{},[['td',{},['P0']],['td',{},['Ready']],['td',{},[['ol',{},[['li',{},['Click sample control']]]]]],['td',{},[['ol',{},[['li',{},['Sample state changes']]]]]]]]]]];
const doc={title:'Synthetic case',description:'Synthetic, no actual project data',preconditions:'Ready',priority:'P0',automation:'none',jiraUpdated:'2026-01-01T00:00:00Z',functions:[{title:'Synthetic scenario',steps:'Click sample control',expected:'Sample state changes',priority:'P0'}],richBody:rich};
function api(storage){
 return async (path,body,auth=owner,status=200)=>{
  const response=await handleApi(new Request(origin+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',origin}:undefined,body:body?JSON.stringify(body):undefined}),{DB:storage.DB,JIRA_WEB_BASE:'https://example.atlassian.net'},catalog,{},auth);
  const json=await response.json();assert.equal(response.status,status,JSON.stringify(json).slice(0,300));return json;
 };
}
test('company library and task API: admin gates, versioned snapshot, state poll, isolated results, history and folder deletion',async()=>{
 const storage=openStorage(':memory:'),request=api(storage);
 await request('/api/me',undefined,null,401);await request('/api/me');await request('/api/me',undefined,qa);
 const lib=await request('/api/library');assert.equal(lib.cases.length,0);assert.equal(lib.canEdit,true);assert.equal(lib.jiraConfigured,false);
 await request('/api/library/folder',{action:'add',name:'Synthetic folder',parent:'hw',version:lib.version},qa,403);
 const tree=await request('/api/library/folder',{action:'add',name:'Synthetic folder',parent:'hw',version:lib.version});
 const folder=tree.folders.find(f=>f.name==='Synthetic folder').id;
 const insert=storage.db.prepare('INSERT INTO qa_library_cases(id,folder_id,jira_key,document,version,archived,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?)');
 insert.run(...row('c1',folder,doc));
 const listed=await request('/api/library',undefined,qa);assert.equal(listed.canEdit,false);assert.equal(listed.cases[0].function_count,1);assert(!Object.hasOwn(listed.cases[0],'document'));
 assert.deepEqual((await request('/api/library/case?id=c1',undefined,qa)).case.document.richBody,rich);
 await request('/api/library/folder',{action:'remove',id:folder,version:tree.version},owner,409);
 const created=await request('/api/library/runs',{title:'Synthetic run',cases:[{id:'c1',version:1}],run_category:'app'},qa,201);
 const view=await request('/api/run-view/'+created.id,undefined,qa);assert.equal(view.run.snapshot.cases[0].notes[0],doc.description);
 assert(view.run.snapshot.cases[0].jiraLayout?.scenes);
 const sid=view.run.snapshot.cases[0].scenarios[0].id;
 await request('/api/result',{run_id:created.id,scenario_id:sid,status:'pass',note:'',link:'',checks:[],version:0},qa);
 const state=await request('/api/run-state/'+created.id+'?version=0');assert.equal(state.results[0].status,'pass');assert(!state.run);
 await request('/api/run/classification',{run_id:created.id,version:0,run_category:'hw',hardware_models:['Pro']},owner,403);
 await request('/api/run/classification',{run_id:created.id,version:0,run_category:'hw',hardware_models:['Pro']},qa);
 assert.equal((await request('/api/run-state/'+created.id+'?version=0')).format,'snapshot-required');
 await request('/api/library/archive',{id:'c1',version:1,archived:true});
 await request('/api/library/folder',{action:'remove',id:folder,version:tree.version});
 assert.deepEqual((await request('/api/run-view/'+created.id)).run.snapshot,view.run.snapshot);
 assert.equal((await request('/api/run-state/'+created.id+'?version=1')).results[0].status,'pass');
 storage.close();
});
test('large compressed snapshots migrate intact; missing parts fail closed; source assets loaded only from private mount',async()=>{
 const storage=openStorage(':memory:'),request=api(storage);await request('/api/me');
 const insert=storage.db.prepare('INSERT INTO qa_library_cases(id,folder_id,jira_key,document,version,archived,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?)');
 const long='Synthetic text '.repeat(2300),many=Array.from({length:70},(_,i)=>({id:'c'+(i+1),version:1}));
 for(const c of many)insert.run(...row(c.id,'hw',{...doc,description:long,functions:[{...doc.functions[0],steps:long}]}));
 const {id}=await request('/api/library/runs',{title:'Large synthetic run',cases:many},owner,201);
 assert.equal(JSON.parse(storage.db.prepare('SELECT snapshot FROM runs WHERE id=?').get(id).snapshot).storage,'gzip-v1');
 const state=await request('/api/run-state/'+id+'?version=0');assert.equal(state.format,'library-state');
 const dump={format:'onekey-qa-legacy-d1-v2',tables:Object.fromEntries(tables.map(t=>[t,storage.db.prepare('SELECT * FROM '+t).all()]))};dump.counts=Object.fromEntries(tables.map(t=>[t,dump.tables[t].length]));
 const dest=openStorage(':memory:');
 assert(importLegacy(dest,dump,{apply:true}).applied);
 const migrated=await api(dest)('/api/run-view/'+id);assert.equal(migrated.run.snapshot.cases.length,70);
 const bad=openStorage(':memory:'),missing=structuredClone(dump);missing.tables.run_snapshot_parts=[];missing.counts.run_snapshot_parts=0;
 assert.throws(()=>importLegacy(bad,missing,{apply:true}),/snapshot parts/);
 const dir=mkdtempSync(join(tmpdir(),'qa-content-'));try{writeFileSync(join(dir,'data.json'),JSON.stringify({plan:{catalogRevision:'private-fixture'},cases:[{key:'TEST-9',scenarios:[]}]}));writeFileSync(join(dir,'captured-documents.json'),JSON.stringify({'TEST-9':[doc]}));const content=loadPrivateContent(dir);assert.equal(content.hasCatalog,true);assert(!content.assets.has('/captured-documents.json'));assert.equal(content.captures.size,1);assert.equal(loadPrivateContent().hasCatalog,false)}finally{rmSync(dir,{recursive:true,force:true})}
 storage.close();dest.close();bad.close();
});
