// Desktop 6.9.0 宽屏 Market 收藏冒烟，依据 2026-01-21_Market-Token收藏取消收藏.md、market-rules.md §4。
// MARKET-FAV-001 §1：自选表头、字段、分组、拖拽排序、右键置顶与移除、星标移除、四类跳转；空自选时核对推荐卡片。
// MARKET-FAV-002 §2：主流币、热门、股票、合约列表收藏与取消，新收藏置顶，筛选和排序后收藏。
// MARKET-FAV-003 §3：三类详情页收藏、重进保持、取消；合约交易页星标双向同步。
// MARKET-FAV-004 §4：全局搜索收藏股票、合约、合约地址代币和热门代币，详情页搜索取消。
// MARKET-FAV-005 §5：详情页自选侧栏的开关、高亮、筛选、排序、拖拽、增删、搜索收藏与切换。
// MARKET-FAV-006 §6：同一资产依次经过列表、搜索、详情和自选，逐入口核对。
// MARKET-FAV-007 §2、§4：同名多链、现货与同名合约相互独立，快速连点与连续收藏多项。
// 只增删本次临时收藏的资产，结束时按原集合和顺序回读。
// 留作人工：清空已有自选后的推荐页、重启保持、云同步、移动端编辑。
// K-071、K-073、K-115、K-160、K-184、K-196、K-219、K-230、K-259、K-269、K-607、K-666。
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPanel, guard, panelIdentity, select, selector, timeout, visible, waitFor, waitHome } from './desktop-home.mjs';
import {
  activeChip, allKeys, assertDetail, assertRows, assertSorted, chipNamed, click, cycle, findListRows, goHome as backHome, homeFlows,
  isUnstarredNative, kind, nameOf, onHome, open, park, parseNumber, pick, read, restoreSort, revealListRow, rowOf, rowStar, setNetwork,
  settled, sortState, starOn, symbolOf, waitDetail, waitList, watchlist,
} from './desktop-home-actions.mjs';
import * as Q from './desktop-search.mjs';
import { amount, percent, shortAddress, usd } from './desktop-search.mjs';

const slow = 15000;
const { global: G, detail: D } = Q.surfaces;
const fav = name => selector(`market.favorite.${name}`);
const rowStarCss = selector('market.home.row-star');
const detailStarCss = selector('market.detail.star');
const perpStarCss = selector('perps.perp-already-favorite-icon-btn');

const side = {
  root: fav('sidebar'), docked: fav('sidebar-docked'), toggle: fav('sidebar-toggle'), close: fav('sidebar-close'),
  search: fav('sidebar-search'), filter: selector('global.select-trigger'), option: fav('sidebar-filter-option'),
  volume: fav('sidebar-sort-volume'), change: fav('sidebar-sort-change'), row: fav('sidebar-row'),
  star: selector('market.market-token-selector-row-star-btn'),
};
const filters = { 全部: 'all', 加密货币: 'spot', 股票: 'stocks', 合约: 'perps' };
const groups = ['加密货币', '股票', '合约'];
const perpCoins = ['BTC', 'ETH', 'SOL', 'HYPE', 'BNB', 'XRP', 'DOGE'];

const leverage = /^\d+x$/;

// ── Identity ─────────────────────────────────────────────────

// Chain rows end with a duplicate counter; EVM addresses compare case-insensitively.
export function ident(key) {
  if (/^(asset|stock|perps):/.test(key)) return key;
  const [chain, ...rest] = key.split(':');
  if (rest.length > 1 && /^\d+$/.test(rest.at(-1))) rest.pop();
  const address = rest.join(':');
  return `${chain}:${chain.startsWith('evm--') ? address.toLowerCase() : address}`;
}
const addressOf = key => ident(key).split(':').slice(1).join(':');
const abbreviate = a => `${a.slice(0, 6)}...${a.slice(-4)}`;
const sameAddress = (a, b) => /^0x/i.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b;
const matches = (want, key) => typeof want === 'function' ? want(key) : ident(want) === ident(key);
const label = item => `${item.tab === '合约' ? '合约 ' : ''}${item.symbol}`;
const stateText = (item, on) => `${label(item)} ${on ? '已收藏' : '未收藏'}`;

// ── Assertions ───────────────────────────────────────────────

export function assertOrder(actual, expected) {
  assert.deepEqual(actual.map(ident), expected.map(ident), '自选内容或顺序不符');
  return `${actual.length} 项`;
}

// The newest favorite sits on top and every other entry keeps its place.
export function assertAdded(before, after, want) {
  assert.equal(after.length, before.length + 1, `自选应新增 1 项，实际 ${before.length} → ${after.length}`);
  assert.ok(matches(want, after[0]), `新收藏未排在首位：${after[0]}`);
  assert.ok(!before.some(k => matches(k, after[0])), `重复收藏 ${after[0]}`);
  assertOrder(after.slice(1), before);
  return after[0];
}

export function assertRemoved(before, after, key) {
  assert.ok(before.some(k => matches(key, k)), `${key} 原本不在自选中`);
  assertOrder(after, before.filter(k => !matches(key, k)));
  return `${before.length} → ${after.length} 项`;
}

