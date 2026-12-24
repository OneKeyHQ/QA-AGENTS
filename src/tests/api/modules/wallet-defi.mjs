// Wallet portfolio queries, independent of Earn. ServiceDeFi.ts and shared/types/defi.ts
// at app-monorepo 69a579bad8. The Apifox examples currently describe a device certificate.
import { ACCOUNTS, NETWORKS } from '../swap/data/fixtures.mjs';
import { count, define, empty, failed, object, passed, text } from './checks.mjs';
import { delistedB2 } from './wallet-networks.mjs';

export const chainsPath = '/wallet/v1/portfolio/chains';
export const positionsPath = '/wallet/v1/portfolio/positions';
export const portfolioKey = 'defi:networks';
const accountAddress = ACCOUNTS.evm;
const singles = [
  ['ethereum', 'Ethereum'], ['base', 'Base'], ['arbitrum', 'Arbitrum'],
  ['bsc', 'BNB Chain'], ['optimism', 'Optimism'], ['polygon', 'Polygon'],
];
const networkIds = keys => Object.freeze(keys.map(key => NETWORKS[key].id).sort());
const pair = networkIds(['ethereum', 'base']);
const batch = networkIds([...singles.map(([key]) => key), 'avalanche', 'zksync', 'linea', 'scroll']);
// GET /wallet/v1/portfolio/chains (test, 2026-12-15). Pin IDs independently of
// server order. Directory changes are reported, never used to dispatch new reads.
const additionalSingles = [
  [15, 'evm--1030', 'Conflux eSpace'],
  [16, 'evm--1088', 'Metis'],
  [17, 'evm--1111', 'WEMIX'],
  [18, 'evm--1116', 'Core DAO'],
  [19, 'evm--130', 'Unichain'],
  [20, 'evm--1313161554', 'Aurora'],
  [21, 'evm--14', 'Flare'],
  [22, 'evm--143', 'Monad'],
  [23, 'evm--146', 'Sonic'],
  [24, 'evm--167000', 'Taiko'],
  [25, 'evm--169', 'Manta Pacific'],
  [26, 'evm--196', 'X Layer'],
  [27, 'evm--200901', 'Bitlayer'],
  [28, 'evm--2020', 'Ronin'],
  [29, 'evm--204', 'opBNB'],
  [30, 'evm--2222', 'Kava'],
  // Keep 031 reserved for the delisted B² Mainnet.
  [32, 'evm--25', 'Cronos'],
  [33, 'evm--30', 'Rootstock'],
  [34, 'evm--324', 'zkSync Era'],
  [35, 'evm--34443', 'Mode'],
  [36, 'evm--4200', 'Merlin'],
  [37, 'evm--42220', 'Celo'],
  [38, 'evm--43114', 'Avalanche'],
  [39, 'evm--4663', 'Robinhood'],
  [40, 'evm--480', 'World Chain'],
  [41, 'evm--50', 'XDC Network'],
  [42, 'evm--5000', 'Mantle'],
  [43, 'evm--5042', 'Arc'],
  [44, 'evm--534352', 'Scroll'],
  [45, 'evm--59144', 'Linea'],
  [46, 'evm--60808', 'BOB'],
  [47, 'evm--747474', 'Katana'],
  [48, 'evm--7560', 'Cyber'],
  [49, 'evm--7777777', 'Zora'],
  [50, 'evm--8217', 'Kaia'],
  [51, 'evm--9745', 'Plasma'],
  [52, 'evm--988', ''],
  [53, 'evm--999', 'HyperEVM'],
  [54, 'evm--99901', ''],
];
const labels = [...singles.map(([key,name]) => [NETWORKS[key].id,name]),
  ...additionalSingles.map(([,id,name]) => [id,name])];
const allNetworks = labels.map(([id]) => id).sort();
const names = new Map(labels);
const networkLabel = id => names.get(id) ? names.get(id) + '（' + id + '）' : id;
const batches = [];
for (let start = 0; start < allNetworks.length; start += 10) {
  const ids = allNetworks.slice(start, start + 10);
  batches.push(ids.length === 1 ? ids[0] : Object.freeze(ids));
}
const unique = ids => Array.isArray(ids) && ids.every(text) && new Set(ids).size === ids.length;
if (!unique(allNetworks)) throw new Error('钱包 DeFi 单链样本重复或缺少网络编号');

