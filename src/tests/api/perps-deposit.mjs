// Production-only requests. The scheduled and dashboard history readers share
// a fixed set of read-only routes, separate from explicitly authorized actions.
import { randomUUID } from 'node:crypto';
import { appendFile, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicHeaders } from './public-headers.mjs';
import { cases, runCase } from './modules/index.mjs';
import { cases as info } from './modules/perps-ledger.mjs';
import { addressQuery, checkAddress } from './modules/perps-address.mjs';
import { receiptQuery, directReceipt, bridgeReceipt } from './modules/perps-receipts.mjs';
import { quoteQuery, checkQuote, statusQuery, checkStatus } from './modules/perps-wallet-deposit.mjs';

const byId = suffix => cases.find(c => c.id === 'API-PERPS-' + suffix);
const [config, perpetual, spot, activation, executions] = ['001','005','006','014','015'].map(byId);
const [ledger, mode] = info;
const address = { id:'API-PERPS-020', name:'Unifold · 申请并核对各链充值地址',
  method:'POST', path:'/wallet/v1/perp/unifold/deposit-address', service:'wallet' };
const quote = { id:'API-PERPS-021', name:'钱包充值 · 询价与构建',
  method:'POST', path:'/swap/v1/perp-deposit-quote', service:'swap', check:checkQuote };
const direct = { id:'API-PERPS-022', name:'钱包充值 · Arbitrum 原生 USDC 直充状态',
  method:'GET', path:'/swap/v1/perp-deposit-order-status', service:'swap', check:checkStatus };
const routed = { ...direct, id:'API-PERPS-023', name:'钱包充值 · Swap 跨链订单状态' };
const receipt = Object.freeze({id:'API-PERPS-024',name:'直充 · Hyperliquid 账本记录',
  service:'hyperliquid',method:'POST',path:'/info'});
const bridge = Object.freeze({id:'API-PERPS-025',name:'跨链 · LI.FI 状态与 Hyperliquid 账本记录',
  service:'lifi',method:'GET',path:'/v1/status'});
export const receiptCases = Object.freeze([receipt,bridge]);

export const depositCases = Object.freeze([
  ledger, config, perpetual, spot, executions, mode, activation, address, quote, direct, routed,
].map(tc => Object.freeze(tc)));
export const scheduledChecks = Object.freeze([ledger, mode, direct, routed, receipt, bridge]);
export const perpsActions = Object.freeze([address,quote]);

const shanghai = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
const day = value => shanghai.format(new Date(value));
const exclusive = {flag:'wx',mode:0o600,flush:true};
const unknown = '前次操作结果未知，请核实服务端记录，禁止补发';
const damaged = '防重记录异常，未发送，请核实原操作';
function preventWrite({startedAt,dailySince,shouldStop}, now=Date.now()) {
  if (shouldStop?.()) return '本轮已停止，未发送';
  if (!Number.isFinite(Date.parse(startedAt)) || day(startedAt)!==day(now) ||
      (dailySince!==undefined && day(dailySince)!==day(now))) {
    return '上海日期已变化，请重新确认，未发送';
  }
}

async function consumeApproval({dir, startedAt, deposit, manualId}, tc) {
  // The dashboard confirmation belongs to one operation only. Also reserve
  // the existing per-action CLI key so it cannot replay the same action.
  const keys=manualId ? ['perps-dashboard',tc.id] : [tc.id];
  try {
    for (const key of keys) {
      const path=join(dir,'production-' + key + '-approval-' + deposit.approvalId + '.claim');
      await writeFile(path,JSON.stringify({id:tc.id,startedAt}),exclusive);
    }
  } catch (error) {
    return error.code==='EEXIST' ? '本次授权已使用，未重复发送' : '无法写入防重记录，未发送';
  }
}

