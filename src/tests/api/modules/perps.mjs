// Only GET queries. The associated Apifox flows are not executed.
import { cases as unifold } from './perps-unifold.mjs';
import {
  define, object, text, count, decimal, positive, signedDecimal, passed, failed, empty,
} from './checks.mjs';

const assetTypeVersion = '3';
const switches = ['disablePerp', 'ipDisablePerp', 'usePerpWeb', 'disablePerpActionPerp', 'unifoldDepositEnabled'];

// buildDepositConfigFromTokensByNetwork preserves the network on each token.
// The same symbol or token can occur on different networks.
function validDepositTokens(networks) {
  if (!object(networks)) return false;
  for (const [network, tokens] of Object.entries(networks)) {
    if (!text(network) || !Array.isArray(tokens)) return false;
    const seen = new Set();
    for (const token of tokens) {
      if (!object(token) || !text(token.name) || !text(token.symbol) || !count(token.decimals) ||
          typeof token.logoURI !== 'string' || typeof token.isNative !== 'boolean' ||
          ('isDefault' in token && typeof token.isDefault !== 'boolean') ||
          !(text(token.contractAddress) || (token.isNative && token.contractAddress === ''))) return false;
      const key = network.startsWith('evm--') ? token.contractAddress.toLowerCase() : token.contractAddress;
      if (seen.has(key)) return false;
      seen.add(key);
    }
  }
  return true;
}

// ServiceHyperliquid._fetchPerpsConfigByServer and IPerpServerConfigResponse.
function perpsConfig({ referrerConfig: ref, tokenSelectorTabs: tabs, commonConfig: common,
  tokenSearchAliases: aliases, depositTokensByNetwork }) {
  if (!object(ref) || ('agentTTL' in ref && !count(ref.agentTTL)) ||
      ('referrerRate' in ref && (!Number.isFinite(ref.referrerRate) || ref.referrerRate < 0))) {
    return failed('合约公共配置缺失或字段异常');
  }
  // The service also sends numeric versions. Both representations are usable here.
  if ('configVersion' in ref && !text(ref.configVersion) && !Number.isFinite(ref.configVersion)) {
    return failed('合约公共配置的版本值无效');
  }
  if (tabs !== undefined && (!Array.isArray(tabs) || !tabs.every(tab =>
    object(tab) && text(tab.tabId) && text(tab.name) && Array.isArray(tab.tokens) &&
    tab.tokens.every(text) && new Set(tab.tokens).size === tab.tokens.length) ||
    new Set(tabs.map(tab => tab.tabId)).size !== tabs.length)) {
    return failed('合约分类或标的配置异常');
  }
  if (aliases !== undefined && (!object(aliases) || !Object.entries(aliases).every(([coin, item]) =>
    text(coin) && object(item) && Array.isArray(item.aliases) && item.aliases.every(text) &&
    (!('subtitle' in item) || typeof item.subtitle === 'string')))) {
    return failed('合约搜索别名或标签配置异常');
  }
  if (common !== undefined && (!object(common) ||
      switches.some(key => key in common && typeof common[key] !== 'boolean') ||
      ('withdrawChannel' in common && !['cctp', 'legacy'].includes(common.withdrawChannel)))) {
    return failed('合约功能开关或提币通道配置异常');
  }
  if (depositTokensByNetwork !== undefined && !validDepositTokens(depositTokensByNetwork)) {
    return failed('充值代币配置 depositTokensByNetwork 的网络、资产标识、精度或标记异常');
  }
  return ['agentTTL', 'referrerRate', 'configVersion'].some(key => key in ref) || tabs?.length ||
    switches.some(key => key in (common ?? {}))
    ? passed('合约公共配置已核对') : failed('缺少可核验的合约配置项');
}

// ServiceMarketV2.fetchMarketPerpsTokenList / IMarketPerpsTokenListData.
function tokenList(data, query) {
  if (!Array.isArray(data.tokens)) return failed('合约行情 tokens 列表结构异常');
  if (!count(data.updatedAt) || !data.updatedAt) return failed('合约行情更新时间 updatedAt 异常');
  if ('category' in data && data.category !== query.category) return failed('合约行情分类与请求不符');
  if (!data.tokens.length) return empty('该分类暂无合约行情，无法核对标的和价格');
  const seen = new Set();
  for (const token of data.tokens) {
    // The full name includes the DEX prefix. displayName can be shared.
    if (!object(token) || !text(token.name) || !text(token.displayName) || typeof token.tokenImageUrl !== 'string') {
      return failed('合约标的名称、显示名或图标字段异常');
    }
    if (seen.has(token.name)) return failed('合约列表出现重复标的');
    seen.add(token.name);
    if (!Number.isFinite(token.maxLeverage) || token.maxLeverage < 1) {
      return failed('合约最大杠杆 maxLeverage 异常');
    }
    if (!positive(token.markPrice)) return failed('合约标记价格 markPrice 异常');
    if (!decimal(token.prevDayPrice)) return failed('合约前日价格 prevDayPrice 异常');
    if (!Number.isFinite(token.change24hPercent)) return failed('合约涨跌幅 change24hPercent 异常');
    if (!decimal(token.volume24h)) return failed('合约交易量 volume24h 异常');
    if (!decimal(token.openInterest)) return failed('合约未平仓量 openInterest 异常');
    if (!signedDecimal(token.fundingRate)) return failed('合约资金费率 fundingRate 异常');
  }
  return passed('合约标的、杠杆、价格、交易量、未平仓量和资金费率已核对');
}