function chains(data, _query, environment) {
  if (data.success === false || data.error) return failed('持仓支持目录查询未成功');
  const listed = data.networkIds;
  if (!unique(listed) || !listed.length || listed.some(id => !/^[a-z0-9-]{1,24}--[a-z0-9._-]{1,32}$/i.test(id))) {
    return failed('支持网络 networkIds 为空、重复或格式错误');
  }
  const ids = listed.filter(id => id !== delistedB2);
  const missing = allNetworks.filter(id => !ids.includes(id));
  const added = ids.filter(id => !allNetworks.includes(id));
  if (environment === 'production') {
    // Intersect with local samples. An API response cannot introduce a new request target.
    const portfolioNetworks = allNetworks.filter(id => ids.includes(id));
    if (!portfolioNetworks.length) return failed('生产持仓目录没有可核对的已登记网络');
    const reason = '生产持仓目录已匹配 ' + portfolioNetworks.length + ' 条链' +
      (missing.length ? '，已过滤 ' + missing.length + ' 条未上架网络' : '');
    const result = added.length ? empty(reason + '，新增网络尚未覆盖 ' + added.slice(0,20).join('、')) : passed(reason);
    return {...result, portfolioNetworks};
  }
  const changes = [];
  if (missing.length) changes.push('目录缺少已登记网络 ' + missing.join('、'));
  if (added.length) changes.push('新增网络尚未覆盖 ' + added.slice(0,20).join('、') +
    (added.length > 20 ? ' 等 ' + added.length + ' 条' : ''));
  if (changes.length) return failed(changes.join('，'));
  return passed('已核对支持目录中 ' + ids.length + ' 个有效网络' +
    (listed.length === ids.length ? '' : '，已排除下架的 B² Mainnet'));
}

// Never widen a registered query. Keep the original batch boundaries and account.
export function positionQuery(query, portfolioNetworks) {
  if (!portfolioNetworks) return null;
  const original = [query.networkId].flat();
  const ids = original.filter(id => portfolioNetworks.includes(id));
  if (!ids.length) return null;
  if (ids.length === original.length) return query;
  return Object.freeze({...query, networkId: ids.length === 1 ? ids[0] : Object.freeze(ids)});
}

const isDeBank = provider => provider.toLowerCase() === 'debank';
const validTotals = item => object(item) && count(item.positionCount) &&
  ['totalValue', 'totalDebt', 'totalReward', 'netWorth'].every(key => Number.isFinite(item[key]));

function assetProblem(asset, field) {
  if (!object(asset)) return ' 应为资产对象';
  if (!text(asset.symbol)) return '.symbol 缺失或为空';
  if (typeof asset.address !== 'string') return '.address 缺失或格式异常';
  if (!text(asset.amount) || !/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(asset.amount) ||
      !Number.isFinite(Number(asset.amount))) return '.amount 缺失或格式异常';
  if (!Number.isFinite(asset.value)) return '.value 缺失或非有效数值';
  // Match protocolValueUtils.isProtocolAssetValueUnavailable for omitted reward prices.
  // Check zero on the original mantissa so very small non-zero amounts do not underflow.
  if (!Object.hasOwn(asset, 'price')) {
    const zero = !/[1-9]/.test(asset.amount.split(/[eE]/,1)[0]);
    if (field === 'rewards' && (asset.value !== 0 || zero)) return;
    return '.price 缺失';
  }
  if (!Number.isFinite(asset.price)) return '.price 应为有效数值';
}

// Never put free-form upstream messages, arbitrary providers or untrusted IDs in the
// verdict. The local redacted trace preserves the actual response for investigation.
function networkWarning(message) {
  const detail = message.replace(/[_-]/g, ' ');
  return /\b(?:timed? out|timeout|etimedout|econnreset|econnrefused|enotfound|eai again|enetunreach|ehostunreach)\b/i.test(detail) ||
    /\b(?:network error|fetch failed|failed to fetch|rate limit(?:ed)?|too many requests|(?:debank|upstream|provider|service) unavailable)\b/i.test(detail) ||
    /\b(?:http(?: status)?|status(?: code)?)\s*[:=]?\s*(?:429|5\d\d)\b/i.test(detail) ||
    /超时|断网|限流|连接失败|网络异常|网络错误/.test(detail);
}