// Keep the original CLI claim names. A second, matching record establishes
// the outcome. An older claim, interrupted send or damaged log stays closed
// across restarts and date changes. The caller also holds running.lock.
async function claim(context, {id}) {
  const {dir,startedAt}=context;
  const prefix='production-' + id + '-day-';
  try {
    for (const name of await readdir(dir)) {
      if (!name.startsWith(prefix)) continue;
      const path=join(dir,name);
      const lines=(await readFile(path,'utf8')).trim().split('\n');
      const prior=JSON.parse(lines[0]);
      if (prior.id!==id || !Number.isFinite(Date.parse(prior.startedAt)) ||
          name!==prefix+day(prior.startedAt)+'.claim') return {reason:damaged};
      if (lines.length===1) return {reason:unknown};
      const result=JSON.parse(lines[1]);
      if (lines.length!==2 || result.id!==id || result.startedAt!==prior.startedAt ||
          !(Date.parse(result.finishedAt)>=Date.parse(prior.claimedAt) &&
            Date.parse(prior.claimedAt)>=Date.parse(prior.startedAt)) ||
          day(prior.claimedAt)!==day(prior.startedAt) ||
          !['passed','failed','blocked','skipped'].includes(result.status) ||
          !['confirmed','unknown','unsent'].includes(result.outcome) ||
          (result.outcome==='confirmed' && !['passed','blocked'].includes(result.status)) ||
          (result.outcome==='unsent' && result.status!=='blocked')) return {reason:damaged};
      if (result.outcome==='unknown') return {reason:unknown};
    }
    const claimedAt=new Date().toISOString();
    const reason=preventWrite(context,claimedAt);
    if (reason) return {reason};
    const path=join(dir,prefix+day(claimedAt)+'.claim');
    await writeFile(path,JSON.stringify({id,startedAt,claimedAt})+'\n',exclusive);
    return {finish:async (outcome,status)=>{
      const result={id,startedAt,outcome,status,finishedAt:new Date().toISOString()};
      await appendFile(path,JSON.stringify(result)+'\n',{mode:0o600,flush:true});
      // Archive only a proven pre-dispatch cancellation. The approval stays
      // spent, but an independent confirmation may proceed later that day.
      if (outcome==='unsent') await rename(path,join(dir,'production-'+id+'-unsent-'+randomUUID()+'.claim'));
    }};
  } catch (error) {
    return {reason:error.code==='EEXIST' ? '当日已有操作记录，未重复发送' : damaged};
  }
}

const hosts = {hyperliquid:'api.hyperliquid.xyz',wallet:'wallet.onekeycn.com',swap:'swap.onekeycn.com',lifi:'li.quest'};
async function send(tc, query, {fetchImpl, readBody, requests, snapshots}) {
  const {method, service, path} = tc;
  const url = new URL(path, 'https://' + hosts[service]);
  const headers = ['hyperliquid','lifi'].includes(service) ? {} : publicHeaders();
  if (service === 'swap') delete headers['x-onekey-wallet-type'];
  const signal = AbortSignal.timeout(15000);
  const options = {method, headers, redirect:'error', credentials:'omit', signal};
  if (method === 'GET') url.search = new URLSearchParams(query).toString();
  else {
    headers['content-type'] = 'application/json';
    options.body = JSON.stringify(query);
  }
  const start = performance.now();
  const request = {route:tc.id, method, status:'ERROR'};
  const evidence = {method,path,query};
  try {
    const res = await fetchImpl(url, options);
    if (res.redirected) throw new Error();
    const body = await readBody(res,evidence);
    request.status = res.status;
    return {status:res.status,body,query};
  } catch (error) {
    const timeout = signal.aborted || error.name === 'TimeoutError' ||
      ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'].includes(error.cause?.code);
    request.status = timeout ? 'TIMEOUT' : 'NETWORK';
    evidence.note = timeout ? '请求超时，未取得完整响应' : '连接异常，未取得完整响应';
    throw Object.assign(new Error('请求未完成'),{code:request.status});
  } finally {
    request.ms = Math.round(performance.now()-start);
    requests.push(request);
    snapshots.set(request,evidence);
  }
}

function orderParams(samples) {
  const orders = new Map();
  if (samples === undefined) return orders;
  if (!Array.isArray(samples) || samples.length<1 || samples.length>2) return;
  for (const sample of samples) {
    const query = statusQuery(sample);
    if (!query || orders.has(query.isArbUSDCToken) ||
        orders.get(!query.isArbUSDCToken)?.txId.toLowerCase()===query.txId.toLowerCase()) return;
    orders.set(query.isArbUSDCToken,query);
  }
  return orders;
}

const health = {health:true};
const historyCases = new Map(scheduledChecks.map(tc=>[tc.id,tc]));
const omit = (tc,reason,status='blocked') => ({scope:'perps',id:tc.id,status,reason,attempts:0});
const ledgerExpected = 'HTTP 200，返回当前账户时间窗口内的非资金费账本数组';
const modeExpected = 'HTTP 200，返回客户端支持的账户模式字符串';

