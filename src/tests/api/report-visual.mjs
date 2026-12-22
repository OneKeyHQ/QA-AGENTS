// Offline only. Each count comes from the already reconciled batch, never a second request.
import { readFile } from 'node:fs/promises';
import { needsEvidence } from './failure-evidence.mjs';
import { positionRequest } from './modules/wallet-defi.mjs';

const escape = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const states = ['passed','skipped','failed','blocked'];
const skipLabels = new Map([
  ['公开持币人榜单为空，未核验持币量和占比','公开持币人榜单为空'],
  ['测试账户持仓列表为空，未核验具体仓位','测试账户无持仓记录'],
  ['报价列表未命中目标渠道','报价未包含目标渠道'],
  ['目标渠道返回错误，未获得有效报价','目标渠道返回错误'],
  ['卖出法币价值低于买入法币价值，未发起构建','卖出估值低于买入估值'],
  ['渠道不支持该交易对','渠道不支持交易对'],
]);
const scopes = {
  'test-wallet':'Wallet 测试环境多网络账户查询',
  'production-wallet':'Wallet 生产环境多网络账户查询',
  'production-defi':'DeFi 收益与钱包持仓',
  'production-perps-deposit':'Perps 账户历史与充值',
  'production-perps-orders':'充值订单复查',
  'production-market-perps':'Market 与 Perps',
  'production-market':'Market 行情',
  'production-market-perps-daily':'Market 与 Perps 每日巡检',
  'production-borrow':'Borrow', 'production-swap-panel':'Swap',
  'production-modules':'生产追加模块', 'test-modules':'测试环境追加模块',
  'production-swap-requote':'Swap 同日复查',
};
const rank = (rows,key) => Array.from(Map.groupBy(rows,key),([label,items])=>({label,n:items.length}))
  .sort((a,b)=>b.n-a.n);
const reason = row => row.reason.trim() || '未提供具体原因';

// Legacy runs blocked unresolved orders before quoting. Only this batch's
// build trace can make a row a new dispatch, even if orderUnknown is set.
export function swapScope(row) {
  if (row.sent) return 'conditional';
  if (row.build==='history-held' || row.orderUnknown) return 'history';
  if (row.build==='deduplicated') return 'refreshed';
  if (row.build==='not-applicable') return 'planned';
  return 'conditional';
}

export function swapBreakdown(swap) {
  const {planned=[],refreshed=[],history=[],conditional=[]}=Object.groupBy(swap,swapScope);
  const sent=conditional.filter(r=>r.sent);
  const unknown=sent.filter(r=>r.orderUnknown || r.build==='unknown').length;
  const warnings=[];
  if (history.length) {
    const quoted=history.filter(r=>r.attempts).length;
    const unrun=history.length-quoted;
    const scope=[quoted && '仅询价 '+quoted+' 条',unrun && '未执行 '+unrun+' 条'].filter(Boolean);
    warnings.push('历史订单状态未知 '+history.length+' 条。本轮'+scope.join('，')+'，均未构建。');
  }
  if (unknown) warnings.push('本轮已发出的构建中，'+unknown+' 条订单状态未知。');
  const warning=warnings.length ? warnings.join('')+'请核实原订单，禁止补发构建。' : '';
  return {planned,refreshed,history,conditional,sent,warning};
}

// Only use the two verified POST records. Neither a reused prerequisite nor
// a previous order is a new request. Labels in the shareable summary are fixed.
export function perpsActionSummary(rows,statuses) {
  const metrics=[],unknown=[];
  for (const [id,label] of [['API-PERPS-020','申请地址'],['API-PERPS-021','询价与构建']]) {
    const row=rows.find(r=>r.id===id);
    if (!row) continue;
    const priorUnknown=!row.sent && /结果未知|防重记录异常/.test(row.reason);
    const state=row.orderUnknown?'结果未知':priorUnknown?'前次结果待核实':
      !row.sent && row.reason.includes('当日已有操作记录')?'同日防重':statuses[row.status];
    metrics.push('Perps '+label+' '+Number(row.sent)+' 次 · '+state);
    if (row.orderUnknown || priorUnknown) unknown.push(label);
  }
  const warning=unknown.length ? 'Perps '+unknown.join('、')+'结果未知。未重试，核实原操作前禁止补发。' : '';
  return {metrics,warning};
}

