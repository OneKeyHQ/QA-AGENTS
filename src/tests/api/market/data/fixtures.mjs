/** Samples from Apifox Market v2 export + well-known natives for Kline examples. */

const JOE_ADDRESS = '0x6e84a6216eA6dACC71eE8E6b0a5B7322EEbC0fDd';

export const TRUMP = {
  symbol: 'TRUMP',
  tokenAddress: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
  networkId: 'sol--101',
};

export const SHIB = {
  symbol: 'SHIB',
  tokenAddress: '0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce',
  networkId: 'evm--1',
};

export const MSOL = {
  symbol: 'mSOL',
  tokenAddress: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
  networkId: 'sol--101',
};

export const SOL_ACCOUNT = '99QZMLPuivUmKNuDi2Kj9FuDomQ8WdAtt57JzcccaFt5';
export const BTC_ACCOUNT = 'bc1qxen4232s9uyms7vhz5yj4nssjcgcw4ngt25gzm';
export const USDC_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export const BANNER_TOKEN_LIST_ID = '6937e66217f908fb9f434f0c';
export const BANNER_PERPS_LIST_ID = '699d4dc80658b01e5889798b';

/** 与 App 实际请求一致：type=trending&timeFrame=4&currency=usd，不带 sortBy。limit=20 不保证 list.length≤20。 */
export const TOKEN_LIST_QUERY = {
  page: 1,
  limit: 20,
  minLiquidity: 5000,
  type: 'trending',
  timeFrame: 4,
  currency: 'usd',
};

export const TOKEN_LIST_SORT_BY = ['liquidity', 'mc', 'v24hUSD', 'v24hChangePercent'];

/** 与 Apifox「list 所有网络」一致；不含 zkSync（实测 code=30009）。 */
export const TOKEN_LIST_NETWORKS = [
  { networkId: 'sol--101', label: 'Solana' },
  { networkId: 'evm--56', label: 'BSC' },
  { networkId: 'evm--1', label: 'Ethereum' },
  { networkId: 'evm--137', label: 'Polygon' },
  { networkId: 'evm--8453', label: 'Base' },
  { networkId: 'evm--42161', label: 'Arbitrum' },
  { networkId: 'evm--43114', label: 'Avalanche' },
  { networkId: 'evm--10', label: 'Optimism' },
  { networkId: 'sui--mainnet', label: 'Sui' },
];