function positions(result, query, allNetworkBatch) {
  if (result.success !== true || result.error) return failed('钱包持仓查询未成功，检查 data.success 和业务错误');
  const {meta, data} = result;
  if (!object(meta)) return failed('缺少持仓查询元数据 data.meta');
  const requested = [query.networkId].flat();
  const provider = text(meta.provider) && isDeBank(meta.provider) ? 'DeBank' : '钱包持仓';
  if (meta.degraded === true) {
    if (meta.provider === 'none' && Array.isArray(meta.queriedNetworkIds) && !meta.queriedNetworkIds.length &&
        Array.isArray(meta.warnings) && meta.warnings.includes('All requested chains are unsupported by current providers')) {
      return failed(requested.map(networkLabel).join('、') + ' 当前数据源不支持，查询降级，未实际查询');
    }
    return failed(provider + '返回降级结果，检查 meta.degraded 和 warnings');
  }
  if (meta.degraded !== false || !Array.isArray(meta.warnings) || !meta.warnings.every(text)) {
    return failed('持仓降级标记或 warnings 结构异常');
  }
  if (meta.warnings.some(networkWarning)) {
    return failed(provider + ' 响应含网络或限频告警，检查 meta.warnings');
  }
  if (!text(meta.provider) || typeof meta.cached !== 'boolean') return failed('持仓来源或缓存标记异常');
  const inScope = ids => unique(ids) && ids.every(id => requested.includes(id));
  const echoed = meta.requestedNetworkIds;
  if (echoed !== undefined && !inScope(echoed)) return failed('回显的 requestedNetworkIds 与请求网络不一致');
  if (!object(data?.positions)) return failed('持仓 positions 应按网络分组');
  const buckets = data.positions;
  if (!inScope(Object.keys(buckets)) || !Object.values(buckets).every(Array.isArray)) {
    return failed('持仓分组包含未请求的网络或非数组数据');
  }
  // Compare to the original request, not the server echo, which may already
  // have dropped unsupported networks. Legacy responses can supply buckets.
  const queried = meta.queriedNetworkIds;
  if (queried !== undefined) {
    if (!inScope(queried)) return failed('实际查询范围 queriedNetworkIds 非法');
    const missing = requested.filter(id => !queried.includes(id) &&
      (allNetworkBatch || !Object.hasOwn(buckets, id)));
    if (missing.length) return failed('已查询 ' + (requested.length - missing.length) + '/' + requested.length +
      ' 条链，未实际查询 ' + missing.map(networkLabel).join('、') + '，不能按空仓处理');
  } else if (allNetworkBatch) {
    const unknown = requested.filter(id => !Object.hasOwn(buckets, id));
    if (unknown.length) return failed('缺少实际查询证据 ' + unknown.join('、') + '，检查 queriedNetworkIds 和持仓分组');
  }
  if (echoed !== undefined && echoed.length !== requested.length) {
    return failed('回显的 requestedNetworkIds 缺少 ' + requested.filter(id => !echoed.includes(id)).map(networkLabel).join('、'));
  }
  if (meta.summaryOnly === true) return failed('仅返回汇总，未取得持仓明细');
  const {totals, protocolSummaries} = data;
  if (!validTotals(totals) || !count(totals.protocolCount) || !Array.isArray(protocolSummaries) ||
      !protocolSummaries.every(s => validTotals(s) && text(s.protocol) && inScope(s.networkIds))) {
    return failed('持仓金额、数量或协议汇总结构异常');
  }
  const holdings = new Map();
  let rows = 0, debank = 0, cached = meta.cached, uncachedDeBank = false;
  for (const [id, list] of Object.entries(buckets)) {
    for (const [index, row] of list.entries()) {
      if (row?.networkId !== id || !text(row.owner) || row.owner.toLowerCase() !== accountAddress.toLowerCase()) {
        return failed(id + ' 持仓网络或所属地址与请求不一致');
      }
      if (!text(row.protocol) || !text(row.source?.provider) || typeof row.source.cached !== 'boolean') {
        return failed(id + ' 持仓协议、数据来源或缓存标记异常');
      }
      for (const field of ['assets', 'debts', 'rewards']) {
        const path = id + ' 持仓[' + index + '].' + field;
        if (!Array.isArray(row[field])) return failed(path + ' 应为数组');
        for (const [i, asset] of row[field].entries()) {
          const problem = assetProblem(asset, field);
          if (problem) return failed(path + '[' + i + ']' + problem);
        }
      }
      rows++;
      if (!holdings.has(row.protocol)) holdings.set(row.protocol, new Map());
      const byNetwork = holdings.get(row.protocol);
      byNetwork.set(id, (byNetwork.get(id) ?? 0) + 1);
      if (isDeBank(row.source.provider)) {
        debank++;
        uncachedDeBank ||= !meta.cached && !row.source.cached;
      }
      cached ||= row.source.cached;
    }
  }
  if (totals.positionCount !== rows || totals.protocolCount !== protocolSummaries.length) {
    return failed('持仓数或协议数与返回明细不一致');
  }
  // A single protocol summary can span multiple networks. Account for each
  // (protocol, network) once, even if a provider splits the protocol by chain.
  for (const summary of protocolSummaries) {
    const byNetwork = holdings.get(summary.protocol);
    let matches = 0;
    for (const id of summary.networkIds) {
      if (!byNetwork?.has(id)) return failed(id + ' 协议汇总与持仓明细不一致');
      matches += byNetwork.get(id);
      byNetwork.delete(id);
    }
    if (!matches || matches !== summary.positionCount) return failed('协议汇总中的持仓数与明细不一致');
    if (!byNetwork.size) holdings.delete(summary.protocol);
  }
  if (holdings.size) return failed('持仓明细缺少对应的协议汇总');
  const info = (cached ? '，含缓存' : '，未标记缓存') +
    (meta.warnings.length ? '，另有 ' + meta.warnings.length + ' 条告警' : '');
  if (!rows) return empty('持仓列表为空，未核验 DeBank 仓位明细' + info);
  if (!debank) return empty('已核对钱包持仓，仅返回其他数据源，未覆盖 DeBank' + info);
  if (query.isForceRefresh && !uncachedDeBank) {
    return empty('主动刷新仅取得缓存结果，未能验证 DeBank 实时持仓');
  }
  return passed('已核对 ' + rows + ' 条持仓，其中 DeBank ' + debank + ' 条' + info);
}

