// Offline projection of the current daily run. Never issue requests or edit source results.
import { mkdir, readFile, readdir, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { cases } from './modules/index.mjs';
import { walletGroup, walletChain, walletSkipReason, walletBatchQuery, unavailableKey } from './modules/wallet-queries.mjs';
import { networks } from './modules/wallet-networks.mjs';
import { chainsPath, positionsPath, positionQuery } from './modules/wallet-defi.mjs';
import { depositCases, receiptCases, scheduledChecks, perpsActions } from './perps-deposit.mjs';
import { CHANNELS } from './swap/data/channels.mjs';
import { renderOverview, capturePreview, swapScope, swapBreakdown, perpsActionSummary } from './report-visual.mjs';
import { loadFailures, tracesFor } from './failure-evidence.mjs';

const shared = resolve(import.meta.dirname, '../../../shared');
const statuses = {passed:'通过',failed:'失败',skipped:'跳过',blocked:'阻塞'};
const modules = {swap:'Swap',borrow:'Borrow',wallet:'Wallet',market:'Market',browser:'Browser',
  perps:'Perps',defi:'DeFi',rebate:'返佣'};
const names = new Map([...cases,...depositCases,...receiptCases].map(c=>[c.id,c.name]));
const depositIds = new Set([...depositCases,...receiptCases].map(c=>c.id));
const marketCases = cases.filter(c=>c.module==='market');
const marketPerpsCases = [...marketCases,...cases.filter(c=>c.module==='perps')];
const walletCases = new Map(cases.filter(c=>c.module==='wallet').map(c=>[c.id,c]));
const defiCases = cases.filter(c=>c.module==='defi');
const portfolioIds = new Set(defiCases.filter(c=>c.path===positionsPath).flatMap(c=>c.query.networkId));
const walletNetworkIds = new Set(networks.map(n=>n.networkId));
const walletChains = new Set(Array.from(walletCases.values(),walletChain));
const directoryOnlyLightning = networks.filter(n=>n.networkId.startsWith('lightning') && !walletChains.has(n.networkId)).length;
const scheduledCases = [...marketPerpsCases,...scheduledChecks];
const actionCases = [...scheduledCases,...perpsActions];
const actionIds = new Set(perpsActions.map(c=>c.id));
const time = new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'medium',timeZone:'Asia/Shanghai'});
const local = date => time.format(new Date(date));
const count = (rows, key, value) => rows.filter(r=>r[key]===value).length;
const totals = rows => ({total:rows.length,...Object.fromEntries(
  Object.keys(statuses).map(s=>[s,count(rows,'status',s)]))});
const columns = rows => Object.values(totals(rows));
const percent = ({passed,total}) => total ? (100 * passed / total).toFixed(1)+'%' : '—';
const duration = ms => [Math.floor(ms/60000),Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':');
const cell = s => String(s ?? '—').replace(/[\r\n|]/g,' ').replaceAll('<','&lt;').replaceAll('>','&gt;');
const line = (...fields) => '| '+fields.map(cell).join(' | ')+' |';
const group = (rows, key) => Object.entries(Object.groupBy(rows, key));
const envLabel = env => env==='production'?'生产':'测试环境';
const channelName = key => CHANNELS[key]?.displayName ?? CHANNELS[key]?.provider.slice(4) ?? key;
function buildState(row) {
  if (swapScope(row)==='history') return '历史订单状态未知，本轮'+(row.attempts?'仅询价':'未执行')+'，未构建';
  if (row.build==='deduplicated') return '同日防重，仅询价';
  if (row.build==='not-applicable') return '仅询价';
  if (!row.sent) return '未发出';
  if (row.build==='unknown') return '已发出 · 结果未知';
  return '已发出 · '+statuses[row.build]+(row.orderUnknown?'（订单状态未知）':'');
}
const phase = row => row.id==='API-PERPS-024' && row.sourceId==='API-PERPS-018' ? '复用本轮账本'
  : !row.attempts ? '未执行' : row.id==='API-PERPS-020' ? '申请充值地址'
  : row.id==='API-PERPS-021' ? '充值询价与构建' : row.scope!=='swap' ? '查询'
  : swapScope(row)==='history' ? '询价（历史订单未决，未构建）'
  : row.sent ? '构建' : row.lastRoute==='tokens' && row.status==='blocked' ? '查询参考价' : row.quote==='passed' ? '构建前检查' : '询价';

