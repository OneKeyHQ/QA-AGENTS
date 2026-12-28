import { createHash, randomBytes } from 'node:crypto';
const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const OAUTH_COOKIE='__Host-qa_oauth';
const SESSION_COOKIE='__Host-qa_session';
const cookie = (name, value, maxAge) => name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+Math.max(0,Math.floor(maxAge));
function cookies(req) { return Object.fromEntries((req.headers.get('cookie')||'').split(';').map(x=>x.trim().split('=')).filter(x=>x.length===2)); }
export function safeReturn(value, origin) {
  try { if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||value.includes('\\'))return '/';const url=new URL(value,origin);if(url.origin!==origin||!['/','/library'].includes(url.pathname))return '/';return url.pathname+url.search; }catch{return '/'}
}
const html = (message) => '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OneKey QA 登录</title><style>body{font:16px system-ui;color:#22372b;background:#f5f7f4;margin:0;display:grid;place-items:center;min-height:100vh}main{max-width:340px;background:white;border-radius:16px;border:1px solid #dce5dc;padding:32px}a{color:#286143;font-weight:600}h1{color:#286143}</style><main><h1>◈ OneKey QA</h1><p>'+message+'</p><a href="/login">返回登录页</a></main></html>';
function redirect(location, values = []) {
 const h = new Headers({location,'cache-control':'no-store','referrer-policy':'no-referrer'});
 for (const v of values) h.append('set-cookie',v);
 return new Response(null,{status:303,headers:h});
}
function authError(message,status=403,values=[]){
 const h=new Headers({'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'});
 for(const v of values)h.append('set-cookie',v);
 return new Response(html(message),{status,headers:h});
}
function validClaims(c,nonce,config){
 return Boolean(c&&['https://accounts.google.com','accounts.google.com'].includes(c.iss)&&c.aud===config.googleClientId&&c.nonce===nonce&&c.email_verified===true&&c.hd===config.domain&&typeof c.sub==='string'&&c.sub.length>0&&c.sub.length<=160&&typeof c.email==='string'&&c.email.toLowerCase().split('@')[1]===config.domain&&config.allowed.has(c.email.toLowerCase()));
}
// The real provider uses the same reviewed Google client library as the company Dashboard.
// Load it only in production; tests inject an isolated provider and never claim live Google acceptance.
export async function googleProvider(config) {
 const {OAuth2Client}=await import('google-auth-library');
 const redirectUri=config.origin+'/api/auth/callback';
 const client=new OAuth2Client(config.googleClientId,config.googleClientSecret,redirectUri);
 return {
   authorization({state,nonce,challenge}){
     const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
     const params={client_id:config.googleClientId,redirect_uri:redirectUri,response_type:'code',scope:'openid email profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256',hd:config.domain,prompt:'select_account',access_type:'online'};
     for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
     return url.toString();
   },
   async exchange(code,verifier){
     const {tokens}=await client.getToken({code,codeVerifier:verifier,redirect_uri:redirectUri});
     if(!tokens.id_token)throw new Error('missing ID token');
     const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:config.googleClientId});
     return ticket.getPayload();
   }
 };
}
export function createAuth({db,config,provider,clock=()=>Date.now()}) {
 const absoluteDuration=config.sessionAbsoluteMs;
 function cleanup(now){db.prepare('DELETE FROM qa_company_oauth_flows WHERE expires_at<=?').run(now);db.prepare('DELETE FROM qa_company_sessions WHERE expires_at<=? OR absolute_expires_at<=?').run(now,now)}
 function identity(c){
   const email=c.email.toLowerCase(),name=String(c.name||email).slice(0,200);
   db.exec('BEGIN IMMEDIATE');
   try {
     const prior=db.prepare('SELECT member_id FROM qa_company_identities WHERE google_sub=?').get(c.sub);
     const approved=Object.hasOwn(config.legacyMemberMap,email)?config.legacyMemberMap[email]:null;
     const memberId=prior?.member_id||approved||'google:'+c.sub;
     if(prior&&approved&&prior.member_id!==approved)throw new Error('conflicting legacy identity mapping');
     if(!prior&&approved&&!db.prepare('SELECT id FROM members WHERE id=?').get(approved))throw new Error('approved member ID missing in migration');
     db.prepare('INSERT INTO qa_company_identities(google_sub,member_id,email,name) VALUES(?,?,?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,name=excluded.name').run(c.sub,memberId,email,name);
     // Persist stable historical assignee ID when the operator explicitly maps a migrated member.
     db.prepare('INSERT INTO members(id,email,name,last_seen) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name,last_seen=excluded.last_seen').run(memberId,email,name,new Date(clock()).toISOString());
     db.exec('COMMIT');return {sub:c.sub,id:memberId,email,name,role:config.admins.has(email)?'admin':'qa'};
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 function login(req){
   const now=clock();cleanup(now);
   const state=token(),browser=token(),nonce=token(),verifier=token(),challenge=createHash('sha256').update(verifier).digest('base64url');
   const returnTo=safeReturn(new URL(req.url).searchParams.get('return_to'),config.origin);
   db.prepare('INSERT INTO qa_company_oauth_flows VALUES(?,?,?,?,?,?)').run(hash(state),hash(browser),verifier,nonce,returnTo,now+300000);
   return redirect(provider.authorization({state,nonce,challenge}),[cookie(OAUTH_COOKIE,browser,300)]);
 }
 async function callback(req){
   const now=clock(),u=new URL(req.url),values=cookies(req),state=u.searchParams.get('state'),code=u.searchParams.get('code');
   const clear=cookie(OAUTH_COOKIE,'',0);
   if(!state||!code||!values[OAUTH_COOKIE])return authError('登录未完成或请求已过期，请重新登录。',400,[clear]);
   const flow=db.prepare('DELETE FROM qa_company_oauth_flows WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING *').get(hash(state),hash(values[OAUTH_COOKIE]),now);
   if(!flow)return authError('登录请求已过期或不匹配，请重新登录。',400,[clear]);
   try {
     const claims=await provider.exchange(code,flow.verifier);
     if(!validClaims(claims,flow.nonce,config))return authError('仅已授权的 OneKey QA Google 账号可以登录。',403,[clear]);
     const member=identity(claims);
     const session=token(),absolute=now+absoluteDuration,expires=Math.min(now+config.sessionIdleMs,absolute);
     if(values[SESSION_COOKIE])db.prepare('DELETE FROM qa_company_sessions WHERE token_hash=?').run(hash(values[SESSION_COOKIE]));
     db.prepare('INSERT INTO qa_company_sessions VALUES(?,?,?,?,?,?)').run(hash(session),member.sub,now,now,expires,absolute);
     return redirect(flow.return_to,[clear,cookie(SESSION_COOKIE,session,(expires-now)/1000)]);
   }catch{return authError('登录失败，请联系管理员或重新登录。',502,[clear])}
 }
 function session(req){
   const value=cookies(req)[SESSION_COOKIE];if(!value)return null;
   const now=clock(),key=hash(value);
   const row=db.prepare('SELECT s.*,i.member_id,i.email,i.name FROM qa_company_sessions s JOIN qa_company_identities i ON i.google_sub=s.google_sub WHERE s.token_hash=? AND s.expires_at>? AND s.absolute_expires_at>?').get(key,now,now);
   if(!row)return null;
   if(!config.allowed.has(row.email)){db.prepare('DELETE FROM qa_company_sessions WHERE token_hash=?').run(key);return null}
   const auth={id:row.member_id,email:row.email,name:row.name,role:config.admins.has(row.email)?'admin':'qa'};
   let refreshedCookie=null;
   // Renew regular active sessions without forcing sign-in; keep an absolute lifetime.
   if(now-row.touched_at>Math.min(3600000,config.sessionIdleMs/4)){
     const expires=Math.min(now+config.sessionIdleMs,row.absolute_expires_at);
     db.prepare('UPDATE qa_company_sessions SET touched_at=?,expires_at=? WHERE token_hash=?').run(now,expires,key);
     refreshedCookie=cookie(SESSION_COOKIE,value,(expires-now)/1000);
   }
   return {auth,refreshedCookie};
 }
 function logout(req){
   if(req.headers.get('origin')!==config.origin||req.headers.get('sec-fetch-site')==='cross-site')return authError('请求来源不正确。',403);
   const value=cookies(req)[SESSION_COOKIE];if(value)db.prepare('DELETE FROM qa_company_sessions WHERE token_hash=?').run(hash(value));
   return redirect('/login',[cookie(SESSION_COOKIE,'',0)]);
 }
 return {login,callback,session,logout};
}
