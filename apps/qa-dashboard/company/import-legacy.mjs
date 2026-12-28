import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {openStorage} from './storage.mjs';
import {initialCompanyFolders} from '../backend.mjs';
export const tables=['members','runs','run_snapshot_parts','qa_library_tree','qa_library_cases','results','result_history','assignments'];
function fail(message){throw new Error(message)}
function parseJson(value,label){if(typeof value!=='string'||value.includes('… [truncated for model]'))fail(label+' missing or truncated');try{return JSON.parse(value)}catch{fail(label+' invalid JSON')}}
export function importLegacy(storage,source,{apply=false}={}){
 const {db}=storage;
 if(!['onekey-qa-legacy-d1-v1','onekey-qa-legacy-d1-v2'].includes(source?.format)||!source.counts||!source.tables)fail('Unsupported or incomplete legacy export');
 if(source.format==='onekey-qa-legacy-d1-v1'&&!Object.hasOwn(source.tables,'run_snapshot_parts'))source={...source,tables:{...source.tables,run_snapshot_parts:[]},counts:{...source.counts,run_snapshot_parts:0}};
 const supplied=Object.keys(source.tables);
 if(supplied.length!==tables.length||!tables.every(t=>Array.isArray(source.tables[t])&&Number.isSafeInteger(source.counts[t])&&source.counts[t]===source.tables[t].length))fail('Legacy export table counts do not match');
 const treeRows=source.tables.qa_library_tree.filter(r=>r.id==='tree');
 if(treeRows.length!==1)fail('Exactly one complete directory tree is required');
 const tree=parseJson(treeRows[0].document,'directory tree');
 if(!Array.isArray(tree))fail('Directory tree must be an array');
 const folderIds=new Set(tree.map(f=>f.id));
 if(folderIds.size!==tree.length||tree.some(f=>typeof f.id!=='string'||typeof f.name!=='string'||(f.parent!==null&&typeof f.parent!=='string')))fail('Invalid or duplicate directory identifier');
 const siblingNames=tree.map(f=>JSON.stringify([f.parent,f.name.trim().toLowerCase()]));if(new Set(siblingNames).size!==tree.length)fail('Duplicate sibling directory name');
 for(const f of tree){
   const names=new Set();let id=f.id;
   while(id!==null){
     if(names.has(id)||!folderIds.has(id))fail('Directory cycle or missing parent');
     names.add(id);id=tree.find(x=>x.id===id).parent;
   }
 }
 for(const c of source.tables.qa_library_cases){if(!c.archived&&!folderIds.has(c.folder_id))fail('Case references missing directory');parseJson(c.document,'case document')}
 const parts=new Map();
 for(const part of source.tables.run_snapshot_parts){if(!Number.isSafeInteger(part.part)||part.part<0||typeof part.document!=='string'||part.document.length>500000)fail('Invalid snapshot part');const list=parts.get(part.run_id)||[];list.push(part);parts.set(part.run_id,list)}
 for(const r of source.tables.runs){
  const index=parseJson(r.snapshot,'run snapshot');parseJson(r.case_archive,'case archive');
  const chunks=parts.get(r.id)||[];
  if(index.storage==='gzip-v1'){
   chunks.sort((a,b)=>a.part-b.part);
   if(index.origin!=='library'||!Number.isSafeInteger(index.parts)||index.parts<1||chunks.length!==index.parts||chunks.some((c,i)=>c.part!==i))fail('Missing or unordered snapshot parts');
   let real;try{const raw=gunzipSync(Buffer.from(chunks.map(c=>c.document).join(''),'base64'),{maxOutputLength:24*1024*1024});real=JSON.parse(raw.toString('utf8'))}catch{fail('Corrupt or truncated compressed snapshot')}
   if(real.origin!=='library'||!Array.isArray(real.cases)||!Array.isArray(index.cases)||JSON.stringify(real.cases.map(c=>[c.key,c.scenarios.map(s=>s.id)]))!==JSON.stringify(index.cases.map(c=>[c.key,c.scenarios.map(s=>s.id)])))fail('Snapshot index differs from body');
  }else if(chunks.length)fail('Unexpected snapshot parts');
  parts.delete(r.id);
 }
 if(parts.size)fail('Orphan snapshot parts');
 for(const r of [...source.tables.results,...source.tables.result_history])parseJson(r.checks,'result checks');
 db.exec('BEGIN IMMEDIATE');
 try{
   // Check emptiness under the same write transaction; never overwrite concurrent work.
   for(const t of tables.filter(t=>t!=='qa_library_tree'))if(db.prepare('SELECT COUNT(*) AS n FROM '+t).get().n)fail('Destination already contains business data: '+t);
   for(const t of ['qa_company_identities','qa_company_sessions','qa_company_oauth_flows'])if(db.prepare('SELECT COUNT(*) AS n FROM '+t).get().n)fail('Destination already contains company identities, sessions or pending logins');
   const seed=db.prepare("SELECT document,version FROM qa_library_tree WHERE id='tree'").get();
   const flatPaths=folders=>folders.map(f=>{const parts=[];let x=f;while(x){parts.unshift(x.name);x=x.parent===null?null:folders.find(y=>y.id===x.parent);if(parts.length>500)fail('Invalid seed tree')}return parts.join('/')}).sort();
   if(!seed||seed.version!==1||JSON.stringify(flatPaths(parseJson(seed.document,'destination seed')))!==JSON.stringify(flatPaths(initialCompanyFolders())))fail('Destination directory tree is no longer the initial seed');
   db.exec('DELETE FROM qa_library_tree');
   for(const table of tables){
     const cols=db.prepare('PRAGMA table_info('+table+')').all().map(x=>x.name);
     const q=db.prepare('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')');
     for(const row of source.tables[table]){
       if(!row||Object.keys(row).length!==cols.length||!cols.every(k=>Object.hasOwn(row,k)))fail('Column mismatch in '+table);
       const values=cols.map(k=>row[k]);
       if(values.some(v=>v!==null&&!['string','number'].includes(typeof v)))fail('Invalid column type in '+table);
       q.run(...values);
     }
     if(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n!==source.counts[table])fail('Destination count mismatch for '+table);
   }
   if(db.prepare('PRAGMA foreign_key_check').all().length)fail('Foreign key validation failed');
   db.exec(apply?'COMMIT':'ROLLBACK');
   return {applied:apply,counts:Object.fromEntries(tables.map(t=>[t,source.counts[t]]))};
 }catch(e){db.exec('ROLLBACK');throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),get=name=>args[args.indexOf(name)+1];
 if(!args.includes('--file')||!args.includes('--db')){console.error('Usage: node company/import-legacy.mjs --file <authorized-full-export.json> --db <fresh-staging.sqlite> [--apply]');process.exitCode=2}
 else {
  let storage;
  try{
   const file=resolve(get('--file'));if(statSync(file).size>512*1024*1024)fail('Export too large for this importer; request an approved streaming import');
   const data=JSON.parse(readFileSync(file,'utf8'));storage=openStorage(resolve(get('--db')));
   console.log(JSON.stringify(importLegacy(storage,data,{apply:args.includes('--apply')})));
  }catch(e){console.error('Import not completed:',e.message);process.exitCode=1}finally{storage?.close()}
 }
}