// Describe the evidence behind each assertion without inferring the server's root cause.
function followUp(rows) {
  const tips = [];
  const hit = (id, pattern) => rows.some(r=>r.id===id && r.status!=='passed' && pattern.test(r.reason));
  if (rows.some(r=>r.scope==='swap' && r.sent && r.status==='failed')) {
    tips.push('构建请求已发出。按失败用例的渠道、方向和请求时间核对服务端记录。断言失败不能证明订单未创建，不要补发。');
  }
  if (rows.some(r=>r.reason==='构建返回的交易对、方向或输入金额不一致')) {
    tips.push('本轮构建一致性检查只记录了组合判断。交易方向、网络、代币标识和输入数量中至少一项不匹配，具体字段待核实。');
  }
  if (hit('API-WALLET-004',/缺少.*address/)) {
    tips.push('以太坊账户详情未返回 address。核实该接口是否承诺回显账户地址，目前无法据此确认账户身份。');
  }
  return tips;
}

function validWalletQueue(rows, requests, environment) {
  if (rows.length!==walletCases.size || rows[0].id!=='API-WALLET-001' || rows[1].id!=='API-WALLET-011') return false;
  let offset=0;
  // A directory result belongs to this queue and environment only. Neither an
  // EVM-only listing nor a skipped row's free text can justify an unsent case.
  const unavailable=new Set();
  const fields=['delisted','missingInTest','missingInProduction'];
  for (const row of rows) {
    const tc=walletCases.get(row.id);
    if (!tc || row.scope!=='wallet' || ![0,1].includes(row.attempts)) return false;
    const chain=walletChain(tc);
    // Reapply the runner's exclusion rule to the static request. Partial
    // batches must still have a request for their remaining networks.
    const noTarget=chain ? unavailable.has(unavailableKey(chain)) || !!walletSkipReason(chain)
      : walletBatchQuery(tc.query,unavailable)===null;
    const hasDirectory=fields.some(k=>Object.hasOwn(row,k)) || Object.hasOwn(row,'directoryValid');
    if (!row.attempts) {
      if (Object.hasOwn(row,'walletHealth') || hasDirectory ||
          !(row.status==='blocked' || (row.status==='skipped' && noTarget))) return false;
      continue;
    }
    const main=requests[offset++];
    if (!main || main.route!==row.id || Object.hasOwn(main,'id') || main.walletProbe ||
        (main.method??'GET')!==(tc.method??'GET') || noTarget ||
        (['passed','skipped'].includes(row.status) && main.status!==200)) return false;
    if (hasDirectory) {
      const newNetwork=environment==='production' && row.status==='failed' && row.directoryValid===true;
      if (row.id!=='API-WALLET-011' || main.status!==200 ||
          (!newNetwork && (row.status!=='skipped' || Object.hasOwn(row,'directoryValid'))) ||
          Object.hasOwn(row,environment==='test'?'missingInProduction':'missingInTest')) return false;
      for (const field of fields) {
        if (!Object.hasOwn(row,field)) continue;
        if (!Array.isArray(row[field]) || !row[field].length) return false;
        for (const key of row[field]) {
          if (!walletNetworkIds.has(key) || unavailable.has(unavailableKey(key))) return false;
          unavailable.add(unavailableKey(key));
        }
      }
      // The directory validator requires at least one matching active network.
      if (unavailable.size===walletNetworkIds.size) return false;
    }
    if (Object.hasOwn(row,'walletHealth')) {
      const probe=requests[offset++];
      if (!chain || row.status!=='blocked' || main.status!=='TIMEOUT' || !['passed','failed'].includes(row.walletHealth) ||
          probe?.walletProbe!==true || probe.route!=='API-WALLET-001' || probe.id!==row.id ||
          (probe.method??'GET')!=='GET' || (row.walletHealth==='passed' && probe.status!==200) ||
          (row.walletHealth==='failed' && offset!==requests.length)) return false;
    } else if (['TIMEOUT','NETWORK',401,403,429].includes(main.status)) {
      // Old batches legitimately stop at a timeout without a health check.
      if (row.status!=='blocked' || offset!==requests.length) return false;
    }
  }
  return offset===requests.length;
}

