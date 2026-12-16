// Public GETs added in OneKeyHQ/QA-AGENTS #155 (c418aac361).
// A panel reference with #n identifies the nth item in that case's iteration.
import { define, failed } from './checks.mjs';
import { tokenList, tokenDetail, checkTrades, holders } from './market.mjs';
import { trending } from './market-discovery.mjs';
import { panelKlines } from './market-kline.mjs';
import { panelSearch } from './market-panel-search.mjs';
import { panelTokens } from './market-panel-tokens.mjs';

const prefix = '/utility/v2/market/token/';
const firstPage = { page: '1', limit: '20', minLiquidity: '5000', type: 'trending', timeFrame: '4', currency: 'usd' };
const target = ({networkId,tokenAddress}) => ({tokenAddress,networkId});
const trump = panelTokens[0];

function panel(id, ref, name, path, query, source, validate) {
  const tc = define('API-MARKET-' + id, 'market', name, prefix + path, query, source, (data, actual) => {
    if (!actual || Object.keys(actual).length !== Object.keys(query).length ||
        Object.entries(query).some(([key,value]) => actual[key] !== value)) {
      return failed('请求参数与 Market 面板样本不符');
    }
    return validate(data,actual);
  });
  tc.panelRefs = Object.freeze([ref]);
  return tc;
}

function list(id, ref, name, networkId, extra = {}) {
  return panel(id, ref, '行情列表 · ' + name, 'list', {networkId,...firstPage,...extra}, 7549742,
    (data, query) => tokenList(data, query, true));
}

const lists = [
  ...panelTokens.map(({networkId,label},i) =>
    list(101+i, 'MARKET-LIST-001#' + (i+1), label + ' 热门', networkId)),
  list(110, 'MARKET-LIST-002', '全链热门', ''),
  list(111, 'MARKET-LIST-003', 'Solana 第 2 页', trump.networkId, {page:'2'}),
  ...['liquidity','mc','v24hUSD','v24hChangePercent'].map((sortBy,i) =>
    list(112+i, 'MARKET-LIST-00' + (4+i), 'Solana 热门 · ' + sortBy + ' 降序', trump.networkId,
      {sortBy,sortType:'desc'})),
];

const details = panelTokens.map((token,i) => {
  // Polygon's wrapped native token keeps the same contract through the POL migration.
  const symbol = token.symbol === 'WMATIC' ? ['WMATIC','WPOL'] : token.symbol;
  return panel(201+i, 'MARKET-DETAIL-001#' + (i+1), token.label + ' ' + token.symbol + ' 详情',
    'detail', target(token), 7549758, tokenDetail(symbol, token.decimals, token.networkId === 'sui--mainnet'));
});

const rankings = panelTokens.filter(t => ['TRUMP','ASTER','SHIB','AERO'].includes(t.symbol))
  .map((token,i) => panel(501+i, 'MARKET-HOLDERS-001#' + (i+1),
    token.label + ' ' + token.symbol + ' 公开持币人榜单', 'top-holders', target(token), 7560817, holders));

export const panelCases = [
  ...lists, ...details, ...panelKlines,
  panel(401, 'MARKET-TX-001', 'Solana TRUMP 公开成交 · v2', 'transactions', target(trump), 7560813,
    (data,query) => checkTrades(data,query,trump.symbol,false)),
  ...rankings, ...panelSearch,
  panel(701, 'MARKET-TREND-001', '热门搜索 · 代币推荐', 'trending', {}, null, trending),
];