// One queue owns the validated prerequisites. Both explicit rows and any
// implicitly requested dependencies share the same outcome, including failures.
const prerequisiteCases=new Map([config,perpetual,spot,activation,mode].map(tc=>[tc.id,tc]));
export function createPerpsActionQueue(context, approvedIds) {
  const {environment,stopped,shouldStop,read}=context;
  const pending=new Set(approvedIds);
  if (environment!=='production' || !pending.size || pending.size!==approvedIds.length ||
      approvedIds.some(id=>!perpsActions.some(tc=>tc.id===id))) {
    throw new Error('Perps 充值操作确认范围无效');
  }
  const cache=new Map();
  async function load(tc) {
    let response;
    const result=await runCase(tc,async id=>{
      response=tc===mode ? await send(tc,tc.query,context) : await read(id);
      return response;
    },stopped,shouldStop,environment);
    const row={scope:'perps',...result};
    if (tc===mode) row.expected=modeExpected;
    const data=row.status==='passed' ? (tc===mode ? response.body : response.body.data) : undefined;
    return {row,data};
  }
  function prerequisite({id}) {
    const tc=prerequisiteCases.get(id);
    if (!tc) throw new Error('未登记的充值前置查询');
    if (!cache.has(id)) cache.set(id,load(tc));
    return cache.get(id);
  }
  return {
    hasPrerequisite:id=>prerequisiteCases.has(id),
    async run(tc,...args) {
      return prerequisiteCases.has(tc.id) ? (await prerequisite(tc)).row : runCase(tc,...args);
    },
    // CLI approval belongs to the whole batch. The panel supplies a fresh
    // confirmation on resume without replacing the original day or snapshots.
    async action(id,approvalId=context.approvalId) {
      if (typeof approvalId!=='string' || !/^[a-z0-9-]{1,48}$/.test(approvalId) || !pending.delete(id)) {
        throw new Error('未确认或已执行的 Perps 充值操作');
      }
      return runDeposit({...context,actionId:id,prerequisite,
        deposit:{approvalId,requestAddress:id===address.id,quote:id===quote.id}});
    },
  };
}

// Reads are lazy. A single ledger snapshot (including a valid empty array)
// serves the entire round, even when a receipt is selected before 018.
export function createScheduledPerps(context, stopped = new Map()) {
  let ordersPromise, ledgerPromise;
  const local = name => readFile(join(context.dir, '..', 'perps-deposit-'+name+'.local.json'), 'utf8')
    .then(JSON.parse).catch(()=>null);
  async function read(tc,query,check=tc.check) {
    if (context.shouldStop?.()) return {row:omit(tc,'本轮已停止，未查询')};
    let body;
    const result=await runCase({...tc,check},async ()=>{
      const response=await send(tc,query,context);
      body=response.body;
      return response;
    },stopped);
    if (tc===ledger) result.expected=ledgerExpected;
    if (tc===mode) result.expected=modeExpected;
    if (tc===bridge) result.expected='LI.FI 状态、双端交易、收款方及 USDC 金额格式有效';
    const row={scope:'perps',...result};
    const entries=tc===ledger && ['passed','skipped'].includes(row.status) ? body : undefined;
    return {row,entries};
  }
  const history=()=>ledgerPromise ??= read(ledger,ledger.query);
  return async id=>{
    const tc=historyCases.get(id);
    if (!tc) throw new Error('Perps 只读查询超出范围');
    if (tc===ledger) return {row:(await history()).row};
    if (tc===mode) return context.perpsQueue ? {row:await context.perpsQueue.run(tc)} : read(tc,mode.query);
    const orders=await (ordersPromise ??= local('orders').then(orderParams));
    const native=orders?.get(true), swap=orders?.get(false);
    if ((tc===direct || tc===receipt) && !native) return {row:omit(tc,'缺少有效的 Arbitrum 原生 USDC 来源交易')};
    if (tc===direct) return read(tc,native);
    if (tc===routed) {
      if (!swap) return {row:omit(tc,'缺少有效的跨链来源交易')};
      if (!swap.orderId) return {row:omit(tc,'缺少原始 orderId，仅核对跨链到账','skipped')};
      return read(tc,swap);
    }
    if (tc===receipt) {
      const {row:source,entries}=await history();
      const row=entries ? {scope:'perps',id,attempts:0,sourceId:ledger.id,
        expected:'直充来源与本轮账本记录对应，金额格式有效，无对应记录时跳过',
        ...directReceipt(entries,native.txId,health)} : omit(tc,'缺少有效的本轮账本');
      return {row,source};
    }
    const target=await local('target');
    let route;
    try { if (orders) route=receiptQuery(orders,target?.destinationHash,health); } catch { /* invalid local sample */ }
    if (!route) return {row:omit(tc,'缺少有效的跨链来源交易或目标哈希')};
    const {row:source,entries}=await history();
    const {row}=await read(tc,route,(body,q)=>bridgeReceipt(body,q,target.destinationHash,entries,health));
    return {row,source};
  };
}

