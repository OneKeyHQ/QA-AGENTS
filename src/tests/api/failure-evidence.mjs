// Raw responses never leave the runner. Only the redacted projection can be shown locally.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { join } from 'node:path';

const mask = '[已脱敏]';
export const needsEvidence = row => row.status==='failed' || (row.status==='blocked' && row.attempts>0);
const maxBody = 512 * 1024;
const maxBatch = 12 * 1024 * 1024;
const executionIdentifiers = /^(?:execution_?id|deposit_?wallet_?id|(?:destination_?)?transaction_?hash(?:es)?|txId|txHash|transactionId|fromTxHash|toTxHash|bridgeHash|refundHash|destination|allowanceTarget)$/i;
const hidden = /address|api[-_]?key|password|passphrase|seed|mnemonic|secret|private|credential|cookie|authorization|headers|signature|session|signed|rawtx|calldata|quoteResultCtx|order|(?:access|refresh|auth|id|bearer)[_-]?token|^token$|^(?:tx|transaction|xpub|owner|recipient|account|email|phone|user|userId|from|to|hash|wallet|key|nonce|sign|jwt|payload|quoteId|salt|memo)$/i;
const scrub = value => value
  .replace(/\b(?:execution_?id|deposit_?wallet_?id|(?:destination_?)?transaction_?hash(?:es)?)\b["']?\s*[:=]\s*[^\n;]+/gi,mask)
  .replace(/\b(?:Bearer|Basic)\s+[\w+./=:-]+/gi, mask)
  .replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi, mask)
  .replace(/\b(?:afxp_|sk[-_]|eyJ)[a-zA-Z0-9._=-]+/g,mask)
  .replace(/\b0x[a-f0-9]{16,}\b|[A-Za-z0-9_+/=-]{32,}/gi,mask)
  .replace(/\b(?:private|secret|credential)[-_][a-z\d_-]+/gi,mask)
  .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,mask)
  .replace(/\b(?:api[-_]?key|authorization|cookie|password|secret|signature|token|orderId|address|mnemonic|seed)\b\s*[:=]\s*[^\n,;]+/gi,mask);

function parse(text) {
  // JSON.parse would otherwise round large integers and precise decimal literals.
  return JSON.parse(text, (key, value, context) =>
    typeof value==='number' && context?.source && JSON.rawJSON ? JSON.rawJSON(context.source) : value);
}