function validDefiQueue(rows,requests) {
  if (rows.length!==defiCases.length) return false;
  // Earn and Wallet can pause independently, including before the first call.
  const stopped=new Set();
  let offset=0, active;
  for (const [i,row] of rows.entries()) {
    const tc=defiCases[i];
    if (row.id!==tc.id || row.scope!=='defi' || ![0,1].includes(row.attempts)) return false;
    const service=tc.service??tc.path.split('/')[1];
    const directory=tc.path===chainsPath;
    const position=tc.path===positionsPath;
    const target=position && positionQuery(tc.query,active);
    if (Object.hasOwn(row,'portfolioNetworks') &&
        (!directory || !row.attempts || !['passed','skipped'].includes(row.status))) return false;
    if (!row.attempts) {
      // A skipped POST needs a validated directory from this run. A partial
      // batch still has a target and must carry its own request trace.
      if (position && active && !target) {
        if (row.status!=='skipped') return false;
        continue;
      }
      if (row.status!=='blocked') return false;
      stopped.add(service);
      continue;
    }
    const request=requests[offset++];
    if (stopped.has(service) || request?.route!==tc.id || Object.hasOwn(request,'id') || request.walletProbe ||
        (request.method??'GET')!==(tc.method??'GET') ||
        (['passed','skipped'].includes(row.status) && request.status!==200)) return false;
    if (directory && ['passed','skipped'].includes(row.status)) {
      active=row.portfolioNetworks;
      if (!Array.isArray(active) || !active.length || new Set(active).size!==active.length ||
          !active.every(id=>portfolioIds.has(id))) return false;
    }
    if (position) {
      if (!target || JSON.stringify(request.portfolioNetworks)!==JSON.stringify([target.networkId].flat())) return false;
    } else if (Object.hasOwn(request,'portfolioNetworks')) return false;
    if (['NETWORK','TIMEOUT',401,403,429].includes(request.status)) {
      if (row.status!=='blocked') return false;
      stopped.add(service);
    }
  }
  return offset===requests.length;
}

function validAddressCoverage(row) {
  return Array.isArray(row.coverage) && row.coverage.length>0 && row.coverage.every(c=>c.status==='passed');
}

function validAction(row,request,rows) {
  if (row.firstReason || row.sourceId) return false;
  if (!request) return row.status==='blocked' && !row.sent && !row.orderUnknown && !row.coverage;
  if (row.sent!==true || typeof row.orderUnknown!=='boolean') return false;
  const passed=id=>rows.some(r=>r.id===id && r.status==='passed');
  if (!['API-PERPS-001','API-PERPS-014','API-PERPS-019'].every(passed)) return false;
  if (row.id==='API-PERPS-020' && !['API-PERPS-005','API-PERPS-006'].some(passed)) return false;
  if (row.coverage!==undefined && (row.id!=='API-PERPS-020' || !Array.isArray(row.coverage) ||
      row.coverage.some(c=>!['passed','failed','skipped'].includes(c.status)))) return false;
  if (['TIMEOUT','NETWORK'].includes(request.status)) return row.status==='blocked' && row.orderUnknown;
  if (!Number.isInteger(request.status) || request.status<100 || request.status>599) return false;
  if (row.status==='passed') {
    return !row.orderUnknown && (row.id!=='API-PERPS-020' || validAddressCoverage(row));
  }
  // Only an explicit rejection establishes a known non-success. An unreadable
  // response or lost outcome record must continue to show an unknown result.
  const denied=[401,403,429].includes(request.status) ||
    (request.status===200 && row.reason.includes('code=20344'));
  return denied ? row.status==='blocked' : row.orderUnknown;
}

function validMarketQueue({scope,rows,requests},withActions) {
  const scheduled=scope==='market-perps-daily';
  const plan=scheduled ? (withActions?actionCases:scheduledCases) : scope==='market'?marketCases:marketPerpsCases;
  if (rows.length!==plan.length) return false;
  let offset=0;
  for (const [i,row] of rows.entries()) {
    const tc=plan[i];
    if (tc.id!==row.id || row.scope!==(tc.module??'perps') || ![0,1].includes(row.attempts)) return false;
    const request=row.attempts ? requests[offset++] : undefined;
    if (row.attempts && (request?.route!==row.id || Object.hasOwn(request,'id') || request.walletProbe ||
        (request.method??'GET')!==(tc.method??'GET') ||
        (['passed','skipped'].includes(row.status) && request.status!==200))) return false;
    if (actionIds.has(row.id)) {
      if (!validAction(row,request,rows)) return false;
    } else if (scheduled && row.id==='API-PERPS-024' && row.sourceId==='API-PERPS-018') {
      // A receipt may be inferred from the ledger only, never a second POST.
      if (request || !['passed','failed','skipped'].includes(row.status) ||
          !rows.some(c=>c.id===row.sourceId && (c.status==='passed' ||
            (c.status==='skipped' && row.status!=='passed')))) return false;
    } else if ((scheduled && row.id==='API-PERPS-024' && row.attempts) ||
        (!row.attempts && row.status!=='blocked' &&
          !(scheduled && row.id==='API-PERPS-023' && row.status==='skipped'))) return false;
  }
  return offset===requests.length;
}