export function moved(keys, from, to) {
  const out = [...keys];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

// Groups partition the list and keep its relative order. Tokenized stocks may sit under 股票.
export function assertGroups(all, parts) {
  const seen = new Set();
  for (const name of groups) {
    const at = parts[name].map(k => all.indexOf(k));
    assert.ok(at.every((v, i) => v >= 0 && (i === 0 || v > at[i - 1])), `${name}分组顺序与「全部」不符`);
    for (const k of parts[name]) {
      assert.ok(!seen.has(k), `${k} 同时出现在多个分组`);
      seen.add(k);
      const chain = !/^(asset|stock|perps):/.test(k);
      assert.ok(kind(k) === name || (chain && name === '股票'), `${k} 不应出现在${name}分组`);
    }
  }
  assert.equal(seen.size, all.length, '分组之和与「全部」不符');
  return groups.map(n => `${n} ${parts[n].length}`).join('、');
}

export function assertFavoriteRow(row) {
  const name = row.cells.name ?? [];
  const what = row.key;
  assert.equal(row.star, true, `${what}：自选行星标未点亮`);
  assert.ok(name[0], `${what}：缺少名称`);
  assert.ok(usd.test(row.cells.price?.[0] ?? '') || row.cells.price?.[0] === '--', `${what}：价格格式不符 ${row.cells.price}`);
  assert.match(row.cells.change24h?.[0] ?? '', percent, `${what}：涨跌幅格式不符`);
  if (row.cells.turnover) assert.match(row.cells.turnover[0] ?? '', amount, `${what}：成交额格式不符`);
  assert.equal(name.some(v => leverage.test(v)), row.key.startsWith('perps:'), `${what}：杠杆标识不符`);
  if (row.key.startsWith('stock:')) assert.ok(name.includes(row.key.slice(6)), `${what}：缺少股票代码`);
  if (row.key.startsWith('perps:')) {
    const [dex, coin] = row.key.slice(6).split(':');
    if (coin) assert.ok(name.includes(dex), `${what}：缺少合约来源 ${dex}`);
  }
  if (!/^(asset|stock|perps):/.test(row.key) && addressOf(row.key).length > 13) {
    const short = name.find(v => shortAddress.test(v));
    assert.ok(short && sameAddress(short, abbreviate(addressOf(row.key))), `${what}：缩略地址不符 ${short}`);
  }
  return row;
}

export function assertMenu(items, first) {
  assert.equal(items.length, 2, `右键菜单应有 2 项：${items.map(i => i.label).join('、')}`);
  assert.match(items[0].label, /^(移至顶部|移至頂部|移到頂部|置頂)$/, '首项应为移至顶部');
  assert.match(items[1].label, /移除|刪除|删除/, '次项应为移除');
  assert.equal(items[0].disabled, first, first ? '首行的移至顶部应不可用' : '移至顶部应可用');
  assert.equal(items[1].disabled, false, '移除应可用');
  return items.map(i => i.label).join('、');
}

export function assertRecommend(s, count) {
  assert.ok(s.cards.length >= 1 && s.cards.length <= 8, `推荐卡片应为 1–8 个，实际 ${s.cards.length}`);
  for (const c of s.cards) assert.ok(c.lines.length >= 2, `推荐卡片缺少 Symbol 或全名：${c.lines}`);
  const want = count ?? s.cards.length;
  assert.equal(s.cards.filter(c => c.on).length, want, '勾选数量不符');
  assert.match(s.add, new RegExp(`(添加|新增)\\s*${want}\\s*`), `按钮文案不符：${s.add}`);
  assert.equal(s.disabled, want === 0, '按钮可用状态不符');
  return s.add;
}

// ── Sidebar snapshot ─────────────────────────────────────────

export function readSidebar(s) {
  const shown = el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const icon = el => el?.querySelector('use')?.getAttribute('href') ?? '';
  const order = el => { const i = icon(el); return i.includes('Down') ? 'desc' : i.includes('Top') ? 'asc' : ''; };
  const options = all(document, s.option).map(o => ({ id: o.dataset.testid.replace('select-item-', ''), label: text(o) }));
  const root = all(document, s.root).at(-1);
  if (!root) return { open: false, toggle: all(document, s.toggle).length > 0, options };
  const probe = document.createElement('div');
  probe.style.backgroundColor = 'var(--bgActive)';
  root.append(probe);
  const active = getComputedStyle(probe).backgroundColor;
  probe.remove();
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
  return {
    open: true, docked: Boolean(root.closest(s.docked)), options,
    title: lines(root)[0] ?? '', filter: text(all(root, s.filter)[0]),
    search: all(root, s.search)[0]?.getAttribute('aria-label') ?? '',
    close: all(root, s.close).length === 1,
    heads: [text(all(root, s.volume)[0]), text(all(root, s.change)[0])],
    sort: { volume: order(all(root, s.volume)[0]), change: order(all(root, s.change)[0]) },
    rows: all(root, s.row).map((row, index) => {
      const [price = '', change = ''] = cell(row.lastElementChild);
      return {
        index, top: row.getBoundingClientRect().top, symbol: row.dataset.testid.replace('market-token-item-', ''),
        name: lines(row.children[1]), price, change,
        star: icon(row.querySelector(s.star)), on: getComputedStyle(row).backgroundColor === active,
      };
    }).sort((a, b) => a.top - b.top),
    text: text(root),
  };
}

export const sideKind = row => row.name.some(v => leverage.test(v)) ? '合约'
  : row.name.at(-1) === row.symbol && row.name.length > 1 ? '股票' : '加密货币';
const sideVolume = row => sideKind(row) === '股票' ? '--' : row.name.at(-1);
const sideKey = row => `${sideKind(row)}:${row.name.filter(v => !amount.test(v)).join(' ')}`;

export function assertSidebar(s, { allowEmpty = false } = {}) {
  assert.ok(s.open, '自选侧栏未打开');
  assert.equal(Q.zh(s.title), '自选', '侧栏标题不符');
  assert.ok(filters[Q.zh(s.filter)], `侧栏筛选不符：${s.filter}`);
  assert.equal(Q.zh(s.search), '搜索代币/股票/地址', '侧栏搜索入口不符');
  assert.ok(s.close, '缺少侧栏关闭按钮');
  assert.deepEqual(s.heads.map(Q.zh), ['名称/成交额', '涨跌'], '侧栏表头不符');
  if (allowEmpty && !s.rows.length && s.text.split(/\n+/).some(v => Q.zh(v.trim()) === '未找到结果')) return s;
  assert.ok(s.rows.length, '侧栏没有数据');
  for (const row of s.rows) {
    assert.ok(row.name[0], `${row.symbol}：缺少名称`);
    assert.ok(starOn(row.star), `${row.symbol}：侧栏星标未点亮`);
    assert.ok(usd.test(row.price) || row.price === '--', `${row.symbol}：价格格式不符 ${row.price}`);
    assert.match(row.change, percent, `${row.symbol}：涨跌幅格式不符`);
    assert.match(sideVolume(row) ?? '', amount, `${row.symbol}：成交额格式不符`);
  }
  return s;
}

// Sidebar rows carry no key, so they are compared with the home list by type, symbol and abbreviated address.
export function assertSideOrder(s, keys) {
  assert.equal(s.rows.length, keys.length, '侧栏条数与首页自选不符');
  s.rows.forEach((row, i) => {
    const key = keys[i];
    if (key.startsWith('asset:')) {
      assert.equal(`${sideKind(row)}:${row.symbol}`.toUpperCase(), `加密货币:${key.slice(6)}`.toUpperCase(), `侧栏第 ${i + 1} 项与首页不符`);
      return;
    }
    if (key.startsWith('stock:')) {
      assert.equal(`${sideKind(row)}:${row.symbol}`.toUpperCase(), `股票:${key.slice(6)}`.toUpperCase(), `侧栏第 ${i + 1} 项与首页不符`);
      return;
    }
    if (key.startsWith('perps:')) {
      assert.equal(`${sideKind(row)}:${row.symbol}`.toUpperCase(), `合约:${key.split(':').at(-1)}`.toUpperCase(), `侧栏第 ${i + 1} 项与首页不符`);
      return;
    }
    assert.equal(sideKind(row), '加密货币', `侧栏第 ${i + 1} 项与首页不符`);
    const address = addressOf(key);
    const shown = row.name.find(v => shortAddress.test(v) || v === address);
    assert.ok(shown, `侧栏第 ${i + 1} 项缺少合约地址`);
    const same = key.startsWith('evm--') ? shown.toLowerCase() === abbreviate(address).toLowerCase() || shown.toLowerCase() === address.toLowerCase()
      : shown === abbreviate(address) || shown === address;
    assert.ok(same, `侧栏第 ${i + 1} 项合约地址与首页不符`);
  });
  return `${keys.length} 项顺序一致`;
}

export function assertSideSort(s, key, order, base) {
  assert.deepEqual(s.sort, { volume: '', change: '', [key]: order }, '侧栏排序箭头不符');
  if (!order) { assert.deepEqual(s.rows.map(sideKey), base, '取消排序后未恢复原顺序'); return '恢复原顺序'; }
  assert.deepEqual(s.rows.map(sideKey).sort(), [...base].sort(), '排序后条目变化');
  return assertSorted(s.rows.map(r => ({ cells: { v: [(key === 'volume' ? sideVolume(r) : r.change).replace(/^>\$?/, '$')] } })), 'v', order);
}

// ── Interactions ─────────────────────────────────────────────

// Leaving a perps page opened from a detail page lands back on that detail.
async function goHome(page) {
  if (/^\/perps/.test(new URL(page.url()).pathname)) {
    await guard(page);
    await visible(page, 'global.sidebar.content').locator(selector('global.sidebar.market')).filter({ visible: true }).click({ timeout });
    await page.waitForURL(url => /^\/market/.test(url.pathname), { timeout, waitUntil: 'commit' });
  }
  await backHome(page);
}

const starOf = (page, tab, row) => rowOf(page, tab, row).locator(rowStarCss);
const priceOf = (page, row) => rowOf(page, '自选', row).locator('[data-column-key="price"]');

async function poll(fn, limit = slow) {
  const end = Date.now() + limit;
  for (;;) {
    try { return await fn(); } catch (error) {
      if (!(error instanceof assert.AssertionError) || Date.now() > end) throw error;
    }
    await delay(400);
  }
}

// Bring a rendered row into view before acting on it.
const reveal = (page, tab, key) => revealListRow(page, tab, r => matches(key, r.key));

async function drag(page, from, to) {
  const a = await from.boundingBox({ timeout });
  const b = await to.boundingBox({ timeout });
  const x = a.x + a.width / 2;
  const dir = b.y > a.y ? 1 : -1;
  await page.mouse.move(x, a.y + a.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(x, a.y + a.height / 2 + dir * 12, { steps: 4 });
    await page.mouse.move(x, b.y + b.height / 2 + dir * 8, { steps: 15 });
    await delay(250);
  } finally { await page.mouse.up(); }
  await park(page);
}

const menuItems = page => page.locator(fav('menu-item')).filter({ visible: true });
const readMenu = css => [...document.querySelectorAll(css)].filter(el => el.getBoundingClientRect().width > 0)
  .map(el => ({ label: el.innerText.trim(), disabled: el.getAttribute('aria-disabled') === 'true' }));

async function openMenu(page, row, first) {
  await guard(page);
  await priceOf(page, row).click({ button: 'right', timeout });
  return waitFor(page, readMenu, fav('menu-item'), items => assertMenu(items, first));
}
async function closeMenu(page) {
  if (!await menuItems(page).count()) return;
  await page.keyboard.press('Escape');
  await menuItems(page).first().waitFor({ state: 'hidden', timeout });
}
async function menuDo(page, index) {
  await click(page, menuItems(page).nth(index));
  await menuItems(page).first().waitFor({ state: 'hidden', timeout });
}

export function readRecommend({ card, add }) {
  const shown = el => el.getBoundingClientRect().width > 0;
  const button = [...document.querySelectorAll(add)].find(shown);
  return {
    cards: [...document.querySelectorAll(card)].filter(shown).map(el => ({
      lines: el.innerText.split(/\n+/).map(v => v.trim()).filter(Boolean),
      on: [...el.querySelectorAll('use')].some(u => u.getAttribute('href')?.endsWith('CheckRadioSolid')),
    })),
    add: button?.innerText.trim() ?? '',
    disabled: Boolean(button?.disabled || button?.getAttribute('aria-disabled') === 'true'),
  };
}
const recommendDom = { card: fav('recommend-card'), add: selector('market.market-confirm-button-btn') };

const tabOf = key => key.startsWith('asset:') ? '主流币' : key.startsWith('stock:') ? '股票' : key.startsWith('perps:') ? '合约' : '热门';
const itemOf = (row, tab = tabOf(row.key)) => ({
  tab, key: row.key, row, symbol: tab === '主流币' ? nameOf(row)[0] : symbolOf(row), name: nameOf(row),
});

async function enterItem(page, item, from = item.tab) {
  await guard(page);
  const row = await reveal(page, from, item.key);
  const col = Object.keys(row.cells).find(k => k !== 'star' && !/name|company/.test(k));
  await click(page, rowOf(page, from, row).locator(`[data-column-key="${col}"]`));
  return waitDetail(page, s => assertDetail(s, item.tab, item.row));
}

const headStar = (page, item) => item.tab === '合约' ? page.locator(perpStarCss).filter({ visible: true })
  : visible(page, 'market.market-detail-page').locator(detailStarCss).filter({ visible: true });

async function expectHead(page, item, want) {
  await waitDetail(page, s => {
    assertDetail(s, item.tab, item.row);
    if (item.tab !== '合约') assert.equal(starOn(s.star), want, `详情页 ${label(item)} 收藏状态不符`);
  });
  if (item.tab === '合约') {
    await waitFor(page, css => [...document.querySelectorAll(css)].filter(el => el.getBoundingClientRect().width > 0)
      .map(el => el.querySelector('use')?.getAttribute('href') ?? ''), perpStarCss, icons => {
      assert.equal(icons.length, 1, '未找到唯一的合约收藏星标');
      assert.equal(starOn(icons[0]), want, `交易页 ${label(item)} 收藏状态不符`);
    }, slow);
  }
  return stateText(item, want);
}

async function toggleHead(page, item, want) {
  await expectHead(page, item, !want);
  await click(page, headStar(page, item));
  return expectHead(page, item, want);
}

// Search hits must identify one asset; a same-symbol wrapped token is not the native coin.
function finder(item) {
  if (item.tab === '主流币') return { query: item.symbol.toLowerCase(), native: true };
  if (item.tab === '股票') return { query: item.symbol.toLowerCase(), hit: r => r.kind === 'stock' && Q.symbolOf(r) === item.symbol };
  if (item.tab === '合约') {
    const parts = item.key.slice(6).split(':');
    const dex = parts.length > 1 ? parts[0] : '';
    return { query: item.symbol.toLowerCase(), perp: p => p[0] === item.symbol && p[1] === item.name[1] && (!dex || p[2] === dex) };
  }
  const address = addressOf(item.key);
  return { query: address, hit: r => r.kind === 'token' && Q.symbolOf(r) === item.symbol && sameAddress(r.address, abbreviate(address)) };
}

function hitIn(s, item) {
  const f = finder(item);
  Q.assertOpen(s);
  assert.equal(s.value, f.query, '搜索词不符');
  if (f.native) return Q.nativeFavoriteHit(s, item.symbol, item.name[1]);
  const hits = f.perp ? s.perps.flatMap((p, i) => f.perp(p) ? [{ index: i, star: s.perpStars[i] }] : [])
    : s.rows.filter(f.hit);
  assert.equal(hits.length, 1, `${label(item)}：搜索命中 ${hits.length} 条`);
  return hits[0];
}
const find = (page, s, item) => Q.search(page, s, finder(item).query, x => hitIn(x, item), { strict: false });
const expectHit = (page, s, item, want) => Q.wait(page, s, x => {
  assert.equal(starOn(hitIn(x, item).star), want, `搜索中 ${label(item)} 收藏状态不符`);
  return stateText(item, want);
});
async function toggleHit(page, s, item, want) {
  await expectHit(page, s, item, !want);
  const hit = hitIn(await Q.readNow(page, s), item);
  const url = page.url();
  if (item.tab === '合约') await click(page, Q.inside(page, s, s.perp).nth(hit.index).locator(fav('perp-star')));
  else {
    const target = await Q.locate(page, s, hit);
    if (item.tab === '主流币') await Q.assertNativeFavoriteTarget(target, item.key);
    await click(page, target.locator(s.star));
  }
  const out = await expectHit(page, s, item, want);
  assert.equal(page.url(), url, '点击星标误触发跳转');
  return out;
}
async function checkHit(page, item, want) {
  await find(page, G, item);
  const out = await expectHit(page, G, item, want);
  await Q.closeSearch(page, G);
  return out;
}

const inSide = (page, css) => page.locator(side.root).filter({ visible: true }).locator(css).filter({ visible: true });
const sideRow = (page, row) => inSide(page, side.row).nth(row.index);
async function waitSide(page, check, opts) {
  let last;
  return waitFor(page, readSidebar, side, s => {
    assertSidebar(s, opts);
    check(s);
    const now = JSON.stringify([s.filter, s.sort, s.rows.map(sideKey)]);
    const same = now === last;
    last = now;
    assert.ok(same, '侧栏仍在变化');
    return s;
  }, slow);
}
const sideIs = (page, want) => waitFor(page, readSidebar, side, s => {
  assert.equal(s.open, want, want ? '自选侧栏未打开' : '自选侧栏未关闭');
  if (!want) assert.ok(s.toggle, '缺少自选侧栏开关');
  return s;
}, slow);
async function showSide(page, want) {
  await waitFor(page, readSidebar, side, s => assert.ok(s.open || s.toggle, '缺少自选侧栏开关'), slow);
  const s = await page.evaluate(readSidebar, side);
  if (s.open !== want) await click(page, want ? page.locator(side.toggle).filter({ visible: true }) : inSide(page, side.close));
  return sideIs(page, want);
}
async function sideOptions(page) {
  await click(page, inSide(page, side.filter));
  return waitFor(page, readSidebar, side, s => {
    assert.deepEqual(s.options.map(o => `${o.id}:${Q.zh(o.label)}`), Object.entries(filters).map(([n, id]) => `${id}:${n}`), '侧栏筛选项不符');
    return s.options;
  });
}
async function filterSide(page, name) {
  const s = await page.evaluate(readSidebar, side);
  if (Q.zh(s.filter) === name) return;
  await sideOptions(page);
  await click(page, page.locator(`[data-testid="select-item-${filters[name]}"]`).filter({ visible: true }));
  await waitFor(page, readSidebar, side, x => { assert.equal(Q.zh(x.filter ?? ''), name, `侧栏未切到「${name}」`); assert.equal(x.options.length, 0); });
}
const sideHit = (s, item) => s.rows.filter(r => r.symbol === item.symbol && sideKind(r) === (item.tab === '股票' || item.tab === '合约' ? item.tab : '加密货币'));

// ── Session ──────────────────────────────────────────────────

// Tracks what this case added. Cleanup only removes entries the case claimed.
async function session(ctx, keep) {
  const { page, must, undo } = ctx;
  const w = await must('记录原自选', async () => { const x = await watchlist(page); return { ...x, detail: `${x.keys.length} 项` }; });
  if (w.chip) undo.push([`自选筛选「${w.chip}」`, async () => { await goHome(page); await open(page, '自选', { allowEmpty: true }); await pick(page, '自选', w.chip, { allowEmpty: true }); return w.chip; }]);
  const claims = [];
  const pending = [];
  const kept = new Set();
  const S = { base: w.keys, now: [...w.keys] };

  const leave = async () => {
    await closeMenu(page);
    for (const s of [G, D]) await Q.closeSearch(page, s);
    if ((await page.evaluate(readSidebar, side)).options.length) {
      await page.keyboard.press('Escape');
      await waitFor(page, readSidebar, side, s => assert.equal(s.options.length, 0, '侧栏筛选菜单未关闭'));
    }
    await goHome(page);
  };
  S.claim = want => {
    assert.ok(!S.base.some(k => matches(want, k)), '样本已在原自选中');
    claims.push(want);
    pending.push(want);
  };
  S.cleanup = async () => {
    await leave();
    let { keys } = await watchlist(page);
    // An addition interrupted before it was confirmed can surface a moment later.
    if (pending.length && !keys.some(k => pending.some(c => matches(c, k)))) {
      await delay(3000);
      ({ keys } = await watchlist(page));
    }
    pending.length = 0;
    for (const key of keys.filter(k => !S.base.some(b => matches(b, k)))) {
      assert.ok(claims.some(c => matches(c, key)), `出现非本用例新增的自选 ${key}，未自动移除`);
      const row = await reveal(page, '自选', key);
      await click(page, starOf(page, '自选', row));
      await waitList(page, s => assert.ok(!s.rows.some(r => r.key === key), `${key} 未移除`));
      keys = keys.filter(k => k !== key);
    }
    S.now = [...S.base];
    return poll(async () => assertOrder((await watchlist(page)).keys, S.base));
  };
  undo.push(['原自选集合与顺序', S.cleanup]);
  // Filter restores run last, after the case cleanup has closed any open dialog.
  const restores = [];
  undo.unshift(['列表筛选', async () => {
    await leave();
    const out = [];
    for (const [, fn] of restores) out.push(await fn());
    return out.join('、');
  }, () => !restores.length]);
  const later = entry => restores.push(entry);
  S.scope = body => keep.group(ctx, async () => { undo.push(['移除本组临时收藏', S.cleanup]); await body(); });

  // Open a category on its broadest filter, remembering the user's filter once.
  S.list = async tab => {
    let s = await open(page, tab, { allowEmpty: tab === '热门' });
    if (tab === '热门') {
      const on = s.networks.find(n => n.on)?.id;
      if (s.rows.length < 4 && on && s.networks[0] && on !== s.networks[0].id) {
        later([`热门网络 ${on}`, async () => { await goHome(page); await open(page, '热门', { allowEmpty: true }); await setNetwork(page, on); return on; }]);
        s = await setNetwork(page, s.networks[0].id);
      }
      return assertRows(s, tab);
    }
    if (!kept.has(tab)) {
      kept.add(tab);
      const chip = activeChip(s);
      later([`${tab}筛选「${chip}」`, async () => { await goHome(page); await open(page, tab, { allowEmpty: true }); await pick(page, tab, chip, { allowEmpty: true }); return chip; }]);
    }
    return pick(page, tab, tab === '合约' ? chipNamed(s, '加密货币') : s.chips[0].label);
  };

  S.sample = async (tab, n = 1, accept = () => true) => {
    await S.list(tab);
    const rows = await findListRows(page, tab, r => {
      if (r.star !== false || S.now.some(k => matches(k, r.key))) return false;
      if (tab === '主流币' && !isUnstarredNative(r, S.now)) return false;
      if (tab === '合约' && (!perpCoins.includes(nameOf(r)[0]) || r.key !== `perps:${nameOf(r)[0]}`)) return false;
      if (tab === '热门' && !(/^(evm--\d+|sol--101):/.test(r.key) && addressOf(r.key).length > 20 &&
        /^[A-Za-z][A-Za-z0-9]{1,9}$/.test(symbolOf(r)) && parseNumber(r.cells.marketCapPrice?.[1]) > 0.001 &&
        /%$/.test(r.cells.change24h?.[0] ?? ''))) return false;
      if (tab === '股票' && !(/^[A-Z]{2,5}$/.test(symbolOf(r)) && parseNumber(r.cells.price?.[0]) > 0)) return false;
      return accept(itemOf(r, tab));
    }, n);
    const items = rows.map(r => itemOf(r, tab));
    assert.equal(items.length, n, `${tab}列表中可用的未收藏样本不足 ${n} 个`);
    return n === 1 ? items[0] : items;
  };

  S.added = want => poll(async () => {
    const { keys } = await watchlist(page);
    const key = assertAdded(S.now, keys, want);
    S.now = keys;
    pending.length = 0;
    return key;
  });
  S.removed = key => poll(async () => {
    const { keys } = await watchlist(page);
    const out = assertRemoved(S.now, keys, key);
    S.now = keys;
    return out;
  });
  S.expect = (keys = S.now) => poll(async () => {
    const now = (await watchlist(page)).keys;
    const out = assertOrder(now, keys);
    S.now = now;
    pending.length = 0;
    return out;
  });
  S.top = () => settled(page, s => { assertRows(s, '自选'); assert.deepEqual(s.rows.slice(0, 3).map(r => r.key), S.now.slice(0, 3), '自选列表未就绪'); });

  S.toggle = async (item, want) => {
    const row = await reveal(page, item.tab, item.key);
    await rowStar(page, item.tab, row, !want);
    if (want) S.claim(item.key);
    await click(page, starOf(page, item.tab, row));
    await rowStar(page, item.tab, row, want);
    assert.ok(onHome(page), '点击星标误入详情页');
    return stateText(item, want);
  };
  S.add = async item => { await S.toggle(item, true); await S.added(item.key); return `${label(item)} 排在自选首位`; };
  S.prepare = async tabs => {
    const items = [];
    for (const tab of tabs) {
      const item = await S.sample(tab, 1, i => !items.some(o => o.symbol === i.symbol));
      await S.add(item);
      items.push(item);
    }
    return items;
  };
  S.findable = async (accept = () => true) => {
    await S.list('主流币');
    const candidates = await findListRows(page, '主流币', row => isUnstarredNative(row, S.now) && accept(itemOf(row, '主流币')), 10);
    const rejected = [];
    for (const row of candidates) {
      const item = itemOf(row, '主流币');
      try {
        const state = await Q.search(page, G, finder(item).query, undefined, { strict: false });
        const hit = hitIn(state, item);
        await Q.assertNativeFavoriteTarget(await Q.locate(page, G, hit), item.key);
        assert.equal(starOn(hit.star), false, `搜索中 ${label(item)} 初始收藏状态不符`);
        return item;
      } catch (error) {
        if (error.code !== 'ERR_ASSERTION' || !/主流币命中 [0-9]+ 条|搜索行未确认对应/.test(error.message)) throw error;
        rejected.push(`${item.symbol}：${Number.isInteger(error.actual) ? `${error.actual} 条` : '资产身份不符'}`);
      } finally {
        await Q.closeSearch(page, G);
      }
    }
    return { detail: `SKIP: 未找到全局搜索能唯一识别的未收藏主流币样本${rejected.length ? `（${rejected.join('、')}）` : ''}` };
  };
  S.inList = async (item, want) => {
    await S.list(item.tab);
    await rowStar(page, item.tab, await reveal(page, item.tab, item.key), want);
    return stateText(item, want);
  };
  S.head = async (item, want) => { if (want) S.claim(item.key); return toggleHead(page, item, want); };
  S.hit = async (s, item, want) => { if (want) S.claim(item.key); return toggleHit(page, s, item, want); };
  S.drop = async key => {
    assert.ok(!S.base.some(k => matches(k, key)), '拒绝移除原有自选');
    await watchlist(page);
    await click(page, starOf(page, '自选', await reveal(page, '自选', key)));
    return S.removed(key);
  };
  return S;
}

// ── Flows ────────────────────────────────────────────────────

export function desktopFavorite(screenshotDir) {
  const keep = homeFlows(screenshotDir);
  const make = (n, body) => keep.flow(`MARKET-FAV-${n}`, async ctx => body(ctx, await session(ctx, keep)));

  const manage = make('001', async ({ page, must }, S) => {
    if (!S.base.length) {
      const cards = page.locator(recommendDom.card).filter({ visible: true });
      const expectCards = n => waitFor(page, readRecommend, recommendDom, s => assertRecommend(s, n), slow);
      const s = await must('空自选显示推荐卡片并默认全选', async () => {
        await select(page, '自选');
        const detail = await expectCards();
        return { ...await page.evaluate(readRecommend, recommendDom), detail };
      });
      const total = s.cards.length;
      await must('取消勾选 1 个，按钮数量减 1', async () => { await click(page, cards.nth(0)); return expectCards(total - 1); });
      await must('全部取消后按钮不可用', async () => {
        for (let i = 1; i < total; i += 1) { await click(page, cards.nth(i)); await expectCards(total - 1 - i); }
        return expectCards(0);
      });
      await must('重新勾选并批量添加，顺序同推荐卡片', async () => {
        const picks = total > 1 ? [1, 0] : [0];
        for (const [n, i] of picks.entries()) { await click(page, cards.nth(i)); await expectCards(n + 1); }
        const selected = picks.toSorted().map(i => s.cards[i]);
        const symbols = selected.map(c => c.lines[0]);
        await click(page, visible(page, 'market.market-confirm-button-btn'));
        const now = await settled(page, x => { assertRows(x, '自选'); assert.ok(x.rows.length >= symbols.length, '添加数量不符'); });
        const claimed = [];
        for (const card of selected) {
          const hit = now.rows.find(r => !claimed.some(k => matches(k, r.key))
            && (itemOf(r).symbol === card.lines[0] || nameOf(r).includes(card.lines[1])));
          assert.ok(hit, `推荐卡片 ${card.lines[0]} 未进入自选`);
          S.claim(hit.key);
          claimed.push(hit.key);
        }
        S.now = claimed;
        assert.deepEqual(claimed.map(k => itemOf(now.rows.find(r => r.key === k)).symbol), symbols, '添加顺序与推荐卡片不符');
        const extras = now.rows.filter(r => !claimed.some(k => matches(k, r.key)) && !S.base.some(b => matches(b, r.key)));
        return extras.length ? `${symbols.join('、')}；未认领 ${extras.map(r => r.key).join('、')}` : symbols.join('、');
      });
      await must('逐个移除后回到推荐页', async () => {
        for (const key of [...S.now]) await S.drop(key);
        return expectCards();
      });
    }

    const items = await must('准备 4 类临时收藏', async () => {
      const items = await S.prepare(['主流币', '热门', '股票', '合约']);
      return { items, detail: items.map(label).join('、') };
    }).then(x => x.items);

    await must('核对筛选、表头和各行字段', async () => {
      const out = await waitHome(page, s => assertPanel(s, '自选'));
      const s = await S.top();
      assert.deepEqual(s.columns.flatMap(c => c.sorts), [], '自选表头不应提供排序');
      s.rows.forEach(assertFavoriteRow);
      return out;
    });
    await must('分组内容与「全部」一致', async () => {
      const s = await S.top();
      const parts = {};
      for (const name of groups) {
        await pick(page, '自选', chipNamed(s, name));
        parts[name] = await allKeys(page, '自选');
      }
      await pick(page, '自选', chipNamed(s, '全部'));
      for (const item of items.filter(i => i.tab !== '热门')) assert.ok(parts[kind(item.key)].some(k => matches(item.key, k)), `${label(item)} 分组不符`);
      return assertGroups(S.now, parts);
    });

    const reorder = async (from, to) => {
      const s = await S.top();
      await drag(page, priceOf(page, s.rows[from]), priceOf(page, s.rows[to]));
      assert.ok(onHome(page), '拖拽误入详情页');
      return S.expect(moved(S.now, from, to));
    };
    await must('向上拖到首位', () => reorder(2, 0));
    await must('向下拖动两行', () => reorder(0, 2));
    await must('切换标签后保留顺序', async () => { await open(page, '股票'); return S.expect(); });

    await must('首行右键菜单的移至顶部不可用', async () => {
      const out = await openMenu(page, (await S.top()).rows[0], true);
      await closeMenu(page);
      return out;
    });
    await must('右键移至顶部', async () => {
      await openMenu(page, (await S.top()).rows[3], false);
      await menuDo(page, 0);
      return S.expect(moved(S.now, 3, 0));
    });

    for (const item of items) {
      await must(`从自选进入${item.tab === '热门' ? '代币详情' : item.tab === '合约' ? '合约交易页' : `${item.tab}详情`}并返回`, async () => {
        const out = await enterItem(page, item, '自选');
        await expectHead(page, item, true);
        await goHome(page);
        await waitHome(page, s => panelIdentity(s, '自选'));
        await S.expect();
        return out;
      });
    }

    for (const item of items.slice(0, 2)) {
      await must(`右键移除 ${label(item)}`, async () => {
        const row = await reveal(page, '自选', item.key);
        await openMenu(page, row, row.index === 0);
        await menuDo(page, 1);
        return S.removed(item.key);
      });
    }
    for (const item of items.slice(2)) await must(`点击星标移除 ${label(item)}`, () => S.drop(item.key));
    await must('原列表同步为未收藏', async () => [await S.inList(items[0], false), await S.inList(items[3], false)].join('、'));
  });

  const lists = make('002', async (ctx, S) => {
    const { page, must } = ctx;
    for (const tab of ['主流币', '热门', '股票', '合约']) {
      await S.scope(async () => {
        const item = await must(`${tab}：选择未收藏样本`, async () => { const i = await S.sample(tab); return { ...i, detail: i.name.join(' ') }; });
        await must(`${tab}：收藏 ${item.symbol}`, () => S.toggle(item, true));
        await must(`${tab}：自选新增 1 项并置顶`, async () => { await S.added(item.key); assertFavoriteRow((await S.top()).rows[0]); return `${S.now.length} 项`; });
        await must(`${tab}：返回列表仍为已收藏`, () => S.inList(item, true));
        await must(`${tab}：取消收藏 ${item.symbol}`, () => S.toggle(item, false));
        await must(`${tab}：自选移除 1 项`, () => S.removed(item.key));
      });
    }
    await S.scope(async () => {
      const item = await must('主流币：在筛选和排序后收藏', async () => {
        const s = await S.list('主流币');
        ctx.undo.push(['主流币排序', async () => { await goHome(page); return restoreSort(page, '主流币', sortState(s)); }]);
        await restoreSort(page, '主流币', '');
        await pick(page, '主流币', chipNamed(s, '公链'));
        const sorted = await cycle(page, '主流币', 'price', 0, 'desc');
        const row = sorted.rows.find(r => r.star === false && !S.now.includes(r.key));
        assert.ok(row, '筛选结果中没有未收藏样本');
        const item = itemOf(row);
        await S.toggle(item, true);
        assert.equal(sortState(await read(page)), 'price:0:desc', '收藏后排序丢失');
        return { ...item, detail: item.symbol };
      });
      await must('清除筛选和排序后仍为已收藏', async () => {
        await restoreSort(page, '主流币', '');
        await S.inList(item, true);
        await S.added(item.key);
        return `${item.symbol} 已收藏`;
      });
    });
  });

  const details = make('003', async ({ page, must }, S) => {
    for (const tab of ['主流币', '热门', '股票', '合约']) {
      const where = tab === '合约' ? '合约交易页' : `${tab === '热门' ? '代币' : tab}详情`;
      await S.scope(async () => {
        const item = await must(`进入${where}`, async () => {
          const i = await S.sample(tab);
          await enterItem(page, i);
          return { ...i, detail: await expectHead(page, i, false) };
        });
        await must(`${where}：收藏`, () => S.head(item, true));
        await must(`${where}：列表同步`, async () => { await goHome(page); return S.inList(item, true); });
        await must(`${where}：重进后保持已收藏`, async () => { await enterItem(page, item); return expectHead(page, item, true); });
        await must(`${where}：自选新增 1 项`, async () => { await goHome(page); await S.added(item.key); return `${S.now.length} 项`; });
        await must(`${where}：取消收藏`, async () => { await enterItem(page, item, '自选'); return S.head(item, false); });
        await must(`${where}：自选和列表同步移除`, async () => { await goHome(page); await S.removed(item.key); return S.inList(item, false); });
      });
    }
  });

  const searching = make('004', async ({ page, must }, S) => {
    for (const tab of ['股票', '合约']) {
      await S.scope(async () => {
        const item = await must(`搜索未收藏的${tab}`, async () => { const i = await S.sample(tab); await find(page, G, i); return { ...i, detail: await expectHit(page, G, i, false) }; });
        await must(`在搜索中收藏 ${label(item)}`, () => S.hit(G, item, true));
        await must('切到分类标签仍为已收藏', async () => { await Q.switchTab(page, G, tab, x => { assert.equal(Q.activeTab(Q.assertOpen(x)), tab); hitIn(x, item); }); return expectHit(page, G, item, true); });
        await must('自选新增 1 项，列表同步', async () => { await Q.closeSearch(page, G); await S.added(item.key); return S.inList(item, true); });
        await must(`在搜索中取消 ${label(item)}`, async () => { await find(page, G, item); await S.hit(G, item, false); await Q.closeSearch(page, G); return S.removed(item.key); });
      });
    }
    await S.scope(async () => {
      const chains = { eth: 'evm--1', bsc: 'evm--56', sol: 'sol--101' };
      const c = Q.samples.contracts.find(x => !S.now.some(k => matches(`${chains[x.route]}:${x.address}`, k)));
      const item = await must('按合约地址搜索未收藏代币', async () => {
        assert.ok(c, '合约地址样本均已收藏');
        const i = { tab: '热门', key: `${chains[c.route]}:${c.address}`, symbol: c.symbol, name: [c.symbol] };
        await find(page, G, i);
        return { ...i, detail: await expectHit(page, G, i, false) };
      });
      await must(`收藏 ${c.chain} ${c.symbol}`, async () => { await S.hit(G, item, true); await Q.closeSearch(page, G); await S.added(item.key); return '自选新增 1 项'; });
      await must('在详情页搜索中取消', async () => {
        const host = await S.sample('主流币');
        await enterItem(page, host);
        await find(page, D, item);
        await S.hit(D, item, false);
        await Q.closeAll(page);
        return S.removed(item.key);
      });
    });
    await S.scope(async () => {
      const { row, key } = await must('在搜索热门列表收藏代币', async () => {
        const s = await Q.openSearch(page, G);
        const row = s.rows.find(r => {
          const t = Q.trendingTarget(r);
          return !starOn(r.star) && t.address && /^(evm--\d+|sol--101)$/.test(t.network) && !S.now.some(k => matches(`${t.network}:${t.address}`, k));
        });
        assert.ok(row, '热门列表没有可用的未收藏代币');
        const t = Q.trendingTarget(row);
        const key = `${t.network}:${t.address}`;
        S.claim(key);
        await click(page, (await Q.locate(page, G, row)).locator(G.star));
        await Q.wait(page, G, x => assert.ok(starOn(Q.assertOpen(x).rows.find(r => r.id === row.id)?.star ?? ''), '热门代币星标未点亮'));
        return { row, key, detail: t.symbol };
      });
      await must('重开搜索仍为已收藏并取消', async () => {
        await Q.closeSearch(page, G);
        await S.added(key);
        const at = want => Q.wait(page, G, x => {
          const r = Q.assertOpen(x).rows.find(y => y.id === row.id);
          assert.ok(r, '热门列表缺少该代币');
          assert.equal(starOn(r.star), want, '热门代币收藏状态不符');
          return r;
        });
        await Q.openSearch(page, G);
        await click(page, (await Q.locate(page, G, await at(true))).locator(G.star));
        await at(false);
        await Q.closeSearch(page, G);
        return S.removed(key);
      });
    });
  });

  const sidebar = make('005', async ({ page, must, undo }, S) => {
    const [coin, other, stock, perp] = (await must('准备临时收藏', async () => {
      const [a, b] = await S.sample('主流币', 2);
      await S.add(a);
      await S.list('主流币');
      await S.add(b);
      const items = [a, b, ...await S.prepare(['股票', '合约'])];
      return { items, detail: items.map(label).join('、') };
    })).items;
    const host = await must('选择侧栏验证用未收藏股票', async () => {
      // The sidebar scenario accepts any current asset. Use a stock with a unique
      // search result so that a same-symbol contract cannot stand in for the host.
      const item = await S.sample('股票', 1, i => /^[A-Z]{2,5}$/.test(i.symbol));
      try {
        await find(page, G, item);
        await expectHit(page, G, item, false);
      } finally {
        await Q.closeSearch(page, G);
      }
      return { ...item, detail: item.symbol };
    });
    await must(`进入 ${host.symbol} 详情`, () => enterItem(page, host));
    const start = await must('记录侧栏初始状态', async () => {
      const s = await waitFor(page, readSidebar, side, x => { assert.ok(x.open || x.toggle, '缺少自选侧栏开关'); return x; }, slow);
      return { ...s, detail: s.open ? '已展开' : '已收起' };
    });
    let filter;
    undo.push(['侧栏开关与筛选', async () => {
      for (const s of [G, D]) await Q.closeSearch(page, s);
      if ((await page.evaluate(readSidebar, side)).options.length) await page.keyboard.press('Escape');
      await goHome(page);
      await S.list(host.tab);
      await enterItem(page, host);
      await showSide(page, true);
      if (filter) await filterSide(page, filter);
      await showSide(page, start.open);
      await goHome(page);
      return start.detail;
    }]);
    const all = await must('展开侧栏，顺序与首页自选一致', async () => {
      await showSide(page, true);
      filter = Q.zh((await waitFor(page, readSidebar, side, s => { assert.ok(s.filter, '侧栏未就绪'); return s; })).filter);
      await filterSide(page, '全部');
      const s = await waitSide(page, x => assertSideOrder(x, S.now));
      assert.deepEqual(s.rows.filter(r => r.on).map(r => r.symbol), [], '当前资产未收藏，不应有高亮行');
      return { ...s, detail: `${s.rows.length} 项` };
    });

    for (const name of groups) {
      await must(`侧栏筛选「${name}」`, async () => {
        await filterSide(page, name);
        const want = all.rows.filter(r => sideKind(r) === name).map(sideKey);
        const s = await waitSide(page, x => assert.deepEqual(x.rows.map(sideKey), want, `${name}筛选结果不符`));
        return `${s.rows.length} 项`;
      });
    }
    if (all.docked) {
      await must('关闭重开后保留筛选', async () => {
        await showSide(page, false);
        await showSide(page, true);
        await waitSide(page, x => assert.equal(Q.zh(x.filter), '合约', '侧栏筛选未保留'));
        return '合约';
      });
    }
    await filterSide(page, '全部');

    const base = all.rows.map(sideKey);
    for (const [key, name] of [['change', '涨跌'], ['volume', '成交额']]) {
      for (const [order, text] of [['desc', '降序'], ['asc', '升序'], ['', '恢复默认']]) {
        await must(`侧栏按${name}${text}`, async () => {
          await click(page, inSide(page, side[key]));
          let out;
          await waitSide(page, x => { out = assertSideSort(x, key, order, base); });
          return out;
        });
      }
    }

    await must('侧栏拖拽排序', async () => {
      const s = await waitSide(page, x => assertSideOrder(x, S.now));
      const url = page.url();
      await drag(page, sideRow(page, s.rows[2]), sideRow(page, s.rows[0]));
      const want = moved(S.now, 2, 0);
      await waitSide(page, x => assertSideOrder(x, want));
      assert.equal(page.url(), url, '拖拽误触发跳转');
      S.now = want;
      return `${s.rows[2].symbol} 移到首位`;
    });

    const selected = (x, item) => assert.deepEqual(x.rows.filter(r => r.on).map(r => r.symbol), item ? [item.symbol] : [], '侧栏高亮行不符');
    await must('详情页收藏后侧栏首位新增并高亮', async () => {
      await S.head(host, true);
      const want = [host.key, ...S.now];
      await waitSide(page, x => { assertSideOrder(x, want); selected(x, host); });
      S.now = want;
      return host.symbol;
    });
    await must('侧栏取消后详情页同步', async () => {
      const s = await waitSide(page, x => assertSideOrder(x, S.now));
      await click(page, sideRow(page, s.rows[0]).locator(side.star));
      await expectHead(page, host, false);
      S.now = S.now.slice(1);
      await waitSide(page, x => { assertSideOrder(x, S.now); selected(x); });
      return host.symbol;
    });
    await must('从侧栏搜索重新收藏，侧栏同步', async () => {
      const detailUrl = page.url();
      const detailStar = headStar(page, host);
      assert.equal(await detailStar.count(), 1, '当前详情缺少唯一星标');
      await click(page, inSide(page, side.search));
      await Q.wait(page, G, x => { Q.assertOpen(x); assert.ok(x.focused, '搜索框未聚焦'); });
      await Q.inside(page, G, G.input).pressSequentially(finder(host).query, { delay: 30, timeout });
      await Q.settled(page, G, x => {
        hitIn(x, host);
        assert.deepEqual(x.tabs.map(t => Q.zh(t.label)).filter(t => !['全部', '股票', '代币', '合约'].includes(t)), [], '侧栏搜索出现非行情分类');
      }, 1200);
      await S.hit(G, host, true);
      S.now = [host.key, ...S.now];
      await waitSide(page, x => { assertSideOrder(x, S.now); selected(x, host); });
      // The global modal owns the URL and hides the underlying route from
      // accessibility. Read only the header star; verify the route on dismissal.
      assert.equal(await detailStar.count(), 1, '搜索打开时无法唯一识别详情星标');
      await detailStar.locator('use[href$="StarSolid"]').waitFor({ state: 'attached', timeout: slow });
      await Q.wait(page, G, x => { Q.assertOpen(x); hitIn(x, host); });
      await Q.closeSearch(page, G);
      assert.equal(page.url(), detailUrl, '退出侧栏搜索后未返回原详情');
      return expectHead(page, host, true);
    });

    for (const item of [stock, coin]) {
      await must(`从侧栏切换到 ${item.symbol}`, async () => {
        await showSide(page, true);
        const s = await waitSide(page, x => assertSideOrder(x, S.now));
        await click(page, sideRow(page, sideHit(s, item)[0]));
        const out = await waitDetail(page, x => assertDetail(x, item.tab, item.row));
        await showSide(page, true);
        await waitSide(page, x => selected(x, item));
        return out;
      });
    }
    await must('一次返回首页，顺序与侧栏一致', async () => { await goHome(page); return S.expect(); });
    await must(`从侧栏进入 ${label(perp)} 交易页`, async () => {
      await enterItem(page, other, '自选');
      await showSide(page, true);
      const s = await waitSide(page, x => assertSideOrder(x, S.now));
      await click(page, sideRow(page, sideHit(s, perp)[0]));
      return expectHead(page, perp, true);
    });
  });

  const sync = make('006', async ({ page, must }, S) => {
    const item = await must('选择未收藏的主流币', async () => { const i = await S.findable(); return { ...i, detail: i.symbol ?? i.detail }; });
    if (!item.key) return;
    const everywhere = async want => {
      await must(`列表为${want ? '已' : '未'}收藏`, () => S.inList(item, want));
      await must(`搜索为${want ? '已' : '未'}收藏`, () => checkHit(page, item, want));
      await must(`详情页为${want ? '已' : '未'}收藏`, async () => { await enterItem(page, item); return expectHead(page, item, want); });
    };
    await everywhere(false);
    await goHome(page);
    await must('列表收藏', async () => { await S.list('主流币'); return S.add(item); });
    await everywhere(true);
    await must('详情页取消', async () => { await S.head(item, false); await goHome(page); return S.removed(item.key); });
    await everywhere(false);
    await goHome(page);
    await must('搜索收藏', async () => { await find(page, G, item); await S.hit(G, item, true); await Q.closeSearch(page, G); await S.added(item.key); return '自选新增 1 项'; });
    await must('列表同步为已收藏', () => S.inList(item, true));
    await must('详情页同步为已收藏', async () => { await enterItem(page, item); return expectHead(page, item, true); });
    await must('自选列表移除', async () => { await goHome(page); return S.drop(item.key); });
    await everywhere(false);
  });

  const edge = make('007', async ({ page, must }, S) => {
    await S.scope(async () => {
      const usdt = [
        { chain: 'evm--1', address: '0xdac17f958d2ee523a2206206994597c13d831ec7' },
        { chain: 'evm--56', address: '0x55d398326f99059ff775485246999027b3197955' },
        { chain: 'sol--101', address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
      ].map(u => ({ ...u, key: `${u.chain}:${u.address}` })).filter(u => !S.now.some(k => matches(u.key, k))).slice(0, 2);
      const hit = (s, u) => {
        const rows = Q.assertOpen(s).rows.filter(r => Q.symbolOf(r) === 'USDT' && sameAddress(r.address, abbreviate(u.address)));
        assert.equal(rows.length, 1, `未唯一命中 ${u.chain} USDT`);
        assert.match(rows[0].star, /Star(?:Solid|Outline)$/, `${u.chain} USDT 缺少可判定的收藏图标`);
        return rows[0];
      };
      const look = () => Q.search(page, G, 'usdt', s => usdt.forEach(u => hit(s, u)), { strict: false });
      const expectBoth = (a, b) => Q.wait(page, G, s => assert.deepEqual(usdt.map(u => starOn(hit(s, u).star)), [a, b], '同名代币收藏状态不符'));
      const flip = async (i, a, b) => {
        if (i ? b : a) S.claim(usdt[i].key);
        await click(page, (await Q.locate(page, G, hit(await Q.readNow(page, G), usdt[i]))).locator(G.star));
        await expectBoth(a, b);
      };
      await must('搜索 USDT，两条链均未收藏', async () => { assert.equal(usdt.length, 2, '可用的 USDT 样本不足'); await look(); await expectBoth(false, false); return usdt.map(u => u.chain).join('、'); });
      await must('只收藏第一条链', async () => { await flip(0, true, false); await Q.closeSearch(page, G); return S.added(usdt[0].key); });
      await must('再收藏第二条链', async () => { await look(); await expectBoth(true, false); await flip(1, true, true); await Q.closeSearch(page, G); return S.added(usdt[1].key); });
      await must('只取消第一条链', async () => { await look(); await expectBoth(true, true); await flip(0, false, true); await Q.closeSearch(page, G); return S.removed(usdt[0].key); });
    });

    await S.scope(async () => {
      const { pair } = await must('选择同名的主流币和合约', async () => {
        await S.list('主流币');
        const coins = await findListRows(page, '主流币', row => isUnstarredNative(row, S.now), 10);
        const symbols = new Set(coins.map(row => nameOf(row)[0]));
        if (!symbols.size) return { detail: 'SKIP: 主流币列表没有未收藏样本' };
        await S.list('合约');
        const perps = await findListRows(page, '合约', row => {
          const symbol = nameOf(row)[0];
          return row.star === false && symbols.has(symbol) && row.key === `perps:${symbol}`;
        }, symbols.size);
        if (!perps.length) return { detail: 'SKIP: 列表没有两边均未收藏的同名主流币和合约' };
        const spot = await S.findable(i => perps.some(r => nameOf(r)[0] === i.symbol));
        if (!spot.key) return spot;
        return { pair: [spot, itemOf(perps.find(r => nameOf(r)[0] === spot.symbol))], detail: spot.symbol };
      });
      if (!pair) return;
      const [spot, perp] = pair;
      await must(`收藏 ${spot.symbol} 现货不影响合约`, async () => {
        await find(page, G, perp);
        await S.hit(G, spot, true);
        await expectHit(page, G, perp, false);
        await Q.closeSearch(page, G);
        await S.added(spot.key);
        return S.inList(perp, false);
      });
      await must(`收藏 ${perp.symbol} 合约后两项并存`, async () => {
        await S.add(perp);
        await find(page, G, perp);
        await expectHit(page, G, spot, true);
        return expectHit(page, G, perp, true);
      });
      await must('取消合约后现货保留', async () => {
        await S.hit(G, perp, false);
        await expectHit(page, G, spot, true);
        await Q.closeSearch(page, G);
        return S.removed(perp.key);
      });
    });

    await S.scope(async () => {
      const linked = await must('选择可从搜索联动验证的连点样本', async () => {
        const i = await S.findable();
        return { ...i, detail: i.symbol ?? i.detail };
      });
      const item = linked.key ? linked : await must('选择列表内连点样本', async () => {
        const i = await S.sample('主流币');
        return { ...i, detail: i.symbol };
      });
      const on = await must('快速连点星标 3 次', async () => {
        S.claim(item.key);
        const box = await starOf(page, '主流币', await reveal(page, '主流币', item.key)).boundingBox({ timeout });
        for (let i = 0; i < 3; i += 1) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await delay(80); }
        await park(page);
        // Clicks during a pending write are dropped, so only the settled state is defined.
        await delay(1500);
        assert.ok(onHome(page), '连点星标误入详情页');
        const row = (await read(page)).rows.find(r => r.key === item.key);
        assert.equal(typeof row?.star, 'boolean', '无法读取星标状态');
        return { on: row.star, detail: stateText(item, row.star) };
      }).then(x => x.on);
      await must('自选与连点后的星标一致且无重复', async () => { if (on) await S.added(item.key); return S.expect(); });
      if (linked.key) await must('搜索与连点结果一致', () => checkHit(page, item, on));
    });

    await S.scope(async () => {
      const items = (await must('连续收藏 3 个主流币', async () => {
        const items = await S.sample('主流币', 3);
        for (const item of items) await S.toggle(item, true);
        return { items, detail: items.map(i => i.symbol).join('、') };
      })).items;
      await must('按收藏先后倒序排列', () => S.expect([...items.map(i => i.key).reverse(), ...S.now]));
      await must('在分组内拖拽，其他分组顺序不变', async () => {
        const s = await S.top();
        const g = await pick(page, '自选', chipNamed(s, '加密货币'));
        await drag(page, priceOf(page, g.rows[2]), priceOf(page, g.rows[0]));
        const want = moved(S.now, 2, 0);
        await settled(page, x => assert.deepEqual(x.rows.slice(0, 3).map(r => r.key), want.slice(0, 3), '分组内顺序未更新'));
        return S.expect(want);
      });
      await must('连续移除 3 项', async () => {
        for (const key of S.now.slice(0, 3)) {
          await click(page, starOf(page, '自选', { key }));
          await waitList(page, s => assert.ok(!s.rows.some(r => r.key === key), `${key} 未移除`));
        }
        return S.expect(S.base);
      });
    });
  });

  return [
    ['001', '自选列表管理', manage], ['002', '分类列表收藏', lists], ['003', '详情页收藏', details],
    ['004', '搜索收藏', searching], ['005', '详情页自选侧栏', sidebar], ['006', '跨入口同步', sync],
    ['007', '独立性与连续操作', edge],
  ];
}