// Wallet's validators require code === 0 before passing or skipping empty
// results. A failed field assertion can still have a successful envelope.
function walletBusinessSuccess(row) {
  if (!row.attempts || row.http!==200) return false;
  if (row.status==='passed' || row.status==='skipped') return true;
  const raw=row.failureTraces?.[0]?.body;
  if (!raw) return false;
  try { return JSON.parse(raw)?.code===0; } catch { return false; }
}

function distribution(counts,statuses) {
  const {total}=counts;
  let offset=0;
  const arcs=[],legend=[];
  for (const key of states) {
    const n=counts[key], share=total ? 100*n/total : 0;
    const percent=total ? share.toFixed(1)+'%' : '—';
    if (n) {
      arcs.push(`<circle class="${key}" cx="60" cy="60" r="53" pathLength="100"
        stroke-dasharray="${share} ${100-share}" stroke-dashoffset="${-offset}"/>`);
      offset+=share;
    }
    legend.push(`<li class="${key}"><i></i>${statuses[key]}<strong>${n}</strong><span>${percent}</span></li>`);
  }
  const description=states.map(key=>statuses[key]+' '+counts[key]+' 条').join('，');
  return `<section><h2>执行结果</h2>
    <div class="distribution"><div class="ring">
      <svg viewBox="0 0 120 120" role="img" aria-label="${description}">
        <circle cx="60" cy="60" r="53" class="track"/>${arcs.join('')}
      </svg>
      <div><b>${total}</b><span>用例总数</span></div>
    </div><ul class="legend">${legend.join('')}</ul></div>
  </section>`;
}

function skipChart(rows) {
  const skips=rows.filter(r=>r.status==='skipped');
  const ranked=rank(skips,r=>{
    if (r.id==='API-MARKET-005' && r.reason==='本次无可核验数据') return '公开持币人榜单为空';
    return reason(r);
  });
  if (ranked.length>6) {
    const tail=ranked.splice(5);
    ranked.push({label:'其他原因',n:tail.reduce((sum,item)=>sum+item.n,0)});
  }
  const max=Math.max(1,...ranked.map(item=>item.n));
  const bars=ranked.map(({label,n})=>`<li>
    <span>${escape(skipLabels.get(label)??label)}</span>
    <div aria-hidden="true"><i style="width:${100*n/max}%"></i></div><strong>${n}</strong>
  </li>`);
  return `<section class="reasons"><h2>跳过原因</h2>${bars.length
    ? `<ul>${bars.join('')}</ul>` : `<p>${rows.length?'本轮无跳过项':'无有效结果'}</p>`}</section>`;
}

// Keep a small number of distinct actionable reasons visible even on a mass failure.
function issues(rows,{modules,names,channelName,statuses,envLabel},mixed) {
  const content=[];
  const walletPrefix=rows.every(r=>r.walletGroup)?'':'Wallet · ';
  for (const state of ['failed','blocked']) {
    const records=rows.filter(r=>r.status===state);
    if (!records.length) continue;
    if (state==='blocked' && records.every(r=>r.walletGroup)) {
      const groups=rank(records,r=>{
        if (!r.attempts) return '未发送';
        if (r.http==='TIMEOUT' || r.failureTraces?.[0]?.status==='TIMEOUT') return '已发出后超时';
        return reason(r);
      });
      const summary=groups.map(g=>escape(g.label)+' '+g.n+' 项').join(' · ');
      content.push(`<section class="notice blocked"><b>阻塞 ${records.length} 项</b><div>${walletPrefix}${summary}</div></section>`);
      continue;
    }
    const grouped=rank(records,r=>{
      if (r.walletGroup) return walletPrefix+reason(r);
      if (r.scope==='defi' && !r.attempts) return 'DeFi · '+reason(r);
      const label=r.channel ? channelName(r.channel) : names.get(r.id);
      const source=[mixed && envLabel(r.environment),modules[r.scope],label].filter(Boolean).join(' · ');
      const message=r.id==='API-WALLET-004' && r.http===200 &&
        r.reason==='账户详情缺少客户端要求的 address，无法核对账户身份'
        ? '请求成功，响应未返回客户端类型要求的 address' : reason(r);
      return source+'　'+message;
    });
    const lines=grouped.slice(0,2).map(({label,n})=>escape(label)+(n>1?' × '+n:''));
    if (grouped.length>2) lines.push('另有 '+(grouped.length-2)+' 组，详见报告汇总');
    content.push(`<section class="notice ${state}"><b>${statuses[state]} ${records.length} 项</b><div>${lines.join('<br>')}</div></section>`);
  }
  return content.join('');
}