function validSwapQueue({scope,rows,requests,stages}) {
  const sent=requests.filter(q=>q.route==='build-tx');
  if (sent.length!==stages?.buildsSent || new Set(sent.map(q=>q.id)).size!==sent.length ||
      sent.some(q=>!rows.some(r=>r.id===q.id))) return false;
  const recheck=scope==='swap-requote';
  if (recheck && requests.length!==rows.filter(r=>r.attempts).length) return false;
  // Check the raw trace before deriving sent. An interrupted hold may have
  // no request, but a successful quote must have exactly one matching GET.
  const byId=Map.groupBy(requests,q=>q.id);
  return rows.every(r=>{
    const held=r.build==='history-held';
    if (!held && !recheck) return true;
    if (held ? (r.orderUnknown!==true || r.sent!==false) : r.build!=='deduplicated') return false;
    const trace=byId.get(r.id)??[];
    if (trace.length!==r.attempts || r.attempts>1) return false;
    if (!r.attempts) return r.status==='blocked' && r.quote==='not-run';
    return ['quote','quote-events'].includes(trace[0].route) && (trace[0].method??'GET')==='GET' &&
      (r.status===r.quote || (held && r.status==='blocked'));
  });
}

async function currentGroup(dir, key, since, withPerpsActions, file='latest-'+key+'.json') {
  try {
    const raw = JSON.parse(await readFile(join(dir,file),'utf8'));
    const {project,environment,scope,rows,summary,exitCode,requests} = raw;
    const start = Date.parse(raw.startedAt), end = Date.parse(raw.finishedAt);
    if (project!=='3790406' || !['test','production'].includes(environment) || environment+'-'+scope!==key ||
        !(start>=since && end>=start && end<=Date.now()) || !Array.isArray(requests) ||
        !Array.isArray(rows) || !rows.length || new Set(rows.map(r=>r.id)).size!==rows.length) return;
    if (scope==='wallet' && !validWalletQueue(rows,requests,environment)) return;
    if (scope==='defi' && !validDefiQueue(rows,requests)) return;
    const marketGroup=['market','market-perps','market-perps-daily'].includes(scope);
    if (scope==='market-perps-daily' && (raw.withPerpsActions??false)!==withPerpsActions) return;
    if (marketGroup && !validMarketQueue(raw,withPerpsActions)) return;
    if (scope==='perps-deposit' || scope==='perps-orders') {
      const plan=scope==='perps-orders'?[...depositCases.slice(-2),...(rows.length===4?receiptCases:[])]:depositCases;
      const attempted = rows.filter(r=>r.attempts);
      if (rows.length!==plan.length || attempted.length!==requests.length ||
          rows.some((r,i)=>r.id!==plan[i].id || r.scope!=='perps' ||
            ![0,1].includes(r.attempts) || (!r.attempts && !['blocked','skipped'].includes(r.status))) ||
          attempted.some((r,i)=>requests[i].route!==r.id ||
            (scope==='perps-orders' && requests[i].method!==plan.find(tc=>tc.id===r.id)?.method) ||
            (['passed','skipped'].includes(r.status) && requests[i].status!==200))) return;
      const addr=rows.find(r=>r.id==='API-PERPS-020');
      if (addr?.status==='passed' && !validAddressCoverage(addr)) return;
    }
    const valid = rows.every(r=>Object.hasOwn(statuses,r.status) && typeof r.reason==='string' &&
      /^[\w.-]{1,100}$/.test(r.id) && [0,1,2].includes(r.attempts) &&
      (scope==='perps-deposit' || scope==='perps-orders' ? depositIds.has(r.id) :
        marketGroup || (scope==='modules' ? cases.some(c=>c.id===r.id) : r.scope===(scope.startsWith('swap-')?'swap':scope))));
    if (!valid || !Object.keys(statuses).every(s=>summary[s]===count(rows,'status',s)) ||
        exitCode!==(summary.failed?1:summary.blocked||summary.skipped?2:0)) return;
    if (scope.startsWith('swap-') && !validSwapQueue(raw)) return;
    // Borrow requests are sequential but have route names instead of case IDs.
    const failureData=await loadFailures(dir,raw);
    const traces=tracesFor(rows,requests,scope);
    const results = rows.map((row,index)=>{
      const trace = traces[index];
      const last = row.walletHealth ? trace[0] : trace.at(-1);
      const sent=actionIds.has(row.id) ? trace.some(q=>q.route===row.id && q.method==='POST')
        : trace.some(q=>q.route==='build-tx');
      return {...row,environment,failureTraces:failureData.get(row.id),sent,
        portfolioNetworks:last?.portfolioNetworks,
        walletGroup:scope==='wallet' ? walletGroup(walletCases.get(row.id)) : undefined,
        http:last?.status, lastRoute:last?.route, ms:trace.length ? trace.reduce((n,r)=>n+r.ms,0) : '—'};
    });
    const main=requests.filter(q=>!q.walletProbe);
    return {key,start,end,results,exitCode,sourceStartedAt:raw.sourceStartedAt,dailySince:raw.dailySince,
      ...(scope==='wallet'?{directoryOnlyLightning}:{}),
      walletProbes:requests.length-main.length,walletHealthy:count(rows,'walletHealth','passed'),
      requests:main.length,http200:count(main,'status',200)};
  } catch {
    return undefined;
  }
}

