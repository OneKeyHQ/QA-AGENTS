const normalizeEmail = email => String(email || '').trim().toLowerCase();
function list(value) { return new Set(String(value || '').split(/[\s,]+/).map(normalizeEmail).filter(Boolean)); }
function intEnv(value, fallback, min, max, label) { const n = value === undefined || value === '' ? fallback : Number(value); if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(label + ' invalid'); return n; }
export function loadConfig(env = process.env) {
 const origin = new URL(env.PUBLIC_ORIGIN || 'https://qa.example.test');
 if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) throw new Error('PUBLIC_ORIGIN must be a fixed HTTPS origin');
 const domain = normalizeEmail(env.ALLOWED_EMAIL_DOMAIN || '');
 const allowed = list(env.QA_ALLOWED_EMAILS), admins = list(env.QA_ADMIN_EMAILS);
 if (!domain || !allowed.size || !admins.size || [...allowed].some(e => e.split('@').length !== 2 || !e.endsWith('@' + domain)) || [...admins].some(e => !allowed.has(e))) throw new Error('Configure explicit QA_ALLOWED_EMAILS and a QA_ADMIN_EMAILS subset');
 const googleClientId = env.GOOGLE_CLIENT_ID, googleClientSecret = env.GOOGLE_CLIENT_SECRET;
 if (!googleClientId || !googleClientSecret) throw new Error('Missing Google OAuth client configuration');
 let legacyMemberMap = {};
 if (env.QA_LEGACY_MEMBER_MAP_JSON) {
   legacyMemberMap = JSON.parse(env.QA_LEGACY_MEMBER_MAP_JSON);
   if (!legacyMemberMap || typeof legacyMemberMap !== 'object' || Array.isArray(legacyMemberMap) || Object.entries(legacyMemberMap).some(([email,id])=>!allowed.has(email)||typeof id!=='string'||!id||id.length>180) || new Set(Object.values(legacyMemberMap)).size !== Object.keys(legacyMemberMap).length) throw new Error('Invalid approved legacy member mapping');
 }
 const jiraToken=env.JIRA_READ_TOKEN||'';
 const urlValue=(raw,kind)=>{
  if(!raw)return '';
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Invalid '+kind);
  if(kind==='JIRA_WEB_BASE'&&(!u.hostname.endsWith('.atlassian.net')||u.pathname!=='/'))throw Error('JIRA_WEB_BASE must be an Atlassian Cloud origin');
  if(kind==='JIRA_API_BASE'&&!(u.hostname==='api.atlassian.com'&&/^\/ex\/jira\/[0-9a-f-]{36}\/?$/i.test(u.pathname)))throw Error('JIRA_API_BASE must be the scoped Atlassian Jira API URL');
  return u.href.replace(/\/$/,'');
 };
 const jiraWebBase=urlValue(env.JIRA_WEB_BASE,'JIRA_WEB_BASE'),jiraApiBase=urlValue(env.JIRA_API_BASE,'JIRA_API_BASE'),jiraProjectKey=String(env.JIRA_PROJECT_KEY||'').toUpperCase(),jiraTestType=String(env.JIRA_TEST_TYPE_ID||'');
 if(jiraToken&&(!jiraWebBase||!jiraApiBase||!/^([A-Z][A-Z0-9_]*)$/.test(jiraProjectKey)||!/^\d+$/.test(jiraTestType)))throw Error('Jira token requires configured API, web origin, project and Test type');
 return {origin:origin.origin, domain, allowed, admins, googleClientId, googleClientSecret,
   sessionIdleMs:intEnv(env.QA_SESSION_IDLE_DAYS,5,1,30,'QA_SESSION_IDLE_DAYS')*86400000,
   sessionAbsoluteMs:intEnv(env.QA_SESSION_ABSOLUTE_DAYS,30,1,90,'QA_SESSION_ABSOLUTE_DAYS')*86400000,
   dbPath:env.QA_DB_PATH||'data/qa.sqlite', host:env.HOST||'127.0.0.1', port:intEnv(env.PORT,3000,1,65535,'PORT'),
   jiraToken,jiraWebBase,jiraApiBase,jiraProjectKey,jiraTestType,contentDir:env.QA_CONTENT_DIR||'', legacyMemberMap};
}