// Only the already redacted trace fields belong in the report. Keep response
// text verbatim, including non-JSON errors and large numeric literals.
function traceStatus(status,ms) {
  const result=/^[1-5]\d{2}$/.test(status) ? 'HTTP '+status : status || '未记录 HTTP 状态';
  return escape(result)+(Number.isFinite(ms) && ms>=0 ? ' · '+ms+' ms' : '');
}

function traceBlock(trace,index,traces) {
  const {method,path,query,status,ms,body,note}=trace;
  const withProbe=traces.length===2 && traces[1].path==='/wallet/v1/health';
  const title=withProbe ? (index===0?'原业务请求':'额外健康检查') : traces.length>1 ? '第 '+(index+1)+' 次请求' : '请求';
  const params=query && typeof query==='object' ? JSON.stringify(query,null,2) : '未保存请求参数';
  const content=typeof body==='string' && body.length
    ? `<pre><code>${escape(body)}</code></pre>`
    : body==='' ? '<p>响应体为空</p>' : note ? '' : '<p>未保存响应原文</p>';
  return `<section class="failure-trace">
    <h3>${title} · ${traceStatus(status,ms)}</h3>
    <code>${escape(method)} ${escape(path)}</code>
    <h4>请求参数（脱敏）</h4><pre><code>${escape(params)}</code></pre>
    <h4>服务端响应原文（脱敏）</h4>${content}
    ${note?`<p class="trace-note">${escape(note)}</p>`:''}
  </section>`;
}

// Explain the actual assertion without re-evaluating a response or inferring a root cause.
export function expectedResult(row) {
  if (row.expected) return row.expected;
  if (row.id==='API-PERPS-020') return 'HTTP 200、业务码 0，收款账户与目标一致，支持目录中的各来源链均能匹配有效充值地址';
  if (row.id==='API-PERPS-021') return 'HTTP 200、业务码 0，报价资产、金额、渠道与构建交易结构有效，不签名或提交交易';
  if (row.id === 'API-DEFI-005') return 'HTTP 200、业务码 0，支持网络目录与已登记的单链和所有网络分批范围一致';
  if (positionRequest(row.id)) {
    return 'HTTP 200、业务码 0，持仓查询成功、无降级或漏查。核对网络、账户、资产金额、协议汇总和 DeBank 来源';
  }
  if (row.scope==='swap') {
    if (row.sent) return '构建返回 HTTP 200、业务码 0，并满足该渠道的面板断言';
    if (row.reason.includes('quoteResultCtx')) return '目标渠道返回面板要求的 quoteResultCtx';
    return '询价满足当前渠道的面板断言';
  }
  return 'HTTP 200、业务码 0，返回数据满足该场景的字段和业务校验';
}

