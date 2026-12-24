import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createReader, tracedReader, readBody, resultsDir, withApiLock } from './daily.mjs';
import { withDashboardSwap } from './daily-panel.mjs';
import { runDailyQuotes } from './daily-quotes.mjs';
import { createTraceProjection, safeText } from './failure-evidence.mjs';
import { expectedResult } from './report-visual.mjs';
import { cases, runCase } from './modules/index.mjs';
import { seedWalletTestSubset, walletChain, walletSkipReason } from './modules/wallet-queries.mjs';
import { positionsPath } from './modules/wallet-defi.mjs';
import { testCases as borrow } from './modules/borrow.test.mjs';
import { testCases as perpsHistory } from './modules/perps-history.test.mjs';
import { createPerpsActionQueue, perpsActions } from './perps-deposit.mjs';

const regular = new Map(cases.map(c=>[c.id,c]));
const selectedQueries = new Map([...borrow,...perpsHistory].map(c=>[c.id,c]));
const allowed = new Set([...regular.keys(),'quote','markets','reserves']);
const statuses = new Set(['passed','failed','skipped','blocked']);
const actionIds = new Set(perpsActions.map(tc=>tc.id));

const directories = [
  {id:'API-WALLET-011',key:'walletDirectory',label:'生产网络目录',needed(tc) {
    if (tc?.module!=='wallet') return false;
    const chain=walletChain(tc);
    return (chain && !walletSkipReason(chain)) || tc.query.networkIdList || tc.query.allNetworkAccounts;
  }},
  {id:'API-DEFI-005',key:'defiDirectory',label:'生产 DeFi 持仓支持目录',needed:tc=>tc?.path===positionsPath},
];

// The preview and the runner use the same pending segment. A resume needs a
// fresh directory even if the completed part of the queue already checked it.
export function directoryPrechecks(pending,environment) {
  if (environment!=='production') return [];
  const checks=[];
  for (const {id,key,label,needed} of directories) {
    const first=pending.find(tc=>tc.id===id || needed(regular.get(tc.id)));
    if (!first || first.id===id) continue;
    checks.push({id,key,label,beforeId:first.id,selected:pending.some(tc=>tc.id===id)});
  }
  return checks;
}

// Include only public case metadata and the runner's verdict. A result can
// contain provider data or an account identifier, so never spread it onto SSE.
function present(tc, row, requests, traces) {
  if (row?.id!==tc.id || !statuses.has(row.status) || !row.reason) throw new Error('用例结果不完整');
  const status = row.status;
  const reason = safeText(row.reason);
  const steps = (row.steps?.length ? row.steps : [{name:tc.name,status,detail:reason}])
    .map(step=>({name:safeText(step.name),status:step.status,detail:safeText(step.detail)}));
  return {id:tc.id,status,reason,steps,requestCount:requests.length,evidence:!!traces?.length,
    ...(row.expected || status==='failed' || status==='blocked'
      ? {expected:safeText(expectedResult({...row,scope:tc.apiModule}))} : {}),
    ...(row.quote ? {quote:row.quote,build:row.build} : {}),
    ...(row.sent ? {sent:true} : {}),
    ...(row.orderUnknown ? {orderUnknown:true} : {})};
}

