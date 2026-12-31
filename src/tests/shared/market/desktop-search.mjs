// Desktop 6.9.0 宽屏 Market 搜索冒烟，依据 2026-01-21_Market-搜索功能测试.md、market-rules.md §3。
// MARKET-SEARCH-001 §1：全局搜索入口、焦点、热门列表字段与滚动、进入详情且不记入最近搜索、关闭重开。
// MARKET-SEARCH-002 §2、§3、§5：关键词搜索、分组顺序、预览与显示更多、分类切换、排序、滚动吸顶、换词与清空。
// MARKET-SEARCH-003 §4、§7：合约地址搜索、EVM 大小写、交易按钮进入详情、无结果与边界输入。
// MARKET-SEARCH-004 §6：全局搜索收藏，首页自选、详情页及其搜索浮层同步，再从浮层取消。
// MARKET-SEARCH-005 §8：全局搜索进入主流币、股票、合约，最近搜索记录与回填。
// MARKET-SEARCH-006 §9：详情页搜索浮层的默认标签、标签记忆、浏览列表、二级筛选与切换。
// MARKET-SEARCH-007 §2、§3、§5、§10：详情页关键词搜索、预览、分类、排序、滚动、换词与清空。
// MARKET-SEARCH-008 §4、§7、§10：详情页合约地址搜索、无结果与边界输入、切换到三类详情后一次返回首页。
// 留作人工：清空最近搜索（不可恢复）、复制地址（改写剪贴板）、断网与接口失败。
// 已知缺陷修复前暂不断言：非主币默认顺序（OK-70933）、股票结果缺公司名和价格（OK-70934）、
//   热门列表条数、表头文案和货币符号（OK-70935）。热门表头与金额同时接受修复前后的写法。
// K-005、K-066、K-071、K-111、K-134、K-184、K-194、K-196、K-219、K-230、K-245、K-607。
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertNoSearchApproval } from '../utility/universal-search-platform.mjs';
import { projectReactAll } from '../perps/react-projection.mjs';
import { guard, panelIdentity, selector, simplify, timeout, waitFor, waitHome } from './desktop-home.mjs';
import {
  assertDetail, assertSorted, chainOfRoute, chipNamed, click, findListRows, goHome, homeFlows, isUnstarredNative,
  nameOf, networkRoute, open, openDetail, park, parseNumber, pick, revealListRow, rowOf, rowStar, starOn, waitDetail, waitWatchlist, watchlist,
} from './desktop-home-actions.mjs';

const slow = 20000;
const preview = 5;

const shared = {
  tab: selector('market.search.tab'),
  section: selector('market.search.section'),
  header: selector('market.search.header'),
  row: selector('market.search.row'),
  star: selector('market.search.star'),
  trade: selector('market.search.trade'),
  perp: selector('market.search.perp'),
  retry: selector('market.search.retry'),
  more: selector('global.universal-search-more-buttons'),
  recent: selector('global.universal-search-recent-item'),
  clearRecent: selector('global.universal-search-clear-recent-btn'),
  panel: selector('market.search.browse-panel'),
  recommend: selector('market.search.recommend'),
  close: selector('global.nav.close'),
};
export const surfaces = {
  global: { ...shared, kind: 'global', root: selector('global.modal.container'),
    input: selector('global.universal-search.input'), clear: selector('global.universal-search.clear') },
  detail: { ...shared, kind: 'detail', root: selector('market.search.selector'),
    input: selector('market.search.selector-input'), clear: selector('market.search.selector-clear') },
};