export function failureDetails(rows,{modules,names,channelName,envLabel,phase}) {
  const failures=rows.filter(needsEvidence);
  if (!failures.length) return '';
  const items=failures.map(r=>{
    const label=r.channel ? channelName(r.channel) : names.get(r.id);
    const title=[modules[r.scope],label,r.id].filter(Boolean).join(' · ');
    const traces=Array.isArray(r.failureTraces) ? r.failureTraces : [];
    const evidence=traces.length ? traces.map(traceBlock).join('') :
      `<p class="trace-note">${traceStatus(r.http,r.ms)} · 本次执行未保存响应原文</p>`;
    return `<details class="failure-case"><summary>${escape(title)}</summary>
      <dl><dt>环境与阶段</dt><dd>${escape(envLabel(r.environment))} · ${escape(phase?.(r) ?? '阶段未记录')}</dd>
      <dt>预期结果</dt><dd>${escape(expectedResult(r))}</dd>
      <dt>${r.status==='blocked'?'阻塞原因':'失败原因'}</dt><dd>${escape(reason(r))}</dd>
      ${r.firstReason?`<dt>首次异常</dt><dd>${escape(r.firstReason)}</dd>`:''}
      ${r.panelReason?`<dt>面板原文</dt><dd>${escape(r.panelReason)}</dd>`:''}</dl>
      ${evidence}</details>`;
  });
  const label=failures.some(r=>r.status==='blocked') ? '失败与阻塞详情' : '失败详情';
  return `<details class="failures"><summary>${label} · ${failures.length} 项</summary>${items.join('')}</details>`;
}

function breakdown(rows,helpers,swap) {
  const {modules,totals,envLabel,statuses}=helpers;
  const wallet=rows.length && rows.every(r=>r.walletGroup);
  const modulesList=Array.from(Map.groupBy(rows,r=>wallet?r.walletGroup:r.scope),([key,items])=>{
    const counts=totals(items);
    return `<tr><th scope="row">${wallet?'':envLabel(items[0].environment)+' · '}${escape(modules[key]??key)}</th>
      <td>${counts.total}</td>${states.map(s=>`<td>${counts[s]}</td>`).join('')}</tr>`;
  });
  const table=`<table><thead><tr><th>${wallet?'查询类型':'环境与模块'}</th><th>总数</th>${states.map(s=>`<th>${statuses[s]}</th>`).join('')}</tr></thead>
    <tbody>${modulesList.join('')}</tbody></table>`;
  const causes=[];
  if (swap) {
    const {planned,refreshed,history,conditional,sent}=swap;
    const builds=[...states,'unknown'].map(key=>
      (statuses[key]??'结果未知')+' '+sent.filter(r=>r.build===key).length);
    const held=history.length ? '，历史订单未决 '+history.length+' 条' : '';
    causes.push('<h3>Swap 执行范围</h3>',
      `<p>原定仅询价 ${planned.length} 条，按条件构建 ${conditional.length} 条，同日防重 ${refreshed.length} 条${held}。</p>`,
      `<p>构建已发出 ${sent.length} 次，${builds.join('，')}。构建通过不代表成交。</p>`);
  }
  for (const state of ['failed','blocked','skipped','retry']) {
    const list=rows.filter(r=>state==='retry' ? r.firstReason : r.status===state);
    if (!list.length) continue;
    const groups=rank(list,r=>{
      if (state==='retry') return r.firstReason+' → '+statuses[r.status];
      if (r.walletGroup && (state==='blocked'||state==='failed')) {
        const sent=state==='blocked' ? (r.attempts?'已发出 · ':'未发送 · ') : '';
        return (wallet?'':'Wallet · ')+sent+reason(r);
      }
      return reason(r);
    });
    const title=state==='retry'?'首次异常与复查':statuses[state]+'原因';
    causes.push(`<h3>${title}</h3>`+groups.map(g=>`<p>${escape(g.label)} · ${g.n} 条</p>`).join(''));
  }
  return `<details><summary>查看${wallet?'查询类型':'模块'}统计与原因汇总</summary>${table}${causes.join('')}</details>`;
}