export async function runDashboard(plan, {
  dir=resultsDir, fetchImpl=globalThis.fetch, shouldStop=()=>false, offset=0,
  onStart=()=>{}, onResult=()=>{}, evidence=new Map(), stopped=new Map(), session={},
  pins={marketAddress:process.env.BORROW_MARKET_ADDRESS,reserveAddress:process.env.BORROW_RESERVE_ADDRESS},
}={}) {
  const {environment,mode,items,runId}=plan;
  const pending=items.slice(offset);
  const special=mode==='manual';
  const actions=special ? [] : pending.filter(tc=>actionIds.has(tc.id)).map(tc=>tc.id);
  if (!/^[a-f0-9-]{36}$/.test(runId) || !pending.length ||
      (special && (items.length!==1 || !actionIds.has(items[0].id) || !plan.approvalId || environment!=='production')) ||
      (actions.length && (typeof plan.approvalId!=='string' || !/^[a-f0-9-]{36}$/.test(plan.approvalId))) ||
      (!special && items.some(tc=>actionIds.has(tc.id)
        ? !['daily','standard'].includes(mode) || tc.apiModule!=='perps' || tc.perpsAction!==true ||
          tc.productionOnly!==true || tc.readOnly!==false
        : tc.perpsAction || (!tc.readOnly && (mode==='readonly' || tc.apiModule!=='swap')))) ||
      (environment!=='production' && items.some(tc=>tc.productionOnly))) throw new Error('执行范围无效');
  const rows=[];
  // Only a paused queue retains these objects. A resume must use the same
  // ledger/market snapshots, shared quote and diagnostic budget.
  if (session.runId && session.runId!==runId) throw new Error('禁止跨轮复用执行上下文');
  session.runId=runId;
  const requests=session.requests??=[];
  const snapshots=session.snapshots??=new Map();
  const projectTrace=session.projectTrace??=createTraceProjection();
  const send=async (...args)=>{
    if (session.shouldStop()) throw new Error('已停止');
    return fetchImpl(...args);
  };
  if (environment==='test' && items.some(tc=>tc.apiModule==='wallet')) seedWalletTestSubset(stopped);
  const read=tracedReader(createReader(send,environment,stopped),requests,snapshots,allowed);
  const swapPlan=pending.filter(tc=>tc.apiModule==='swap' && mode!=='quotes');
  const swapIds=swapPlan.map(tc=>tc.id);
  return withApiLock(dir,async startedAt=>{
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date(startedAt));
    if (environment==='production' && day!==plan.confirmedDay) {
      throw new Error('确认后已跨上海日期，本轮未发送请求，请重新预览');
    }
    // A paused queue keeps its readers. Their stop checks must always follow
    // the current segment, including the last guard after a durable claim.
    session.shouldStop=shouldStop;
    const context={dir,startedAt,environment,requests,snapshots,read,readBody,fetchImpl:send,pins,
      swapIds,swapPlan,shouldStop:()=>session.shouldStop(),stopped,selectedIds:items.map(tc=>tc.id),
      ...(special ? {approvalId:plan.approvalId,manualId:items[0].id} : {})};
    if (actions.length) {
      session.perpsQueue ??= createPerpsActionQueue(context,actions);
    }
    context.perpsQueue=session.perpsQueue;
    const prechecks=directoryPrechecks(pending,environment);
    async function runOne(tc,swap) {
      if (mode==='quotes') {
        session.quotes ??= await runDailyQuotes(read,shouldStop);
        return session.quotes.find(c=>c.id===tc.id);
      }
      if (tc.apiModule==='swap') return swap(tc.id);
      if (regular.has(tc.id)) {
        const execute=context.perpsQueue?.run ?? runCase;
        return execute(regular.get(tc.id),read,stopped,shouldStop,environment);
      }
      session.query ??= (await import('./dashboard-queries.mjs')).createDashboardQueries(context);
      return special ? session.query(tc.id) : selectedQueries.get(tc.id).fn(id=>session.query(id,plan.approvalId));
    }

    await withDashboardSwap(context, async swap=>{
      for (const tc of pending) {
        if (shouldStop()) break;
        const precheck=prechecks.find(check=>check.beforeId===tc.id);
        if (precheck && !stopped.has('wallet')) {
          const start=requests.length;
          const prerequisite=regular.get(precheck.id);
          const result=await runCase(prerequisite,read,stopped,shouldStop,environment);
          const current=requests.slice(start);
          if (result.status==='failed' || result.status==='blocked') {
            precheck.traces=current.map(r=>projectTrace(r,snapshots));
          }
          precheck.row=present(prerequisite,result,current,precheck.traces);
          for (const request of current) snapshots.delete(request);
          if (shouldStop()) break;
        }
        const start=requests.length;
        onStart(tc.id);
        const directory=prechecks.find(check=>check.id===tc.id && check.row);
        if (directory) {
          // Keep the originally selected ID, order, verdict and request count.
          if (directory.traces?.length) evidence.set(tc.id,directory.traces);
          rows.push(directory.row);
          onResult(directory.row);
          continue;
        }
        let output;
        try {
          const row=await runOne(tc,swap);
          const current=requests.slice(start);
          let traces;
          if (row.status==='failed' || row.status==='blocked') {
            const related=mode==='quotes' ? requests : [...current];
            if (tc.apiModule==='borrow' && !related.some(r=>r.route==='markets')) {
              related.unshift(...requests.filter(r=>r.route==='markets'));
            }
            if (tc.id==='API-PERPS-018' || row.sourceId==='API-PERPS-018' ||
                row.steps?.some(s=>s.name.startsWith('API-PERPS-018 '))) {
              const ledger=requests.find(r=>r.route==='API-PERPS-018');
              if (ledger && !related.includes(ledger)) related.unshift(ledger);
            }
            traces=related.map(r=>projectTrace(r,snapshots));
            if (context.perpsQueue && tc.apiModule==='perps') {
              // Reuse only redacted traces. A cached prerequisite can appear
              // before or after its action and must never inflate requestCount.
              const saved=session.perpsEvidence??=new Map();
              for (const [i,{route}] of related.entries()) {
                if (context.perpsQueue.hasPrerequisite(route)) saved.set(route,traces[i]);
              }
              for (const id of row.prerequisiteIds??[tc.id]) {
                if (saved.has(id) && !related.some(r=>r.route===id)) traces.unshift(saved.get(id));
              }
            }
            if (traces.length) evidence.set(tc.id,traces);
          }
          output=present(tc,row,current,traces);
        } catch {
          const write=special || requests.slice(start).some(r=>r.route==='build-tx' || actionIds.has(r.route));
          output=present(tc,{id:tc.id,status:'blocked',orderUnknown:write,
            reason:write ? '操作结果未确认，禁止补发' : '接口执行异常，未取得完整结果'},requests.slice(start));
        }
        for (const request of requests.slice(start)) {
          if (!['API-PERPS-018','markets'].includes(request.route) && mode!=='quotes') snapshots.delete(request);
        }
        if (precheck?.row && !precheck.selected) {
          // A separate prerequisite must not look like an RPC to a skipped chain.
          output.steps[0].detail=safeText('前置 '+precheck.id+' · '+precheck.row.reason+'。'+output.steps[0].detail);
          if (precheck.traces?.length) {
            evidence.set(tc.id,[...precheck.traces,...(evidence.get(tc.id)??[])]);
            output.evidence=true;
          }
        }
        rows.push(output);
        onResult(output);
      }
    });

    // A resumed segment has a separate file. Never replace the CLI's latest files.
    const extra={};
    for (const {row,traces,selected,key,beforeId} of prechecks) {
      if (!row || rows.includes(row)) continue;
      const interrupted=selected || !rows.some(r=>r.id===beforeId);
      extra[key]=interrupted ? {...row,traces} : row;
    }
    if (!rows.length && !Object.keys(extra).length) return {rows,evidence};
    const dest=join(dir,'dashboard');
    // Stopping during the precheck leaves the cursor unchanged. Save its
    // evidence separately so resuming can still publish the original segment.
    const suffix=rows.length?'':'-directory-'+randomUUID();
    const file=runId+(offset ? '-'+offset : '')+suffix+'.json';
    await mkdir(dest,{recursive:true,mode:0o700});
    await writeFile(join(dest,file),JSON.stringify({runId,environment,mode,startedAt,rows,...extra,
      finishedAt:new Date().toISOString(),evidence:rows.filter(r=>r.evidence).map(r=>[r.id,evidence.get(r.id)])}),
      {flag:'wx',mode:0o600});
    return {rows,evidence,...extra};
  });
}
