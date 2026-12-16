import { cases as market } from './market.mjs';
import { cases as candles } from './market-kline.mjs';
import { cases as discovery } from './market-discovery.mjs';
import { panelCases } from './market-panel.mjs';
import { cases as perps } from './perps.mjs';

// Keep the Browser checks and envelope independent of the market data formats.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const failed = reason => ({ status: 'failed', reason });
const passed = reason => ({ status: 'passed', reason });
const empty = () => ({ status: 'skipped', reason: '本次无可核验数据' });

function dapp(item) {
  if (!object(item) || !text(item.dappId) || !text(item.name) || !text(item.url)) return false;
  try {
    const url = new URL(item.url); // Metadata only. Never open the result.
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function discoverySearch(data) {
  if (!Array.isArray(data) || !data.every(dapp)) return failed('应用搜索结果结构异常');
  if (!data.length) return empty();
  return data.some(item => /\buniswap\b/i.test(item.name))
    ? passed('搜索命中目标应用并核对链接格式') : failed('搜索结果缺少目标应用');
}

// IDiscoveryHomePageData can carry apps outside the category list.
function homepage({ categories, banners, trending = [], hot = [] }) {
  if (!Array.isArray(banners) || !banners.every(b => object(b) && text(b.bannerId) && text(b.src)) ||
      !Array.isArray(trending) || !trending.every(dapp) || !Array.isArray(hot) || !hot.every(dapp) ||
      !Array.isArray(categories) ||
      !categories.every(c => object(c) && text(c.categoryId) && text(c.name) &&
        Array.isArray(c.dapps) && c.dapps.every(dapp))) return failed('发现页分类或应用元数据异常');
  return trending.length || hot.length || categories.some(c => c.dapps.length)
    ? passed('已核对发现页各列表及应用元数据') : empty();
}

function define(id, module, name, path, query, sourceId, validate) {
  const readQuery = typeof query === 'function' ? query : () => ({ ...query });
  return {
    id, module, name, path: '/utility' + path, sourceIds: [sourceId],
    get query() { return readQuery(); },
    check(body, snapshot = readQuery()) {
      if (!object(body) || body.code !== 0 || (!object(body.data) && !Array.isArray(body.data))) {
        return failed('业务码或响应数据结构异常');
      }
      return validate(body.data, snapshot);
    },
  };
}

export const cases = [
  ...market,
  ...candles,
  ...discovery,
  ...panelCases,
  define('API-BROWSER-001', 'browser', '应用名称搜索', '/v1/discover/dapp/search',
    { keyword: 'uniswap' }, 6894049, discoverySearch),
  define('API-BROWSER-002', 'browser', '浏览器发现页', '/v1/discover/dapp/homepage', {}, 6896082, homepage),
  ...perps,
];