function depositDetails(rows,{names,statuses}) {
  const items=rows.map(row=>`<tr><th scope="row">${escape(names.get(row.id))}</th><td>${escape(statuses[row.status])}</td><td>${row.orderRechecked?'复查 · ':''}${escape(row.reason)}${row.orderRechecked?'<br>首轮 · '+escape(row.firstReason):''}</td></tr>`);
  const coverage=rows.find(row=>row.id==='API-PERPS-020')?.coverage ?? [];
  const networks=Array.from(Map.groupBy(coverage,c=>JSON.stringify([c.chainType,c.chainId])),([,group])=>{
    const first=group[0];
    const tokens=group.map(c=>escape(c.symbol)+(c.status==='passed'?'':'（'+escape(c.reason)+'）'));
    return `<tr><th scope="row">${escape(first.network)} · ${escape(first.chainType)}</th><td>${group.filter(c=>c.status==='passed').length} / ${group.length}</td><td>${tokens.join('、')}</td></tr>`;
  });
  return `<details class="deposit"><summary>账户历史与充值明细</summary>
    <table><thead><tr><th>检查项</th><th>结果</th><th>说明</th></tr></thead><tbody>${items.join('')}</tbody></table></details>`+
    (networks.length ? `<details class="deposit"><summary>Unifold 地址核对 · ${networks.length} 个网络，${coverage.length} 个组合</summary>
    <p>同链类型复用返回的钱包。仅校验地址匹配与格式，未向地址转账。</p>
    <table><thead><tr><th>网络与链类型</th><th>通过</th><th>来源代币</th></tr></thead><tbody>${networks.join('')}</tbody></table></details>` : '');
}