// docs/qa/rules/perps-rules.md §9. Both HyperCore destinations use 16-byte
// token IDs. These identify the requested catalog, not a recipient account.
const hyperCore = { destinationChainType: 'ethereum', destinationChainId: '1337' };
const perp = { ...hyperCore, destinationTokenAddress: '0x00000000000000000000000000000000' };
const spot = { ...hyperCore, destinationTokenAddress: '0x6d1e7cde53ba9467b783cb7c530ce054' };
const nonnegative = value => Number.isFinite(value) && value >= 0;

// ServiceUnifoldDeposit.getSupportedAssets accepts the vendor array with or
// without a second data wrapper. Inspect every row before client filtering.
function supportedAssets(data, query) {
  const assets = Array.isArray(data) ? data : data.data;
  if (!Array.isArray(assets)) return failed('支持资产目录结构异常');
  if (Object.keys(query).some(key => key in data && data[key] !== query[key])) {
    return failed('支持资产目录回显的目标与请求不一致');
  }
  if (!assets.length) return empty('支持资产目录为空，无法核对来源网络和最低存款金额');
  const symbols = new Set();
  for (const asset of assets) {
    if (!object(asset) || !text(asset.symbol) || symbols.has(asset.symbol) || !text(asset.name) ||
        typeof asset.icon_url !== 'string' || typeof asset.is_stablecoin !== 'boolean' ||
        typeof asset.is_newly_added !== 'boolean' || !Array.isArray(asset.chains) || !asset.chains.length) {
      return failed('支持资产标识、标记或来源网络列表异常');
    }
    symbols.add(asset.symbol);
    const seen = new Set();
    for (const chain of asset.chains) {
      // A native source asset can have an empty token_address.
      if (!object(chain) || !text(chain.chain_id) || !text(chain.chain_type) || !text(chain.chain_name) ||
          typeof chain.icon_url !== 'string' || typeof chain.token_address !== 'string' || !count(chain.decimals)) {
        return failed('来源网络、代币标识或精度异常');
      }
      const key = JSON.stringify([chain.chain_type, chain.chain_id, chain.token_address]);
      if (seen.has(key)) return failed('同一资产的来源网络和代币组合重复');
      seen.add(key);
      if (!nonnegative(chain.minimum_deposit_amount_usd) || !nonnegative(chain.estimated_processing_time) ||
          !nonnegative(chain.max_slippage_percent) || !Number.isFinite(chain.estimated_price_impact_percent)) {
        return failed('最低存款金额、预计时间、滑点或价格影响异常');
      }
    }
  }
  return passed('已核对支持资产、来源网络、精度和存款限制');
}

const listPath = '/utility/v2/market/perps/token-list';
const assetsPath = '/wallet/v1/perp/unifold/supported-assets';
// IMarketPerpsCategoryId plus the watchlist's explicit "all". Never turn
// arbitrary server-provided category identifiers into requests.
function categoryCase(id, category, label) {
  return define('API-PERPS-' + id, 'perps', '合约行情 · ' + label, listPath,
    { category, assetTypeVersion }, null, (data, query) =>
      query.category === category && query.assetTypeVersion === assetTypeVersion
        ? tokenList(data, query) : failed('合约行情请求分类或资产版本不符'));
}
export const cases = [
  define('API-PERPS-001', 'perps', '合约公共配置', '/utility/v1/perp-config',
    { assetTypeVersion }, 7642500, perpsConfig),
  categoryCase('002', 'all', '全部标的'),
  categoryCase('003', 'hot', '首页热门'),
  categoryCase('004', 'crypto', '加密资产'),
  define('API-PERPS-005', 'perps', '支持资产目录 · HyperCore 永续 USDC', assetsPath, perp, null, supportedAssets),
  define('API-PERPS-006', 'perps', '支持资产目录 · HyperCore 现货 USDC', assetsPath, spot, null, supportedAssets),
  categoryCase('007', 'newList', '新上线'),
  categoryCase('008', 'stocks', '股票'),
  categoryCase('009', 'metals', '贵金属'),
  categoryCase('010', 'indices', '指数'),
  categoryCase('011', 'commodities', '大宗商品'),
  categoryCase('012', 'pre-ipo', '上市前'),
  categoryCase('013', 'forex', '外汇'),
  ...unifold,
  // Active Market basic-config categories beyond the client's named union (2026-12-14).
  categoryCase('016', 'pre-launch', '盘前交易'),
  categoryCase('017', 'etfs', 'ETF'),
];
