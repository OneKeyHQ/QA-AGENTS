import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {loadPrivateContent} from './content.mjs';
import {pathToFileURL} from 'node:url';
import {handleApi} from '../backend.mjs';
import {openStorage} from './storage.mjs';
import {loadConfig} from './config.mjs';
import {createAuth,googleProvider,safeReturn} from './auth.mjs';

const staticAssets=new Map();
for(const [route,name,type] of [
 ['/', 'index.html','text/html; charset=utf-8'],['/library','library.html','text/html; charset=utf-8'],
 ['/library.js','library.js','application/javascript; charset=utf-8'],['/library.css','library.css','text/css; charset=utf-8'],
 ['/app.js','app.js','application/javascript; charset=utf-8'],['/style.css','style.css','text/css; charset=utf-8'],
 ['/workspace.css','workspace.css','text/css; charset=utf-8'],['/run-category.js','run-category.js','application/javascript; charset=utf-8'],
 ['/onekey-logo.png','onekey-logo.png','image/png']
])staticAssets.set(route,{body:readFileSync(new URL('../web/'+name,import.meta.url)),type});
const basicHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','x-frame-options':'DENY'};
const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const redirect=location=>new Response(null,{status:303,headers:{...basicHeaders,location}});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...basicHeaders,'content-type':'application/json; charset=utf-8'}});
function withCookie(response,value){
 if(!value)return response;const headers=new Headers(response.headers);headers.append('set-cookie',value);return new Response(response.body,{status:response.status,headers});
}
function loginPage(returnTo){
 const label='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OneKey QA · 登录</title><style>body{font:16px system-ui;color:#22372b;background:#f5f7f4;margin:0;display:grid;place-items:center;min-height:100vh}main{width:min(340px,calc(100vw - 72px));background:white;border:1px solid #dce5dc;padding:24px;border-radius:16px}h1{color:#286143}a{display:block;background:#286143;color:#fff;border-radius:8px;padding:12px;text-align:center;text-decoration:none;font-weight:bold}small{display:block;color:#62746a;margin-top:14px}</style><main><h1>◈ OneKey QA</h1><p>使用已授权的 OneKey Google Workspace 账号登录。</p><a href="/api/auth/login?return_to='+encodeURIComponent(returnTo)+'">使用 Google 登录</a><small>仅授权 QA 成员可访问。</small></main></html>';
 return new Response(label,{headers:{...basicHeaders,'content-type':'text/html; charset=utf-8','content-security-policy':csp}});
}
export async function makeCompanyApp({config,storage,provider,clock}){
 const google=provider||await googleProvider(config);
 const auth=createAuth({db:storage.db,config,provider:google,clock});
 const content=loadPrivateContent(config.contentDir);
 const assets=new Map([...staticAssets,...content.assets]);
 const legacy=storage.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE COALESCE(json_extract(snapshot,'$.origin'),'')<>'library'").get().n;
 if(legacy&&!content.hasCatalog)throw Error('Migrated legacy runs require the matching private catalog before startup');
 const catalog=content.catalog,deviceScope=content.deviceScope;
 const apiEnv={DB:storage.DB,JIRA_READ_TOKEN:config.jiraToken,JIRA_API_BASE:config.jiraApiBase,JIRA_WEB_BASE:config.jiraWebBase,JIRA_PROJECT_KEY:config.jiraProjectKey,JIRA_TEST_TYPE_ID:config.jiraTestType,CAPTURED_DOCUMENTS:content.captures};
 return async req=>{
  const url=new URL(req.url),path=url.pathname,method=req.method;
  if(url.origin!==config.origin)return json({error:'invalid origin'},400);
  if(path==='/healthz'&&method==='GET')return json({ok:true});
  if(path==='/login'&&method==='GET')return loginPage(safeReturn(url.searchParams.get('return_to'),config.origin));
  if(path==='/api/auth/login'&&method==='GET')return auth.login(req);
  if(path==='/api/auth/callback'&&method==='GET')return auth.callback(req);
  if(path==='/api/auth/logout'&&method==='POST')return auth.logout(req);
  if(path.startsWith('/api/auth/'))return json({error:'不支持的方法'},405);
  const session=auth.session(req);
  if(!session){
    if(path.startsWith('/api/'))return json({error:'公司登录会话已失效，请重新登录',code:'unauthenticated'},401);
    if(method==='GET'&&['/','/library'].includes(path))return redirect('/login?return_to='+encodeURIComponent(safeReturn(path+url.search,config.origin)));
    return new Response('Unauthorized',{status:401,headers:basicHeaders});
  }
  if(path.startsWith('/api/')){
    // Strip caller-supplied platform/role headers, including any forged identities.
    const clean=new Headers(req.headers);
    for(const key of [...clean.keys()])if(key.startsWith('oai-authenticated-')||key.startsWith('x-qa-')||key==='authorization')clean.delete(key);
    const safeRequest=new Request(req,{headers:clean});
    const response=await handleApi(safeRequest,apiEnv,catalog,deviceScope,session.auth);
    return withCookie(response,session.refreshedCookie);
  }
  if(!['GET','HEAD'].includes(method))return new Response('Method not allowed',{status:405,headers:basicHeaders});
  const asset=assets.get(path);if(!asset)return new Response('Not found',{status:404,headers:basicHeaders});
  return withCookie(new Response(method==='HEAD'?null:asset.body,{headers:{...basicHeaders,'content-type':asset.type,'content-security-policy':csp}}),session.refreshedCookie);
 };
}
export async function start(config=loadConfig()){
 const storage=openStorage(config.dbPath);
 let app;
 try{app=await makeCompanyApp({config,storage})}catch(e){storage.close();throw e}
 const server=createServer(async (incoming,outgoing)=>{
  try {
   // Use only the configured public origin; never derive OAuth callbacks from Host/X-Forwarded-Host.
   if(!incoming.url?.startsWith('/')||incoming.url.startsWith('//')||incoming.url.includes('\\')){outgoing.writeHead(400).end();return}
   if(!['GET','HEAD','POST'].includes(incoming.method)){outgoing.writeHead(405).end();return}
   const headers=new Headers();
   for(const [k,v] of Object.entries(incoming.headers)){if(typeof v==='string')headers.set(k,v);else if(Array.isArray(v))headers.set(k,v.join(', '))}
   const request=new Request(config.origin+incoming.url,{method:incoming.method,headers,...(incoming.method==='POST'?{body:Readable.toWeb(incoming),duplex:'half'}:{})});
   const response=await app(request);
   outgoing.statusCode=response.status;
   for(const [k,v] of response.headers)if(k!=='set-cookie')outgoing.setHeader(k,v);
   const setCookies=response.headers.getSetCookie();if(setCookies.length)outgoing.setHeader('set-cookie',setCookies);
   if(response.body)Readable.fromWeb(response.body).pipe(outgoing);else outgoing.end();
  } catch { if(!outgoing.headersSent)outgoing.writeHead(500,{'content-type':'application/json','cache-control':'no-store'});outgoing.end('{"error":"服务暂时不可用"}') }
 });
 server.requestTimeout=20000;server.headersTimeout=15000;
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(config.port,config.host,ok)});
 const shutdown=()=>server.close(()=>{storage.close();process.exit(0)});process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
 console.log('OneKey QA internal server ready; OAuth callback uses configured origin');
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)start().catch(e=>{console.error('Startup failed:',e.message);process.exitCode=1});
