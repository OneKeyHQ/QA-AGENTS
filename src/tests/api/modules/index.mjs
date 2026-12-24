import { cases as wallet } from './account.mjs';
import { cases as walletQueries, walletRequest, walletChain, walletSkipReason, unavailableKey, walletBatchQuery, applyWalletDirectory } from './wallet-queries.mjs';
import { cases as earn } from './earn.mjs';
import { cases as portfolio, chainsPath, positionsPath, positionRequest, portfolioKey, positionQuery } from './wallet-defi.mjs';
import { cases as utility } from './utility.mjs';
import { panelTokens } from './market-panel-tokens.mjs';

// Only locally reviewed operations are executable. Apifox metadata is for the
// offline catalog and can never add to the set of hosts, paths or parameters.
const permitted = new Map([
  ['/wallet/v1/health', []],
  [chainsPath, []],
  ['/wallet/v1/account/validate-address', ['networkId', 'accountAddress']],
  ['/wallet/v1/account/get-account', ['networkId', 'accountAddress']],
  ['/wallet/v1/account/transfer-recipient', ['networkId', 'accountAddress', 'limit']],
  ['/wallet/v1/account/interacted', ['networkId', 'accountAddress', 'toAccountAddress']],
  ['/wallet/v1/fiat-pay/list', ['networkId', 'type']],
  ['/wallet/v1/perp/unifold/supported-assets', ['destinationChainType', 'destinationChainId', 'destinationTokenAddress']],
  ['/wallet/v1/perp/unifold/activation-status', ['recipientAddress']],
  ['/wallet/v1/perp/unifold/deposit-executions', ['recipientAddress']],
  ['/utility/v2/market/trending', []],
  ['/utility/v2/market/token/trending', []],
  ['/utility/v2/market/token/transactions', ['networkId', 'tokenAddress']],
  ['/utility/v1/market/asset/list', ['currency', 'type', 'page', 'limit']],
  ['/utility/v1/market/asset/detail', ['assetId', 'currency']],
  ['/utility/v1/stocks', ['limit', 'sortBy', 'sortType']],
  ['/utility/v1/stocks/search', ['query', 'limit']],
  ['/utility/v2/market/token/list', ['networkId', 'sortBy', 'sortType', 'page', 'limit']],
  ['/utility/v2/market/token/detail', ['networkId', 'tokenAddress']],
  ['/utility/v2/market/token/kline', ['networkId', 'tokenAddress', 'interval', 'timeFrom', 'timeTo']],
  ['/utility/v3/market/token/transactions', ['networkId', 'tokenAddress', 'limit']],
  ['/utility/v2/market/token/top-holders', ['networkId', 'tokenAddress']],
  ['/utility/v2/market/account/portfolio', ['networkId', 'tokenAddress', 'accountAddress', 'currency']],
  ['/utility/v2/market/account/token/transactions', ['networkId', 'tokenAddress', 'accountAddress', 'currency', 'timeFrom', 'timeTo']],
  ['/utility/v2/market/basic-config', ['configVersion']],
  ['/utility/v2/market/perps/token-list', ['category', 'assetTypeVersion']],
  ['/utility/v2/market/search', ['query']],
  ['/utility/v1/discover/dapp/search', ['keyword']],
  ['/utility/v1/discover/dapp/homepage', []],
  ['/utility/v1/perp-config', ['assetTypeVersion']],
  ['/earn/v2/available-assets', []],
  ['/earn/v1/defi/supported-protocols', []],
  ['/earn/v1/apy/history', ['networkId', 'provider', 'symbol']],
  ['/earn/v1/faq/list', []],
  ['/rebate/v1/health', []],
]);

