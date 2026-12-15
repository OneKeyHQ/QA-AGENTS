import {
  TRUMP,
  TOKEN_LIST_NETWORKS,
  TOKEN_LIST_QUERY,
  TOKEN_LIST_SORT_BY,
  MARKET_NETWORK_TOKENS,
  HOLDERS_NETWORK_TOKENS,
  SEARCH_SYMBOL_CASES,
  SEARCH_CONTRACT_CASES,
  KLINE_TOKENS,
  KLINE_INTERVALS,
  klineWindow,
  assertTokenListPayload,
  assertTokenDetail,
  assertTopHolders,
  assertSearchHit,
  searchList,
  listLen,
} from './fixtures.mjs';

function tokenListDetail(data) {
  const n = listLen(data);
  const total = data?.total;
  if (n == null) return 'ok';
  return total == null ? `items=${n}` : `items=${n} total=${total}`;
}

function klineDetail(data) {
  const points = Array.isArray(data) ? data : data?.list || data?.points || data?.klines || [];
  return `candles=${Array.isArray(points) ? points.length : 0}`;
}

export const GROUPS = [
  {
    key: 'token-list',
    displayName: 'Token 列表 /token/list',
    cases: [
      {
        id: 'MARKET-LIST-001',
        name: 'GET /token/list — 遍历全部 networkId（trending/timeFrame=4/minLiquidity=5000）list 非空',
        path: '/utility/v2/market/token/list',
        iterate: TOKEN_LIST_NETWORKS,
        resolve: (net) => ({
          network: net.networkId,
          query: { networkId: net.networkId, ...TOKEN_LIST_QUERY },
          assert: (data) => assertTokenListPayload(data, net.networkId),
          stepName: `networkId=${net.networkId} ${net.label} list 非空`,
        }),
        detail: tokenListDetail,
      },
      {
        id: 'MARKET-LIST-002',
        name: 'GET /token/list — 全链（networkId 空）trending list/total 非空',
        path: '/utility/v2/market/token/list',
        query: { networkId: '', ...TOKEN_LIST_QUERY },
        assert: (data) => assertTokenListPayload(data, 'all'),
        detail: tokenListDetail,
      },
      {
        id: 'MARKET-LIST-003',
        name: 'GET /token/list — Solana page=2（OKX 路径应返回空 list）',
        network: 'sol--101',
        path: '/utility/v2/market/token/list',
        query: { networkId: 'sol--101', ...TOKEN_LIST_QUERY, page: 2 },
        assert: (data) => assertTokenListPayload(data, 'sol--101', { allowEmpty: true }),
        detail: tokenListDetail,
      },
      ...TOKEN_LIST_SORT_BY.map((sortBy, index) => ({
        id: `MARKET-LIST-${String(4 + index).padStart(3, '0')}`,
        name: `GET /token/list — Solana sortBy=${sortBy} list/total 非空`,
        network: 'sol--101',
        path: '/utility/v2/market/token/list',
        query: {
          networkId: 'sol--101',
          ...TOKEN_LIST_QUERY,
          sortBy,
          sortType: 'desc',
        },
        assert: (data) => assertTokenListPayload(data, `sol--101/${sortBy}`),
        detail: tokenListDetail,
      })),
    ],
  },
  {
    key: 'token-detail',
    displayName: 'Token 详情 /token/detail',
    cases: [
      {
        id: 'MARKET-DETAIL-001',
        name: 'GET /token/detail — 按 token 列表 9 条链各查一个 token（名称/价格/地址）',
        path: '/utility/v2/market/token/detail',
        iterate: MARKET_NETWORK_TOKENS,
        resolve: (token) => ({
          network: token.networkId,
          pair: token.symbol,
          query: { tokenAddress: token.tokenAddress, networkId: token.networkId },
          assert: (data) => assertTokenDetail(data, token),
          stepName: `${token.label} ${token.networkId} ${token.symbol} 详情`,
        }),
        detail: (data) => data.token?.symbol || data.symbol || data.name || 'detail',
      },
    ],
  },
  {
    key: 'token-kline',
    displayName: 'Token K线 /token/kline',
    cases: [
      ...KLINE_TOKENS.map((token, index) => {
        const window = klineWindow(token.interval);
        return {
          id: `MARKET-KLINE-${String(index + 1).padStart(3, '0')}`,
          name: `GET /token/kline — ${token.name} ${token.pair} ${token.interval}`,
          network: token.network,
          pair: token.pair,
          path: '/utility/v2/market/token/kline',
          query: {
            tokenAddress: token.tokenAddress,
            networkId: token.network,
            interval: token.interval,
            ...window,
          },
          assert: (data) => {
            if (data == null) throw new Error('empty kline');
          },
          detail: klineDetail,
        };
      }),
      ...KLINE_INTERVALS.map((interval, index) => {
        const window = klineWindow(interval);
        return {
          id: `MARKET-KLINE-INT-${String(index + 1).padStart(3, '0')}`,
          name: `GET /token/kline — Solana TRUMP 周期 ${interval}`,
          network: TRUMP.networkId,
          pair: 'TRUMP/SOL',
          path: '/utility/v2/market/token/kline',
          query: {
            tokenAddress: TRUMP.tokenAddress,
            networkId: TRUMP.networkId,
            interval,
            ...window,
          },
          assert: (data) => {
            if (data == null) throw new Error('empty kline');
          },
          detail: klineDetail,
        };
      }),
    ],
  },
  {
    key: 'token-transactions',
    displayName: 'Token 成交 /token/transactions',
    cases: [
      {
        id: 'MARKET-TX-001',
        name: 'GET /token/transactions — Solana TRUMP 最近成交',
        network: TRUMP.networkId,
        pair: 'TRUMP',
        path: '/utility/v2/market/token/transactions',
        query: { tokenAddress: TRUMP.tokenAddress, networkId: TRUMP.networkId },
        assert: (data) => {
          if (data == null) throw new Error('empty data');
        },
        detail: tokenListDetail,
      },
    ],
  },
  {
    key: 'token-holders',
    displayName: 'Token 持仓榜 /token/top-holders',
    cases: [
      {
        id: 'MARKET-HOLDERS-001',
        name: 'GET /token/top-holders — Solana/BSC/ETH/Base；无 holders 则跳过',
        path: '/utility/v2/market/token/top-holders',
        iterate: HOLDERS_NETWORK_TOKENS,
        resolve: (token) => ({
          network: token.networkId,
          pair: token.symbol,
          query: { tokenAddress: token.tokenAddress, networkId: token.networkId },
          assert: (data) => assertTopHolders(data, token),
          stepName: `${token.label} ${token.networkId} ${token.symbol} 持仓榜`,
        }),
        detail: tokenListDetail,
      },
    ],
  },
  {
    key: 'search',
    displayName: 'Token 搜索 /search',
    cases: [
      {
        id: 'MARKET-SEARCH-001',
        name: 'GET /search — symbol 关键词遍历（btc/sol/eth/bnb/sui/pump/索拉拉/ASTER/哈基米）',
        path: '/utility/v2/market/search',
        iterate: SEARCH_SYMBOL_CASES,
        resolve: (item) => ({
          pair: item.query,
          query: { query: item.query },
          assert: (data) => assertSearchHit(data, item),
          stepName: item.expected
            ? `query="${item.query}" 含 ${item.expected.slice(0, 10)}…`
            : `query="${item.query}" 返回列表`,
        }),
        detail: (data) => `items=${searchList(data).length}`,
      },
      {
        id: 'MARKET-SEARCH-002',
        name: 'GET /search — 合约地址遍历，结果须含同一 address',
        path: '/utility/v2/market/search',
        iterate: SEARCH_CONTRACT_CASES,
        resolve: (item) => ({
          pair: item.query,
          query: { query: item.query },
          assert: (data) => assertSearchHit(data, item),
          stepName: `query=${item.query.slice(0, 12)}… 含自身地址`,
        }),
        detail: (data) => `items=${searchList(data).length}`,
      },
    ],
  },
  {
    key: 'trending',
    displayName: '热门搜索 /token/trending',
    cases: [
      {
        id: 'MARKET-TREND-001',
        name: 'GET /token/trending — 搜索框热门代币推荐',
        path: '/utility/v2/market/token/trending',
        assert: (data) => {
          if (data == null) throw new Error('empty data');
        },
        detail: tokenListDetail,
      },
    ],
  },
];
