// Public Earn GET checks. sourceIds identify related Apifox scenarios.
// Private portfolio, order and signing steps are excluded. K-087, K-608.
const passed = reason => ({ status: 'passed', reason });
const failed = reason => ({ status: 'failed', reason });
const blocked = reason => ({ status: 'blocked', reason });
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && !!value.trim();
const identifier = value => text(value) && !/[{}\s]/.test(value);
const network = value => identifier(value) && /^[^-]+--.+$/.test(value);
const listOf = (list, valid) => Array.isArray(list) && list.length > 0 && list.every(valid);

function checkResponse(inspect, requireMessage = false) {
  return body => {
    if (!record(body) || body.code !== 0) return failed('收益接口业务码缺失或异常');
    if ((requireMessage || 'message' in body) && typeof body.message !== 'string') {
      return failed('响应消息字段缺失或类型异常');
    }
    return inspect(body.data, body);
  };
}

// Apifox v2/available-assets and IEarnAvailableAssetV2. A displaySymbol is
// only a label and cannot replace the canonical lookup key.
function assets(data) {
  if (!Array.isArray(data?.assets)) return failed('新版资产目录结构异常');
  if (!data.assets.length) return blocked('资产目录为空，未核实资产信息');
  for (const item of data.assets) {
    if (!record(item) || !['normal', 'airdrop'].includes(item.type) ||
        !network(item.networkId) || !identifier(item.provider) || !text(item.symbol) ||
        /[{}]/.test(item.symbol) ||
        ('vault' in item && item.vault !== '' && !identifier(item.vault))) {
      return failed('资产类型、网络、协议、币种或金库字段异常');
    }
  }
  return passed('已核对新版资产目录的类型、网络、协议和币种');
}

// Apifox groups capabilities. The client also consumes one row per action
// (app-monorepo 428cbae14a, shared/types/defi.ts). Reject hybrid payloads.
const actions = new Set(['withdraw', 'repay', 'claim', 'claimWithdrawal', 'permit', 'removeLiquidity']);
function protocols(data) {
  if (!Array.isArray(data?.protocols)) return failed('协议能力目录结构异常');
  if (!data.protocols.length) return blocked('协议目录为空，未核实支持的操作');
  let shape;
  for (const row of data.protocols) {
    if (!record(row) || !identifier(row.protocolId)) return failed('协议标识缺失或异常');
    const grouped = 'supportedActions' in row || 'supportedNetworks' in row;
    const flat = 'action' in row || 'networkId' in row || 'positionCategory' in row;
    if (grouped === flat || (shape !== undefined && shape !== grouped)) {
      return failed('协议能力字段缺失或混用不同结构');
    }
    shape = grouped;
    if (grouped) {
      if (!listOf(row.supportedActions, identifier) || !listOf(row.supportedNetworks, network)) {
        return failed('协议支持的操作或网络列表异常');
      }
    } else if (!network(row.networkId) || !text(row.positionCategory) || !actions.has(row.action)) {
      return failed('协议操作、网络或仓位类别异常');
    }
  }
  return passed('已核对公开协议标识及其支持的操作与网络');
}

// Pendle collection §8.1 and IApyHistoryItem. Historical APY can be zero or
// negative. A fixed yield, expiry date or freshness interval is not assumed.
const pendle = { networkId: 'evm--1', provider: 'pendle', symbol: 'sUSDe' };
const matchesMarket = item => Object.entries(pendle).every(([field, value]) =>
  !(field in item) || item[field] === value);
function history(data, body) {
  if (!Array.isArray(data) || !data.length) return failed('固定收益历史序列缺失或为空');
  if (!matchesMarket(body)) return failed('历史收益响应与指定市场不符');
  const now = Date.now();
  for (const item of data) {
    if (!record(item) || !matchesMarket(item)) return failed('历史收益样本与指定市场不符');
    if (!Number.isSafeInteger(item.timestamp) || item.timestamp <= 0 || item.timestamp > now ||
        typeof item.apy !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(item.apy) ||
        !Number.isFinite(Number(item.apy))) {
      return failed('历史收益样本的时间或年化收益率异常');
    }
  }
  return passed('已核对固定收益历史序列的时间和年化收益率');
}

// ServiceStaking.getFAQListForHome / IEarnFAQList. Public, no account selector.
function faq(data) {
  if (!Array.isArray(data?.list)) return failed('常见问题列表结构异常');
  if (!data.list.length) return blocked('常见问题列表为空，未核实问答内容');
  if (!data.list.every(item => text(item?.question) && text(item.answer))) {
    return failed('常见问题的标题或答案缺失');
  }
  return passed('已核对首页常见问题及答案');
}

export const cases = [
  {
    id: 'API-DEFI-001', module: 'defi', name: '新版收益资产目录',
    path: '/earn/v2/available-assets', query: {}, sourceIds: [7588623],
    check: checkResponse(assets, true),
  },
  {
    id: 'API-DEFI-002', module: 'defi', name: '投资组合支持的协议与操作',
    path: '/earn/v1/defi/supported-protocols', query: {}, sourceIds: [7588630],
    check: checkResponse(protocols, true),
  },
  {
    id: 'API-DEFI-003', module: 'defi', name: '以太坊 Pendle sUSDe 年化收益历史',
    path: '/earn/v1/apy/history', query: { ...pendle }, sourceIds: [7999602],
    check: checkResponse(history, true),
  },
  {
    id: 'API-DEFI-004', module: 'defi', name: '收益首页常见问题',
    path: '/earn/v1/faq/list', query: {}, sourceIds: [],
    check: checkResponse(faq),
  },
];