// Borrow, Swap and the read-only Market/Perps group have no dailySince.
// A later standalone run can replace latest-*.json. Only restore a unique
// archive from the original window, retaining all the normal report checks.
async function restoreDailyPrefix(dir,groups,since,withPerpsActions) {
  const batch=new Date(since).toISOString();
  const firstTagged=withPerpsActions?2:3;
  const tagged=groups.slice(firstTagged).filter(g=>Date.parse(g?.dailySince)<=g?.start);
  const anchor=tagged.find(g=>g.dailySince===batch);
  // A newer batch can exclude its own results but cannot prove earlier ones.
  const later=Math.min(...tagged.map(g=>Date.parse(g.dailySince)).filter(t=>t>since));
  let next=anchor??{start:later,end:later};
  if (!Number.isFinite(next.start)) return;
  const stamp=ms=>new Date(ms).toISOString().replaceAll(':','-');
  let files;
  for (let i=firstTagged-1;i>=0;i--) {
    const group=groups[i];
    if (!group) continue;
    if (group.start>=next.end && group.end>next.start) {
      // A misdated latest Wallet result must not displace a valid third group.
      // Verify its timestamp against the immutable run before using it as a boundary.
      if (anchor && !files) {
        files=await readdir(dir).catch(()=>[]);
        const archives=files.filter(name=>name.startsWith(anchor.key+'-'+stamp(anchor.start)+'-') &&
          /-[0-9a-f-]{36}\.json$/.test(name));
        if (archives.length!==1) return;
        const original=await currentGroup(dir,anchor.key,since,withPerpsActions,archives[0]);
        if (original?.start!==anchor.start || original.end!==anchor.end || original.dailySince!==batch) return;
      }
      groups[i]=undefined;
      if (!anchor) continue;
      const prefix=group.key+'-';
      const from=prefix+stamp(since), to=prefix+stamp(next.start);
      const matches=files.filter(file=>file.startsWith(prefix) && file>=from &&
        file.slice(0,to.length)<=to && /-[0-9a-f-]{36}\.json$/.test(file));
      if (matches.length!==1) continue;
      const prior=await currentGroup(dir,group.key,since,false,matches[0]);
      if (!prior || prior.end>next.start || prior.dailySince!==undefined ||
          !matches[0].startsWith(prefix+stamp(prior.start)+'-')) continue;
      groups[i]=prior;
    }
    next=groups[i];
  }
}

// Reconcile only the current batch's unattempted, journal-protected IDs.
// Keep both original files and both command exit codes for audit.
function mergeRefresh(panel,refresh) {
  if (!panel || !refresh || Date.parse(refresh.sourceStartedAt)!==panel.start || refresh.start<panel.end) return false;
  const targets=panel.results.filter(r=>r.status==='blocked' && !r.attempts &&
    !r.sent && !r.orderUnknown && r.reason==='当日已记录构建请求，防止重复提交');
  const rows=new Map(refresh.results.map(r=>[r.id,r]));
  if (!targets.length || rows.size!==targets.length || targets.some(r=>rows.get(r.id)?.channel!==r.channel)) return false;
  panel.results=panel.results.map(r=>rows.get(r.id)??r);
  refresh.results=[];
  return true;
}

function summarize(groups,missing,since) {
  const all = groups.flatMap(g=>g.results);
  const notes = all.filter(r=>r.id==='BORROW-COVERAGE'||r.id.endsWith('-runner'));
  const rows = all.filter(r=>!notes.includes(r));
  const counts = totals(rows);
  const start = groups.length ? Math.min(...groups.map(g=>g.start)) : since;
  const end = groups.length ? Math.max(...groups.map(g=>g.end)) : since;
  return {groups,missing,notes,rows,counts,start,end};
}

function mergeOrderCheck(main,check) {
  if (!main || !check || Date.parse(check.sourceStartedAt)!==main.start || check.start<main.end) return false;
  const orders = new Map(check.results.slice(0,2).filter(r=>r.attempts).map(r=>[r.id,r]));
  if (!orders.size) return false;
  main.results=main.results.map(r=>{
    const fresh=orders.get(r.id);
    if (!fresh) return r;
    return {...fresh,firstReason:r.reason,orderRechecked:true};
  });
  check.results=check.results.slice(2);
  return true;
}

