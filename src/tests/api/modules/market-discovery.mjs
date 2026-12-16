// Public client reads from ServiceMarket and ServiceMarketV2. No returned ID,
// URL or pagination cursor is used to construct subsequent requests.
import {
  define, object, text, count, decimal, positive, signedDecimal, passed, failed, empty,
} from './checks.mjs';

const sparkline = points => Array.isArray(points) && points.every(p => Number.isFinite(p) && p >= 0);
const optional = (value, check) => value === undefined || check(value);
const quoteOrBlank = value => value == null || value === '' || decimal(value);
const page = (rows, total) => Array.isArray(rows) && count(total) && total >= rows.length &&
  (rows.length > 0 || total === 0);

// ServiceUniversalSearch.universalSearchRecommend filters nonpositive quotes
// before falling back to basic-config. UI row counts are not API limits.
export function trending(data) {
  if (!Array.isArray(data)) return failed('热门代币应返回数组');
  if (!data.length) return empty('热门代币列表为空');
  const seen = new Set();
  for (const row of data) {
    if (!object(row) || !text(row.network) || !text(row.symbol) || !text(row.name) ||
        !count(row.decimals) || typeof row.isNative !== 'boolean' ||
        !(text(row.address) || (row.isNative && row.address === ''))) {
      return failed('热门代币的网络、地址、名称或精度异常');
    }
    const address = row.network.startsWith('evm--') ? row.address.toLowerCase() : row.address;
    const key = JSON.stringify([row.network, address]);
    if (seen.has(key)) return failed('热门代币在同一网络出现重复地址');
    seen.add(key);
    if (![row.price, row.liquidity, row.volume_24h, row.volume24h, row.marketCap].every(quoteOrBlank) ||
        !optional(row.priceChange24hPercent, signedDecimal)) {
      return failed('热门代币价格、流动性、成交量、市值或涨跌幅异常');
    }
  }
  return data.some(row => positive(row.price))
    ? passed('已核对热门代币身份及可用报价')
    : empty('热门代币暂无可供搜索推荐的正价报价');
}

// Home uses three aggregated assets. The order and membership are dynamic.
function topCoins({ list, total }) {
  if (!page(list, total)) return failed('Top Coins 列表与总数不一致');
  if (!list.length) return empty('首页 Top Coins 暂无行情');
  const seen = new Set();
  for (const row of list) {
    if (!object(row) || !text(row.assetId) || seen.has(row.assetId) || !text(row.symbol) ||
        ('name' in row && typeof row.name !== 'string')) return failed('Top Coins 资产标识重复或名称异常');
    seen.add(row.assetId);
    if (!positive(row.price) || !decimal(row.marketCap) || !decimal(row.volume24h) ||
        !signedDecimal(row.priceChange24hPercent) || !signedDecimal(row.priceChange7dPercent) ||
        !sparkline(row.sparkline24h)) return failed('Top Coins 报价、涨跌幅或走势数据异常');
  }
  return passed('已核对首页 Top Coins 资产、报价和走势');
}

// resolveMarketAssetVariant checks selectedVariant and variants together.
// The selected entry can also be included in variants, or variants can be empty.
function bitcoinDetail({ asset, market, selectedVariant, variants }, query) {
  if (!object(asset) || asset.assetId !== query.assetId || !text(asset.symbol) ||
      asset.symbol.toUpperCase() !== 'BTC' || !text(asset.name)) return failed('BTC 详情资产身份不匹配');
  if (!object(market) || !positive(market.price) || !decimal(market.marketCap) ||
      !decimal(market.volume24h) || !signedDecimal(market.priceChange24hPercent) ||
      !(market.marketCapRank === null || (count(market.marketCapRank) && market.marketCapRank > 0))) {
    return failed('BTC 详情价格、涨跌幅、市值、排名或成交量异常');
  }
  if (!Array.isArray(variants)) return failed('BTC 详情缺少网络变体列表');
  const identities = new Map();
  let native = false;
  for (const row of [selectedVariant, ...variants]) {
    if (!object(row) || !text(row.variantId) || !text(row.networkId) ||
        typeof row.isNative !== 'boolean' || typeof row.isDefault !== 'boolean' ||
        !(row.isNative ? typeof row.tokenAddress === 'string' : text(row.tokenAddress))) {
      return failed('BTC 网络变体标识或地址无效');
    }
    const address = row.networkId.startsWith('evm--') ? row.tokenAddress.toLowerCase() : row.tokenAddress;
    const key = JSON.stringify([row.networkId, row.isNative, row.isNative ? '' : address]);
    if (identities.has(row.variantId) && identities.get(row.variantId) !== key) {
      return failed('同一 BTC 变体对应多个网络或代币');
    }
    identities.set(row.variantId, key);
    if (row.isNative && row.networkId === 'btc--0') native = true;
  }
  return native ? passed('已核对 BTC 资产详情和原生网络变体') : failed('BTC 详情未包含比特币主网原生资产');
}

// Both selector searches and the stock list use IMarketStockPublicListResponse.
// Quotes are optional, and priceUpdatedAt can stop advancing outside market hours.
function stocks({ items, total, nextCursor }, query) {
  if (!page(items, total) || (nextCursor != null && typeof nextCursor !== 'string')) {
    return failed('股票列表、总数或分页游标异常');
  }
  if (!items.length) return empty(query.query ? '股票搜索未返回可核验数据' : '股票行情列表为空');
  const seen = new Set();
  let found = false;
  for (const item of items) {
    if (!object(item) || !text(item.stockId) || !text(item.symbol) || !text(item.name) ||
        !['stock', 'etf', 'index'].includes(item.assetType) || item.currency !== 'USD') {
      return failed('股票标识、名称、资产类型或计价币种异常');
    }
    const id = item.stockId.trim().toUpperCase();
    if (seen.has(id)) return failed('股票列表出现重复 stockId');
    seen.add(id);
    if (!optional(item.price, positive) || !optional(item.priceChange24hPercent, signedDecimal) ||
        !optional(item.marketCap, decimal) || !optional(item.volume24h, decimal) ||
        !optional(item.sparkline, sparkline)) return failed('股票报价、成交量、市值或走势异常');
    if (id === 'AAPL' && item.symbol.toUpperCase() === 'AAPL' && item.assetType === 'stock') found = true;
  }
  if (query.query && !found) return failed('股票搜索未命中 AAPL 股票标识和代码');
  return passed(query.query ? '已核对 AAPL 搜索命中与股票身份' : '已核对股票目录、计价币种和可用行情');
}

export const cases = [
  define('API-MARKET-032', 'market', '搜索推荐 · 热门代币', '/utility/v2/market/trending',
    {}, null, trending),
  define('API-MARKET-033', 'market', '钱包首页 · Top Coins', '/utility/v1/market/asset/list',
    { currency: 'usd', type: 'top_coins', page: '1', limit: '3' }, null, topCoins),
  // Top Coins uses its own asset ID. The client test fixture 'bitcoin' isn't the live ID.
  define('API-MARKET-034', 'market', 'BTC 资产详情与原生网络', '/utility/v1/market/asset/detail',
    { assetId: 'btc', currency: 'usd' }, null, bitcoinDetail),
  define('API-MARKET-035', 'market', '股票行情 · 市值降序请求', '/utility/v1/stocks',
    { limit: '20', sortBy: 'marketCap', sortType: 'desc' }, null, stocks),
  define('API-MARKET-036', 'market', '股票搜索 · AAPL', '/utility/v1/stocks/search',
    { query: 'aapl', limit: '20' }, null, stocks),
];
