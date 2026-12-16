import { fork } from 'node:child_process';
import { on } from 'node:events';
import { appendFile, mkdtemp, readdir, readFile, realpath, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { needsEvidence } from './failure-evidence.mjs';
import { parseSseEvents } from './swap/lib/http.mjs';

const hosts = new Map([['production','https://swap.onekeycn.com'], ['test','https://swap.onekeytest.com']]);
const shanghai = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'});
const localDate = date => shanghai.format(date);
const alreadyClaimed='当日已记录构建请求，防止重复提交';
const routes = new Map([
  ['GET /swap/v1/quote','quote'], ['GET /swap/v1/quote/events','quote-events'],
  ['GET /swap/v1/tokens','tokens'], ['POST /swap/v1/build-tx','build-tx'],
]);

// The Dashboard loads .env from cwd and imports desktop helpers. Give the
// process an empty cwd and read access only to code and its dependencies.
async function withPanel(environment, visit) {
  const baseUrl=hosts.get(environment);
  if (!baseUrl) throw new Error('未知环境');
  const cwd=await mkdtemp(join(tmpdir(),'qa-panel-'));
  const root=resolve(import.meta.dirname,'../../..');
  let child;
  try {
    const modules=join(root,'node_modules');
    const reads=new Set([join(root,'src'), join(root,'package.json'), modules, await realpath(modules)]);
    child=fork(new URL('./panel-worker.mjs',import.meta.url),[],{
      cwd, stdio:['ignore','ignore','ignore','ipc'],
      env:{SWAP_API_BASE:baseUrl,SWAP_API_COOKIE:'',DOTENV_CONFIG_QUIET:'true'},
      execArgv:['--permission', ...Array.from(reads,p=>'--allow-fs-read='+p)],
    });
    const messages=on(child,'message',{close:['exit','disconnect']});
    const next=async ()=>{
      const {done,value}=await messages.next();
      if (done) throw new Error('面板进程中断');
      return value[0];
    };
    const {kind,plan}=await next();
    if (kind!=='ready' || !plan?.length) throw new Error('面板注册失败');
    return await visit({plan,baseUrl,next,send:m=>child.send(m)});
  } finally {
    if (child?.connected) child.disconnect();
    await rmdir(cwd);
  }
}

export function loadPanelPlan() {
  return withPanel('test',({plan})=>plan);
}

// Only the result of the original dispatch may settle its claim. A subsequent
// blocked or quote-only row, even on another day, proves nothing about it.
function hasKnownOutcome(row) {
  if (row.orderUnknown || row.quote!=='passed' || row.attempts!==1 || row.status!==row.build) return false;
  // Older logs did not flag malformed successes or asynchronous acceptance.
  if (row.build==='failed') {
    return /^build code=-?\d{1,10}$|^build HTTP 4(?!08)\d{2}$/.test(row.panelReason);
  }
  return row.build==='passed' || row.build==='skipped';
}

// Before the sent flag, both a rejected POST and a skipped quote produced
// build='skipped'. Only the panel's explicit pre-build checks prove no POST.
function skippedBeforeBuild(row) {
  if (row.build!=='skipped' || row.status!=='skipped' || row.quote!=='passed' ||
      row.attempts!==1 || row.orderUnknown || row.sent) return false;
  return row.sent===false || [
    '卖出法币价值低于买入法币价值，未发起构建',
    '目标渠道输出金额为零',
    '输出金额不可用，面板跳过构建',
  ].includes(row.reason);
}

async function readClaims(path,unresolved) {
  const content=await readFile(path,'utf8');
  if (!content || !content.endsWith('\n')) throw new Error('构建记录不完整');
  const claims=new Map();
  for (const line of content.slice(0,-1).split('\n')) {
    const row=JSON.parse(line);
    const {id,event,startedAt,build}=row;
    if (!id || typeof id!=='string' || !Number.isFinite(Date.parse(startedAt)) ||
        !Number.isFinite(Date.parse(row.time))) throw new Error('构建记录无效');
    if (event==='claim') {
      if (claims.has(id)) throw new Error('构建记录重复');
      claims.set(id,{startedAt,time:row.time,unresolved:true});
      continue;
    }
    if (event!=='result' || (row.sent!==undefined && typeof row.sent!=='boolean') ||
        !['passed','failed','skipped','blocked'].includes(row.status) ||
        !['passed','failed','skipped','unknown','not-run','not-applicable','deduplicated','history-held'].includes(build)) {
      throw new Error('构建结果无效');
    }
    const claim=claims.get(id);
    if (row.dispatched===false) {
      // Stopped in the interval between flushing the claim and calling fetch.
      if (row.sent || row.orderUnknown || build!=='not-run' || row.status!=='blocked' ||
          !claim?.unresolved || claim.startedAt!==startedAt) throw new Error('未发送记录不匹配');
      claims.delete(id);
      continue;
    }
    if (build==='history-held') {
      // A fresh GET cannot settle the earlier POST. Carry the hold forward
      // even if the original journal is no longer present on the next run.
      if (row.sent!==false || row.orderUnknown!==true || ![0,1].includes(row.attempts) ||
          (row.status!=='blocked' && (!row.attempts || row.quote!==row.status))) {
        throw new Error('历史订单询价记录与发送状态不符');
      }
      unresolved.add(id);
      continue;
    }
    if (['not-run','not-applicable','deduplicated'].includes(build)) {
      // Preserve a prior unresolved order even if its original journal has
      // been lost. This later batch did not make a new claim or send a POST.
      const held=row.status==='blocked' && row.attempts===0 && row.quote==='not-run';
      if (row.sent || (row.orderUnknown && !held)) throw new Error('构建记录与发送状态不符');
      if (row.orderUnknown) unresolved.add(id);
      continue;
    }
    if (skippedBeforeBuild(row)) continue;
    if (row.sent===false || !claim?.unresolved || claim.startedAt!==startedAt) throw new Error('构建记录缺少对应登记');
    claim.unresolved=!hasKnownOutcome(row);
  }
  return claims;
}

// Both callers hold running.lock throughout. Flush the claim BEFORE the POST.
// Keep no quote, address, order or transaction in this shared journal.
async function openJournal(dir, environment, startedAt) {
  const date=localDate(new Date(startedAt));
  const file='swap-panel-' + environment + '-' + date + '.jsonl';
  const path=join(dir,file);
  const claimed = new Set();
  const unresolved = new Set();
  if (environment === 'production') {
    for (const name of await readdir(dir)) {
      if (!/^swap-panel-production-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) continue;
      for (const [id,claim] of await readClaims(join(dir,name),unresolved)) {
        // Legacy CLI batches used their start date even when a POST crossed midnight.
        if (name===file || localDate(new Date(claim.time))===date) claimed.add(id);
        if (claim.unresolved) unresolved.add(id);
      }
    }
  }
  const write = (event, fields) => appendFile(path,
    JSON.stringify({event, startedAt, time:new Date().toISOString(), ...fields}) + '\n',
    {mode:0o600, flush:event === 'claim'});
  return {
    claimed,unresolved,
    expired:()=>environment==='production' && date!==localDate(new Date()),
    async claim(id) {
      if (claimed.has(id) || unresolved.has(id)) throw new Error('重复构建');
      await write('claim', {id});
      claimed.add(id);
    },
    result: ({steps,...row}) => write('result', row),
  };
}


// Keep the original verdict text separately from the grouped explanation.
// SKIP details may contain untrusted provider messages after the delimiter.
function panelReason(reason) {
  const main=reason?.startsWith('[') ? reason.split('] SKIP ',2)[1]?.split(' | ',1)[0] : reason;
  if (!main) return;
  if (/^(?:quote|build) HTTP \d{3}(?: Cloudflare)?$|^build code=-?\d{1,10}$/.test(main)) return main;
  if (/^Swap\w+ (?:quote only|build (?:returned data(?:\.tx)?|empty data|missing data\.tx(?:\/orderId\/result)?)|missing quoteResultCtx|没有支持的报价结果|跳过 build：from 法币价值 < to 法币价值|quote timeout|(?:quote|build) HTTP \d{3})$/.test(main)) return main;
}

// Classify only the panel's own messages for the redacted report. This never
// determines the status or alters the quote, price comparison or build body.
function reasonFor(result, state) {
  const reason = result.reason ?? '';
  if (result.status==='passed') return state.sent?'询价和构建通过':'仅询价通过';
  if (state.blocked) return state.blocked;
  if (state.networkError) return state.networkError;
  if (state.lastStatus!==200) return state.route+' HTTP '+state.lastStatus;
  if (result.status==='skipped') {
    if (reason.includes('from 法币价值 < to 法币价值')) return '卖出法币价值低于买入法币价值，未发起构建';
    if (reason.includes('data=[]')) return '报价列表为空';
    if (reason.includes('quote did not hit')) return '报价列表未命中目标渠道';
    if (/toAmount=0(?:\.0+)?，/.test(reason)) return '目标渠道输出金额为零';
    if (reason.includes('toAmount=')) return '输出金额不可用，面板跳过构建';
    if (reason.includes('missing toAmount/fromAmount')) return '缺少报价金额';
    if (/不支持该交易对|交易对不支持|unsupported pair|pair not supported/i.test(reason)) return '渠道不支持该交易对';
    if (/报价不可用|quote unavailable/i.test(reason)) return '渠道提示报价不可用';
    return state.sent?'没有支持的报价结果':'目标渠道返回错误，未获得有效报价';
  }
  if (/^build code=-?\d{1,10}$/.test(reason)) return reason;
  if (reason.endsWith('missing quoteResultCtx')) return '面板要求的 quoteResultCtx 缺失';
  if (reason.endsWith('build empty data')) return '构建响应缺少 data';
  if (reason.endsWith('build missing data.tx/orderId/result')) return '构建响应缺少 tx、orderId 或 result';
  if (reason.endsWith('build missing data.tx')) return '构建响应缺少 data.tx';
  return '面板执行失败';
}

function limited(text,route) {
  try { return JSON.parse(text)?.code===20344; }
  catch {
    return route==='quote-events' && parseSseEvents(text).some(p=>p?.code===20344 || p?.data?.code===20344);
  }
}

const stopReason='已停止，未发起后续请求';
const dateReason='生产构建已跨上海日期，未发送，请按新日期重新确认';
function pendingStop(run) {
  return run.halt || run.stopped?.get('swap') || (run.shouldStop?.() && stopReason);
}

// Share service outages with Perps. A local journal error or expired approval
// does not prevent independent reads in another module.
function pauseService(run,reason) {
  run.halt=reason;
  run.stopped?.set('swap',reason);
  return reason;
}

// Forward the same URL, encoded query, headers and serialized body. Controls
// below concern only the authorized host, dispatch and no-retry policy.
async function forward(msg,tc,state,run) {
  const {method,headers,body}=msg;
  const url=new URL(msg.url);
  const route=routes.get(method+' '+url.pathname);
  const build=route==='build-tx';
  const block=reason=>{
    state.blocked=run.halt=reason;
    return {kind:'response',error:true};
  };
  if (build) state.buildRequested=true;
  const stopped=pendingStop(run);
  if (stopped) return block(stopped);
  if (state.quoteOnly && (state.attempted || body!=null || method!=='GET' ||
      route!==(tc.mode==='sse'?'quote-events':'quote'))) {
    return block('构建防重期间只允许一次面板询价');
  }
  if (url.origin!==run.baseUrl || !route || url.username || url.password ||
      Object.keys(headers).some(k=>/authorization|cookie|api-key/i.test(k)) ||
      state.sent || (build && (tc.skipBuild || !state.attempted))) {
    return block('请求超出授权范围');
  }
  if (build) {
    if (run.journal.expired()) return block(dateReason);
    try { await run.journal.claim(tc.id); }
    catch { return block('无法确认构建记录，禁止重复提交'); }
    // A stop or midnight can occur while the durable append is pending.
    const cancel=pendingStop(run) || (run.journal.expired() && dateReason);
    if (cancel) {
      state.cancelledClaim=true;
      return block(cancel);
    }
    state.sent=true;
  }
  if (route==='quote'||route==='quote-events') state.attempted=true;
  const started=performance.now();
  const signal=AbortSignal.timeout(45000);
  let status;
  try {
    const res=await run.fetchImpl(url,{method,headers,body,signal,redirect:'error',credentials:'omit'});
    status=res.status;
    if (res.redirected) {
      state.uncertain=build;
      return block('禁止重定向');
    }
    const text=await res.text();
    if ([401,403,429].includes(status)) pauseService(run,'访问受限 HTTP '+status);
    else if (limited(text,route)) state.limit=pauseService(run,'服务端限频 20344');
    if (build && status!==200 && (status<400 || status===408 || status>=500)) state.uncertain=true;
    return {kind:'response',status,text};
  } catch (error) {
    const timeout=signal.aborted || ['TimeoutError','AbortError'].includes(error.name);
    status=timeout?'TIMEOUT':'NETWORK';
    state.uncertain=build;
    state.networkError=pauseService(run,timeout?'请求超时':'请求中断或响应不完整');
    return {kind:'response',error:true,timeout};
  } finally {
    state.lastStatus=status;
    state.route=route;
    run.requests.push({id:tc.id,route,status,ms:Math.round(performance.now()-started)});
  }
}

function dashboardSteps(tc,row,steps) {
  // A transport exception can interrupt tc.fn before its tracker is returned.
  if (!steps?.length) {
    if (row.quote!=='passed') return [{name:'询价',status:row.status,detail:row.reason}];
    return [{name:'询价',status:'passed',detail:'询价通过'},
      {name:'命中渠道',status:'passed',detail:tc.provider},
      {name:'构建',status:row.status,detail:row.reason}];
  }
  return steps.map(({name,status,detail})=>({
    name,status,detail:detail || (status==='passed' && name==='命中渠道' ? tc.provider : row.reason),
  }));
}

async function execute(tc,run,pending) {
  const row={scope:'swap',id:tc.id,channel:tc.channel,mode:tc.mode,status:'blocked',sent:false,
    quote:'not-run',build:run.quoteOnly?'deduplicated':tc.skipBuild?'not-applicable':'not-run',attempts:0};
  const stopped=pendingStop(run);
  if (stopped) return {...row,reason:'后续未执行，'+stopped};
  // Keep this decision local to one ID. The next pair on the same channel
  // still follows its own plan, and the journal independently guards POST.
  const held=run.journal.unresolved.has(tc.id);
  const claimed=run.journal.claimed.has(tc.id);
  const quoteOnly=held || run.quoteOnly || (run.dashboard && claimed);
  if (held) {
    row.build='history-held';
    row.orderUnknown=true;
  } else if (quoteOnly) row.build='deduplicated';
  else if (claimed) return {...row,reason:alreadyClaimed};
  const state={quoteOnly};
  try {
    run.send({kind:'run',id:tc.id,quoteOnly:!!quoteOnly});
    for (;;) {
      const msg=await run.next();
      if (msg.id!==tc.id) throw new Error();
      if (msg.kind==='request') {
        const index=run.requests.length;
        const reply=await forward(msg,tc,state,run);
        run.send(reply);
        // Observe the delivered response only. No second fetch, no changes to
        // the panel payload or verdict, and no response in the order journal.
        if (run.snapshots && run.requests[index]) {
          const url=new URL(msg.url);
          const entry={method:msg.method,path:url.pathname,query:Object.fromEntries(url.searchParams)};
          if (msg.method==='POST') {
            // Select only non-sensitive build parameters for diagnostics.
            try {
              const params=JSON.parse(msg.body);
              for (const key of ['fromNetworkId','toNetworkId','fromTokenAmount','toTokenAmount','provider','slippagePercentage']) {
                if (['string','number'].includes(typeof params?.[key])) entry.query[key]=params[key];
              }
            } catch { /* the panel already received the original response */ }
          }
          if (typeof reply.text!=='string') entry.note='未收到完整响应';
          else if (reply.text.length>512*1024) entry.note='响应超过 512 KiB，未保留原文';
          else entry.raw=reply.text;
          pending.push([run.requests[index],entry]);
        }
        continue;
      }
      if (msg.kind!=='result' || !['passed','failed','skipped'].includes(msg.status)) throw new Error();
      row.attempts=Number(!!state.attempted);
      row.status=state.blocked?'blocked':msg.status;
      const original=panelReason(msg.reason);
      if (!state.blocked && original) row.panelReason=original;
      row.quote=msg.hit || state.buildRequested || state.route==='tokens' ? 'passed' : row.status;
      if (state.cancelledClaim) row.dispatched=false;
      if (state.sent) row.build=msg.status;
      else if (!quoteOnly && !tc.skipBuild && msg.hit && msg.status==='skipped') row.build='skipped';
      row.reason=reasonFor(msg,state);
      if (quoteOnly && row.status==='passed') row.reason=held
        ? '本轮询价通过，历史订单状态未知，未发起构建'
        : '本轮询价通过，当日已构建，不重复提交';
      if (state.limit && !row.reason.includes('20344')) row.reason+='，'+state.limit;
      if (state.uncertain || (state.sent && state.lastStatus===200 && msg.status==='failed' &&
          !original?.startsWith('build code='))) {
        row.orderUnknown=true;
        row.reason+='，订单状态未知，禁止重发';
      }
      if (run.dashboard) row.steps=dashboardSteps(tc,row,msg.steps);
      return row;
    }
  } catch {
    run.halt='面板进程或通信中断';
    row.attempts=Number(!!state.attempted);
    row.reason=run.halt;
    if (state.sent) {
      row.quote='passed';
      row.build='unknown';
      row.orderUnknown=true;
      row.reason+='，订单状态未知，禁止重发';
    }
    return row;
  } finally {
    row.sent=!!state.sent;
  }
}

async function executeAndRecord(tc,run) {
  const pending=[];
  const row=await execute(tc,run,pending);
  if (!run.journalFailed) {
    try { await run.journal.result(row); }
    catch {
      run.journalFailed=true;
      run.halt='构建记录写入失败，禁止重发';
      row.status='blocked';
      row.reason=run.halt+'。'+row.reason;
    }
  }
  if (needsEvidence(row)) {
    for (const [request,entry] of pending) run.snapshots.set(request,entry);
  }
  return row;
}

// Hold one worker (and one price cache) for this queue. The caller owns the
// daily lock, the ordered selection and all non-Swap dispatch.
export async function withDashboardSwap(context,visit) {
  const {dir,environment,startedAt,requests,fetchImpl,snapshots,shouldStop,stopped,swapIds}=context;
  const ids=[...swapIds];
  if (!ids.length) return visit(async ()=>{ throw new Error('本轮未选择 Swap'); });
  return withPanel(environment,async panel=>{
    const registry=new Map(panel.plan.map(tc=>[tc.id,tc]));
    if (new Set(ids).size!==ids.length || ids.some(id=>!registry.has(id))) {
      throw new Error('Swap 面板编号无效或重复');
    }
    // The worker reads fresh code. Never execute a stale preview against
    // changed amounts, routes or build permissions, even for the same IDs.
    const fields=['id','channel','network','pair','amount','provider','skipBuild','mode'];
    if (context.swapPlan && (context.swapPlan.length!==ids.length ||
        ids.some((id,i)=>fields.some(key=>registry.get(id)[key]!==context.swapPlan[i]?.[key])))) {
      throw new Error('Swap 用例配置已变化，请重启面板后重新预览');
    }
    const run={...panel,dashboard:true,requests,fetchImpl,snapshots,shouldStop,stopped};
    try {
      run.journal=await openJournal(dir,environment,startedAt);
    } catch {
      run.journalFailed=true;
      run.halt='无法核实构建记录，禁止重复提交';
    }
    let index=0, busy=false;
    return visit(async id=>{
      if (busy || index>=ids.length || ids[index]!==id) throw new Error('Swap 执行编号与本轮选择不符');
      busy=true;
      index++;
      try {
        return await executeAndRecord(registry.get(id),run);
      } finally {
        busy=false;
      }
    });
  });
}

export async function runSwapPanel({dir,environment,startedAt,requests,fetchImpl,quoteOnly=false,snapshots}) {
  const journal=await openJournal(dir,environment,startedAt);
  let sourceStartedAt,ids;
  if (quoteOnly) {
    if (environment!=='production') throw new Error('复查环境不正确');
    const prior=JSON.parse(await readFile(join(dir,'latest-production-swap-panel.json'),'utf8'));
    if (prior.project!=='3790406'||prior.environment!==environment||prior.scope!=='swap-panel'||
        localDate(new Date(prior.startedAt))!==localDate(new Date(startedAt))||
        prior.requests.some(r=>[401,403,429,'NETWORK','TIMEOUT'].includes(r.status))||
        prior.rows.some(r=>/20344/.test(r.reason))) throw new Error('前轮记录不可复查');
    sourceStartedAt=prior.startedAt;
    ids=new Set(prior.rows.filter(r=>r.status==='blocked' && !r.attempts && r.reason===alreadyClaimed).map(r=>r.id));
    if (!ids.size || [...ids].some(id=>!journal.claimed.has(id) || prior.requests.some(r=>r.id===id))) {
      throw new Error('无可单独复查的已登记用例');
    }
  }
  return withPanel(environment,async panel=>{
    const run={...panel,journal,requests,fetchImpl,quoteOnly,snapshots};
    const plan=ids?panel.plan.filter(tc=>ids.has(tc.id)&&!tc.skipBuild):panel.plan;
    if (ids && plan.length!==ids.size) throw new Error('面板用例已变化');
    const rows=[];
    for (const tc of plan) rows.push(await executeAndRecord(tc,run));
    return {rows,sourceStartedAt};
  });
}