// A full run reads the authoritative directory before even the legacy address
// cases. Production panel subsets preview a directory prerequisite separately.
const directoryCase=walletQueries.find(tc=>tc.id==='API-WALLET-011');
const health=wallet.find(tc=>tc.id==='API-WALLET-001');
const orderedWallet=[health,directoryCase,...wallet.filter(tc=>tc!==health),...walletQueries.filter(tc=>tc!==directoryCase)];
export const cases = Object.freeze([...orderedWallet, ...utility, ...earn, ...portfolio].map(tc => {
  if (!Object.getOwnPropertyDescriptor(tc, 'query').get) Object.freeze(tc.query);
  Object.freeze(tc.sourceIds);
  return Object.freeze(tc);
}));
const byId = new Map(cases.map(tc => [tc.id, tc]));
if (byId.size !== cases.length) throw new Error('接口用例编号重复');

const panelListKeys = ['networkId','page','limit','minLiquidity','type','timeFrame','currency'];
const sortedListKeys = [...panelListKeys,'sortBy','sortType'];
const suiType = panelTokens.find(t=>t.networkId==='sui--mainnet').tokenAddress;

// Keep the non-ASCII, Move and empty values scoped to the reviewed samples.
// Do not expand the transport's character set for unrelated requests.
function validValue(tc, key, value) {
  if (typeof value !== 'string') return false;
  if (/^[A-Za-z0-9._-]{1,128}$/.test(value)) return true;
  if (tc.id==='API-MARKET-110' && key==='networkId') return value==='';
  if (tc.id==='API-MARKET-209' && key==='tokenAddress') return value===suiType;
  if (key!=='query' || tc.path!=='/utility/v2/market/search') return false;
  return (tc.id==='API-MARKET-607' && value==='索拉拉') ||
    (tc.id==='API-MARKET-609' && value==='哈基米') ||
    (tc.id==='API-MARKET-615' && value===suiType);
}

export function requestFor(id) {
  const tc = byId.get(id);
  if (!tc || tc.readOnly===false || typeof tc.check!=='function') return;
  if (tc.module==='borrow' && !tc.path.startsWith('/earn/v1/borrow/')) return;
  if (tc.module === 'wallet' && walletRequest(id)) return walletRequest(id);
  if (tc?.path === positionsPath && tc.method === 'POST') return positionRequest(id);
  if (tc?.method && tc.method !== 'GET') return;
  let keys = permitted.get(tc?.path);
  if (!keys) return;
  // Capture time-dependent queries exactly once and check that same snapshot.
  const query = Object.freeze({...tc.query});
  if (tc.panelRefs && tc.path==='/utility/v2/market/token/list') {
    keys = Object.hasOwn(query,'sortBy') ? sortedListKeys : panelListKeys;
  }
  if (Object.keys(query).length !== keys.length ||
      !keys.every(k => validValue(tc,k,query[k]))) return;
  return {service: tc.path.split('/')[1], path: tc.path, query};
}

async function afterWalletTimeout(id,reason,get,stopped) {
  let failure;
  try {
    // One fixed GET on the original reader, never a retry of the timed-out
    // operation. Do not re-enter runCase when the health check itself times out.
    const response=await get(health.id,{},id);
    if (response?.status!==200) {
      failure=Number.isInteger(response?.status)?'HTTP '+response.status:'无有效 HTTP 状态';
    } else {
      const verdict=health.check(response.body);
      if (verdict.status!=='passed') failure=verdict.reason;
    }
  } catch (error) {
    failure=error?.code==='TIMEOUT'?'请求超时':'未收到完整响应';
  }
  const detail=failure?'Wallet 健康检查失败（'+failure+'）':'Wallet 健康检查通过';
  if (failure) stopped.set('wallet',detail);
  return {id,status:'blocked',attempts:1,walletHealth:failure?'failed':'passed',reason:reason+'，'+detail};
}