function renderMarkdown({groups,missing,notes,rows,counts,start,end}) {
  const wallet=groups.find(g=>g.key==='test-wallet'||g.key==='production-wallet');
  const output=['# OneKey 接口测试报告 · '+local(start).slice(0,10),'',
    '项目 3790406　·　上海时间 '+local(start)+' 至 '+local(end)+'　·　总耗时 '+duration(end-start),''];
  if (counts.total) {
    const requests=groups.reduce((n,g)=>n+g.requests,0);
    const success=groups.reduce((n,g)=>n+g.http200,0);
    output.push('**'+counts.total+' 条用例，'+counts.passed+' 条通过，'+counts.failed+' 条失败，'+counts.skipped+
      ' 条跳过，'+counts.blocked+' 条阻塞。** 共发出 '+requests+' 次'+(wallet?'业务':'')+'请求，其中 '+success+' 次返回 HTTP 200。','');
    if (wallet?.walletProbes) {
      output.push('额外健康检查 '+wallet.walletProbes+' 次，通过 '+wallet.walletHealthy+' 次，单独统计。','');
    }
  }
  if (missing.length) output.push('> **报告不完整**　以下范围本轮无有效结果，未引用历史记录。'+missing.join('、'),'');
  for(const note of notes) output.push('> '+cell(note.id)+'　'+cell(note.reason),'');
  const table=(headers,lines)=>output.push(line(...headers),line(...headers.map(()=> '---')),...lines,'');
  output.push('## 执行概览','');
  table(['环境','模块','用例','通过','失败','跳过','阻塞','通过率'],[
    ...group(rows,r=>r.scope).map(([scope,list])=>line(envLabel(list[0].environment),
      modules[scope],...columns(list),percent(totals(list)))),
    line('**合计**','',...columns(rows),percent(counts)),
  ]);
  output.push('通过率按通过数除以本轮用例总数计算，包含跳过和阻塞项。本轮有 '+
    rows.filter(r=>!r.attempts && (r.scope==='wallet' || r.status==='blocked')).length+' 条未执行。每个 ID 只计一次。','');
  const tips = followUp(rows);
  if (tips.length) output.push('## 需要核实的事项','',...tips.map(tip=>'- '+tip),'');
  if (groups.some(g=>g.key==='production-market-perps-daily') && rows.some(r=>actionIds.has(r.id))) {
    const {metrics,warning}=perpsActionSummary(rows,statuses);
    output.push('## Perps 充值操作','',...metrics.map(item=>'- '+item),'');
    if (warning) output.push('> '+warning,'');
  }
  const retry=rows.filter(r=>r.firstReason);
  if(retry.length) {
    output.push('## 首次异常与复查','');
    table(['用例 ID','首次异常','最终状态','复查结果'],retry.map(r=>line(r.id,r.firstReason,statuses[r.status],r.reason)));
  }
  const swap=rows.filter(r=>r.scope==='swap');
  if (swap.length) {
    const {planned,refreshed,history,conditional,sent,warning}=swapBreakdown(swap);
    const quoted=swap.filter(r=>r.attempts);
    const blocked=quoted.filter(r=>r.quote==='blocked' || (r.quote==='not-run' && r.status==='blocked')).length;
    output.push('## 生产 Swap','',
      '询价实际执行 '+quoted.length+' 条，通过 '+count(quoted,'quote','passed')+
      '，失败 '+count(quoted,'quote','failed')+'，跳过 '+count(quoted,'quote','skipped')+
      '，阻塞 '+blocked+'。按计划仅询价 '+planned.length+' 条。','',
      '**构建已发出 '+sent.length+' 次**，通过 '+count(sent,'build','passed')+'，失败 '+count(sent,'build','failed')+
      '，跳过 '+count(sent,'build','skipped')+'，阻塞 '+count(sent,'build','blocked')+
      '，结果未知 '+count(sent,'build','unknown')+'。构建可能创建真实订单，未签名、支付或广播。','');
    if (refreshed.length) output.push('**同日防重**　'+refreshed.length+' 条按本轮询价结果单独统计。询价通过 '+
      count(refreshed,'status','passed')+' 条，失败 '+count(refreshed,'status','failed')+' 条，跳过 '+
      count(refreshed,'status','skipped')+' 条，阻塞 '+count(refreshed,'status','blocked')+
      ' 条。这些用例只复查报价，未重发构建。前一轮的构建结果不计入本轮。','');
    if (warning) output.push('> **'+warning+'** 已计入上面的统计。','');
    table(['渠道','用例','通过','失败','跳过','阻塞','询价通过','同日防重','历史订单未决','构建发出','构建通过'],
      group(swap,r=>r.channel).map(([channel,list])=>{
        const channelStats=swapBreakdown(list);
        return line(channelName(channel),...columns(list),count(list,'quote','passed'),
          channelStats.refreshed.length,channelStats.history.length,channelStats.sent.length,count(channelStats.sent,'build','passed'));
      }));
    if (refreshed.length || history.length) {
      output.push('### 按实际执行范围统计','');
      const groupsByScope = [
        ['面板原定仅询价',planned],
        ['当日已构建，仅复查询价',refreshed],
        ...(history.length ? [['历史订单未决，未构建',history]] : []),
        ['按面板询价和条件构建',conditional],
      ];
      table(['本轮范围','用例','通过','失败','跳过','阻塞','构建发出'],groupsByScope.map(([name,list])=>
        line(name,...columns(list),count(list,'sent',true))));
    }
  }
  for (const state of ['failed','skipped','blocked']) {
    const list=rows.filter(r=>r.status===state);
    output.push('## '+statuses[state]+' · '+list.length+' 条','');
    if(!list.length) { output.push('无。',''); continue; }
    const reasons=group(list,r=>phase(r)+' · '+r.reason).sort((a,b)=>b[1].length-a[1].length);
    for(const [reason,items] of reasons) {
      const sources = group(items,r=>r.channel?channelName(r.channel):modules[r.scope])
        .map(([name,list])=>cell(name)+' '+list.length).join('、');
      output.push('- '+cell(reason)+'（'+items.length+' 条）　'+sources);
    }
    output.push('');
    table(['环境','用例 ID','渠道或场景','阶段','末次请求','构建','原因','面板判定原文（脱敏）'],
      reasons.flatMap(([,items])=>items.map(r=>line(envLabel(r.environment),r.id,
        r.channel?channelName(r.channel):names.get(r.id)??modules[r.scope],phase(r),r.http,
        r.scope==='swap'?buildState(r):'—',r.reason,r.panelReason))));
  }
  output.push('## 通过明细','','耗时为该用例全部接口请求耗时之和，单位为毫秒。','');
  table(['环境','用例 ID','渠道或场景','耗时','结果'],rows.filter(r=>r.status==='passed').map(r=>
    line(envLabel(r.environment),r.id,r.channel?channelName(r.channel):names.get(r.id)??modules[r.scope],r.ms,
      r.scope==='swap' && swapScope(r)==='history' && !r.reason.includes('历史订单') ? buildState(r)+'。'+r.reason : r.reason)));
  output.push('## 本轮记录','');
  table(['范围','开始时间（上海）','耗时','退出码'],groups.map(g=>line(g.key,local(g.start),duration(g.end-g.start),g.exitCode)));
  if (groups.some(g=>g.key==='production-swap-requote')) {
    output.push('swap-panel 首次扫描时，已登记当日构建请求的用例标为防重阻塞。上表保留原命令退出码，报告正文以本轮 swap-requote 的实际结果替换相应的防重占位记录。','');
  }
  output.push('退出码 0 表示全部通过，1 代表存在失败，2 代表有跳过或阻塞且没有失败。','');
  return output.join('\n');
}