// Fixed per-ID payloads. No user-provided address, provider or network is forwarded.
const samples = new Map();
function sample(id, name, networkId, {isForceRefresh = false, allNetworkBatch = false} = {}) {
  const query = Object.freeze({ networkId, accountAddress, isForceRefresh });
  samples.set(id, query);
  const tc = define(id, 'defi', '钱包 DeFi · DeBank ' + name, positionsPath, query, null,
    (result, snapshot) => positions(result, snapshot, allNetworkBatch));
  return { ...tc, method: 'POST', query, check(body, snapshot = query) {
    if (Array.isArray(snapshot.networkId)) {
      if (body?.code === 40115) return failed('服务拒绝多链组合，code=40115，客户端会改为逐链查询');
      if (body?.code === 13004) return failed('批量请求超出服务限制，code=13004，客户端会拆分查询');
    }
    const result = tc.check(body, snapshot);
    const size = [snapshot.networkId].flat().length;
    if (!Array.isArray(networkId) || size === networkId.length || result.status === 'failed') return result;
    const reason = '本轮已上架 ' + size + '/' + networkId.length + ' 条链，' + result.reason;
    // The fixed two- and ten-chain boundary checks cannot pass at a smaller size.
    return allNetworkBatch ? {...result, reason} : empty('未覆盖原组合，' + reason);
  } };
}

export const cases = [
  define('API-DEFI-005', 'defi', '钱包 DeFi · 支持网络', chainsPath, {}, null, chains),
  ...singles.map(([key, name], i) => sample('API-DEFI-' + String(i + 6).padStart(3, '0'),
    name + ' 持仓', NETWORKS[key].id)),
  sample('API-DEFI-012', 'Ethereum + Base 双链持仓', pair),
  sample('API-DEFI-013', '10 链批量持仓上限', batch),
  sample('API-DEFI-014', 'Ethereum 主动刷新持仓', NETWORKS.ethereum.id, {isForceRefresh:true}),
  ...additionalSingles.map(([number, id, label]) => sample('API-DEFI-' + String(number).padStart(3,'0'),
    (label ? label + ' · ' : '') + id + ' 持仓', id)),
  ...batches.map((ids, i) => sample('API-DEFI-' + String(55+i).padStart(3,'0'),
    '所有网络 · 第 ' + (i+1) + '/' + batches.length + ' 批（' + [ids].flat().length + ' 链）',
    ids, {allNetworkBatch:true})),
];

export function positionRequest(id) {
  const query = samples.get(id);
  if (!query || !/^0x[a-f0-9]{40}$/i.test(query.accountAddress)) return;
  const ids = [query.networkId].flat();
  if (!unique(ids) || !ids.length || ids.length > 10 || ids.includes(delistedB2) ||
      !ids.every(n => /^evm--[1-9]\d*$/.test(n))) return;
  return { service: 'wallet', path: positionsPath, method: 'POST', query };
}
