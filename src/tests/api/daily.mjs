// Project 3790406. Perps deposit requests are opt-in and separate from the Swap panel.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicHeaders } from './public-headers.mjs';
import { saveFailures } from './failure-evidence.mjs';
import { pairCases } from './swap/data/channels.mjs';
import { positionsPath, portfolioKey, positionQuery } from './modules/wallet-defi.mjs';

const endpoints = new Map([
  ['test', 'onekeytest.com'],
  ['production', 'onekeycn.com'],
]);
const routes = new Map([
  ['quote', ['swap', '/swap/v1/quote']],
  ['markets', ['earn', '/earn/v1/borrow/markets']],
  ['reserves', ['earn', '/earn/v1/borrow/reserves']],
]);
const scopes = ['swap', 'borrow', 'all', 'swap-panel'];
const readOnlyModules = ['wallet', 'rebate', 'market', 'browser', 'perps', 'defi'];
const readGroups = new Map([['modules',readOnlyModules], ['market-perps',['market','perps']],
  ...readOnlyModules.map(name => [name,[name]])]);
const inScope = (environment, scope) => endpoints.has(environment) && (
  scopes.includes(scope) || readGroups.has(scope) ||
  (environment==='production' && ['swap-requote','perps-deposit','perps-orders','market-perps-daily'].includes(scope))
);
const isPanel = scope => scope==='swap-panel' || scope==='swap-requote';
const statuses = ['passed', 'failed', 'skipped', 'blocked'];
export const resultsDir = resolve(import.meta.dirname, '../../../shared/results/api/daily');

function validRunStart(value) {
  const stamp=Date.parse(value);
  return Number.isFinite(stamp) && stamp<=Date.now() && new Date(stamp).toISOString()===value;
}

export function parseScope(args) {
  if (args[0]==='--production' && ['wallet','defi'].includes(args[1])) {
    const flags=args.slice(2);
    const start=flags.filter(flag=>flag.startsWith('--daily-since='));
    const defi=args[1]==='defi';
    if (new Set(flags).size===flags.length && start.length<=1 &&
        flags.every(flag=>flag==='--pause-wallet' || (defi && flag==='--pause-earn') ||
          (flag===start[0] && validRunStart(flag.slice(14))))) return args[1];
    throw new Error('用法: --production '+args[1]+' [--daily-since=<ISO时间>] [--pause-wallet]'+(defi?' [--pause-earn]':''));
  }
  if (args[0]==='--production' && args[1]==='market-perps-daily') {
    const flags=args.slice(2);
    const start=flags.filter(flag=>flag.startsWith('--daily-since='));
    if (new Set(flags).size===flags.length && start.length<=1 &&
        flags.every(flag=>flag==='--pause-swap' || flag==='--with-perps-actions' ||
          (flags.includes('--with-perps-actions') && flag===start[0] && validRunStart(flag.slice(14))))) return args[1];
    throw new Error('用法: --production market-perps-daily [--pause-swap] [--with-perps-actions [--daily-since=<ISO时间>]]');
  }
  if (args.length===3 && args[0]==='--production' && args[1]==='perps-orders' && args[2]==='--verify-receipts') return args[1];
  if (args[0]==='--production' && args[1]==='perps-deposit') {
    const flags=args.slice(2);
    const write=flags.includes('--request-address') || flags.includes('--deposit-quote');
    if (new Set(flags).size===flags.length && flags.filter(s=>s.startsWith('--approval-id=')).length===Number(write) &&
        flags.every(s=>['--request-address','--deposit-quote','--check-orders'].includes(s) ||
          /^--approval-id=[a-z0-9-]{1,48}$/.test(s))) return args[1];
    throw new Error('用法: --production perps-deposit [--check-orders] [--request-address] [--deposit-quote] [--approval-id=本次授权编号]');
  }
  if (args.length !== 2 || !['--production', '--test'].includes(args[0]) || !inScope(args[0].slice(2), args[1])) {
    throw new Error('用法: node src/tests/api/daily.mjs --test|--production swap|borrow|all|swap-panel|' + [...readGroups.keys()].join('|') + '，生产另支持 swap-requote、market-perps-daily [--pause-swap]、perps-deposit 和 perps-orders [--verify-receipts]');
  }
  return args[1];
}

