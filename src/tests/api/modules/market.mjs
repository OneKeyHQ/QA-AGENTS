import { ACCOUNTS, NETWORKS } from '../swap/data/fixtures.mjs';
import {
  define, object, text, count, decimal, positive, signedDecimal, passed, failed, empty,
} from './checks.mjs';

// Contract and precision from docs/qa/requirements/DeFi-EtherFi-Liquid金库.md, Ethereum assets.
// Query only the token contract, never use it as a test wallet.
const weth = { networkId: NETWORKS.ethereum.id, tokenAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' };
const usdc = { networkId: NETWORKS.solana.id, tokenAddress: NETWORKS.solana.usdc };
const listQuery = { networkId: usdc.networkId, sortBy: 'liquidity', sortType: 'desc', page: '1', limit: '20' };
const addressKey = (network, address) => network.startsWith('evm--') ? address.toLowerCase() : address;
const matches = (network, actual, address) => text(network) && text(actual) && text(address) &&
  addressKey(network, actual) === addressKey(network, address);

function sameScope(row, query) {
  return (!('networkId' in row) || row.networkId === query.networkId) &&
    (!('tokenAddress' in row) || matches(query.networkId, row.tokenAddress, query.tokenAddress)) &&
    (!('accountAddress' in row) || row.accountAddress === query.accountAddress);
}

export function tokenList({ list, total, networkId }, query, panel = false) {
  if (!Array.isArray(list) || !count(total) || total < list.length ||
      (networkId !== undefined && networkId !== query.networkId)) return failed('行情列表、网络或总数异常');
  if (panel && query.page === '2') {
    return list.length ? failed('Solana 面板第 2 页预期为空') : passed('Solana 第 2 页为空，符合面板分页预期');
  }
  if (panel && !list.length) return failed('面板第 1 页行情列表为空');
  if (!list.length) return empty('行情列表为空，未核验代币数据');
  // Market rules §2.2: token/list returns the whole list. Only the UI limits visible rows.
  const seen = new Set();
  for (const [index, token] of list.entries()) {
    if (!object(token) || !text(token.symbol) || !text(token.name) ||
        !(text(token.address) || (token.isNative === true && token.address === '')) ||
        ('networkId' in token && query.networkId !== '' && token.networkId !== query.networkId) ||
        !count(token.decimals) || !decimal(token.price)) return failed('代币标识、网络或行情价格异常');
    // The all-networks request intentionally sends networkId=. The same address
    // can represent distinct assets on different networks.
    if (panel) {
      // #155 requires ten fields on the first item. IMarketTokenListItem
      // (428cbae14a) makes the logo, market cap and liquidity optional otherwise.
      if (!text(token.networkId) || typeof token.isNative !== 'boolean') {
        return failed('多链行情第 ' + (index+1) + ' 项的网络或原生标记异常');
      }
      for (const key of ['logoUrl','marketCap','liquidity']) {
        if (index > 0 && !(key in token)) continue;
        if (key === 'logoUrl' ? typeof token[key] !== 'string' : !decimal(token[key])) {
          return failed('多链行情第 ' + (index+1) + ' 项的 ' + key + ' 缺失或格式异常');
        }
      }
    }
    const network = query.networkId || token.networkId;
    const key = network + ':' + addressKey(network, token.address);
    if (seen.has(key)) return failed('同一网络的代币地址重复');
    seen.add(key);
  }
  if (!list.some(token => positive(token.price))) return failed('行情列表没有可核验的正价格');
  return passed('代币列表、网络、价格和唯一性已核对');
}

export function tokenDetail(symbol, decimals, native = false) {
  return (data, query) => {
    const { token, websocket } = data;
    if (!sameScope(data, query) || !object(token) || !matches(query.networkId, token.address, query.tokenAddress) ||
        !(Array.isArray(symbol) ? symbol.includes(token.symbol) : token.symbol === symbol) || token.decimals !== decimals ||
        ('networkId' in token && token.networkId !== query.networkId) ||
        ('isNative' in token && token.isNative !== native) || !positive(token.price)) {
      return failed('代币详情与目标资产或价格不符');
    }
    if (!object(websocket) || typeof websocket.txs !== 'boolean' || typeof websocket.kline !== 'boolean') {
      return failed('行情订阅能力字段异常');
    }
    return passed('目标代币、价格及订阅能力已核对');
  };
}

function tradePage(data, query, cursorRequired = true) {
  const { list, total, cursor, hasMore } = data;
  return Array.isArray(list) && sameScope(data, query) &&
    (!('total' in data) || (count(total) && total >= list.length)) &&
    (!('hasMore' in data) || typeof hasMore === 'boolean') &&
    (cursor == null || typeof cursor === 'string') && (!cursorRequired || !hasMore || text(cursor));
}

function trades(data, query) {
  return checkTrades(data, query, 'USDC', true);
}

// The v2 route uses offset pagination (app-monorepo 4c279e405a).
// v3 requires a cursor for the next page and has a per-request limit.
export function checkTrades(data, query, symbol, cursorRequired) {
  const { list } = data;
  if (!tradePage(data, query, cursorRequired) || (cursorRequired && (!count(Number(query.limit)) || list.length > Number(query.limit)))) {
    return failed('公开交易列表、查询范围或分页信息异常');
  }
  if (!list.length) return empty('公开交易列表为空，未核验交易方向与数量');
  for (const row of list) {
    if (!object(row) || !sameScope(row, query) || !text(row.hash) || !text(row.owner) || !['buy', 'sell'].includes(row.type) ||
        !count(row.timestamp) || !row.timestamp) return failed('交易标识、类型或时间异常');
    // MarketDetailV2 useTransactionItemData: the base asset is received on a buy.
    const [base, quote] = row.type === 'buy' ? [row.to, row.from] : [row.from, row.to];
    if (![base, quote].every(side => object(side) && text(side.symbol) && typeof side.address === 'string' &&
        positive(side.amount) && decimal(side.price)) ||
        base.address !== query.tokenAddress || base.symbol !== symbol || quote.address === query.tokenAddress ||
        ('volumeUSD' in row && (!Number.isFinite(row.volumeUSD) || row.volumeUSD < 0))) {
      return failed('交易方向、资产或数量与目标代币不符');
    }
  }
  return passed('公开交易方向、资产与数量已核对');
}

// TradingView fetchAccountTransactionMarks requests a range in Unix seconds.
// Account marks have no public-trades owner/price requirement or server row cap.
function marksQuery() {
  const end = Math.floor(Date.now() / 1000);
  return { ...usdc, accountAddress: ACCOUNTS.sol, currency: 'usd',
    timeFrom: String(end - 7 * 86400), timeTo: String(end) };
}

function accountMarks(data, query) {
  const from = Number(query.timeFrom), to = Number(query.timeTo);
  if (query.accountAddress !== ACCOUNTS.sol || query.networkId !== usdc.networkId ||
      query.tokenAddress !== usdc.tokenAddress || !count(from) || !count(to) || from >= to ||
      !tradePage(data, query)) return failed('账户买卖点的查询范围、列表或分页字段异常');
  if (!data.list.length) return empty('测试账户近 7 天无买卖点');
  for (const row of data.list) {
    if (!object(row) || !sameScope(row, query) || !text(row.hash) || !['buy','sell'].includes(row.type) ||
        !count(row.timestamp) || row.timestamp < from || row.timestamp > to) {
      return failed('账户买卖点身份、方向或秒级时间范围异常');
    }
    if (!positive(row.amount) || ![row.from, row.to].every(side =>
      object(side) && text(side.symbol) && typeof side.address === 'string' && positive(side.amount))) {
      return failed('账户买卖点的成交数量或交易双方资产异常');
    }
  }
  return passed('已核对账户买卖点的时间窗口、交易方向与双方数量');
}

// Never round 1.000000000000000001 to 1 or 100.000000000000000001 to 100.
function boundedDecimal(value, max) {
  if (!decimal(value)) return false;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) < max || (Number(whole) === max && !/[1-9]/.test(fraction));
}