export async function renderOverview(report,helpers) {
  const {groups,missing,notes,rows,counts,start,end}=report;
  const {local,statuses}=helpers;
  const styles=await readFile(new URL('./report-visual.css',import.meta.url),'utf8');
  const envs=new Set(groups.map(g=>g.key.split('-')[0]));
  const environment=envs.size>1?'生产 + 测试环境':envs.has('test')?'测试环境':'生产环境';
  const date=local(start), finish=local(end);
  const range=groups.length ? date+' – '+(finish.startsWith(date.slice(0,10))?finish.slice(11):finish) : '无有效结果';
  const requests=groups.reduce((n,g)=>n+g.requests,0);
  const ok=groups.reduce((n,g)=>n+g.http200,0);
  const walletGroup=groups.find(g=>g.key==='test-wallet' || g.key==='production-wallet');
  const wallet=groups.length===1 && !missing.length && walletGroup;
  const requestSummary=wallet ? `业务请求 ${requests} 次 · HTTP 200 ${ok} 次 · 已确认业务码 0 共 ${rows.filter(walletBusinessSuccess).length} 次`+
    (wallet.walletProbes ? `　额外健康检查 ${wallet.walletProbes} 次 · 通过 ${wallet.walletHealthy} 次` : '')
    : `${new Set(rows.map(r=>r.scope)).size} 个模块　·　HTTP 200　${ok} / ${requests}`;
  const swapRows=rows.filter(r=>r.scope==='swap');
  const swap=swapRows.length ? swapBreakdown(swapRows) : null;
  const unrun=rows.filter(r=>!r.attempts && r.status==='blocked').length;
  const alerts=[];
  if (missing.length) alerts.push('报告不完整，以下范围无有效结果　'+missing.map(key=>
    key==='production-market-perps-daily' && report.withPerpsActions ? 'Market 与 Perps（含充值操作，禁止补发）' : scopes[key]).join('、'));
  if (swap?.warning) alerts.push(swap.warning);
  if (unrun && !wallet) alerts.push(unrun+' 条未执行，已计入阻塞。');
  for (const note of notes) alerts.push(reason(note));
  const metrics=[];
  if (walletGroup && !wallet) {
    const entries=rows.filter(r=>r.scope==='wallet');
    metrics.push('Wallet 通过 '+entries.filter(r=>r.status==='passed').length+' / '+entries.length);
    if (walletGroup.walletProbes) metrics.push('额外健康检查 '+walletGroup.walletProbes+' 次，通过 '+walletGroup.walletHealthy+' 次');
  }
  if (groups.some(g=>g.key==='production-defi')) {
    const entries=helpers.totals(rows.filter(r=>r.scope==='defi'));
    metrics.push('DeFi 通过 '+entries.passed+' / '+entries.total);
  }
  if (wallet) {
    const checks=rows.filter(r=>r.walletGroup==='地址校验');
    metrics.push('地址校验已执行 '+checks.filter(r=>r.attempts).length+' / '+checks.length+' 链',
      '校验通过 '+checks.filter(r=>r.status==='passed').length+' 链');
    if (wallet.directoryOnlyLightning) metrics.push(wallet.directoryOnlyLightning+' 条闪电网络仅核对目录');
  }
  const market=groups.some(g=>g.key==='production-market');
  if (market) metrics.push('仅统计本轮 Market 只读查询');
  const marketPerps=groups.some(g=>g.key==='production-market-perps') ||
    (groups.length===1 && !missing.length && groups[0].key==='production-market-perps-daily');
  const deposit=groups.some(g=>g.key==='production-perps-deposit');
  const dailyActions=report.withPerpsActions && groups.some(g=>g.key==='production-market-perps-daily');
  if (dailyActions) {
    const actions=perpsActionSummary(rows,statuses);
    metrics.push(...actions.metrics);
    const coverage=rows.find(r=>r.id==='API-PERPS-020')?.coverage;
    if (coverage?.length) metrics.push('地址组合通过 '+coverage.filter(x=>x.status==='passed').length+' / '+coverage.length);
    if (actions.warning) alerts.push(actions.warning);
  }
  if (deposit) {
    const address=rows.find(r=>r.id==='API-PERPS-020');
    const coverage=address?.coverage ?? [];
    if (coverage.length) metrics.push('地址组合通过 '+coverage.filter(x=>x.status==='passed').length+' / '+coverage.length);
    metrics.push('申请地址 '+(address?.attempts??0)+' 次');
    metrics.push('询价与构建 '+(rows.find(r=>r.id==='API-PERPS-021')?.attempts??0)+' 次');
    metrics.push('未签名或转账');
  }
  if (marketPerps || groups.some(g=>g.key==='production-market-perps-daily')) {
    for (const name of ['market','perps']) {
      const counts=helpers.totals(rows.filter(r=>r.scope===name));
      metrics.push(helpers.modules[name]+' 通过 '+counts.passed+' / '+counts.total);
    }
    if (marketPerps && !dailyActions) metrics.push('仅统计本轮只读请求');
  }
  if (swap) {
    const {refreshed,sent}=swap;
    metrics.push('Swap 询价 '+swapRows.filter(r=>r.attempts).length+' 条');
    if (refreshed.length) metrics.push('同日防重 '+refreshed.length+' 条，仅复查询价');
    metrics.push((dailyActions?'Swap ':'')+(sent.length ? '构建通过 '+sent.filter(r=>r.build==='passed').length+' / '+sent.length : '未发出构建'));
  }
  const summary=counts.total ? `<div class="charts">${distribution(counts,statuses)}${skipChart(rows)}</div>
    ${issues(rows,helpers,envs.size>1)}
    ${metrics.length?`<footer>${metrics.map(x=>`<span>${x}</span>`).join('')}</footer>`:''}` : '<p>本轮无有效用例结果</p>';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>OneKey 接口测试报告 · ${date.slice(0,10)}</title><style>${styles}</style></head>
<body><main><article>
  <header><div><h1>${wallet?'Wallet 多网络接口报告':market?'Market 接口测试报告':deposit?'Perps 账户历史与充值':marketPerps?'Market 与 Perps':'接口测试报告'}</h1>${envs.size?`<span class="env">${environment}</span>`:''}</div>
    <span class="brand">OneKey</span></header>
  <div class="meta"><span>${range}${groups.length?'（上海时间）':''}</span>${counts.total
    ? `<span>${escape(requestSummary)}</span>`:''}</div>
  ${alerts.map(a=>`<p class="alert">${escape(a)}</p>`).join('')}
  ${summary}
</article>${failureDetails(rows,helpers)}${deposit?depositDetails(rows,helpers):counts.total?breakdown(rows,helpers,swap):''}</main></body></html>`;
}

export async function capturePreview(html) {
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true,timeout:12000});
  try {
    const page=await browser.newPage({offline:true,javaScriptEnabled:false,viewport:{width:960,height:700},
      colorScheme:'light',deviceScaleFactor:2});
    await page.setContent(html);
    return await page.locator('article').screenshot({timeout:10000});
  } finally {
    await browser.close();
  }
}