export async function runCase(tc, get, stopped = new Map(), shouldStop, environment='production') {
  const {id, path} = tc;
  const service = tc.service ?? path.split('/')[1];
  const block = (reason, attempts) => ({id, status: 'blocked', reason, attempts});
  const chain=walletChain(tc);
  const skip=walletSkipReason(chain);
  if (skip) return {id,status:'skipped',attempts:0,reason:skip};
  if (path===chainsPath) stopped.delete(portfolioKey);
  let position;
  if (path===positionsPath && environment==='production') {
    const networks=stopped.get(portfolioKey);
    if (networks) {
      position=positionQuery(tc.query,networks);
      if (!position) return {id,status:'skipped',attempts:0,reason:'生产持仓目录未上架本项网络，未发送请求'};
    }
  }
  if (stopped.has(service)) return block('同一服务已暂停，' + stopped.get(service), 0);
  if (path===positionsPath && environment==='production' && !position) {
    return block('生产持仓目录不可用，未确认查询范围，未发送请求',0);
  }
  if (tc===directoryCase && environment==='production') {
    stopped.set('wallet:directory-invalid','生产网络目录不可用，未确认查询范围，未发送请求');
  }
  if (tc.module==='wallet' && (chain || tc.query.networkIdList || tc.query.allNetworkAccounts) &&
      stopped.has('wallet:directory-invalid')) return block(stopped.get('wallet:directory-invalid'),0);
  if (chain && stopped.has(unavailableKey(chain))) {
    return {id,status:'skipped',attempts:0,reason:stopped.get(unavailableKey(chain))};
  }
  if (tc.module==='wallet' && !chain && walletBatchQuery(tc.query,stopped)===null) {
    return {id,status:'skipped',attempts:0,reason:'本轮目录中批量查询的所有目标均未上架，未发请求'};
  }
  let response;
  try {
    response = await get(id);
  } catch (err) {
    if (err?.code === 'PARAMS') return block('用例路径或参数未获准', 0);
    if (err?.code === 'TIMEOUT' || err?.code === 'NETWORK') {
      const kind = err.code === 'TIMEOUT' ? '请求超时' : '网络连接异常';
      const reason = (tc.module === 'wallet' || path === chainsPath || path === positionsPath) && /^[A-Z_]{3,32}$/.test(err.detail)
        ? kind + '（' + err.detail + '）' : kind;
      if (chain && err.code==='TIMEOUT') {
        if (shouldStop?.()) return block(reason+'，已手动停止，未发送健康检查',1);
        return afterWalletTimeout(id,reason,get,stopped);
      }
      stopped.set(service, reason);
      return block(reason, 1);
    }
    return {id, status: 'failed', reason: '请求执行异常', attempts: 1};
  }
  const {status, body, query} = response ?? {};
  if (status===200 && body?.code===20344) {
    const reason='业务限频，code=20344';
    stopped.set(service, reason);
    return block(reason, 1);
  }
  if ([401, 403, 429].includes(status)) {
    const reason = '访问受限 HTTP ' + status;
    stopped.set(service, reason);
    return block(reason, 1);
  }
  if (status !== 200) {
    return {id, status: 'failed', reason: Number.isInteger(status) ? '响应异常 HTTP ' + status : '响应状态缺失', attempts: 1};
  }
  try {
    const result = tc.module==='wallet' || path===chainsPath ? tc.check(body,query,environment) : tc.check(body,position??query);
    if (path===chainsPath && result.portfolioNetworks) {
      stopped.set(portfolioKey,result.portfolioNetworks);
      return {id,...result,attempts:1};
    }
    if (tc===directoryCase && (result.directoryValid || ['passed','skipped'].includes(result.status))) {
      applyWalletDirectory(stopped,result,environment);
      return {id,...result,attempts:1};
    }
    return {id, status: result.status, reason: result.reason, attempts: 1};
  } catch {
    return {id, status: 'failed', reason: '响应校验异常', attempts: 1};
  }
}

export async function runGroup(scope, get, stopped = new Map(), environment='production', execute=runCase) {
  const rows = [];
  for (const tc of cases) {
    if (tc.module === scope) rows.push(await execute(tc, get, stopped,undefined,environment));
  }
  return rows;
}