export async function runScheduledPerps(context, stopped) {
  const execute=createScheduledPerps(context,stopped);
  const rows=[];
  for (const {id} of scheduledChecks) rows.push((await execute(id)).row);
  if (context.perpsQueue) {
    for (const {id} of perpsActions) {
      const result=await context.perpsQueue.action(id);
      rows.push(result.find(row=>row.id===id));
    }
  }
  return rows;
}

export async function runDeposit(context) {
  const {read, deposit, manualId, stopped=new Map()} = context;
  const orders = orderParams(deposit.orders);
  const needsClaim = deposit.requestAddress || deposit.quote;
  if (!orders || Object.getPrototypeOf(deposit)!==Object.prototype ||
      (needsClaim && (typeof deposit.approvalId!=='string' || !/^[a-z0-9-]{1,48}$/.test(deposit.approvalId))) ||
      (deposit.destinationHash!==undefined && !context.ordersOnly) ||
      Object.keys(deposit).some(key => !['orders','approvalId','destinationHash'].includes(key) &&
        (!['quote','requestAddress'].includes(key) || typeof deposit[key]!=='boolean'))) {
    throw new Error('用法: Perps 充值参数错误，请核实来源交易样本和开关');
  }
  const rows = [], data = new Map();
  const actionId=manualId ?? context.actionId;
  const single = actionId !== undefined;
  if (single) {
    const action=deposit.requestAddress ? address : quote;
    if (context.environment!=='production' || !needsClaim || actionId!==action.id ||
        (deposit.requestAddress && deposit.quote) || orders.size || context.ordersOnly) {
      throw new Error('专项确认范围无效');
    }
    const reason=await consumeApproval(context,action) || preventWrite(context);
    if (reason) return [omit(action,reason)];
    if (stopped.has(action.service)) return [omit(action,'同一服务已暂停，未发送')];
  }
  function skip(tc,reason,state) {
    rows.push(omit(tc,reason,state));
  }
  async function run(tc, query, check=tc.check) {
    const write = tc === quote || tc === address;
    if (context.shouldStop?.()) return skip(tc,'本轮已停止，未发送');
    if (!write && context.prerequisite) {
      const snapshot=await context.prerequisite(tc);
      rows.push(snapshot.row);
      if (snapshot.row.status==='passed') data.set(tc,snapshot.data);
      return;
    }
    let record;
    if (write) {
      if (stopped.has(tc.service)) return skip(tc,'同一服务已暂停，未发送');
      if (!single) {
        const reason=await consumeApproval(context,tc);
        if (reason) return skip(tc,reason);
      }
      record=await claim(context,tc);
      if (record.reason) return skip(tc,record.reason);
      // No asynchronous gap between this last guard and invoking fetch.
      const reason=preventWrite(context);
      if (reason) {
        try { await record.finish('unsent','blocked'); } catch { return skip(tc,damaged); }
        return skip(tc,reason);
      }
    }
    let response, coverage;
    const result = await runCase({...tc, check(body,snapshot) {
      const verdict = check(body,snapshot);
      if (tc === address) coverage = verdict.coverage;
      return verdict;
    }}, async id => {
      response = query ? await send(tc,query,context) : await read(id);
      return response;
    }, stopped);
    if (result.status === 'passed') data.set(tc,tc.service==='hyperliquid' ? response.body : response.body.data);
    if (write) {
      result.sent=Boolean(result.attempts);
      const refused=[401,403,429].includes(response?.status) ||
        (response?.status===200 && response.body?.code===20344);
      result.orderUnknown=result.sent && result.status!=='passed' && !refused;
      if (result.orderUnknown) result.reason += '，操作已发送，结果未知，请核实服务端记录，勿补发';
      try {
        await record.finish(!result.sent?'unsent':result.orderUnknown?'unknown':'confirmed',result.status);
      } catch {
        result.status='blocked';
        result.orderUnknown=result.sent;
        result.reason='防重记录写入异常，结果未知，请核实服务端记录，勿补发';
      }
    }
    if (tc === ledger || tc === mode) result.expected = tc === ledger ? ledgerExpected : modeExpected;
    if (tc===receipt) result.expected='Hyperliquid 账本中匹配同一来源交易的入账记录';
    if (tc===bridge) result.expected='LI.FI 来源与目标哈希、链、账户、到账金额与 Hyperliquid 匹配';
    if (coverage) result.coverage = coverage;
    rows.push({scope:'perps',...result});
  }

  async function checkOrders() {
    for (const tc of [direct,routed]) {
      const order=orders.get(tc===direct);
      // The source receipt can also appear verbatim in the HL ledger.
      // Never infer the source hash from the ledger or the latest quote.
      if (!order) skip(tc,'缺少对应的真实充值来源交易','skipped');
      else await run(tc,order);
    }
  }
  if (context.ordersOnly) {
    if (needsClaim || !orders.size) throw new Error('用法: 订单复查只允许已核实的来源交易');
    const target=deposit.destinationHash;
    const route=target===undefined ? null : receiptQuery(orders,target);
    await checkOrders();
    if (route) {
      let entries;
      await run(receipt,ledger.query,(body,q)=>{
        const result=ledger.check(body,q);
        if (result.status!=='passed') return result;
        entries=body;
        return directReceipt(body,orders.get(true).txId);
      });
      await run(bridge,route,(body,q)=>bridgeReceipt(body,q,target,entries));
    }
    return rows;
  }
  // Only the standalone suite needs its own ledger, catalogs and order checks.
  if (!single) await run(ledger,ledger.query);
  await run(config);
  if (!single) for (const tc of [perpetual,spot,executions]) await run(tc);
  await run(mode,mode.query);
  await run(activation);

  const common = data.get(config)?.commonConfig;
  const enabled = common && !common.disablePerp && !common.ipDisablePerp && !common.disablePerpActionPerp;
  const eligible = data.get(activation)?.isSanctioned === false;
  const target = data.get(mode) === 'unifiedAccount' ? spot : perpetual;
  async function requestAddress() {
    if (!enabled || common.unifoldDepositEnabled !== true) return skip(address,'充值配置不可用或 Unifold 未启用');
    if (!data.has(mode)) return skip(address,'收款账户模式未确认');
    if (!eligible) return skip(address,'收款资格未通过或无法确认');
    if (single) await run(target);
    if (!data.has(target)) return skip(address,'当前到账目标没有可验证的支持资产目录');
    const assets = data.get(target);
    const catalog = Array.isArray(assets) ? assets : assets.data;
    const query = addressQuery(data.get(mode));
    if (Object.entries(target.query).some(([key,value]) => query[key]!==value)) {
      return skip(address,'账户模式与支持资产目录目标不匹配');
    }
    await run(address,query,(body,q)=>checkAddress(body,q,catalog));
  }

  async function requestQuote() {
    if (!data.has(mode)) return skip(quote,'收款账户模式未确认');
    if (!enabled || !eligible) return skip(quote,'合约配置或收款资格未通过');
    const q = quoteQuery();
    const tokens = data.get(config)?.depositTokensByNetwork?.[q.fromNetworkId];
    if (!tokens?.some(t=>t.symbol==='USDC' && t.decimals===6 && !t.isNative &&
        t.contractAddress.toLowerCase()===q.fromTokenAddress.toLowerCase())) {
      return skip(quote,'当前充值配置未确认来源 USDC');
    }
    await run(quote,q);
  }

  if (single && context.shouldStop?.()) return [...rows,omit(deposit.requestAddress?address:quote,'本轮已停止，未发送')];
  if (deposit.requestAddress) await requestAddress();
  else if (!single) skip(address,'未启用生产地址申请','skipped');
  if (deposit.quote) await requestQuote();
  else if (!single) skip(quote,'未启用生产充值询价与构建','skipped');
  if (!single) await checkOrders();
  return rows;
}
