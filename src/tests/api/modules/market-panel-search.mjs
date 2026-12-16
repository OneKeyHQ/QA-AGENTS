// Main panel c418aac361, MARKET-SEARCH-001/002. Only public token identifiers
// are persisted here. The same ASTER contract occurred twice (#2 and #8).
import { count, define, failed, object, passed, positive, text } from './checks.mjs';
import { panelTokens } from './market-panel-tokens.mjs';

const sol = 'sol--101';
const aster = panelTokens.find(token => token.symbol === 'ASTER');
const sui = panelTokens.find(token => token.symbol === 'SUI');
// SPX, PUMP and ASTER precision: simulators/testdata/builtin-tokens/{sol,bsc}-top-50.json.
// Keep an unspecified EVM chain unspecified when the panel gives only a contract.
const contracts = {
  1: { network: sol, address: 'J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr', symbol: 'SPX', decimals: 8 },
  2: { network: aster.networkId, address: aster.tokenAddress, symbol: aster.symbol, decimals: aster.decimals },
  3: { network: sol, address: 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump' },
  4: { network: sol, address: 'A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS' },
  5: { network: sui.networkId, address: sui.tokenAddress, symbol: sui.symbol, decimals: sui.decimals, native: true },
  6: { network: sol, address: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', symbol: 'PUMP', decimals: 6 },
  7: { network: sol, address: 'CY1P83KnKwFYostvjQcoR2HJLyEJWRBRaVQmYyyD3cR8' },
  9: { address: '0x82ec31d69b3c289e541b50e30681fd1acad24444' },
  10: { address: '0x5d1c1c3a2e498d872dca538214f475699afb744a' },
};

const keywords = [
  ['btc', { network: 'btc--0', symbol: 'BTC', decimals: 8, native: true }],
  ['sol', { network: sol, symbol: 'SOL', decimals: 9, native: true }],
  ['eth', { network: 'evm--1', symbol: 'ETH', decimals: 18, native: true }],
  ['bnb', { network: 'evm--56', symbol: 'BNB', decimals: 18, native: true }],
  ['sui', contracts[5]], ['pump', contracts[6]], ['索拉拉', contracts[7]],
  ['ASTER', contracts[2]], ['哈基米', contracts[9]],
];

const evm = network => /^evm--[1-9]\d*$/.test(network);
const key = (network, address) => evm(network) ? address.toLowerCase() : address;
function matches(target, network, address, token) {
  if (target.network ? target.network !== network : !evm(network)) return false;
  // SUI is native and still has a Move type. Require both when supplied.
  if (target.native && !target.address) return token.isNative && token.symbol === target.symbol;
  return key(network, address) === key(network, target.address);
}

function searchHit(data, target) {
  // IMarketSearchV2Token[] and the panel's list envelope use decimal strings.
  // Only the older token_list envelope uses numeric prices.
  const legacy = !Array.isArray(data) && !('list' in data) && 'token_list' in data;
  const tokens = Array.isArray(data) ? data : legacy ? data.token_list : data.list;
  if (!Array.isArray(tokens)) return failed('搜索结果不是代币列表');
  if (!tokens.length) return failed('搜索结果为空，未命中面板目标');
  const seen = new Set();
  for (const token of tokens) {
    if (!object(token)) return failed('搜索结果存在无效代币');
    const network = 'network' in token ? token.network : token.networkId;
    const address = 'address' in token ? token.address : token.tokenAddress;
    if (!text(network) || !text(token.symbol) || typeof token.isNative !== 'boolean' ||
        !(text(address) || (token.isNative && address === '')) ||
        ('networkId' in token && token.networkId !== network) ||
        ('tokenAddress' in token && (typeof token.tokenAddress !== 'string' ||
          key(network, token.tokenAddress) !== key(network, address)))) {
      return failed('搜索结果的网络或代币标识缺失或矛盾');
    }
    if (!matches(target, network, address, token)) continue;
    if (seen.has(network)) return failed('搜索结果在同一网络重复命中目标');
    if ((target.symbol && token.symbol !== target.symbol) ||
        token.isNative !== Boolean(target.native) ||
        !count(token.decimals) || (target.decimals != null && token.decimals !== target.decimals) ||
        !(legacy ? Number.isFinite(token.price) && token.price > 0 : positive(token.price))) {
      return failed('搜索目标的币种、精度或价格异常');
    }
    seen.add(network);
  }
  return seen.size ? passed('搜索命中目标，已核对网络、资产、精度和价格') :
    failed('未命中指定网络与目标代币');
}

function searchCase(number, name, query, target, refs) {
  const tc = define('API-MARKET-' + number, 'market', name, '/utility/v2/market/search',
    { query }, 7590067, (data, snapshot) => {
      if (snapshot?.query !== query || Object.keys(snapshot).length !== 1) {
        return failed('搜索请求与面板样本不匹配');
      }
      return searchHit(data, target);
    });
  tc.panelRefs = Object.freeze(refs);
  return tc;
}

export const panelSearch = [
  ...keywords.map(([query, target], i) =>
    searchCase(601 + i, '代币搜索 · ' + query, query, target, ['MARKET-SEARCH-001#' + (i + 1)])),
  ...Object.entries(contracts).map(([index, target]) =>
    searchCase(610 + Number(index), '合约搜索 · ' + (target.symbol ?? '样本 ' + index),
      target.address, target, (index === '2' ? [2, 8] : [index]).map(i => 'MARKET-SEARCH-002#' + i))),
];