async function publish(file,content) {
  const temp=file+'.'+randomUUID()+'.tmp';
  await writeFile(temp,content,{mode:0o600,flag:'wx'});
  await rename(temp,file);
  return file;
}

export async function writeReport({since,includeModules=false,productionModules=false,withRequotes=false,
  details=false,preview=false,wallet=false,productionWallet=false,market=false,marketPerps=false,dailyMarketPerps=false,withMarketPerps=false,withWallet=false,
  withDefi=false,withPerpsActions=false,perpsDeposit=false,orderCheck=false,dir=join(shared,'results/api/daily'),
  outputDir=join(shared,'reports/api')}) {
  const timeLimit=Date.parse(since);
  if (!Number.isFinite(timeLimit) || timeLimit>Date.now() || !/T.*(Z|[+-]\d\d:\d\d)$/.test(since)) {
    throw new Error('需要本轮启动前记录的带时区时间');
  }
  if (withWallet && !withMarketPerps) throw new Error('每日 Wallet 需与 --with-market-perps 一起汇总');
  if (withDefi && !withWallet) throw new Error('每日 DeFi 需与 --with-market-perps --with-wallet 一起汇总');
  if (typeof withPerpsActions!=='boolean' || (withPerpsActions && !withMarketPerps && !dailyMarketPerps)) {
    throw new Error('Perps 充值操作只适用于每日 Market 与 Perps 报告');
  }
  const single=[wallet,productionWallet,market,marketPerps,dailyMarketPerps,perpsDeposit].filter(Boolean);
  if (single.length>1 || (single.length && (includeModules || productionModules || withRequotes || withMarketPerps))) {
    throw new Error('专项报告不能混入其他范围');
  }
  const keys=wallet?['test-wallet']:productionWallet?['production-wallet']:market?['production-market']:
    perpsDeposit?['production-perps-deposit']:marketPerps?['production-market-perps']:
    dailyMarketPerps?['production-market-perps-daily']:['production-borrow','production-swap-panel'];
  if (withMarketPerps) {
    if (includeModules || productionModules) throw new Error('每日组合不能与其他追加模块重复统计');
    keys.push('production-market-perps-daily');
    if (withWallet) keys.push('production-wallet');
    if (withDefi) keys.push('production-defi');
  }
  if (orderCheck && !perpsDeposit) throw new Error('订单复查仅用于充值专项');
  if (orderCheck) keys.push('production-perps-orders');
  if(includeModules && productionModules) throw new Error('不能合并不同环境的追加模块');
  if(productionModules) keys.push('production-modules');
  if(includeModules) keys.push('test-modules');
  if(withRequotes) keys.push('production-swap-requote');
  const groups=await Promise.all(keys.map(key=>currentGroup(dir,key,timeLimit,withPerpsActions)));
  if (withMarketPerps) await restoreDailyPrefix(dir,groups,timeLimit,withPerpsActions);
  // A standalone run may have overwritten a latest file. Never let it stand
  // in for the tagged run in a combined report, especially for real actions.
  const tagged=withPerpsActions?['production-market-perps-daily']:[];
  if (withWallet) tagged.push('production-wallet','production-defi');
  for (const key of tagged) {
    const index=keys.indexOf(key);
    const current=groups[index];
    if (!current) continue;
    const untaggedSingle=dailyMarketPerps && current.dailySince===undefined && current.start===timeLimit;
    if ((!untaggedSingle && current.dailySince!==new Date(timeLimit).toISOString()) ||
        groups.slice(0,index).some(g=>g && g.end>current.start)) groups[index]=undefined;
  }
  if (orderCheck && !mergeOrderCheck(groups[0],groups[1])) groups[1]=undefined;
  if (withRequotes && !mergeRefresh(groups[keys.indexOf('production-swap-panel')],groups.at(-1))) groups[groups.length-1]=undefined;
  const missing=keys.filter((_,i)=>!groups[i]);
  const report={...summarize(groups.filter(Boolean),missing,timeLimit),withPerpsActions};
  const html=await renderOverview(report,{names,modules,statuses,local,totals,channelName,envLabel,phase});
  await mkdir(outputDir,{recursive:true,mode:0o700});
  const batch=local(timeLimit).replace(' ','-').replaceAll(':','')+'-'+String(timeLimit%1000).padStart(3,'0');
  const suffix=wallet?'-wallet-test':productionWallet?'-wallet-production':market?'-market':
    orderCheck?'-perps-orders':perpsDeposit?'-perps-deposit':marketPerps?'-market-perps':
    dailyMarketPerps?'-market-perps-daily':withDefi?'-daily-defi':withWallet?'-daily-wallet':withMarketPerps?'-daily-full':productionModules?'-production':includeModules?'-with-test':'-daily';
  const base=join(outputDir,'report-'+batch+suffix+(withPerpsActions?'-perps-actions':''));
  const file=await publish(base+'.html',html);
  const result={file,counts:report.counts,missing};
  if (details) result.detailFile=await publish(base+'.details.md',renderMarkdown(report));
  if (preview) {
    try {
      result.preview=await publish(base+'.png',await capturePreview(html));
    } catch {
      result.previewError='预览图生成失败，请打开本轮 HTML 报告';
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [flag,since,...rest]=process.argv.slice(2);
    if(flag!=='--since'||new Set(rest).size!==rest.length||
      rest.some(s=>!['--with-test-modules','--with-production-modules','--with-market-perps','--with-wallet','--with-defi','--with-perps-actions','--with-requotes','--details','--preview','--wallet','--production-wallet','--market','--market-perps','--market-perps-daily','--perps-deposit','--with-order-check'].includes(s))) throw new Error();
    const result=await writeReport({since,includeModules:rest.includes('--with-test-modules'),
      productionModules:rest.includes('--with-production-modules'),withMarketPerps:rest.includes('--with-market-perps'),
      withPerpsActions:rest.includes('--with-perps-actions'),
      withWallet:rest.includes('--with-wallet'),withDefi:rest.includes('--with-defi'),withRequotes:rest.includes('--with-requotes'),
      details:rest.includes('--details'),preview:rest.includes('--preview'),marketPerps:rest.includes('--market-perps'),
      wallet:rest.includes('--wallet'),productionWallet:rest.includes('--production-wallet'),
      market:rest.includes('--market'),dailyMarketPerps:rest.includes('--market-perps-daily'),
      perpsDeposit:rest.includes('--perps-deposit'),orderCheck:rest.includes('--with-order-check')});
    console.log(JSON.stringify(result));
    if(result.missing.length) process.exitCode=2;
  } catch {
    console.error('无法生成报告，请检查目录和参数 --since <ISO时间> [--wallet|--production-wallet|--market|--perps-deposit|--market-perps|--market-perps-daily [--with-perps-actions]|--with-market-perps [--with-perps-actions] [--with-wallet [--with-defi]]|--with-production-modules|--with-test-modules] [--with-requotes] [--preview] [--details]');
    process.exitCode=2;
  }
}