// Public contracts from src/tests/api/modules/market-panel-search.mjs plus Ethereum LINK.
export const samples = {
  natives: [['btc', 'BTC', 'Bitcoin'], ['eth', 'ETH', 'Ethereum'], ['sol', 'SOL', 'Solana']],
  mixed: 'bt',
  stock: { queries: ['aapl', '苹果'], id: 'AAPL', name: '苹果' },
  contracts: [
    { chain: 'Ethereum', address: '0x514910771AF9Ca656af840dff83E8264EcF986CA', symbol: 'LINK', route: 'eth' },
    { chain: 'BSC', address: '0x000ae314e2a2172a039b26378814c252734f556a', symbol: 'ASTER', route: 'bsc' },
    { chain: 'Solana', address: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', symbol: 'PUMP', route: 'sol' },
  ],
  misses: [['不存在的名称', 'ABCDEFG123'], ['不完整地址', '0x1234'], ['特殊字符', '@#$%'], ['120 位超长输入', 'a'.repeat(120)]],
};

// ── Snapshot ─────────────────────────────────────────────────

// One snapshot of the open search surface. `scroll` moves its list first; `chip` returns that chip's element.
export function readSurface({ s, scroll, chip }) {
  const shown = el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const leaves = el => [...el.querySelectorAll('span')].filter(n => !n.children.length && text(n)).map(text);
  const icons = el => [...el.querySelectorAll('use')].map(u => u.getAttribute('href') ?? '');
  const roots = all(document, s.root);
  const root = roots.find(r => all(r, s.input).length);
  if (!root) return { open: false, roots: roots.length };
  const input = all(root, s.input)[0];

  // NumberSizeableText renders the zero count of $0.0₅123 as a smaller sibling span.
  const cell = el => {
    const out = lines(el);
    for (const sub of el.querySelectorAll('span')) {
      const prev = sub.previousElementSibling;
      if (sub.children.length || !/^\d+$/.test(sub.textContent) || !prev?.textContent.endsWith('0.0')) continue;
      if (parseFloat(getComputedStyle(sub).fontSize) >= parseFloat(getComputedStyle(prev).fontSize)) continue;
      const whole = sub.parentElement.textContent.trim();
      const i = out.indexOf(whole);
      if (i < 0) continue;
      let at = 0;
      for (const n of sub.parentElement.childNodes) { if (n === sub) break; at += n.textContent.length; }
      at -= sub.parentElement.textContent.length - sub.parentElement.textContent.trimStart().length;
      out[i] = whole.slice(0, at) + [...sub.textContent].map(d => '₀₁₂₃₄₅₆₇₈₉'[d]).join('') + whole.slice(at + sub.textContent.length);
    }
    return out;
  };

  const rows = all(root, s.row);
  const heads = all(root, s.header);
  let scroller = rows[0] ?? heads[0] ?? null;
  while (scroller && scroller !== root && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (scroller === root) scroller = null;
  if (scroller && scroll !== undefined) scroller.scrollTop = scroll === 'end' ? scroller.scrollHeight : scroll;
  const view = scroller?.getBoundingClientRect();
  const panel = all(root, s.panel)[0];
  const tabs = all(root, s.tab);
  const filled = el => !/^(transparent|rgba\(.*,\s*0\))$/.test(getComputedStyle(el).backgroundColor);
  const chipNodes = s.kind === 'detail' && panel ? [...root.querySelectorAll('span')]
    .filter(n => !n.children.length && text(n) && !n.closest(s.panel) && !n.closest(s.tab) && shown(n)) : [];
  // Chips share labels with tabs, so they are resolved from the same node list.
  if (chip !== undefined) return chipNodes[chip] ?? null;
  const chips = chipNodes.map(n => ({ label: text(n), on: filled(n.parentElement) }));
  const sections = all(root, s.section);
  const sectionOf = el => text(sections.findLast(t => t.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));

  return {
    open: true, roots: roots.length, kind: s.kind,
    title: lines(root)[0] ?? '',
    value: input.value, placeholder: input.placeholder, focused: document.activeElement === input,
    clear: all(root, s.clear).length === 1, close: all(root, s.close).length === 1,
    // The focused tab carries an underline as its second child.
    tabs: tabs.map(t => ({ label: text(t), on: t.children.length > 1 })),
    chips, panel: panel?.dataset.testid.replace('market-token-selector-panel-', '') ?? '',
    recommend: all(root, s.recommend).length > 0,
    retry: all(root, s.retry).length,
    sections: sections.map(text),
    more: all(root, s.more).map(m => ({ id: m.dataset.testid, label: text(m), section: sectionOf(m) })),
    headers: heads.map(h => ({
      labels: leaves(h),
      offset: view ? h.getBoundingClientRect().top - view.top : 0,
      sorts: [...h.children].flatMap((c, index) => icons(c).filter(i => /Chevron(GrabberVer|DownSmall|TopSmall)Outline/.test(i))
        .map(i => ({ index, order: i.includes('Down') ? 'desc' : i.includes('Top') ? 'asc' : '' }))),
    })),
    rows: rows.map((row, index) => {
      const id = row.dataset.testid;
      const marks = icons(row);
      const star = row.querySelector(s.star);
      const copy = [...row.querySelectorAll('use')].find(u => u.getAttribute('href')?.endsWith('Copy3Outline'));
      let holder = copy;
      while (holder && holder !== row && !text(holder)) holder = holder.parentElement;
      const r = row.getBoundingClientRect();
      return {
        index, id,
        kind: id.startsWith('market-stock-') ? 'stock' : id.startsWith('universal-search-') ? 'trending' : 'token',
        cells: [...row.children].map(cell), lines: cell(row),
        star: star ? icons(star)[0] ?? '' : '', starId: star?.dataset.testid ?? '',
        verified: marks.some(i => i.endsWith('BadgeRecognizedSolid')),
        address: copy ? text(holder) : '',
        trade: text(row.querySelector(s.trade)),
        seen: view ? r.top >= view.top - 1 && r.bottom <= view.bottom + 1 : true,
      };
    }),
    perps: all(root, s.perp).map(lines),
    perpStars: all(root, s.perp).map(p => icons(p).find(i => /Star(Solid|Outline)$/.test(i)) ?? ''),
    recent: all(root, s.recent).map(r => ({ id: r.dataset.testid.replace('universal-search-recent-item-', ''), label: text(r) })),
    clearRecent: all(root, s.clearRecent).length === 1,
    text: text(root),
    top: scroller?.scrollTop ?? 0,
    max: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    box: view ? { x: view.left + view.width / 2, y: view.top + view.height / 2 } : null,
  };
}

// ── Assertions ───────────────────────────────────────────────

const aliases = { 搜尋: '搜索', 設定: '设置', 帳戶: '账户', 我的資產: '我的资产', 幫助中心: '帮助中心', 自選: '自选', 熱門: '热门',
  未找到結果: '未找到结果', 顯示更多: '显示更多', 最近搜尋: '最近搜索' };
export const zh = value => aliases[value] ?? simplify(value).replace('搜尋', '搜索').replace('內容', '内容');

export const usd = /^\$\d[\d,]*(?:\.[\d₀-₉]+)?[KMBT]?$/;
export const amount = /^(?:--|>?\$\d[\d,]*(?:\.\d+)?[KMBT]?)$/;
const plain = /^(?:--|>?\$?\d[\d,]*(?:\.\d+)?[KMBT]?)$/;
export const percent = /^(?:--|[<>-]*[+−-]?\d[\d,]*(?:\.\d+)?%)$/;
export const shortAddress = /^.{6}\.{3}.{4}$/;

export const columns = {
  trending: '#、名称、价格/24h涨跌、流动性、24h成交额',
  trendingLegacy: '#、名称、价格/24H、流动性、交易额',
  token: '#、名称、流动性、价格/24h涨跌、市值、24h成交额',
  stock: '#、公司、价格/涨跌、市值、成交额',
  stocks: '#、公司、价格、涨跌、市值、成交额',
  favorites: '#、名称、价格、24h涨跌、24h成交额',
  coins: '#、名称、价格、24h涨跌、市值、24h成交额',
  hot: '#、名称、市值、价格、24h涨跌、流动性、24h成交额',
};
const headerOf = h => h.labels.map(zh).join('、');
const sortColumns = { liquidity: 1, marketCap: 3, turnover: 4 };

export const symbolOf = row => row.id.replace(/^market-(?:token-row|stock-selector-row)-/, '');
const tokens = s => s.rows.filter(r => r.kind === 'token');
const stocks = s => s.rows.filter(r => r.kind === 'stock');
const keyOf = row => [row.id, ...row.cells[0]].join('|');
const noResult = s => s.text.split(/\n+/).some(v => zh(v.trim()) === '未找到结果');
const describe = row => `${row.cells[0].join(' ')} ${(row.cells[2]?.length > 1 ? row.cells[2][0] : row.cells.flat().find(v => usd.test(v))) ?? ''}`.trim();

export function assertOpen(s) {
  assert.ok(s.open, '搜索界面未打开');
  assert.equal(s.roots, 1, '同时出现多个弹层');
  assert.equal(s.retry, 0, '搜索或列表加载失败');
  return s;
}

export function activeTab(s) {
  const on = s.tabs.filter(t => t.on);
  assert.equal(on.length, 1, `无法确认唯一选中的标签：${s.tabs.map(t => t.label).join('、')}`);
  return zh(on[0].label);
}
const tabNames = s => s.tabs.map(t => zh(t.label));

function assertColumns(s, ...names) {
  assert.deepEqual(s.headers.map(headerOf), names.map(n => columns[n]), '表头不符');
}

export function assertAddress(short, full) {
  assert.match(short, shortAddress, `地址缩略格式不符：${short}`);
  if (!full) return short;
  const norm = v => /^0x/i.test(full) ? v.toLowerCase() : v;
  assert.equal(norm(short), norm(`${full.slice(0, 6)}...${full.slice(-4)}`), '缩略地址与合约不符');
  return short;
}

// Search result row: name | liquidity | price+change | market cap | turnover | [trade].
export function assertTokenRow(row) {
  const name = symbolOf(row);
  assert.ok(name && row.cells[0][0] === name, `${row.id}：缺少代币名称`);
  starOn(row.star);
  if (row.address && row.address.length > 13) assertAddress(row.address);
  const [, liq, [price, change] = [], cap, vol] = row.cells;
  assert.ok(price === '--' || usd.test(price ?? ''), `${name}：价格格式不符 ${price}`);
  assert.match(change ?? '', percent, `${name}：涨跌幅格式不符`);
  for (const [label, v] of [['流动性', liq], ['市值', cap], ['成交额', vol]]) assert.match(v?.[0] ?? '', amount, `${name}：${label}格式不符`);
  return row;
}

export function assertStockRow(row, layout = 'stock') {
  const id = symbolOf(row);
  assert.ok(row.cells[0][0], `${id}：缺少公司名`);
  starOn(row.star);
  const [price, change, cap, vol] = layout === 'stock'
    ? [...row.cells[2], row.cells[3][0], row.cells[4][0]] : row.cells.slice(1).map(c => c[0]);
  if (layout === 'stock') assert.deepEqual(row.cells[1], [], `${id}：对齐占位列应为空`);
  assert.ok(price === '--' || usd.test(price ?? ''), `${id}：价格格式不符 ${price}`);
  assert.match(change ?? '', percent, `${id}：涨跌幅格式不符`);
  assert.match(cap ?? '', amount, `${id}：市值格式不符`);
  assert.match(vol ?? '', amount, `${id}：成交额格式不符`);
  return row;
}

export function trendingTarget(row) {
  const m = row.id.match(/^universal-search-market-token-([a-z0-9]+--[a-z0-9]+)-(.*)$/i);
  assert.ok(m, `无法识别热门代币标识：${row.id}`);
  return { network: m[1], address: m[2], symbol: row.starId.replace(/^market-token-star-/, '') };
}

export function assertDefault(s) {
  assertOpen(s);
  assert.equal(s.value.trim(), '', '搜索框仍有内容');
  if (s.kind === 'detail') {
    assert.equal(zh(s.placeholder), '搜索代币/股票/地址', '占位文案不符');
    assert.deepEqual(tabNames(s), ['自选', '股票', '代币'], '未回到浏览标签');
    assert.equal(s.panel, { 自选: 'favorites', 股票: 'stocks', 代币: 'tokens' }[activeTab(s)], '浏览列表与选中标签不符');
    return s;
  }
  assert.equal(zh(s.title), '搜索', '弹窗标题不符');
  assert.ok(s.close, '缺少关闭按钮');
  assert.equal(zh(s.placeholder), '搜索任何内容', '占位文案不符');
  assert.deepEqual(s.tabs, [], '默认内容不应显示结果分类');
  const lines = s.text.split(/\n+/).map(v => zh(v.trim()));
  assert.ok(lines.includes('热门'), '缺少热门标题');
  assert.equal(lines.includes('最近搜索'), s.recent.length > 0, '最近搜索标题与记录不符');
  assert.equal(s.clearRecent, s.recent.length > 0, '清空最近搜索按钮显示不符');
  assert.ok(s.rows.length && s.rows.every(r => r.kind === 'trending'), '热门列表未加载');
  assertColumns(s, s.headers[0] && headerOf(s.headers[0]) === columns.trendingLegacy ? 'trendingLegacy' : 'trending');
  for (const row of s.rows) {
    const { symbol, address } = trendingTarget(row);
    assert.equal(row.lines[0], symbol, `${row.id}：名称不符`);
    starOn(row.star);
    const [liq, vol] = row.lines.slice(-2);
    const price = row.lines.slice(1, -2).find(v => usd.test(v));
    assert.ok(price && parseNumber(price) > 0, `${symbol}：热门代币缺少有效价格`);
    assert.match(liq, plain, `${symbol}：流动性格式不符`);
    assert.match(vol, plain, `${symbol}：成交额格式不符`);
    if (row.address && address.length > 13) assertAddress(row.address, address);
  }
  assert.equal(new Set(s.rows.map(r => r.id)).size, s.rows.length, '热门列表有重复代币');
  return s;
}

const marketOrder = ['股票', '代币', '合约'];

// The All tab after a query has settled.
export function assertResults(s, query, { strict = true } = {}) {
  assertOpen(s);
  assert.equal(s.value, query, '搜索词不符');
  assert.ok(s.clear, '缺少清空按钮');
  assert.ok(s.tabs.length > 1, `${query}：没有搜索结果`);
  assert.equal(activeTab(s), '全部', '默认应选中「全部」');
  const sections = s.sections.map(zh);
  const types = tabNames(s).slice(1);
  assert.equal(tabNames(s)[0], '全部', '首个标签应为「全部」');
  assert.deepEqual([...sections].sort(), [...types].sort(), '分组与分类标签不一致');
  const lead = marketOrder.filter(n => sections.includes(n));
  if (lead.includes('股票') || lead.includes('代币')) assert.deepEqual(sections.slice(0, lead.length), lead, '行情分组未按股票、代币、合约置顶');
  if (s.kind === 'detail') assert.deepEqual(sections, types, '详情页搜索分组顺序不符');
  assertColumns(s, ...sections.filter(n => n === '股票' || n === '代币').map(n => n === '股票' ? 'stock' : 'token'));
  assert.ok(s.headers.every(h => !h.sorts.length), '「全部」下不应提供排序');
  const groups = [['stock', stocks(s)], ['market', tokens(s)]];
  for (const [id, rows] of groups) {
    const more = s.more.find(m => m.id === `market-token-selector-${id}-search-show-more`);
    if (sections.length > 1) assert.ok(rows.length <= preview, `${id} 分组预览 ${rows.length} 条，超过 ${preview} 条`);
    else assert.ok(!more, '仅一个分组时应展示全部结果');
    if (more) {
      assert.equal(zh(more.label), '显示更多', '展开按钮文案不符');
      if (id === 'market') assert.equal(rows.length, preview, '代币不足 5 条却显示更多');
    }
  }
  if (!strict) return s;
  stocks(s).forEach(r => assertStockRow(r));
  tokens(s).filter(r => symbolOf(r)).forEach(assertTokenRow);
  return s;
}

export function assertNative(s, symbol, name) {
  const row = tokens(s)[0];
  assert.ok(row, `${symbol}：没有代币结果`);
  assert.deepEqual(row.cells[0], [symbol, name], `${symbol}：主币未排在代币结果首位`);
  assert.ok(row.verified, `${symbol}：缺少认证标识`);
  assert.ok(parseNumber(row.cells[2][0]) > 0 && /\d%$/.test(row.cells[2][1]), `${symbol}：缺少价格或涨跌幅`);
  return row;
}

// Favorite synchronization needs the exact native asset, not the general search ranking.
export function nativeFavoriteHit(state, symbol, name) {
  const hits = tokens(state).filter(row => row.verified && !row.address &&
    row.cells[0]?.[0] === symbol && row.cells[0]?.[1] === name);
  assert.equal(hits.length, 1, `${symbol}：精确无合约地址的主流币命中 ${hits.length} 条`);
  assert.match(hits[0].star, /Star(?:Solid|Outline)$/, `${symbol} 搜索结果缺少可判定的收藏图标`);
  return hits[0];
}

export function assertStockHit(s, { id, name }) {
  const row = stocks(s)[0];
  assert.ok(row, `${id}：没有股票结果`);
  assert.equal(symbolOf(row), id, `${id}：未排在股票结果首位`);
  assert.equal(row.cells[0][0].replace('蘋', '苹'), name, `${id}：公司名不符`);
  assert.equal(row.cells[0].at(-1), id, `${id}：股票代码不符`);
  assert.ok(parseNumber(row.cells[2][0]) > 0, `${id}：缺少价格`);
  return row;
}

export function assertContract(s, target) {
  const rows = tokens(s);
  assert.ok(rows.length, `${target.symbol}：合约地址无结果`);
  assert.equal(zh(s.sections[0]), '代币', '合约地址命中的代币应置顶');
  assert.equal(stocks(s).length, 0, '合约地址不应命中股票');
  for (const row of rows) {
    assertAddress(row.address, target.address);
    const symbol = symbolOf(row);
    if (symbol) assert.equal(symbol, target.symbol, `${target.symbol}：额外结果代币不符`);
  }
  const [row] = rows;
  assert.equal(symbolOf(row), target.symbol, '命中的代币不符');
  assert.ok(parseNumber(row.cells[2][0]) > 0, `${target.symbol}：缺少价格`);
  if (s.kind === 'global') {
    assert.equal(row.trade, '交易', '缺少「交易」按钮');
  } else assert.equal(row.trade, '', '详情页搜索不应显示「交易」按钮');
  return row;
}

export function assertMiss(s, query) {
  assertOpen(s);
  assert.equal(s.value, query, '搜索词不符');
  assert.deepEqual(s.rows.map(r => r.id), [], `${query}：不应有行情结果`);
  assert.deepEqual(s.perps, [], `${query}：不应残留合约结果`);
  if (s.kind === 'detail') {
    assert.deepEqual(tabNames(s), ['全部'], '无结果时只应显示「全部」');
    assert.ok(noResult(s), `${query}：未显示「未找到结果」`);
    return '未找到结果';
  }
  assert.ok(s.tabs.length || noResult(s), `${query}：搜索未结束`);
  assert.deepEqual(tabNames(s).filter(n => n === '股票' || n === '代币' || n === '合约'), [], `${query}：不应显示行情分类`);
  if (!s.tabs.length) return '未找到结果';
  assert.ok(s.text.includes(query), `${query}：缺少对应本次输入的网页搜索项`);
  return `无行情结果，仅 ${tabNames(s).slice(1).join('、')}`;
}

export function assertTypeTab(s, tab) {
  assertOpen(s);
  assert.equal(activeTab(s), tab, `未切到「${tab}」`);
  if (tab === '合约') {
    assert.ok(s.perps.length && !s.rows.length, '合约分类内容不符');
    for (const [coin, leverage, ...rest] of s.perps) {
      assert.match(leverage ?? '', /^\d+x$/, `${coin}：缺少杠杆倍数`);
      assert.match(rest.at(-1) ?? '', usd, `${coin}：缺少价格`);
    }
    return s;
  }
  assert.deepEqual(s.sections, [], `${tab}分类不应显示分组标题`);
  assert.ok(s.rows.length && !s.perps.length, `${tab}分类内容不符`);
  if (tab === '股票') {
    assertColumns(s, 'stocks');
    assert.equal(stocks(s).length, s.rows.length, '股票分类混入其他结果');
    s.rows.forEach(r => assertStockRow(r, 'stocks'));
  } else {
    assertColumns(s, 'token');
    assert.equal(tokens(s).length, s.rows.length, '代币分类混入其他结果');
    assert.deepEqual(s.headers[0].sorts.map(c => c.index), Object.values(sortColumns), '可排序列不符');
    s.rows.filter(symbolOf).forEach(assertTokenRow);
  }
  return s;
}

export function assertSort(s, key, order) {
  const on = s.headers[0].sorts.filter(c => c.order);
  assert.deepEqual(on, order ? [{ index: sortColumns[key], order }] : [], `${key}：排序箭头不符`);
  if (!order) return '默认顺序';
  const rows = s.rows.map(r => ({ cells: { [key]: [r.cells[sortColumns[key]][0].replace(/^>\$?/, '$')] } }));
  return assertSorted(rows, key, order);
}

export function assertBrowse(s, tab, layout, { allowEmpty = false } = {}) {
  assertDefault(s);
  assert.equal(activeTab(s), tab, `未切到「${tab}」`);
  assertColumns(s, layout);
  if (allowEmpty && !s.rows.length && noResult(s)) return s;
  assert.ok(s.rows.length, `${tab}列表没有数据`);
  const names = columns[layout].split('、').slice(1);
  for (const row of s.rows) {
    if (layout === 'stocks') { assertStockRow(row, 'stocks'); continue; }
    assert.ok(row.cells[0][0], `${row.id}：缺少名称`);
    starOn(row.star);
    assert.equal(row.cells.length, names.length, `${row.id}：列数不符`);
    names.slice(1).forEach((n, i) => {
      const v = row.cells[i + 1][0] ?? '';
      assert.ok((n.includes('涨跌') ? percent : n === '价格' ? usd : amount).test(v) || v === '--', `${row.id}：${n}格式不符 ${v}`);
    });
  }
  return s;
}

export function activeChip(s) {
  const on = s.chips.filter(c => c.on);
  assert.equal(on.length, 1, '无法确认唯一选中的二级筛选');
  return zh(on[0].label);
}

// target: { kind: '主流币'|'股票'|'热门'|'合约', symbol, name?, address?, route? }
export function assertLanding(state, target) {
  const { kind, symbol, name, address, route } = target;
  const url = new URL(state.url);
  if (kind === '合约') return assertDetail(state, kind, { key: `perps:${symbol}`, id: '', cells: { name: [symbol] } });
  if (kind === '股票') return assertDetail(state, kind, { key: `stock:${symbol}`, id: `market-stock-row-${symbol}`, cells: { name: [name] } });
  if (kind === '主流币') return assertDetail(state, kind, { key: `asset:${symbol.toLowerCase()}`, id: '', cells: { name: [symbol, name] } });
  const path = decodeURIComponent(url.pathname);
  if (!address && kind === '任意') {
    assert.equal(state.kinds.length, 1, '未打开详情页');
    assert.ok(state.title.includes(symbol) && state.price.some(v => /^\$\d/.test(v)), `详情与 ${symbol} 不符`);
    return `${state.title.join(' ')} ${state.price[0]}`;
  }
  assert.ok(route && address, '详情缺少网络或合约');
  assert.ok(path.startsWith(`/market/token/${route}/`), `详情网络不符：${path}`);
  if (!/^0x/i.test(address)) assert.ok(path.endsWith(`/${address}`), `详情合约地址不符：${path}`);
  const chain = chainOfRoute(route);
  return assertDetail(state, '热门', { key: `${chain}:${address}`, id: '', cells: { name: [symbol] } });
}

export function expectedRecent(before, { id, label }) {
  const rest = before.filter(r => r.id !== id && r.label.toLowerCase() !== label.toLowerCase());
  return [{ id, label }, ...rest].slice(0, 20);
}

export function assertRecent(s, before, { id, label }) {
  assertDefault(s);
  const [first] = s.recent;
  assert.ok(first, '没有最近搜索记录');
  assert.equal(first.label, label, '最近搜索首项不符');
  assert.equal(first.id.toLowerCase(), id.toLowerCase(), '最近搜索记录的资产不符');
  assert.equal(s.recent.filter(r => r.label.toLowerCase() === label.toLowerCase()).length, 1, '最近搜索出现重复记录');
  assert.ok(s.recent.length <= 20, '最近搜索超过 20 条');
  const expected = expectedRecent(before, { id, label });
  assert.deepEqual(s.recent.map(r => r.id), expected.map(r => r.id), '其他最近搜索记录顺序变化');
  return `${label} 排在首位`;
}

// ── Interactions ─────────────────────────────────────────────

const inside = (page, s, css) => page.locator(s.root).filter({ visible: true }).locator(css).filter({ visible: true });
const inputOf = (page, s) => inside(page, s, s.input);
const readNow = (page, s, scroll) => page.evaluate(readSurface, { s, scroll });
const wait = (page, s, check, limit = slow) => waitFor(page, readSurface, { s }, check, limit);
const sign = s => JSON.stringify([s.tabs, s.chips, s.sections, s.rows.map(keyOf), s.perps.length, s.more.length, s.top, s.headers.map(h => h.sorts)]);

// Later rounds (perps, help) can land after the first paint, so hold for a stable window.
async function settled(page, s, check, hold = 400) {
  let last, since = 0;
  return wait(page, s, st => {
    check(st);
    const now = sign(st);
    if (now !== last) { last = now; since = Date.now(); }
    assert.ok(Date.now() - since >= hold, '搜索结果仍在变化');
    return st;
  });
}
const holdFor = s => s.kind === 'global' ? 1200 : 400;

async function hittable(page, css) {
  const index = await waitFor(page, c => [...document.querySelectorAll(c)].flatMap((el, i) => {
    const r = el.getBoundingClientRect();
    return r.width && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? [i] : [];
  }), css, hits => { assert.equal(hits.length, 1, '未找到唯一可点击的搜索入口'); return hits[0]; });
  return page.locator(css).nth(index);
}

async function openSearch(page, s) {
  await guard(page);
  await click(page, await hittable(page, selector(s.kind === 'global' ? 'global.home-header-search-btn' : 'market.detail.title')));
  await wait(page, s, st => { assertOpen(st); assert.ok(st.focused, '搜索框未自动聚焦'); assert.equal(st.value, '', '打开时搜索框应为空'); }, timeout);
  return settled(page, s, assertDefault);
}

async function closeSearch(page, s, via = 'esc') {
  await assertNoSearchApproval(page);
  const st = await readNow(page, s);
  if (!st.open) return;
  assert.equal(st.roots, 1, '出现额外弹层');
  if (via === 'button') await click(page, inside(page, s, s.close));
  else await page.keyboard.press('Escape');
  await wait(page, s, now => assert.ok(!now.open, '搜索界面未关闭'), timeout);
  await guard(page);
}

async function closeAll(page) {
  for (const s of Object.values(surfaces)) await closeSearch(page, s);
  await goHome(page);
  return '首页';
}

async function ensure(page, s) {
  const now = await readNow(page, s);
  return now.open ? now : openSearch(page, s);
}

// The detail selector keeps old rows for 500ms after the input changes, so pass through the default view.
async function clearInput(page, s) {
  const input = inputOf(page, s);
  if (await input.inputValue({ timeout })) {
    await input.focus({ timeout });
    await input.evaluate(el => el.select());
    await input.press('Backspace', { timeout });
    assert.equal(await input.inputValue({ timeout }), '', '搜索框未清空');
  }
  await wait(page, s, assertDefault);
}

async function type(page, s, query) {
  await assertNoSearchApproval(page);
  await clearInput(page, s);
  await inputOf(page, s).pressSequentially(query, { delay: query.length > 30 ? 5 : 30, timeout: slow });
  assert.equal(await inputOf(page, s).inputValue({ timeout }), query, '输入内容不符');
}

// Favorite flows only need the target row, so they skip format checks on unrelated hits.
async function search(page, s, query, check = () => {}, opts) {
  await ensure(page, s);
  await type(page, s, query);
  return settled(page, s, st => check(assertResults(st, query, opts)), holdFor(s));
}

const tabOf = (page, s, st, name) => inside(page, s, s.tab).nth(tabNames(st).indexOf(name));

async function switchTab(page, s, name, check) {
  const st = await wait(page, s, x => { assert.ok(tabNames(assertOpen(x)).includes(name), `缺少「${name}」标签`); return x; });
  if (activeTab(st) !== name) await click(page, tabOf(page, s, st, name));
  return settled(page, s, check);
}

async function pickChip(page, s, name, check) {
  const st = await readNow(page, s);
  const index = st.chips.findIndex(c => zh(c.label) === name);
  assert.ok(index >= 0, `缺少二级筛选「${name}」`);
  if (!st.chips[index].on) {
    const handle = await page.evaluateHandle(readSurface, { s, chip: index });
    const el = handle.asElement();
    assert.ok(el, `找不到二级筛选「${name}」`);
    await click(page, el);
    await handle.dispose();
  }
  return settled(page, s, x => { assert.equal(activeChip(x), name, `「${name}」未选中`); check(x); });
}

const rowLoc = (page, s, row) => inside(page, s, s.row).nth(row.index);

async function locate(page, s, row) {
  const now = (await readNow(page, s)).rows ?? [];
  const hit = now[row.index]?.id === row.id && keyOf(now[row.index]) === keyOf(row) ? row : now.find(r => keyOf(r) === keyOf(row));
  assert.ok(hit, `找不到 ${row.id}`);
  return rowLoc(page, s, hit);
}

export async function assertNativeFavoriteTarget(locator, key) {
  const [identity] = await projectReactAll(locator, fiber => {
    for (let cursor = fiber; cursor; cursor = cursor.return) {
      const item = cursor.memoizedProps?.item;
      if (typeof item?.symbol === 'string' && typeof item.assetId === 'string') {
        return { isNative: item.isNative, assetId: item.assetId, network: item.networkId, address: item.address };
      }
    }
    return null;
  });
  assert.ok(identity && `asset:${identity.assetId}` === key && (identity.isNative || (!identity.network && !identity.address)),
    `搜索行未确认对应 ${key}，未操作收藏`);
}

async function land(page, s, row, target, { trade = false } = {}) {
  const loc = await locate(page, s, row);
  // The price cell avoids the star and copy controls.
  await click(page, trade ? loc.locator(s.trade) : row.kind === 'trending' ? loc.getByText(/^\$\d/).first() : loc.locator(':scope > div').nth(2));
  await wait(page, s, st => assert.ok(!st.open, '选择后搜索界面未关闭'), timeout);
  return waitDetail(page, st => assertLanding(st, target));
}

async function wheel(page, s, dy) {
  const { box } = await readNow(page, s);
  assert.ok(box, '找不到可滚动列表');
  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel(0, dy);
}

const keepClosed = ctx => ctx.undo.push(['关闭搜索并回到首页', () => closeAll(ctx.page)]);
const backHome = (page, initial) => waitHome(page, st => `已返回 ${initial}：${panelIdentity(st, initial)}`);
const nativeTarget = ([, symbol, name]) => ({ kind: '主流币', symbol, name });
const contractTarget = c => ({ kind: '热门', ...c });
const stockTarget = row => ({ kind: '股票', symbol: samples.stock.id, name: row.cells[0][0] });

async function enterCoin(page, index = 0) {
  const list = await open(page, '主流币');
  const row = list.rows.filter(r => r.inView)[index];
  assert.ok(row, '主流币列表没有可见行');
  const detail = await openDetail(page, '主流币', row);
  return { row, detail };
}

// ── Shared flows ─────────────────────────────────────────────

async function keywordFlow(ctx, s) {
  const { page, must } = ctx;
  const { group } = ctx;
  await group(ctx, async () => {
    for (const [q, symbol, name] of samples.natives) {
      await must(`搜索 ${q}，主币 ${symbol} 居首`, async () => describe(assertNative(await search(page, s, q, st => assertNative(st, symbol, name)), symbol, name)));
    }
    await must('大小写与首尾空格不影响结果', async () => {
      const base = tokens(await search(page, s, 'btc', st => assertNative(st, 'BTC', 'Bitcoin'))).slice(0, 5).map(keyOf);
      for (const q of ['BTC', '  btc  ']) {
        const now = tokens(await search(page, s, q, st => assertNative(st, 'BTC', 'Bitcoin'))).slice(0, 5).map(keyOf);
        assert.ok(now.filter(k => base.includes(k)).length >= 4, `「${q}」与「btc」结果不一致：${now.join('；')}`);
      }
      return `BTC 与带空格输入结果一致（${base.length} 条）`;
    });
    await must('按全名 Bitcoin 搜索', async () => describe(assertNative(await search(page, s, 'Bitcoin', st => assertNative(st, 'BTC', 'Bitcoin')), 'BTC', 'Bitcoin')));
    await must('搜索 usdc，多链同名代币分别展示', async () => {
      const rows = tokens(await search(page, s, 'usdc', st => assert.equal(symbolOf(tokens(st)[0] ?? { id: '' }), 'USDC', 'USDC 未居首')));
      const same = rows.filter(r => symbolOf(r) === 'USDC');
      assert.ok(same.length >= 2 && new Set(same.map(r => r.address)).size >= 2, '未分别展示多链 USDC');
      same.forEach(r => assert.ok(r.address, 'USDC 缺少合约地址'));
      return same.map(r => r.address).slice(0, 5).join('、');
    });
    for (const q of samples.stock.queries) {
      await must(`搜索股票 ${q}`, async () => describe(assertStockHit(await search(page, s, q, st => assertStockHit(st, samples.stock)), samples.stock)));
    }
  });

  await group(ctx, async () => {
    const q = samples.mixed;
    const all = await must(`模糊搜索 ${q}，分组预览`, async () => {
      const st = await search(page, s, q, x => {
        assert.deepEqual(x.sections.slice(0, 2).map(zh), ['股票', '代币'], '应同时命中股票和代币');
        assert.ok(tokens(x).some(r => r.cells[0].join(' ').toLowerCase().includes(q)), '代币结果与关键词无关');
      });
      return { ...st, detail: st.sections.join('、') };
    });
    for (const [tab, id, rowsOf] of [['股票', 'stock', stocks], ['代币', 'market', tokens]]) {
      const more = all.more.find(m => m.id === `market-token-selector-${id}-search-show-more`);
      await must(`${more ? '显示更多' : '切换'}进入${tab}分类`, async () => {
        let st;
        if (more) {
          await click(page, inside(page, s, `[data-testid="${more.id}"]`));
          st = await settled(page, s, x => { assertTypeTab(x, tab); assert.ok(x.rows.length > preview, '展开后结果未增加'); });
        } else st = await switchTab(page, s, tab, x => assertTypeTab(x, tab));
        assert.equal(st.value, q, '切换分类后搜索词变化');
        assert.deepEqual(st.rows.slice(0, rowsOf(all).length).map(r => r.id), rowsOf(all).map(r => r.id), '预览与完整结果前几条不一致');
        return `${st.rows.length} 条`;
      });
      await switchTab(page, s, '全部', x => assertResults(x, q));
    }
    if (s.kind === 'global') {
      await must('切换合约分类', async () => (await switchTab(page, s, '合约', x => assertTypeTab(x, '合约'))).perps.slice(0, 3).map(p => p[0]).join('、'));
    }
  });

  await group(ctx, async () => {
    await search(page, s, 'btc', st => assertNative(st, 'BTC', 'Bitcoin'));
    const base = await must('进入代币分类', async () => { const st = await switchTab(page, s, '代币', x => assertTypeTab(x, '代币')); assertSort(st, 'liquidity', ''); return { ...st, detail: `${st.rows.length} 条` }; });
    for (const [key, label] of [['liquidity', '流动性'], ['marketCap', '市值'], ['turnover', '24h 成交额']]) {
      await must(`按${label}降序、升序、恢复默认`, async () => {
        const out = [];
        for (const order of ['desc', 'asc', '']) {
          await click(page, inside(page, s, s.header).locator(':scope > div').nth(sortColumns[key]));
          const st = await settled(page, s, x => assertSort(assertTypeTab(x, '代币'), key, order));
          out.push(assertSort(st, key, order));
          if (!order) assert.equal(keyOf(st.rows[0]), keyOf(base.rows[0]), '未恢复默认顺序');
        }
        return out.join(' → ');
      });
    }
    await must('滚动列表时表头吸顶', async () => {
      assert.ok(base.max > 200, '结果不足一屏，无法验证滚动');
      await wheel(page, s, 1200);
      const st = await settled(page, s, x => { assert.ok(x.top > 200, '列表未滚动'); assert.ok(x.rows.length, '滚动后没有结果'); });
      assert.ok(Math.abs(st.headers[0]?.offset ?? 99) <= 2, '滚动后表头未固定在顶部');
      assert.notEqual(keyOf(st.rows.find(r => r.seen) ?? st.rows[0]), keyOf(base.rows[0]), '滚动后内容未变化');
      await wheel(page, s, -3000);
      await wait(page, s, x => { assert.ok(x.top <= 1, '未滚回顶部'); assert.equal(keyOf(x.rows[0]), keyOf(base.rows[0]), '滚回后首行不符'); });
      await park(page);
      return `滚动 ${Math.round(st.top)}px`;
    });
    await must('在代币分类直接改词，回到全部并替换结果', async () => {
      const input = inputOf(page, s);
      await input.focus({ timeout });
      await input.evaluate(el => el.select());
      await input.pressSequentially('eth', { delay: 30, timeout });
      const st = await settled(page, s, x => assertNative(assertResults(x, 'eth'), 'ETH', 'Ethereum'), holdFor(s));
      assert.ok(!tokens(st).some(r => symbolOf(r) === 'BTC'), '残留上一次搜索结果');
      return describe(tokens(st)[0]);
    });
    await must('快速连续换词只保留最后结果', async () => {
      const input = inputOf(page, s);
      for (const q of ['aapl', 'sol', 'btc']) {
        await input.evaluate(el => el.select());
        await input.pressSequentially(q, { delay: 10, timeout });
        await delay(650);
      }
      const st = await settled(page, s, x => assertNative(assertResults(x, 'btc'), 'BTC', 'Bitcoin'), 2000);
      assert.ok(!st.rows.some(r => ['AAPL', 'SOL'].includes(symbolOf(r))), '残留先前搜索结果');
      return describe(tokens(st)[0]);
    });
    await must('点击清空按钮回到默认内容', async () => {
      await click(page, inside(page, s, s.clear));
      const st = await settled(page, s, x => { assertDefault(x); assert.ok(!x.clear, '清空按钮未消失'); });
      return s.kind === 'global' ? `热门 ${st.rows.length} 条` : `回到「${activeTab(st)}」`;
    });
  });
}

async function contractFlow(ctx, s) {
  const { page, must, group } = ctx;
  await group(ctx, async () => {
    for (const c of samples.contracts) {
      await must(`${c.chain} 合约地址命中 ${c.symbol}`, async () => describe(assertContract(await search(page, s, c.address, st => assertContract(st, c)), c)));
    }
    const [evm] = samples.contracts;
    await must('EVM 地址全小写命中同一代币', async () => {
      const lower = evm.address.toLowerCase();
      return describe(assertContract(await search(page, s, lower, st => assertContract(st, evm)), evm));
    });
  });
  await group(ctx, async () => {
    await ensure(page, s);
    for (const [label, q] of samples.misses) {
      await must(`${label}无行情结果`, async () => {
        await type(page, s, q);
        return assertMiss(await settled(page, s, st => assertMiss(st, q), holdFor(s)), q);
      });
    }
    await must('纯空格保持默认内容', async () => {
      await type(page, s, '   ');
      await delay(1500);
      assertDefault(await readNow(page, s));
      return '默认内容';
    });
    await must('Emoji 输入后可继续搜索', async () => {
      await type(page, s, '🚀');
      const st = await settled(page, s, x => {
        assertOpen(x);
        assert.equal(x.value, '🚀');
        if (x.rows.length) { assertResults(x, '🚀'); assert.ok(x.rows.some(r => r.cells[0].join('').includes('🚀')), '结果与 Emoji 无关'); }
        else assertMiss(x, '🚀');
      }, holdFor(s));
      await search(page, s, 'btc', x => assertNative(x, 'BTC', 'Bitcoin'));
      return `🚀 ${st.rows.length} 条，随后 btc 正常`;
    });
  });
}

// ── Flows ────────────────────────────────────────────────────

export function desktopSearch(screenshotDir) {
  const { flow, group } = homeFlows(screenshotDir);
  const G = surfaces.global, D = surfaces.detail;
  const make = (n, body) => flow(`MARKET-SEARCH-${n}`, ctx => { keepClosed(ctx); return body({ ...ctx, group }); });

  const entry = make('001', async ({ page, must, initial }) => {
    const st = await must('打开全局搜索并核对热门列表', async () => { const x = await openSearch(page, G); return { ...x, detail: `热门 ${x.rows.length} 条，最近搜索 ${x.recent.length} 条` }; });
    await must('滚动热门列表', async () => {
      assert.ok(st.max > 0, '热门列表不足一屏');
      await wheel(page, G, 2000);
      const end = await settled(page, G, x => assert.ok(x.top >= x.max - 1, '未滚到底部'));
      assert.ok(end.rows.at(-1).seen, '末行不可见');
      await wheel(page, G, -4000);
      await wait(page, G, x => assert.ok(x.top <= 1, '未滚回顶部'));
      await park(page);
      return `末行 ${end.rows.at(-1).lines[0]}`;
    });
    await must('点击热门代币进入详情', async () => {
      const now = await settled(page, G, assertDefault);
      const row = now.rows.find(r => r.seen && /^(evm|sol)--/.test(trendingTarget(r).network) && trendingTarget(r).address) ?? now.rows[0];
      const { network, address, symbol } = trendingTarget(row);
      const token = Boolean(address) && /--/.test(network);
      return land(page, G, row, {
        kind: token ? '热门' : '任意', symbol, address: token ? address : '',
        route: token ? networkRoute(network) : undefined,
      });
    });
    await must('返回首页并保留原标签', async () => { await goHome(page); return backHome(page, initial); });
    await must('热门点击不记入最近搜索', async () => {
      const now = await openSearch(page, G);
      assert.deepEqual(now.recent.map(r => r.id), st.recent.map(r => r.id), '最近搜索发生变化');
      return `${now.recent.length} 条不变`;
    });
    await must('带搜索词关闭后重开为默认内容', async () => {
      await search(page, G, 'btc', x => assertNative(x, 'BTC', 'Bitcoin'));
      await closeSearch(page, G, 'button');
      await backHome(page, initial);
      await openSearch(page, G);
      await closeSearch(page, G);
      return backHome(page, initial);
    });
  });

  const keywords = make('002', ctx => keywordFlow(ctx, G));

  const contracts = make('003', async ctx => {
    await contractFlow(ctx, G);
    const target = samples.contracts[2];
    await ctx.must(`点击「交易」进入 ${target.symbol} 详情`, async () => {
      const st = await search(ctx.page, G, target.address, x => assertContract(x, target));
      return land(ctx.page, G, assertContract(st, target), contractTarget(target), { trade: true });
    });
    await ctx.must('返回首页', async () => { await goHome(ctx.page); return backHome(ctx.page, ctx.initial); });
  });

  const favorite = flow('MARKET-SEARCH-004', async ctx => {
    const { page, must, undo } = ctx;
    const w = await must('记录原自选集合', async () => { const x = await watchlist(page); return { ...x, detail: `${x.keys.length} 项` }; });
    if (w.chip) undo.push([`自选筛选「${w.chip}」`, async () => { await open(page, '自选', { allowEmpty: true }); await pick(page, '自选', w.chip, { allowEmpty: true }); return w.chip; }]);
    const { row, coin } = await must('选择一个未收藏的主流币', async () => {
      const list = await open(page, '主流币');
      const chip = list.chips.find(c => c.on).label;
      undo.push([`主流币筛选「${chip}」`, async () => { await open(page, '主流币', { allowEmpty: true }); await pick(page, '主流币', chip, { allowEmpty: true }); return chip; }]);
      await pick(page, '主流币', chipNamed(list, '全部'));
      const candidates = await findListRows(page, '主流币', r => isUnstarredNative(r, w.keys), 10);
      const rejected = [];
      for (const row of candidates) {
        const [symbol, name] = nameOf(row);
        const query = symbol.toLowerCase();
        try {
          const hit = nativeFavoriteHit(await search(page, G, query, undefined, { strict: false }), symbol, name);
          await assertNativeFavoriteTarget(await locate(page, G, hit), row.key);
          assert.equal(starOn(hit.star), false, '列表与搜索的初始收藏状态不一致');
          return { coin: [query, symbol, name], row, detail: symbol };
        } catch (error) {
          if (error.code !== 'ERR_ASSERTION' || !/主流币命中 [0-9]+ 条|搜索行未确认对应/.test(error.message)) throw error;
          rejected.push(`${symbol}：${Number.isInteger(error.actual) ? `${error.actual} 条` : '资产身份不符'}`);
        } finally {
          await closeSearch(page, G);
        }
      }
      return { detail: `SKIP: 没有可从全局搜索唯一识别的未收藏主流币样本${rejected.length ? `（${rejected.join('、')}）` : ''}` };
    });
    if (!row) return;
    const [q, symbol, name] = coin;
    const find = s => search(page, s, q, x => nativeFavoriteHit(x, symbol, name), { strict: false })
      .then(x => nativeFavoriteHit(x, symbol, name));
    const expectStar = (s, want) => wait(page, s, x => {
      assert.equal(starOn(nativeFavoriteHit(assertOpen(x), symbol, name).star), want, `${symbol} 星标状态不符`);
      return `${symbol} ${want ? '已收藏' : '未收藏'}`;
    });
    const toggle = async (s, want) => {
      const hit = await find(s);
      assert.equal(starOn(hit.star), !want, `${symbol} 初始星标状态不符`);
      const url = page.url();
      const target = await locate(page, s, hit);
      await assertNativeFavoriteTarget(target, row.key);
      await click(page, target.locator(s.star));
      const out = await expectStar(s, want);
      assert.equal(page.url(), url, '点击星标误触发跳转');
      return out;
    };
    undo.push(['原自选集合', async () => {
      await closeAll(page);
      await open(page, '主流币');
      const now = await revealListRow(page, '主流币', r => r.key === row.key);
      assert.ok(now && now.star !== null, `找不到 ${symbol} 的星标，无法确认已取消收藏`);
      if (now.star) { await click(page, rowOf(page, '主流币', row).locator(selector('market.home.row-star'))); await rowStar(page, '主流币', row, false); }
      return waitWatchlist(page, w.keys);
    }]);
    await must(`在全局搜索收藏 ${symbol}`, () => toggle(G, true));
    await must('清空后重搜仍为已收藏', async () => { await find(G); return expectStar(G, true); });
    await must('首页自选新增 1 项', async () => { await closeSearch(page, G); return waitWatchlist(page, [row.key, ...w.keys]); });
    await must('详情页同步为已收藏', async () => {
      await open(page, '主流币');
      await revealListRow(page, '主流币', r => r.key === row.key);
      await openDetail(page, '主流币', row);
      return waitDetail(page, st => { assertLanding(st, nativeTarget(coin)); assert.ok(starOn(st.star), '详情页未同步收藏'); return '已收藏'; });
    });
    await must('详情页搜索浮层的自选列表包含该项', async () => {
      const st = await openSearch(page, D);
      const before = activeTab(st);
      if (before !== '自选') undo.push([`详情页搜索默认标签「${before}」`, async () => {
        await closeAll(page); await enterCoin(page); await openSearch(page, D);
        await switchTab(page, D, before, x => assert.equal(activeTab(assertDefault(x)), before));
        await closeAll(page); return before;
      }]);
      await switchTab(page, D, '自选', x => assertBrowse(x, '自选', 'favorites'));
      await pickChip(page, D, '加密货币', x => assertBrowse(x, '自选', 'favorites'));
      await readNow(page, D, 0);
      for (let i = 0; i < 30; i += 1) {
        const x = await settled(page, D, y => assertBrowse(y, '自选', 'favorites'));
        const hit = x.rows.find(r => symbolOf(r) === symbol && r.cells[0][1] === name);
        if (hit) { assert.ok(starOn(hit.star), '自选列表星标未点亮'); return describe(hit); }
        if (x.top >= x.max - 1) break;
        await readNow(page, D, x.top + 300);
      }
      throw new assert.AssertionError({ message: `浮层自选列表缺少 ${symbol}` });
    });
    await must(`在详情页搜索取消收藏 ${symbol}`, async () => {
      const out = await toggle(D, false);
      await closeSearch(page, D);
      await waitDetail(page, st => assert.ok(!starOn(st.star), '详情页未同步取消收藏'));
      return out;
    });
    await must('首页自选移除 1 项', async () => { await goHome(page); return waitWatchlist(page, w.keys); });
    await must('全局搜索同步为未收藏', async () => { await find(G); const out = await expectStar(G, false); await closeSearch(page, G); return out; });
  });

  const history = make('005', async ctx => {
    const { page, must, initial } = ctx;
    const [coin] = samples.natives;
    const visits = [
      { label: '股票 AAPL', q: 'aapl', hit: x => assertStockHit(x, samples.stock), target: stockTarget, recent: { id: 'stock:AAPL', label: 'AAPL' } },
      { label: '主流币 BTC', q: 'bitcoin', hit: x => assertNative(x, 'BTC', 'Bitcoin'), target: nativeTarget(coin), recent: { id: 'asset:btc', label: 'BTC' } },
    ];
    for (const v of visits) {
      await group(ctx, async () => {
        ctx.undo.push(['关闭搜索并回到首页', () => closeAll(page)]);
        const before = (await openSearch(page, G)).recent;
        await must(`从搜索进入${v.label}`, async () => { const row = v.hit(await search(page, G, v.q, v.hit)); return land(page, G, row, typeof v.target === 'function' ? v.target(row) : v.target); });
        await must('返回首页', async () => { await goHome(page); return backHome(page, initial); });
        await must(`最近搜索记录 ${v.recent.label}`, async () => { await openSearch(page, G); return wait(page, G, x => assertRecent(x, before, v.recent)); });
        await must(`点击最近搜索回填 ${v.recent.label}`, async () => {
          await click(page, inside(page, G, G.recent).first());
          return describe(v.hit(await settled(page, G, x => v.hit(assertResults(x, v.recent.label)), holdFor(G))));
        });
      });
    }
    await group(ctx, async () => {
      await must('从搜索进入 BTC 合约交易页', async () => {
        await search(page, G, 'btc', x => assert.ok(x.perps.some(p => p[0] === 'BTC'), '没有 BTC 合约结果'));
        const st = await switchTab(page, G, '合约', x => assertTypeTab(x, '合约'));
        const i = st.perps.findIndex(p => p[0] === 'BTC');
        assert.ok(i >= 0, '没有 BTC 合约结果');
        await click(page, inside(page, G, G.perp).nth(i).getByText(/^\$\d/).first());
        await wait(page, G, x => assert.ok(!x.open, '搜索弹窗未关闭'), timeout);
        return waitDetail(page, x => assertLanding(x, { kind: '合约', symbol: 'BTC' }));
      });
      await must('返回首页', async () => { await goHome(page); return backHome(page, initial); });
    });
  });

  const browse = make('006', async ctx => {
    const { page, must, undo } = ctx;
    const w = await must('记录原自选集合', async () => { const x = await watchlist(page); return { ...x, detail: `${x.keys.length} 项` }; });
    if (w.chip) undo.unshift([`自选筛选「${w.chip}」`, async () => { await open(page, '自选', { allowEmpty: true }); await pick(page, '自选', w.chip, { allowEmpty: true }); return w.chip; }]);
    const { row: start } = await must('进入主流币详情', () => enterCoin(page));
    const first = await must('点击代币名称打开搜索浮层', async () => { const x = await openSearch(page, D); return { ...x, detail: `默认「${activeTab(x)}」` }; });
    const memo = activeTab(first);
    assert.ok(['自选', '代币'].includes(memo), `代币详情默认标签异常：${memo}`);
    undo.push([`详情页搜索默认标签「${memo}」`, async () => {
      await closeAll(page); await enterCoin(page); await openSearch(page, D);
      await switchTab(page, D, memo, x => assert.equal(activeTab(assertDefault(x)), memo));
      await closeAll(page); return memo;
    }]);

    const favCheck = x => {
      if (w.keys.length) return assertBrowse(x, '自选', 'favorites');
      assert.equal(activeTab(assertDefault(x)), '自选');
      assert.ok(x.recommend, '空自选未显示推荐');
      return x;
    };
    await must('记住「自选」标签', async () => {
      await switchTab(page, D, '自选', favCheck);
      await closeSearch(page, D);
      const x = await openSearch(page, D);
      assert.equal(activeTab(x), '自选', '重开后未停留在「自选」');
      return '自选';
    });
    await group(ctx, async () => {
      if (!w.keys.length) { await must('空自选显示推荐', async () => { await settled(page, D, favCheck); return '推荐列表'; }); return; }
      await must('核对自选列表与筛选', async () => {
        const x = await settled(page, D, favCheck);
        assert.equal(x.chips.map(c => zh(c.label)).join('、'), '全部、加密货币、股票、合约', '自选筛选不符');
        assert.equal(activeChip(x), '全部');
        assert.ok(x.rows.every(r => starOn(r.star)), '自选列表存在未点亮的星标');
        return `${x.rows.length} 条`;
      });
      for (const [chip, has] of [['加密货币', k => !/^(stock|perps):/.test(k)], ['股票', k => k.startsWith('stock:')], ['合约', k => k.startsWith('perps:')]]) {
        await must(`自选筛选「${chip}」`, async () => {
          const n = w.keys.filter(has).length;
          const x = await pickChip(page, D, chip, y => {
            assertBrowse(y, '自选', 'favorites', { allowEmpty: !n });
            assert.equal(y.rows.length > 0, n > 0, `${chip}筛选结果与首页自选不符`);
          });
          for (const r of x.rows) {
            assert.equal(r.cells[0].some(v => /^\d+x$/.test(v)), chip === '合约', `${r.id}：混入其他类型`);
            if (chip === '股票') assert.ok(w.keys.includes(`stock:${symbolOf(r)}`), `${r.id}：不在首页自选中`);
          }
          return n ? `${x.rows.length} 条` : '未找到结果';
        });
      }
    });

    await must('记住离开「自选」后的默认标签', async () => {
      await switchTab(page, D, '代币', x => assertDefault(x).panel === 'tokens' || assert.fail('未切到代币'));
      await closeSearch(page, D);
      const x = await openSearch(page, D);
      assert.equal(activeTab(x), '代币', '重开后未停留在「代币」');
      return '代币';
    });
    await must('主流币详情默认展示主流币列表', async () => {
      const x = await settled(page, D, y => { assertBrowse(y, '代币', 'coins'); assert.equal(activeChip(y), '主流币'); });
      assert.equal(symbolOf(x.rows[0]), 'BTC', '主流币首项不符');
      return `${x.rows.length} 条`;
    });
    await must('切换到热门列表', async () => {
      const x = await pickChip(page, D, '热门', y => assertBrowse(y, '代币', 'hot'));
      assert.ok(x.rows.some(r => r.address), '热门列表缺少合约地址');
      return `${x.rows.length} 条`;
    });
    const stockList = await must('核对股票列表', async () => {
      const x = await switchTab(page, D, '股票', y => { assertBrowse(y, '股票', 'stocks'); assert.equal(activeChip(y), '全部'); });
      assert.ok(x.chips.length > 1, '缺少股票分类');
      return { ...x, detail: x.chips.map(c => c.label).join('、') };
    });
    await must('切换股票分类', async () => {
      const chip = zh(stockList.chips[1].label);
      const x = await pickChip(page, D, chip, y => { assertBrowse(y, '股票', 'stocks'); assert.notDeepEqual(y.rows.map(r => r.id), stockList.rows.map(r => r.id), '切换分类后列表未变化'); });
      return `${chip} ${x.rows.length} 条`;
    });
    await must('从浏览列表切换到另一主流币', async () => {
      await switchTab(page, D, '代币', x => assertBrowse(x, '代币', 'hot'));
      const x = await pickChip(page, D, '主流币', y => assertBrowse(y, '代币', 'coins'));
      const coin = samples.natives.find(([, sym]) => `asset:${sym.toLowerCase()}` !== start.key);
      const hit = x.rows.find(r => symbolOf(r) === coin[1]);
      assert.ok(hit, `主流币列表缺少 ${coin[1]}`);
      return land(page, D, hit, nativeTarget(coin));
    });
    await must('从浏览列表切换到股票', async () => {
      await openSearch(page, D);
      const x = await switchTab(page, D, '股票', y => assertBrowse(y, '股票', 'stocks'));
      const hit = x.rows.find(r => r.seen && usd.test(r.cells[1][0]));
      assert.ok(hit, '没有可用的股票');
      return land(page, D, hit, { kind: '股票', symbol: symbolOf(hit), name: hit.cells[0][0] });
    });
    await must('股票详情默认展示股票列表', async () => {
      const x = await openSearch(page, D);
      assert.equal(activeTab(x), '股票', '股票详情默认标签不符');
      await settled(page, D, y => assertBrowse(y, '股票', 'stocks'));
      await closeSearch(page, D);
      return '股票';
    });
    await must('一次返回首页', async () => { await goHome(page); return backHome(page, '主流币'); });
  });

  const detailKeywords = make('007', async ctx => {
    await ctx.must('进入详情并打开搜索浮层', async () => { const { detail } = await enterCoin(ctx.page); await openSearch(ctx.page, D); return detail; });
    await keywordFlow(ctx, D);
  });

  const detailSwitch = make('008', async ctx => {
    const { page, must } = ctx;
    await must('进入详情并打开搜索浮层', async () => { const { detail } = await enterCoin(page); await openSearch(page, D); return detail; });
    await contractFlow(ctx, D);
    const c = samples.contracts[1];
    await must(`切换到普通代币 ${c.symbol}`, async () => land(page, D, assertContract(await search(page, D, c.address, x => assertContract(x, c)), c), contractTarget(c)));
    await must('重开浮层为默认内容，代币列表默认热门', async () => {
      const x = await openSearch(page, D);
      if (activeTab(x) === '自选') return '沿用上次的「自选」';
      await settled(page, D, y => { assertBrowse(y, '代币', 'hot'); assert.equal(activeChip(y), '热门', '普通代币详情未默认展示热门'); });
      return '代币 / 热门';
    });
    await must('切换到股票 AAPL', async () => { const row = assertStockHit(await search(page, D, 'aapl', x => assertStockHit(x, samples.stock)), samples.stock); return land(page, D, row, stockTarget(row)); });
    await must('切换到主流币 ETH', async () => land(page, D, assertNative(await search(page, D, 'eth', x => assertNative(x, 'ETH', 'Ethereum')), 'ETH', 'Ethereum'), nativeTarget(samples.natives[1])));
    await must('一次返回首页', async () => { await goHome(page); return backHome(page, '主流币'); });
  });

  return [
    ['001', '入口与热门列表', entry], ['002', '关键词搜索、分类与排序', keywords], ['003', '合约地址与异常输入', contracts],
    ['004', '收藏联动', favorite], ['005', '跳转与最近搜索', history], ['006', '详情页搜索浏览列表', browse],
    ['007', '详情页关键词搜索', detailKeywords], ['008', '详情页合约搜索与切换', detailSwitch],
  ];
}

export { clearInput, closeAll, closeSearch, ensure, hittable, inside, keyOf, land, locate, openSearch, pickChip, readNow, search, settled, switchTab, wait };