// Match the two Ethereum rows of the maintained test-data tables, never a whole-file
// substring (several chains share the same fixture account).
export function validateQuoteScope(baseline, params) {
  const rows = baseline.split(/\r?\n/).filter(line => /^\|\s*Ethereum\s*\|/.test(line))
    .map(line => line.split('|').slice(1, -1).map(s => s.trim().replaceAll('`','')));
  const accounts = rows.filter(row => row.length === 3 && row[2] === '✅ 已维护');
  const tokens = rows.filter(row => row.length === 4 && row[1] === 'evm--1');
  if (accounts.length !== 1 || tokens.length !== 1) return false;
  const account = accounts[0][1], usdc = tokens[0][2];
  const evm = /^0x[0-9a-f]{40}$/i;
  const same = (a,b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
  const expected = pairCases('0x')[0].params;
  return Object.keys(params).length === Object.keys(expected).length &&
    Object.entries(expected).every(([name, value]) => params[name] === value) &&
    evm.test(account) && evm.test(usdc) && !same(account,usdc) &&
    same(params.userAddress, account) && same(params.receivingAddress, account) &&
    params.fromNetworkId === 'evm--1' && params.toNetworkId === 'evm--1' &&
    params.fromTokenAddress === '' && same(params.toTokenAddress, usdc) &&
    params.kind === 'sell' && params.protocol === 'Swap' &&
    /^\d+(?:\.\d+)?$/.test(params.fromTokenAmount) && /[1-9]/.test(params.fromTokenAmount);
}

async function validQuery(key, params) {
  if (key === 'markets') return Object.keys(params).length === 0;
  if (key === 'reserves') {
    return Object.keys(params).length === 3 && params.networkId === 'sol--101' &&
      params.provider === 'kamino' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(params.marketAddress);
  }
  const baseline = await readFile(new URL('../../../docs/qa/rules/swap-network-features.md', import.meta.url), 'utf8');
  return key === 'quote' && validateQuoteScope(baseline, params);
}

// Retain text only in memory until the check has a verdict. Never put it on
// the serializable response object shared with adapters and CLI callers.
const responseEvidence = new WeakMap();
const timeouts = new Set(['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);
const connectionErrors = new Set(['ECONNRESET','ENOTFOUND','ECONNREFUSED','EAI_AGAIN',
  'EHOSTUNREACH','ENETUNREACH','UND_ERR_SOCKET']);
export async function readBody(res, snapshot) {
  // Bound the decoded stream, including chunked/compressed responses.
  if (!res.body) { snapshot.raw=''; return null; }
  let size = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > 4 * 1024 * 1024) {
      snapshot.note='响应超过读取上限，未保留原文';
      return null;
    }
    chunks.push(chunk);
  }
  const text=Buffer.concat(chunks).toString('utf8');
  if (size<=512*1024) snapshot.raw=text;
  else snapshot.note='响应超过 512 KiB，未保留原文';
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createReader(fetchImpl = globalThis.fetch, environment = 'test', stopped) {
  if (!endpoints.has(environment)) throw new Error('未选择有效环境');
  const domain = endpoints.get(environment);
  return async (key, input = {}) => {
    const invalid = () => Object.assign(new Error('未授权的路径或请求参数'), {code: 'PARAMS'});
    if (!input || Object.getPrototypeOf(input) !== Object.prototype) throw invalid();
    // Validate and serialize the same plain key/value snapshot, including
    // across asynchronous fixture reads. Never forward a custom iterator.
    let params = Object.fromEntries(Object.entries(input));
    let route = routes.get(key);
    let method = 'GET';
    let walletJson = false;
    let flag;
    if (!route && typeof key === 'string' && key.startsWith('API-') &&
        Object.keys(params).length === 0) {
      const request = (await import('./modules/index.mjs')).requestFor(key);
      if (request) {
        route = [request.service, request.path];
        params = request.query;
        method = request.method ?? 'GET';
        if (method === 'POST' && request.service === 'wallet') {
          const {walletRequest,walletBatchQuery} = await import('./modules/wallet-queries.mjs');
          walletJson = request === walletRequest(key);
          if (walletJson) {
            params=walletBatchQuery(params,stopped);
            if (!params) throw invalid();
          }
          flag = request.flag;
        }
      }
    } else if (route && !await validQuery(key, params)) {
      route = undefined;
    }
    if (!route) throw invalid();
    const [service, path] = route;
    const url = new URL(`https://${service}.${domain}${path}`);
    const headers = publicHeaders();
    const portfolio = service === 'wallet' && path === positionsPath;
    if (portfolio && environment==='production') {
      params=positionQuery(params,stopped?.get(portfolioKey));
      if (!params) throw invalid();
    }
    if (method === 'GET' && !portfolio) url.search = new URLSearchParams(params).toString();
    else if (method === 'POST' && (portfolio || walletJson)) headers['content-type'] = 'application/json';
    else throw invalid();
    if (flag) url.searchParams.set('flag',flag);
    const walletRead = portfolio || path === '/wallet/v1/portfolio/chains' || key.startsWith('API-WALLET-');
    const signal = AbortSignal.timeout(walletRead ? 30000 : 15000);
    const snapshot = {method, path: flag ? path + url.search : path, query: params};
    try {
      const res = await fetchImpl(url, {
        method, redirect: 'error', credentials: 'omit', headers, signal,
        ...(method === 'POST' ? {body: JSON.stringify(params)} : {}),
      });
      if (res.redirected) throw new Error();
      const response = {status:res.status};
      try {
        response.body=await readBody(res,snapshot);
      } catch (err) {
        // An interrupted error body cannot downgrade a known denial into
        // an isolated timeout that would cause another request.
        if (!key.startsWith('API-WALLET-') || ![401,403,429].includes(res.status)) throw err;
        snapshot.note='已收到访问受限状态，未收到完整响应正文';
        response.body=null;
      }
      responseEvidence.set(response,snapshot);
      if (!routes.has(key)) response.query = params;
      return response;
    } catch (err) {
      const cause=err?.cause?.code ?? err?.code;
      const code = signal.aborted || err?.name === 'TimeoutError' || timeouts.has(cause) ? 'TIMEOUT' : 'NETWORK';
      const error=Object.assign(new Error('接口请求未完成'), {code});
      const detail=timeouts.has(cause) || connectionErrors.has(cause) ? cause : code;
      if (detail !== code && walletRead) error.detail = detail;
      responseEvidence.set(error,{...snapshot,note:'未收到完整响应，'+detail});
      throw error;
    }
  };
}

async function collect(scope, runner, get) {
  try {
    const results = await runner(get);
    if (!Array.isArray(results) || !results.length) throw new Error();
    const seen = new Set();
    return results.map(({id, status, reason, attempts, firstReason, walletHealth, delisted, missingInTest, missingInProduction, directoryValid, portfolioNetworks}) => {
      if (typeof id !== 'string' || !/^[\w.-]{1,96}$/.test(id) || seen.has(id) ||
        !statuses.includes(status) || ![0,1,2].includes(attempts) ||
        (status === 'passed' && !attempts) || !reason || typeof reason !== 'string' ||
        (firstReason !== undefined && typeof firstReason !== 'string')) throw new Error();
      seen.add(id);
      return { scope, id, status, reason, attempts, ...(firstReason ? {firstReason} : {}),
        ...(scope==='defi' && id==='API-DEFI-005' && portfolioNetworks ? {portfolioNetworks} : {}),
        ...(scope==='wallet' && walletHealth ? {walletHealth} : {}),
        ...(scope==='wallet' && id==='API-WALLET-011' && directoryValid ? {directoryValid} : {}),
        ...(scope==='wallet' && id==='API-WALLET-011' && missingInProduction ? {missingInProduction} : {}),
        ...(scope==='wallet' && id==='API-WALLET-011' && delisted ? {delisted} : {}),
        ...(scope==='wallet' && id==='API-WALLET-011' && missingInTest ? {missingInTest} : {}) };
    });
  } catch {
    return [{scope, id: scope + '-runner', status: 'failed', reason: '执行器异常或结果不完整', attempts: 0}];
  }
}

export async function withApiLock(dir, run) {
  await mkdir(dir, {recursive: true, mode: 0o700});
  const lockPath = join(dir, 'running.lock');
  const lock = await open(lockPath, 'wx', 0o600).catch(err => {
    if (err.code === 'EEXIST') throw new Error('巡检锁已占用，先核对上一轮进程');
    throw err;
  });
  try {
    const startedAt = new Date().toISOString();
    await lock.writeFile(JSON.stringify({pid: process.pid, startedAt}));
    return await run(startedAt);
  } finally {
    await lock.close();
    await rm(lockPath, {force: true});
  }
}

export function tracedReader(get, requests, snapshots, allowedIds) {
  return async (route, params, walletProbeFor) => {
    const start = performance.now();
    let status = 'ERROR';
    let snapshot;
    try {
      const res = await get(route, params);
      snapshot=responseEvidence.get(res);
      if (Number.isInteger(res?.status)) status = res.status;
      return res;
    } catch (err) {
      snapshot=responseEvidence.get(err);
      if (['NETWORK', 'TIMEOUT', 'PARAMS'].includes(err?.code)) status = err.code;
      throw err;
    } finally {
      const request={ route: allowedIds.has(route) ? route : 'invalid',
        ...(route==='API-WALLET-001' && allowedIds.has(walletProbeFor) ? {id:walletProbeFor,walletProbe:true} : {}),
        ...(snapshot?.method === 'POST' ? {method:'POST'} : {}),
        ...(snapshot?.path===positionsPath ? {portfolioNetworks:[snapshot.query.networkId].flat()} : {}),
        status, ms: Math.round(performance.now() - start) };
      requests.push(request);
      if (snapshot) snapshots.set(request,snapshot);
    }
  };
}

export async function runDaily(scope, {
  dir = resultsDir,
  environment = 'test',
  fetchImpl = globalThis.fetch,
  get,
  swap = async reader => (await import('./daily-quotes.mjs')).runDailyQuotes(reader),
  borrow = async (reader, pins, options) => (await import('./borrow/daily-markets.mjs')).runDailyMarkets(reader, pins, options),
  pins = {},
  deposit = {},
  pauseSwap = false,
  pauseWallet = false,
  pauseEarn = false,
  withPerpsActions = false,
  dailySince,
} = {}) {
  if (!inScope(environment, scope)) throw new Error('未选择有效范围');
  const scheduled = scope==='market-perps-daily';
  if (typeof withPerpsActions!=='boolean' || (withPerpsActions && !scheduled)) {
    throw new Error('仅生产 Market 与 Perps 每日组可显式启用 Perps 充值操作');
  }
  const portfolioGroup=environment==='production' && (scope==='wallet' || scope==='defi');
  if (dailySince!==undefined && (!(portfolioGroup || withPerpsActions) || !validRunStart(dailySince))) {
    throw new Error('每日起点仅用于已登记的生产巡检组');
  }
  if (pauseWallet && !portfolioGroup) throw new Error('仅生产 Wallet 或 DeFi 可沿用 Wallet 暂停状态');
  if (pauseEarn && (environment!=='production' || scope!=='defi')) throw new Error('仅生产 DeFi 可沿用 Earn 暂停状态');
  if (!['perps-deposit','perps-orders'].includes(scope) && Object.keys(deposit).length) throw new Error('充值选项仅用于 Perps 充值专项');
  return withApiLock(dir, async startedAt => {
    const rows = [], requests = [];
    const snapshots = new Map();
    const allowedIds = new Set(routes.keys());
    const stopped = new Map();
    if (pauseWallet) stopped.set('wallet','本轮上游查询已暂停 Wallet 服务，未发送请求');
    if (pauseEarn) stopped.set('earn','本轮上游查询已暂停 Earn 服务，未发送请求');
    const read = tracedReader(get ?? createReader(fetchImpl,environment,stopped), requests, snapshots, allowedIds);
    if (scope === 'swap' || scope === 'all') rows.push(...await collect('swap', swap, read));
    if (scope === 'borrow' || scope === 'all') {
      rows.push(...await collect('borrow', reader=>borrow(reader,pins,{stopped}), read));
    }
    let sourceStartedAt;
    if (isPanel(scope)) {
      try {
        const {runSwapPanel} = await import('./daily-panel.mjs');
        const {rows:panel,sourceStartedAt:source} = await runSwapPanel({dir, environment, startedAt, requests, fetchImpl, quoteOnly:scope==='swap-requote', snapshots});
        sourceStartedAt=source;
        if (!panel.length || panel.some(item => !statuses.includes(item.status))) throw new Error();
        rows.push(...panel);
      } catch {
        rows.push({scope:'swap',id:'swap-panel-runner',status:'blocked',attempts:0,
          reason:'面板计划或本轮记录不完整，请核对计划与构建日志，勿重发订单'});
      }
    }
    if (scope==='perps-deposit' || scope==='perps-orders') {
      const {runDeposit,depositCases}=await import('./perps-deposit.mjs');
      const ordersOnly=scope==='perps-orders';
      if (ordersOnly) {
        const parent=JSON.parse(await readFile(join(dir,'latest-production-perps-deposit.json'),'utf8'));
        if (parent.project!=='3790406' || parent.scope!=='perps-deposit' || parent.environment!=='production' ||
            !(Date.parse(parent.finishedAt)<=Date.parse(startedAt))) throw new Error('缺少充值专项源批次');
        sourceStartedAt=parent.startedAt;
      }
      for (const tc of depositCases) allowedIds.add(tc.id);
      rows.push(...await runDeposit({dir,startedAt,read,readBody,fetchImpl,requests,snapshots,deposit,ordersOnly}));
    }
    if (readGroups.has(scope) || scheduled || scope==='borrow') {
      const {cases, runGroup} = await import('./modules/index.mjs');
      for (const tc of cases) allowedIds.add(tc.id);
      const context={dir,startedAt,dailySince,environment,fetchImpl,read,readBody,requests,snapshots,stopped};
      if (withPerpsActions) {
        const {createPerpsActionQueue,perpsActions}=await import('./perps-deposit.mjs');
        context.perpsQueue=createPerpsActionQueue({...context,approvalId:randomUUID()},perpsActions.map(tc=>tc.id));
      }
      // The Kamino checks expand their own market list above. Additional
      // approved Borrow reads follow those checks in both dispatchers.
      const groups=scope==='borrow' ? (cases.some(tc=>tc.module==='borrow') ? ['borrow'] : [])
        : readGroups.get(scheduled?'market-perps':scope);
      for (const name of groups) {
        const execute=name==='perps' ? context.perpsQueue?.run : undefined;
        rows.push(...await collect(name, reader => runGroup(name, reader, stopped,environment,execute), read));
      }
      if (scheduled) {
        if (pauseSwap) stopped.set('swap','本轮 Swap 服务已暂停');
        const {runScheduledPerps}=await import('./perps-deposit.mjs');
        rows.push(...await runScheduledPerps(context,stopped));
      }
    }
    const summary = Object.fromEntries(statuses.map(s => [s, rows.filter(r => r.status === s).length]));
    summary.recovered = rows.filter(row => row.firstReason && row.status === 'passed').length;
    const exitCode = summary.failed ? 1 : summary.blocked || summary.skipped ? 2 : 0;
    const report = {project: '3790406', environment, scope, startedAt, finishedAt: new Date().toISOString(),
      summary, rows, requests, exitCode};
    // Later CLI groups share these hosts. A failed assertion alone never pauses a service.
    if (scheduled || (environment==='production' && scope==='wallet')) report.walletPaused=stopped.has('wallet');
    if (withPerpsActions) report.withPerpsActions=true;
    if (environment==='production' && scope==='borrow') report.earnPaused=stopped.has('earn');
    if (dailySince!==undefined) report.dailySince=dailySince;
    if (sourceStartedAt) report.sourceStartedAt=sourceStartedAt;
    if (isPanel(scope)) {
      const counts = field => Object.fromEntries([...new Set(rows.map(r=>r[field] ?? 'unverified'))]
        .map(k=>[k,rows.filter(r=>(r[field] ?? 'unverified') === k).length]));
      report.stages = {quote:counts('quote'), build:counts('build'),
        buildsSent:requests.filter(r=>r.route==='build-tx').length};
    }
    try { await saveFailures(dir,report,snapshots); }
    catch { report.failureEvidenceUnavailable=true; }
    const data = JSON.stringify(report, null, 2) + '\n';
    const file = join(dir, environment + '-' + scope + '-' + startedAt.replaceAll(':','-') + '-' + randomUUID());
    await writeFile(file + '.json', data, {flag: 'wx', mode: 0o600});
    await writeFile(file + '.tmp', data, {flag: 'wx', mode: 0o600});
    await rename(file + '.tmp', join(dir, 'latest-' + environment + '-' + scope + '.json'));
    return report;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const scope = parseScope(process.argv.slice(2));
    const deposit=['perps-deposit','perps-orders'].includes(scope) ? {
      ...(process.argv.includes('--verify-receipts') ? {destinationHash:process.env.PERPS_DESTINATION_TX ?? ''} : {}),
      approvalId:process.argv.find(arg=>arg.startsWith('--approval-id='))?.split('=')[1],
      requestAddress:process.argv.includes('--request-address'),
      quote:process.argv.includes('--deposit-quote'),
      ...(scope==='perps-orders' || process.argv.includes('--check-orders') ? {orders:JSON.parse(await readFile(
        join(resultsDir,'../perps-deposit-orders.local.json'),'utf8').catch(()=>{
          throw new Error('用法: --check-orders 需要本地来源交易样本 shared/results/api/perps-deposit-orders.local.json');
        }))} : {}),
    } : {};
    const report = await runDaily(scope, {environment: process.argv[2].slice(2), deposit, pauseSwap:process.argv.includes('--pause-swap'),
      withPerpsActions:process.argv.includes('--with-perps-actions'),
      pauseWallet:process.argv.includes('--pause-wallet'),pauseEarn:process.argv.includes('--pause-earn'),
      dailySince:process.argv.find(arg=>arg.startsWith('--daily-since='))?.slice(14), pins: {
      marketAddress: process.env.BORROW_MARKET_ADDRESS,
      reserveAddress: process.env.BORROW_RESERVE_ADDRESS,
    }});
    if (isPanel(scope) || scope==='perps-deposit' || scope==='market-perps-daily' || scope==='wallet' ||
        (scope==='defi' && report.dailySince)) {
      const {project,environment,startedAt,finishedAt,summary,stages,walletPaused,dailySince,withPerpsActions,exitCode} = report;
      console.log(JSON.stringify({project,environment,scope,startedAt,finishedAt,summary,stages,walletPaused,dailySince,withPerpsActions,exitCode},null,2));
    } else console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.exitCode;
  } catch (err) {
    console.error(/^(用法|巡检锁)/.test(err.message) ? err.message : '巡检阻塞，请检查本地结果目录');
    process.exitCode = 2;
  }
}