/** 与 token 列表 9 条链对齐：详情各测一个样本 token。 */
export const MARKET_NETWORK_TOKENS = [
  { label: 'Solana', networkId: 'sol--101', symbol: 'TRUMP', tokenAddress: TRUMP.tokenAddress },
  { label: 'BSC', networkId: 'evm--56', symbol: 'ASTER', tokenAddress: '0x000ae314e2a2172a039b26378814c252734f556a' },
  { label: 'Ethereum', networkId: 'evm--1', symbol: 'SHIB', tokenAddress: SHIB.tokenAddress },
  { label: 'Polygon', networkId: 'evm--137', symbol: 'WMATIC', tokenAddress: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270' },
  { label: 'Base', networkId: 'evm--8453', symbol: 'AERO', tokenAddress: '0x940181a94A35A4569E4529A3CDfB74e38FD98631' },
  { label: 'Arbitrum', networkId: 'evm--42161', symbol: 'AAVE', tokenAddress: '0xba5DdD1f9d7F570dc94a51479a000E3BCE967196' },
  { label: 'Avalanche', networkId: 'evm--43114', symbol: 'JOE', tokenAddress: JOE_ADDRESS },
  { label: 'Optimism', networkId: 'evm--10', symbol: 'VELO', tokenAddress: '0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db' },
  { label: 'Sui', networkId: 'sui--mainnet', symbol: 'SUI', tokenAddress: '0x2::sui::SUI' },
];

/** 持仓榜只保留实测有 holders 的链；其余链未返回则 skip。 */
const HOLDERS_NETWORK_IDS = new Set(['sol--101', 'evm--56', 'evm--1', 'evm--8453']);
export const HOLDERS_NETWORK_TOKENS = MARKET_NETWORK_TOKENS.filter((token) => (
  HOLDERS_NETWORK_IDS.has(token.networkId)
));

export class MarketSkipError extends Error {
  constructor(message) {
    super(message);
    this.skip = true;
  }
}

/** GET /search symbol 关键词。expected 为空则只校验返回数组。 */
export const SEARCH_SYMBOL_CASES = [
  { query: 'btc', expected: '' },
  { query: 'sol', expected: '' },
  { query: 'eth', expected: '' },
  { query: 'bnb', expected: '' },
  { query: 'sui', expected: '0x2::sui::SUI' },
  { query: 'pump', expected: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn' },
  { query: '索拉拉', expected: 'CY1P83KnKwFYostvjQcoR2HJLyEJWRBRaVQmYyyD3cR8' },
  { query: 'ASTER', expected: '0x000ae314e2a2172a039b26378814c252734f556a' },
  { query: '哈基米', expected: '0x82ec31d69b3c289e541b50e30681fd1acad24444' },
];

/** GET /search 合约地址。结果须包含同一 address。 */
export const SEARCH_CONTRACT_CASES = [
  { query: 'J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr', expected: 'J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr' },
  { query: '0x000ae314e2a2172a039b26378814c252734f556a', expected: '0x000ae314e2a2172a039b26378814c252734f556a' },
  { query: 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump', expected: 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump' },
  { query: 'A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS', expected: 'A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS' },
  { query: '0x2::sui::SUI', expected: '0x2::sui::SUI' },
  { query: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', expected: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn' },
  { query: 'CY1P83KnKwFYostvjQcoR2HJLyEJWRBRaVQmYyyD3cR8', expected: 'CY1P83KnKwFYostvjQcoR2HJLyEJWRBRaVQmYyyD3cR8' },
  { query: '0x000ae314e2a2172a039b26378814c252734f556a', expected: '0x000ae314e2a2172a039b26378814c252734f556a' },
  { query: '0x82ec31d69b3c289e541b50e30681fd1acad24444', expected: '0x82ec31d69b3c289e541b50e30681fd1acad24444' },
  { query: '0x5d1c1c3a2e498d872dca538214f475699afb744a', expected: '0x5d1c1c3a2e498d872dca538214f475699afb744a' },
];

export const TOKEN_LIST_ITEM_KEYS = [
  'isNative',
  'networkId',
  'address',
  'logoUrl',
  'name',
  'symbol',
  'decimals',
  'marketCap',
  'liquidity',
  'price',
];

export function klineWindow(interval = '1H') {
  const to = Math.floor(Date.now() / 1000);
  const span = {
    '1s': 10 * 60,
    '1m': 2 * 3600,
    '15m': 24 * 3600,
    '1H': 7 * 86400,
    '4H': 14 * 86400,
    '1D': 90 * 86400,
    '1W': 365 * 86400,
  };
  return { timeFrom: to - (span[interval] || 86400), timeTo: to };
}

/** Apifox 接口管理里 token K线图 的命名样本。KOGE 导出未带合约，先跳过。 */
export const KLINE_TOKENS = [
  { name: 'Solana-Trump', pair: 'TRUMP/SOL', network: 'sol--101', tokenAddress: TRUMP.tokenAddress, interval: '1H' },
  { name: 'Solana-SOL', pair: 'SOL/SOL', network: 'sol--101', tokenAddress: 'So11111111111111111111111111111111111111112', interval: '1H' },
  { name: 'BSC-BNB', pair: 'BNB/BNB', network: 'evm--56', tokenAddress: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', interval: '1H' },
  { name: 'Ethereum-LINK', pair: 'LINK/ETH', network: 'evm--1', tokenAddress: '0x514910771AF9Ca656af840dff83E8264EcF986CA', interval: '1H' },
  { name: 'Ethereum-ETH', pair: 'ETH/ETH', network: 'evm--1', tokenAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', interval: '1H' },
  { name: 'Base-AERO', pair: 'AERO/ETH', network: 'evm--8453', tokenAddress: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', interval: '1H' },
  { name: 'Base-ETH', pair: 'ETH/ETH', network: 'evm--8453', tokenAddress: '0x4200000000000000000000000000000000000006', interval: '1H' },
  { name: 'Arbitrum-AAVE', pair: 'AAVE/ETH', network: 'evm--42161', tokenAddress: '0xba5DdD1f9d7F570dc94a51479a000E3BCE967196', interval: '1H' },
  { name: 'Arbitrum-ETH', pair: 'ETH/ETH', network: 'evm--42161', tokenAddress: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', interval: '1H' },
  { name: 'Avalanche-JOE', pair: 'JOE/AVAX', network: 'evm--43114', tokenAddress: JOE_ADDRESS, interval: '1H' },
  { name: 'Avalanche-AVAX', pair: 'AVAX/AVAX', network: 'evm--43114', tokenAddress: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7', interval: '1H' },
  { name: 'Optimism-VELO', pair: 'VELO/ETH', network: 'evm--10', tokenAddress: '0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db', interval: '1H' },
  { name: 'Optimism-ETH', pair: 'ETH/ETH', network: 'evm--10', tokenAddress: '0x4200000000000000000000000000000000000006', interval: '1H' },
];

export const KLINE_INTERVALS = ['1m', '15m', '1H', '4H', '1D', '1W'];

export function assertArray(data, label = 'data') {
  if (!Array.isArray(data)) throw new Error(`${label} is not array`);
}

export function assertObject(data, label = 'data') {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${label} is not object`);
  }
}

export function assertHasAny(data, keys) {
  assertObject(data);
  const hit = keys.filter((key) => data[key] !== undefined && data[key] !== null);
  if (!hit.length) throw new Error(`missing keys ${keys.join('/')}`);
}

export function listLen(data) {
  if (Array.isArray(data)) return data.length;
  if (Array.isArray(data?.list)) return data.list.length;
  if (Array.isArray(data?.tokens)) return data.tokens.length;
  if (Array.isArray(data?.items)) return data.items.length;
  return null;
}

export function assertListNonEmpty(data, networkId) {
  const list = Array.isArray(data) ? data : data?.list;
  if (!Array.isArray(list)) {
    throw new Error(`networkId=${networkId} data.list 不是数组`);
  }
  if (list.length <= 0) {
    throw new Error(`networkId=${networkId} data.list 为空`);
  }
}

export function searchList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.list)) return data.list;
  return [];
}

export function assertSearchHit(data, { query, expected }) {
  const list = searchList(data);
  if (!Array.isArray(list)) throw new Error(`query="${query}" 结果不是数组`);
  if (!expected) {
    if (list.length <= 0) throw new Error(`query="${query}" 返回空列表`);
    return;
  }
  const want = expected.toLowerCase();
  const match = list.some((item) => {
    const addr = item?.address || item?.tokenAddress || '';
    return String(addr).toLowerCase() === want;
  });
  if (!match) throw new Error(`query="${query}" 未找到 address=${expected}`);
}

export function assertTokenDetail(data, token) {
  assertObject(data, `${token.networkId} detail`);
  const item = data.token || data;
  assertHasAny(item, ['name', 'symbol', 'address', 'price']);
}

export function assertTopHolders(data, token) {
  const list = Array.isArray(data) ? data : data?.list ?? data?.holders;
  if (!Array.isArray(list) || list.length <= 0) {
    throw new MarketSkipError(`${token.label} ${token.symbol} 后端未返回 holders`);
  }
}

export function assertTokenListPayload(data, networkId, { allowEmpty = false } = {}) {
  assertObject(data, 'data');
  const list = data.list;
  if (!Array.isArray(list)) throw new Error(`networkId=${networkId} data.list 不是数组`);
  if (typeof data.total !== 'number') throw new Error(`networkId=${networkId} data.total 缺失`);
  if (!allowEmpty && list.length <= 0) {
    throw new Error(`networkId=${networkId} data.list 为空`);
  }
  if (allowEmpty && list.length > 0) {
    throw new Error(`networkId=${networkId} 预期空列表，实际 items=${list.length}`);
  }
  if (list[0]) {
    const missing = TOKEN_LIST_ITEM_KEYS.filter((key) => list[0][key] === undefined || list[0][key] === null);
    if (missing.length) throw new Error(`networkId=${networkId} 首条缺字段 ${missing.join('/')}`);
  }
}