export function holders(data, query) {
  if (!Array.isArray(data.list) || !sameScope(data, query)) return failed('持币人榜单结构或查询范围异常');
  if (!data.list.length) return empty('第三方数据源未返回持币人榜单');
  const seen = new Set();
  for (const row of data.list) {
    if (!object(row) || !text(row.accountAddress) || !positive(row.amount) || !decimal(row.fiatValue)) {
      return failed('持币人地址、数量或估值异常');
    }
    const key = addressKey(query.networkId, row.accountAddress);
    if (seen.has(key)) return failed('持币人榜单存在重复地址');
    seen.add(key);
    // Apifox amountRatio is a fraction, client percentage is in percentage points.
    if (('amountRatio' in row && !boundedDecimal(row.amountRatio, 1)) ||
        ('percentage' in row && !boundedDecimal(row.percentage, 100))) return failed('持币占比越界');
  }
  return passed('公开持币人、数量、估值及已返回的占比已核对');
}

function portfolio(data, query) {
  if (!Array.isArray(data.list) || !sameScope(data, query)) return failed('账户持仓结构或查询范围异常');
  if (!data.list.length) return empty('测试账户持仓列表为空，未核验具体仓位');
  for (const row of data.list) {
    if (!object(row) || !sameScope(row, query) || row.accountAddress !== query.accountAddress ||
        row.tokenAddress !== query.tokenAddress || row.symbol !== 'USDC') {
      return failed('持仓账户、代币或网络与请求不符');
    }
    if (![row.amount, row.tokenPrice, row.totalPrice].every(decimal)) return failed('持仓数量、单价或估值异常');
    // PnlCell ignores display placeholders when isPnlSupported is false.
    // Only available PnL values can be checked as signed decimals.
    if ('pnl' in row) {
      const { pnl } = row;
      if (!object(pnl) || typeof pnl.isPnlSupported !== 'boolean' ||
          !['totalPnlUsd', 'totalPnlPercent', 'unrealizedPnlUsd', 'unrealizedPnlPercent'].every(key =>
            pnl.isPnlSupported ? signedDecimal(pnl[key]) : !(key in pnl) || typeof pnl[key] === 'string')) {
        return failed('持仓收益开关或盈亏数值异常');
      }
    }
  }
  return passed('已核对账户和持仓代币身份、数量、价格及支持的盈亏字段');
}

