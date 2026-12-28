import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStorage} from './storage.mjs';
import {loadConfig} from './config.mjs';
import {makeCompanyApp} from './server.mjs';
import {googleProvider,safeReturn} from './auth.mjs';
const origin='https://qa.example.test';
const admin='admin@example.test',qa='tester@example.test';
const env={PUBLIC_ORIGIN:origin,GOOGLE_CLIENT_ID:'fixture-google-client',GOOGLE_CLIENT_SECRET:'not-real-secret',ALLOWED_EMAIL_DOMAIN:'example.test',QA_ALLOWED_EMAILS:admin+','+qa,QA_ADMIN_EMAILS:admin,QA_SESSION_ABSOLUTE_DAYS:'30'};
function config(extra={}){return loadConfig({...env,...extra})}
function req(path,{cookie,method='GET',body,header={},sameOrigin=true}={}){
 return new Request(origin+path,{method,headers:{...header,...(cookie?{cookie}:{}),...(method==='POST'&&sameOrigin?{origin}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
}
function fakeGoogle(cfg){
 let flow=null,override={},email=admin,sub='123456789-admin',calls=0;
 return {provider:{authorization(p){flow=p;const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');for(const [k,v] of Object.entries(p))u.searchParams.set(k,v);return u.toString()},async exchange(code,verifier){calls++;assert.equal(code,'fixture-code');assert(verifier);return {iss:'https://accounts.google.com',aud:cfg.googleClientId,sub,email,email_verified:true,hd:'example.test',nonce:flow.nonce,name:'Test User',...override}}},change(next){email=next.email||admin;sub=next.sub||'123456789-admin';override=next.override||{}},get calls(){return calls}};
}
function firstCookie(res,name){const c=res.headers.getSetCookie().find(x=>x.startsWith(name+'='));assert(c);assert(c.includes('Secure;'));assert(c.includes('HttpOnly;'));assert(c.includes('SameSite=Lax'));return c.split(';')[0]}
async function startLogin(app,ret='/library?case=fixture'){
 const r=await app(req('/api/auth/login?return_to='+encodeURIComponent(ret),{header:{'x-forwarded-host':'evil.invalid'}}));assert.equal(r.status,303);
 const u=new URL(r.headers.get('location'));assert.equal(u.hostname,'accounts.google.com');return {state:u.searchParams.get('state'),browser:firstCookie(r,'__Host-qa_oauth'),flow:u};
}
async function login(app,ret){const f=await startLogin(app,ret);const r=await app(req('/api/auth/callback?state='+f.state+'&code=fixture-code',{cookie:f.browser}));return {r,...f};}
test('configuration fails closed and Google OAuth URL uses the configured company callback',async()=>{
 assert.throws(()=>loadConfig({}),/QA_ALLOWED_EMAILS/);assert.throws(()=>config({PUBLIC_ORIGIN:'http://qa.example.test'}));assert.throws(()=>config({QA_ADMIN_EMAILS:'stranger@example.test'}));
 assert.equal(safeReturn('//evil.invalid',origin),'/');assert.equal(safeReturn('/\\evil.invalid',origin),'/');
 const p=await googleProvider(config());const u=new URL(p.authorization({state:'fixture-state',nonce:'fixture-nonce',challenge:'fixture-challenge'}));
 assert.equal(u.origin,'https://accounts.google.com');assert.equal(u.searchParams.get('redirect_uri'),origin+'/api/auth/callback');
 assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('scope'),'openid email profile');
 assert.equal(u.searchParams.get('hd'),'example.test');assert.equal(u.searchParams.get('nonce'),'fixture-nonce');
});
test('all board data requires verified session; state, nonce, claims, roles and CSRF enforced',async()=>{
 const storage=openStorage(':memory:');const cfg=config();const g=fakeGoogle(cfg);const app=await makeCompanyApp({config:cfg,storage,provider:g.provider});
 assert.equal((await app(req('/'))).status,303);
 assert.equal((await app(req('/data.json'))).status,401);
 assert.equal((await app(req('/api/me',{header:{'oai-authenticated-user-id':'forged','x-qa-role':'admin'}}))).status,401);
 const f=await startLogin(app);assert(f.flow.searchParams.get('challenge'));
 assert.equal((await app(req('/api/auth/callback?state=wrong&code=fixture-code',{cookie:f.browser}))).status,400);
 assert.equal(g.calls,0);
 assert.equal((await app(req('/api/auth/callback?state='+f.state+'&code=fixture-code',{cookie:'__Host-qa_oauth=other-browser'}))).status,400);assert.equal(g.calls,0);
 const verified=await app(req('/api/auth/callback?state='+f.state+'&code=fixture-code',{cookie:f.browser}));assert.equal(verified.status,303);assert.equal(verified.headers.get('location'),'/library?case=fixture');
 const adminCookie=firstCookie(verified,'__Host-qa_session');
 assert.equal((await app(req('/api/auth/callback?state='+f.state+'&code=fixture-code',{cookie:f.browser}))).status,400);
 const me=await (await app(req('/api/me',{cookie:adminCookie}))).json();assert.equal(me.user.email,admin);assert.equal(me.user.role,'admin');
 const lib=await (await app(req('/api/library',{cookie:adminCookie}))).json();assert.equal(lib.canEdit,true);assert.equal(lib.folders.length,3);assert.equal(lib.cases.length,0);assert.equal(lib.jiraConfigured,false);
 assert.equal((await app(req('/library',{cookie:adminCookie}))).status,200);
 const blocked=await app(req('/api/library/folder',{cookie:adminCookie,method:'POST',body:{action:'add',name:'Synthetic',parent:'hw',version:lib.version},sameOrigin:false,header:{origin:'https://evil.invalid'}}));assert.equal(blocked.status,403);
 const added=await app(req('/api/library/folder',{cookie:adminCookie,method:'POST',body:{action:'add',name:'Synthetic',parent:'hw',version:lib.version}}));assert.equal(added.status,200);
 g.change({email:qa,sub:'123456789-tester'});const normal=await login(app,'//evil.invalid');assert.equal(normal.r.headers.get('location'),'/');
 const qaCookie=firstCookie(normal.r,'__Host-qa_session');
 const normalMe=await (await app(req('/api/me',{cookie:qaCookie,header:{'oai-authenticated-user-email':admin,'x-qa-role':'admin'}}))).json();assert.equal(normalMe.user.role,'qa');
 assert.equal((await app(req('/api/library/folder',{cookie:qaCookie,method:'POST',body:{action:'add',name:'Blocked',parent:'hw',version:lib.version+1},header:{'x-qa-role':'admin'}}))).status,403);
 for(const override of [{email_verified:false},{hd:'other.test'},{nonce:'invalid'},{iss:'https://evil.invalid'},{aud:'other-client'},{email:'other@example.test'}]){
   g.change({email:qa,sub:'new-user',override});const rejected=await login(app);assert.equal(rejected.r.status,403);assert(!rejected.r.headers.getSetCookie().some(x=>x.startsWith('__Host-qa_session=')));
 }
 assert.equal((await app(req('/api/auth/logout',{cookie:qaCookie,method:'POST',sameOrigin:false,header:{origin:'https://evil.invalid'}}))).status,403);
 assert.equal((await app(req('/api/me',{cookie:qaCookie}))).status,200);
 assert.equal((await app(req('/api/auth/logout',{cookie:qaCookie,method:'POST'}))).status,303);
 assert.equal((await app(req('/api/me',{cookie:qaCookie}))).status,401);
 storage.close();
});
test('durable sessions and directory writes survive restart; bounded renewal, expiry, removal and approved identity mapping',async()=>{
 const root=mkdtempSync(join(tmpdir(),'qa-company-test-'));const dbPath=join(root,'state.sqlite');
 let now=Date.parse('2026-12-25T00:00:00Z');
 const cfg=config({QA_LEGACY_MEMBER_MAP_JSON:JSON.stringify({[admin]:'legacy-admin'}),QA_SESSION_IDLE_DAYS:'5',QA_SESSION_ABSOLUTE_DAYS:'10'});
 let storage=openStorage(dbPath);storage.db.prepare('INSERT INTO members VALUES(?,?,?,?)').run('legacy-admin','legacy@test.invalid','Prior owner',new Date(now).toISOString());
 const g=fakeGoogle(cfg);let app=await makeCompanyApp({config:cfg,storage,provider:g.provider,clock:()=>now});
 const f=await login(app);const adminCookie=firstCookie(f.r,'__Host-qa_session');
 const me=await (await app(req('/api/me',{cookie:adminCookie}))).json();assert.equal(me.user.id,'legacy-admin');
 assert(!storage.db.prepare('SELECT token_hash FROM qa_company_sessions').get().token_hash.includes(adminCookie.split('=')[1]));
 const lib=await (await app(req('/api/library',{cookie:adminCookie}))).json();
 assert.equal((await app(req('/api/library/folder',{cookie:adminCookie,method:'POST',body:{action:'add',name:'Persisted fixture',parent:'hw',version:lib.version}}))).status,200);
 storage.close();
 now+=2*86400000;storage=openStorage(dbPath);app=await makeCompanyApp({config:cfg,storage,provider:g.provider,clock:()=>now});
 const renewed=await app(req('/api/me',{cookie:adminCookie}));assert.equal(renewed.status,200);assert.equal(firstCookie(renewed,'__Host-qa_session'),adminCookie);
 const saved=await (await app(req('/api/library',{cookie:adminCookie}))).json();assert(saved.folders.some(x=>x.name==='Persisted fixture'));
 // Existing session is disabled if an operator removes access in config, without changing historical member ID.
 const restricted={...cfg,allowed:new Set([qa]),admins:new Set()};const restrictedApp=await makeCompanyApp({config:restricted,storage,provider:g.provider,clock:()=>now});
 assert.equal((await restrictedApp(req('/api/me',{cookie:adminCookie}))).status,401);
 assert.equal((await app(req('/api/me',{cookie:adminCookie}))).status,401);
 const again=await login(app);const newCookie=firstCookie(again.r,'__Host-qa_session');
 now+=4*86400000;assert.equal((await app(req('/api/me',{cookie:newCookie}))).status,200);
 now+=4*86400000;assert.equal((await app(req('/api/me',{cookie:newCookie}))).status,200);
 now+=3*86400000;assert.equal((await app(req('/api/me',{cookie:newCookie}))).status,401,'absolute expiry caps sliding renewal');
 storage.close();rmSync(root,{recursive:true,force:true});
});