function clean(value, depth=0) {
  if (depth>20) return '[层级过深，已省略]';
  if (typeof value==='string') {
    // Error messages can contain serialized JSON.
    if (/^\s*[\[{]/.test(value)) {
      try { return JSON.stringify(clean(parse(value),depth+1)); } catch { /* plain text */ }
    }
    return scrub(value);
  }
  if (!value || typeof value!=='object' || JSON.isRawJSON?.(value)) return value;
  if (Array.isArray(value)) return value.map(v=>clean(v,depth+1));
  return Object.fromEntries(Object.entries(value).map(([k,v])=>{
    // token, from and to may also be structured public market data.
    const asset=['token','from','to'].includes(k) && v && typeof v==='object' && typeof v.symbol==='string';
    return [scrub(k),(hidden.test(k) || executionIdentifiers.test(k)) && !asset ? mask : clean(v,depth+1)];
  }));
}

// Wallet token keys include the account. A shared mask would silently merge
// map entries, losing the price that belongs to the reported data[i].
function aliasTokenKeys(data) {
  const aliases = new Map();
  const alias = key => {
    if (!aliases.has(key)) aliases.set(key, '[代币 ' + (aliases.size+1) + ']');
    return aliases.get(key);
  };
  for (const name of ['tokens','riskTokens','smallBalanceTokens']) {
    const group=data?.[name];
    if (!group || typeof group!=='object') continue;
    if (typeof group.keys==='string') group.keys=mask;
    if (Array.isArray(group.data)) {
      for (const row of group.data) if (typeof row?.$key==='string') row.$key=alias(row.$key);
    }
    if (group.map && typeof group.map==='object' && !Array.isArray(group.map) && !JSON.isRawJSON?.(group.map)) {
      group.map=Object.fromEntries(Object.entries(group.map).map(([k,v])=>[alias(k),v]));
    }
  }
}

function responseText(raw,path) {
  if (!raw) return '';
  if (Buffer.byteLength(raw)>maxBody) return undefined;
  try {
    const body=parse(raw);
    if (path?.split('?')[0]==='/wallet/v1/account/token/list') aliasTokenKeys(body?.data);
    return JSON.stringify(clean(body),null,2);
  }
  catch {
    if (/^data:/m.test(raw)) {
      return raw.split(/\r?\n/).map(line=>{
        if (!line.startsWith('data:')) return line ? mask : '';
        try { return 'data: '+JSON.stringify(clean(parse(line.slice(5)))); }
        catch { return 'data: [非 JSON 事件，已省略]'; }
      }).join('\n');
    }
    // Never display credential-bearing headers or executable content as HTML.
    return scrub(raw).replace(/^.*(?:set-cookie|authorization|private.key|mnemonic|password|sessionid|api[-_]?key|secret|(?:access|refresh)Token|["']token["']|orderId|signature).*$/gim,mask);
  }
}

export function project(input) {
  const {method,path,query,raw,note}=input;
  const result={method,path,query:clean(query)};
  if (note) result.note=note;
  else {
    result.body=responseText(raw,path);
    if (result.body===undefined) result.note='响应超过 512 KiB，未保留原文';
  }
  return result;
}

export const safeText = value => scrub(String(value ?? '')).slice(0,2048);

export function createTraceProjection() {
  let size=0;
  return (request,snapshots)=>{
    let item;
    try {
      const snapshot=snapshots.get(request);
      item=snapshot ? project(snapshot) : {note:'未取得响应正文'};
    } catch { item={note:'响应无法安全保存'}; }
    size+=Buffer.byteLength(JSON.stringify(item));
    if (size>maxBatch) item={note:'本轮失败证据已达 12 MiB，未保留此响应'};
    return {...item,status:request.status,ms:request.ms};
  };
}

// Index by the actual request object. Shared quotes and Borrow retries use a
// different mapping from panel IDs. Never infer an association from the clock.
export function tracesFor(rows, requests, scope) {
  const byKey=Map.groupBy(requests, q=>q.id ?? q.route);
  let offset=scope==='all' ? (byKey.get('quote')?.length??0) : 0;
  return rows.map(row=>{
    if (scope==='market-perps-daily' && row.id==='API-PERPS-024' && row.sourceId==='API-PERPS-018') {
      return byKey.get(row.sourceId)??[];
    }
    if (!row.attempts) return [];
    if (row.scope==='borrow') {
      const start=offset;
      offset+=row.attempts;
      return requests.slice(start,offset);
    }
    if (row.scope==='swap' && ['all','swap'].includes(scope)) return byKey.get('quote')??[];
    return byKey.get(row.id)??[];
  });
}

const digest = value => createHash('sha256').update(value).digest('hex');

export async function saveFailures(dir,report,snapshots) {
  const {rows,requests,scope,environment,startedAt}=report;
  if (!rows.some(needsEvidence)) return;
  const mapped=tracesFor(rows,requests,scope);
  const contents=[];
  const projectTrace=createTraceProjection();
  for (const [i,row] of rows.entries()) {
    if (!needsEvidence(row)) continue;
    const traces=mapped[i].map(q=>projectTrace(q,snapshots));
    contents.push([row.id,traces]);
  }
  const data=JSON.stringify({scope,environment,startedAt,contents});
  const id=randomUUID();
  await mkdir(join(dir,'failure-evidence'),{recursive:true,mode:0o700});
  await writeFile(join(dir,'failure-evidence',id+'.json'),data,{mode:0o600,flag:'wx'});
  report.failureEvidence={id,sha256:digest(data)};
}

export async function loadFailures(dir,report) {
  const {id,sha256}=report.failureEvidence??{};
  const empty=new Map();
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return empty;
  try {
    const data=await readFile(join(dir,'failure-evidence',id+'.json'),'utf8');
    if (digest(data)!==sha256) return empty;
    const record=JSON.parse(data);
    if (['scope','environment','startedAt'].some(k=>record[k]!==report[k])) return empty;
    const mapped=tracesFor(report.rows,report.requests,report.scope);
    const byId=new Map(record.contents);
    const result=new Map();
    report.rows.forEach((row,i)=>{
      const traces=byId.get(row.id);
      if (!needsEvidence(row) || !Array.isArray(traces) || traces.length!==mapped[i].length) return;
      if (traces.every((t,j)=>t.status===mapped[i][j].status && t.ms===mapped[i][j].ms)) result.set(row.id,traces);
    });
    return result;
  } catch { return empty; }
}
