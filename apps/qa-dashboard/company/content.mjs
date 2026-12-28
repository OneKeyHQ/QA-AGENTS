// All business content is mounted privately by Ops, never built into the image.
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
const jsonType='application/json; charset=utf-8';
const emptyCatalog={plan:{catalogRevision:'empty-company-v1'},cases:[]};
function readJson(dir,file,fallback){
 if(!dir)return fallback;
 const p=resolve(dir,file);
 if(!existsSync(p))return fallback;
 if(statSync(p).size>64*1024*1024)throw Error('Private content file exceeds limit: '+file);
 return JSON.parse(readFileSync(p,'utf8'));
}
export function loadPrivateContent(dir=''){
 const catalog=readJson(dir,'data.json',emptyCatalog),deviceScope=readJson(dir,'device-scope.json',{});
 const hasCatalog=catalog!==emptyCatalog&&Array.isArray(catalog.cases)&&catalog.cases.length>0;
 if(!Array.isArray(catalog.cases)||typeof catalog.plan?.catalogRevision!=='string')throw Error('Invalid private case catalog');
 const capturesRaw=readJson(dir,'captured-documents.json',{});
 if(!capturesRaw||Array.isArray(capturesRaw)||typeof capturesRaw!=='object'||Object.values(capturesRaw).some(x=>!Array.isArray(x)))throw Error('Invalid private captured documents');
 const captures=new Map(Object.entries(capturesRaw));
 const assets=new Map();
 for(const [file,data] of [['data.json',catalog],['device-scope.json',deviceScope],['designs.json',readJson(dir,'designs.json',{})],['allocation.json',readJson(dir,'allocation.json',{})],['display-config.json',readJson(dir,'display-config.json',{})]]){
   // Do not expose captured documents as public static assets, even behind login.
   assets.set('/'+file,{body:JSON.stringify(data),type:jsonType});
 }
 if(dir&&existsSync(resolve(dir,'designs')))for(const file of readdirSync(resolve(dir,'designs'))){
  if(!/^[a-zA-Z0-9._-]+\.png$/.test(file))continue;
  const path=resolve(dir,'designs',file);if(statSync(path).size>8*1024*1024)throw Error('Private design exceeds limit');
  assets.set('/designs/'+file,{body:readFileSync(path),type:'image/png'});
 }
 return {catalog,deviceScope,hasCatalog,captures,assets};
}