function search(data, query) {
  const current = Array.isArray(data);
  const tokens = current ? data : data.token_list;
  if (!Array.isArray(tokens)) return failed('代币搜索结果结构异常');
  if (!tokens.length) return empty('搜索结果为空，未核验目标代币');
  // A symbol search may return USDC on several networks. Require a known mint
  // instead of accepting an arbitrary same-symbol token or assuming a ranking.
  const bySymbol = query.query === 'USDC';
  const seen = new Set();
  for (const item of tokens) {
    if (!object(item) || !text(item.network) || !text(item.symbol) ||
        !(text(item.address) || (item.isNative === true && item.address === ''))) {
      return failed('搜索结果缺少网络或代币标识');
    }
    const target = (item.network === usdc.networkId && item.address === usdc.tokenAddress) ||
      (bySymbol && item.network === NETWORKS.ethereum.id && matches(item.network, item.address, NETWORKS.ethereum.usdc));
    if (!target) continue;
    if (seen.has(item.network) || item.symbol !== 'USDC' || item.isNative !== false || item.decimals !== 6 ||
        !(current ? positive(item.price) : Number.isFinite(item.price) && item.price > 0)) {
      return failed('搜索目标重复或代币信息与预期不符');
    }
    seen.add(item.network);
  }
  if (!seen.size) return failed('未命中已核实网络与合约的目标代币');
  return passed('搜索命中的代币网络、合约、精度和价格有效');
}

// ServiceMarketV2.fetchMarketBasicConfig and IMarketBasicConfigData.
// Inspect configuration only. Never visit URLs or request data for returned tokens.
function basicConfig({ networkList, refreshInterval, minLiquidity, perpsCategories }) {
  if (!Array.isArray(networkList) || !networkList.length) return failed('行情配置缺少可用网络');
  const seen = new Set();
  for (const network of networkList) {
    if (!object(network) || !text(network.networkId) || !text(network.name) || seen.has(network.networkId)) {
      return failed('行情网络标识缺失、重复或名称无效');
    }
    seen.add(network.networkId);
  }
  if (!Number.isFinite(refreshInterval) || refreshInterval <= 0 ||
      !Number.isFinite(minLiquidity) || minLiquidity < 0) {
    return failed('行情刷新周期或流动性配置异常');
  }
  if (perpsCategories !== undefined && (!Array.isArray(perpsCategories) ||
      !perpsCategories.every(tab => object(tab) && text(tab.categoryId) && text(tab.name)) ||
      new Set(perpsCategories.map(tab => tab.categoryId)).size !== perpsCategories.length)) {
    return failed('合约行情分类缺少标识、名称或存在重复 categoryId');
  }
  return passed('行情网络、刷新周期、最低流动性及已返回的合约分类已核对');
}

const market = (number, name, path, query, source, check) =>
  define('API-MARKET-' + String(number).padStart(3, '0'), 'market', name, '/utility' + path, query, source, check);

export const cases = [
  market(1, 'Solana 行情列表', '/v2/market/token/list', listQuery, 7549742, tokenList),
  market(2, 'Solana USDC 详情', '/v2/market/token/detail', usdc, 7549758, tokenDetail('USDC', 6)),
  market(4, '公开代币交易记录', '/v3/market/token/transactions', { ...usdc, limit: '10' }, 7560813, trades),
  market(5, 'Solana USDC 公开持币人榜单', '/v2/market/token/top-holders', usdc, 7560817, holders),
  market(6, '按合约搜索代币', '/v2/market/search', { query: usdc.tokenAddress }, 7590067, search),
  market(7, '我的持仓 · Solana USDC', '/v2/market/account/portfolio',
    { ...usdc, accountAddress: ACCOUNTS.sol, currency: 'usd' }, 7560828, portfolio),
  market(8, '按符号搜索 USDC', '/v2/market/search', { query: 'USDC' }, 7590067, search),
  market(9, '以太坊 WETH 公开持币人榜单', '/v2/market/token/top-holders', weth, 7560817, holders),
  market(27, '行情基础配置与网络列表', '/v2/market/basic-config', { configVersion: '2' }, null, basicConfig),
  market(30, '以太坊 WETH 详情', '/v2/market/token/detail', weth, 7549758, tokenDetail('WETH', 18)),
  market(31, '以太坊行情列表', '/v2/market/token/list', { ...listQuery, networkId: weth.networkId }, 7549742, tokenList),
  market(37, '图表买卖点 · Solana USDC 近 7 天', '/v2/market/account/token/transactions', marksQuery, null, accountMarks),
];
