// 2026-01-21_Market-首页测试.md (blob ac12b5a9), macOS 宽屏、简/繁中文，已解锁。
// MARKET-HOME-001 §1 L38–40、§1.2 L63、L68：资讯条、板块卡片、主导航、板块翻到末页再翻回、搜索打开及 Esc 返回。
// 搜索结果按 2026-01-21_Market-搜索功能测试.md §2、§5：主币排首位并带价格和涨跌，换词后不残留旧结果，清空后回到默认内容。
// L40 的 ⌘ K 由 Electron globalShortcut 接收，CDP 按键无法触发，留作人工检查；脚本只核对提示并点击搜索栏（K-663）。
// MARKET-HOME-002 §2 L83–88 及 §4 L109–110、§5.1 L124、§5.5 L152：主标签单选、切换后对应列表、二级筛选与表头顺序、自选往返。
// MARKET-HOME-003～009 见 desktop-home-actions.mjs、desktop-home-featured.mjs。只覆盖上述冒烟点，不模拟接口。K-071、K-134、K-160、K-274、K-607。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { assertStrictTargetPage } from '../../helpers/platform-session.mjs';
import { assertNoSearchApproval } from '../utility/universal-search-platform.mjs';
import { marketTabLabels } from './market-tabs.mjs';

const { elements } = JSON.parse(readFileSync(new URL('../../../../shared/ui-semantic-map.json', import.meta.url)));
const selector = key => elements[key].primary;
const visible = (page, key) => page.locator(selector(key)).filter({ visible: true });
// Retained routes can keep a full-size [data-testid] under aria-hidden; Playwright :visible still matches it.
const foreground = (page, key) => {
  const css = selector(key);
  const testid = css.match(/^\[data-testid="([^"]+)"\]$/)?.[1];
  const loc = testid
    ? page.locator(`xpath=//*[@data-testid="${testid}"][not(ancestor-or-self::*[@aria-hidden="true" or @inert])]`)
    : page.locator(css);
  return loc.filter({ visible: true });
};
const timeout = 8000;
const lists = {
  自选: 'market.market-watch-list',
  热门: 'market.home.trending',
  股票: 'market.home.stocks',
  主流币: 'market.home.top-coins',
  合约: 'market.home.perps',
};
const params = Object.keys(lists);
const selectors = {
  page: selector('market.market-page'),
  tabs: selector('market.home.tabs'),
  header: selector('market.home.header'),
  column: selector('market.home.column'),
  row: selector('market.home.row'),
  add: selector('market.market-confirm-button-btn'),
  time: selector('market.home.time'),
  network: selector('market.home.network'),
  card: selector('market.home.card'),
  title: selector('market.home.card-title'),
  asset: selector('market.home.card-row'),
  news: selector('market.home.news'),
  scroller: selector('market.home.card-scroller'),
  next: selector('market.home.card-next'),
  prev: selector('market.home.card-prev'),
  sidebar: selector('global.sidebar.content'),
  sidebarMarket: selector('global.sidebar.market'),
  sidebarActive: selector('browser.tabs.active-item'),
  search: selector('wallet.home.search'),
  trigger: selector('global.home-header-search-btn'),
  panels: Object.entries(lists).map(([tab, key]) => [tab, selector(key)]),
};

// One snapshot per poll: never combine a newly selected label with an old pager.
// A retained panel can have dimensions but be clipped or behind the active one.
export function readMarketHome(s) {
  const shown = el => {
    if (!el || el.closest('[aria-hidden="true"], [inert]') ||
        !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
    const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    if (left >= right || top >= bottom) return false;
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return el.contains(hit) || hit?.contains(el);
  };
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const one = (root, css) => {
    const matches = all(root, css);
    return matches.length === 1 ? matches[0] : null;
  };
  const text = el => el?.innerText?.trim() || '';
  const home = one(document, s.page);
  const bar = home && one(home, s.tabs);
  if (!bar) return null;
  const labels = all(bar, 'span').filter(el => !el.children.length).map(el => ({
    label: text(el), weight: Number(getComputedStyle(el).fontWeight),
    selected: el.closest('[aria-selected]')?.getAttribute('aria-selected'),
  }));
  const panels = [];
  for (const [tab, css] of s.panels) {
    for (const panel of all(home, css)) {
      const row = all(panel, s.row)[0];
      panels.push({ tab, cells: row ? text(row).split(/\n+/).map(v => v.trim()) : [] });
    }
  }
  // The search trigger overlays its sibling input, so hit testing the input
  // itself would reject the normal wide layout.
  const searchBox = one(document, s.trigger)?.parentElement;
  const search = searchBox?.querySelector(s.search);
  // A card clipped at the scroller edge can still pass the hit test.
  const scroller = one(home, s.scroller);
  const view = scroller?.getBoundingClientRect();
  const cards = scroller ? all(scroller, s.card).filter(card => {
    const r = card.getBoundingClientRect();
    return r.left >= view.left - 1 && r.right <= view.right + 1;
  }).map(card => ({
    title: text(one(card, s.title)).split('\n')[0],
    rows: all(card, s.asset).map(row => text(row).split(/\n+/).map(v => v.trim())),
  })) : [];
  const menu = one(document, s.sidebar);
  const active = menu ? all(menu, s.sidebarActive) : [];
  // Filters may scroll out of view, so read every leaf inside the active header.
  const header = one(home, s.header);
  const leaves = header ? [...header.querySelectorAll('span')]
    .filter(el => !el.children.length && text(el)) : [];
  return {
    labels, panels, cards, add: text(one(home, s.add)),
    news: text(one(home, s.news)).split(/\n+/).map(v => v.trim()).filter(Boolean),
    scrollLeft: scroller?.scrollLeft ?? 0,
    hasNext: Boolean(scroller) && scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
    hasPrev: Boolean(scroller) && scroller.scrollLeft > 1,
    next: Boolean(one(home, s.next)), prev: Boolean(one(home, s.prev)),
    menuActive: active.length === 1 && Boolean(active[0].closest(s.sidebarMarket)),
    filters: leaves.filter(el => !el.closest(s.column)).map(text),
    columns: leaves.filter(el => el.closest(s.column)).map(text),
    time: text(one(bar, s.time)), network: Boolean(one(bar, s.network)),
    placeholder: search?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? search.placeholder : '',
    shortcut: text(searchBox).replace(/\s/g, ''),
  };
}

const usd = /^\$\s*\d[\d,]*(?:\.[\d₀-₉]+)?$/;
const percent = /^[+−-]?\d[\d,]*(?:\.\d+)?%$/;
function assertQuote(cells, label) {
  // $WIF is a ticker, not a dollar quote. Keep name and price checks independent.
  assert.ok(cells.some(value => /^\$?\p{L}[^%$]*$/u.test(value) ||
    /^\d+\p{L}[^%$]*$/u.test(value) && !/^\d+([xsmhd]|[KMBT])$/i.test(value)), `${label}：缺少资产名称`);
  assert.ok(cells.some(value => usd.test(value)), `${label}：缺少 USD 价格`);
  assert.ok(cells.some(value => percent.test(value)), `${label}：缺少涨跌幅`);
}

export function selectedTab(state) {
  assert.ok(state, '未找到唯一可见的独立 Market 首页及主标签栏');
  const matches = tab => state.labels.filter(item => marketTabLabels(tab).includes(item.label));
  assert.equal(matches('现货').length, 0, '现货不能是主标签');
  const tabs = params.map(tab => {
    const items = matches(tab);
    assert.equal(items.length, 1, `主标签 ${tab} 应唯一可见`);
    return { ...items[0], tab };
  });
  // DesktopLayout hides the indicator and uses a heavier focused heading.
  const max = Math.max(...tabs.map(t => t.weight));
  const active = tabs.some(t => t.selected != null)
    ? tabs.filter(t => t.selected === 'true')
    : tabs.filter(t => t.weight === max);
  assert.equal(active.length, 1, '无法确认唯一选中的主标签');
  return active[0].tab;
}

function panelIdentity(state, tab) {
  assert.equal(selectedTab(state), tab, `${tab}：主标签选中态错误`);
  if (tab === '自选' && !state.panels.length && /(添加|新增).*代[币幣]/.test(state.add)) {
    return state.add;
  }
  assert.deepEqual(state.panels.map(p => p.tab), [tab], `${tab}：列表未就绪或仍有旧列表`);
  const { cells } = state.panels[0];
  assertQuote(cells, tab);
  return cells[0];
}

// Current 6.9.0 baseline. Perps and stock categories come from server config.
const expectedFilters = {
  自选: '全部、加密货币、股票、合约',
  主流币: '全部、公链、DeFi与基础设施',
  合约: '热门、新上架、加密货币、股票、贵金属、指数、大宗商品、外汇、Pre-IPO、预上线、ETFs',
};
const expectedColumns = {
  自选: '#、名称、价格、24h涨跌、24h成交额',
  热门: '#、名称/创建时长、市值、/价格、{t}涨跌、流动性、{t}交易数、{t}成交额',
  股票: '#、公司、价格、涨跌、市值、成交额、当日价格范围',
  主流币: '#、名称、价格、24h涨跌、7d涨跌、市值、24h成交额、24小时价格范围',
  合约: '#、名称、价格、24h涨跌、资金费率、24h成交额、合约持仓量',
};
const traditional = Object.fromEntries([...'称稱价價涨漲额額动動数數当當范範围圍时時间間资資费費约約仓倉链鏈与與础礎设設门門货貨币幣贵貴属屬汇匯预預线線']
  .reduce((pairs, ch, i, all) => i % 2 ? pairs : [...pairs, [all[i + 1], ch]], []));
const simplify = value => value.replace(/\s/g, '').replace('建立時長', '创建时长')
  .replace(/./g, ch => traditional[ch] ?? ch);

export function assertPanel(state, tab) {
  panelIdentity(state, tab);
  if (!state.panels.length) return '自选推荐添加入口';
  if (tab === '热门') {
    assert.match(state.time, /^(5m|1h|4h|24h)$/, '热门时间筛选');
    assert.ok(state.network, '缺少热门网络范围筛选');
  }
  const filters = state.filters.map(simplify);
  const columns = state.columns.map(simplify);
  if (tab === '股票') {
    assert.ok(filters[0] === '全部' && filters.length > 1, `股票二级筛选应以全部开头并含其他分类；当前：${filters.join('、')}`);
  } else if (expectedFilters[tab]) {
    assert.equal(filters.join('、'), expectedFilters[tab], `${tab}二级筛选不符`);
  }
  const expected = expectedColumns[tab].replaceAll('{t}', state.time);
  assert.equal(columns.join('、'), expected, `${tab}表头不符`);
  return `${tab}：${tab === '热门' ? `${state.time}、网络筛选` : filters.join('、')}｜${expected}`;
}

export function assertCards(state) {
  assert.ok(state?.cards.length, '没有可见的热门板块卡片');
  if (state.hasNext) assert.ok(state.next, '板块卡片缺少右侧翻页箭头');
  if (state.hasPrev) assert.ok(state.prev, '板块卡片缺少左侧翻页箭头');
  assert.ok(state.hasNext || !state.next, '末页仍显示右侧翻页箭头');
  assert.ok(state.hasPrev || !state.prev, '首页仍显示左侧翻页箭头');
  for (const card of state.cards) {
    assert.ok(card.title, '板块标题为空');
    assert.equal(card.rows.length, 3, `${card.title}：板块应含 3 行资产`);
    card.rows.forEach(row => assertQuote(row, card.title));
  }
  return state;
}

export function assertLayout(state) {
  const tab = selectedTab(state);
  assert.match(state.placeholder ?? '', /^(搜索任何内容|搜尋任何內容|搜尋所有內容)$/);
  assert.match(state.shortcut, /⌘K/i, '搜索栏缺少 ⌘ K 提示');
  assert.ok(state.news.length, '缺少顶部资讯动态条');
  assertQuote(state.news, '资讯动态条');
  assertCards(state);
  // Header requirements belong to §2 regardless of the initially selected tab.
  return `资讯：${state.news[0]}；${state.cards.length} 张板块卡片，${tab}：${panelIdentity(state, tab)}`;
}

export function readSearch(s) {
  const shown = el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    el.getBoundingClientRect().width > 0;
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const modals = all(document, s.modal);
  if (modals.length !== 1) return { tabs: 0, rows: [], text: '' };
  return {
    tabs: all(modals[0], s.tab).length,
    text: modals[0].innerText,
    rows: all(modals[0], s.row).map(row => {
      const stars = all(row, s.star);
      return {
        cells: row.innerText.split(/\n+/).map(v => v.trim()).filter(Boolean),
        contract: [...row.querySelectorAll('use')].some(icon => icon.getAttribute('href')?.endsWith('Copy3Outline')),
        star: stars.length === 1 ? stars[0].querySelector('use')?.getAttribute('href') ?? '' : '',
      };
    }),
  };
}

const searchSelectors = {
  modal: selector('global.modal.container'),
  tab: selector('global.universal-search-tab'),
  row: selector('market.search.row').split(', ').filter(css => !css.includes('market-stock-')).join(', '),
  star: selector('market.search.star'),
};

// The default trending list before a query also starts with BTC and has no
// result tabs, so the tabs prove these rows answer the current query.
export function assertSearch(state, symbol) {
  assert.ok(state.tabs > 0, `${symbol}：搜索结果分类未出现`);
  assert.ok(state.rows.length, `${symbol}：没有代币搜索结果`);
  const { cells } = state.rows[0];
  assert.equal(cells[0], symbol, `${symbol}：主币未排在代币结果首位`);
  assertQuote(cells, `${symbol} 搜索结果`);
  return state.rows[0];
}

export function exactNativeSearchRow(state, symbol, name) {
  assert.ok(state.tabs > 0, `${symbol}：搜索结果分类未出现`);
  const rows = state.rows.filter(row => !row.contract && row.cells[0] === symbol && row.cells[1] === name);
  assert.equal(rows.length, 1, `${symbol}：无合约地址的主流币命中 ${rows.length} 条`);
  assert.match(rows[0].star, /Star(?:Solid|Outline)$/, `${symbol}：搜索结果缺少可判定的收藏图标`);
  assertQuote(rows[0].cells, `${symbol} 搜索结果`);
  return rows[0];
}

export function assertSearchCleared(state) {
  assert.equal(state.tabs, 0, '清空后仍显示搜索结果分类');
  assert.match(state.text, /最近搜[索尋]|[热熱][门門]/, '清空后未显示最近搜索或热门');
  return '已回到默认内容';
}

async function waitFor(page, read, arg, check, limit = timeout) {
  const end = Date.now() + limit;
  for (;;) {
    const state = await page.evaluate(read, arg);
    try { return check(state); }
    catch (error) {
      if (!(error instanceof assert.AssertionError) || Date.now() >= end) throw error;
    }
    await delay(150);
  }
}

const waitHome = (page, check) => waitFor(page, readMarketHome, selectors, check);
const waitSearch = (page, check) => waitFor(page, readSearch, searchSelectors, check, 15000);

async function searchFor(page, input, symbol, check = row => row, { selectRow = assertSearch, settleFirst = false } = {}) {
  await assertNoSearchApproval(page);
  assert.equal(await input.inputValue({ timeout }), '', '搜索框已有输入');
  const query = symbol.toLowerCase();
  await input.pressSequentially(query, { delay: 45, timeout });
  assert.equal(await input.inputValue({ timeout }), query);
  if (settleFirst) {
    let signature = '';
    let stableSince = 0;
    const state = await waitSearch(page, snapshot => {
      assert.ok(snapshot.tabs > 1, `${symbol}：当前查询的搜索分类未加载`);
      const current = JSON.stringify([snapshot.tabs, snapshot.rows.map(row => [row.cells.slice(0, 2), row.contract])]);
      if (current !== signature) {
        signature = current;
        stableSince = Date.now();
      }
      assert.ok(Date.now() - stableSince >= 1200, `${symbol}：搜索结果仍在更新`);
      return snapshot;
    });
    return check(selectRow(state, symbol));
  }
  return waitSearch(page, state => check(selectRow(state, symbol)));
}

const maxPages = 20;
async function pageCards(page, direction) {
  let state = await waitHome(page, assertCards);
  const more = direction > 0 ? 'hasNext' : 'hasPrev';
  const arrow = visible(page, direction > 0 ? 'market.home.card-next' : 'market.home.card-prev');
  let pages = 0;
  while (state[more]) {
    assert.ok(pages < maxPages, `翻页 ${maxPages} 次仍未到尽头`);
    const before = state.scrollLeft;
    await arrow.click({ timeout });
    let last = before;
    state = await waitHome(page, next => {
      assertCards(next);
      assert.ok((next.scrollLeft - before) * direction > 1, '点击翻页后板块卡片未移动');
      const settled = next.scrollLeft === last;
      last = next.scrollLeft;
      assert.ok(settled, '板块卡片仍在滚动');
      return next;
    });
    pages += 1;
  }
  return { state, pages };
}

async function guard(page) {
  await assertStrictTargetPage(page, 'desktop');
  await assertNoSearchApproval(page);
  assert.equal(await visible(page, 'global.unlock-screen').count(), 0, '锁屏中');
  assert.equal(await visible(page, 'global.modal.container').count(), 0, '有未处理的弹窗');
}

const sidebar = (page, entry) => visible(page, 'global.sidebar.content')
  .locator(selector(`global.sidebar.${entry}`)).filter({ visible: true });

async function enter(page) {
  await guard(page);
  if (!await page.evaluate(readMarketHome, selectors)) {
    await sidebar(page, 'market').click({ timeout });
  }
  return waitHome(page, selectedTab);
}

async function select(page, tab) {
  await guard(page);
  if (await waitHome(page, selectedTab) !== tab) {
    const bar = foreground(page, 'market.market-page').locator(selector('market.home.tabs')).filter({ visible: true });
    const label = new RegExp(`^(?:${marketTabLabels(tab).join('|')})$`);
    await bar.getByText(label).filter({ visible: true }).click({ timeout });
  }
  return tab;
}

export function desktopHomeSmoke(screenshotDir) {
  async function layout(page) {
    const t = createStepTracker('MARKET-HOME-001');
    const step = (name, fn) => safeStep(page, t, name, fn, screenshotDir);
    let initial;
    if (!await step('前置：进入独立 Market 首页', async () => {
      initial = await enter(page);
      return initial;
    })) return t.result();
    if (!await step('检查五个主标签、搜索栏、资讯、板块及当前列表', () => waitHome(page, assertLayout))) return t.result();
    if (!await step('检查侧栏选中态、主菜单及底部入口', async () => {
      await waitHome(page, state => assert.ok(state?.menuActive, '侧栏“市场”未处于唯一选中状态'));
      const entries = ['home', 'market', 'swap', 'perps', 'defi', 'referral', 'browser'];
      for (const entry of entries) await sidebar(page, entry).click({ trial: true, timeout });
      for (const key of ['market.home.sidebar-device', 'global.desktop-profile-menu-button']) {
        await visible(page, 'global.sidebar.content').locator(selector(key)).filter({ visible: true })
          .click({ trial: true, timeout });
      }
      return `市场已选中；${entries.join(' / ')}；设备 / 账户`;
    })) return t.result();

    const titles = state => state.cards.map(card => card.title).join('、');
    let first;
    try {
      if (await step('板块卡片向右翻到末页', async () => {
        first = titles((await pageCards(page, -1)).state);
        const { state, pages } = await pageCards(page, 1);
        assert.ok(pages > 0, '板块卡片不足一屏，无法验证翻页');
        assert.notEqual(titles(state), first, '末页卡片与首页相同');
        return `翻 ${pages} 页：${titles(state)}`;
      })) {
        await step('板块卡片向左翻回首页', async () => {
          const { state, pages } = await pageCards(page, -1);
          assert.equal(titles(state), first, '翻回后首页卡片不一致');
          return `翻回 ${pages} 页：${first}`;
        });
      }
    } finally {
      await step('恢复：板块卡片回到首页', async () => {
        await guard(page);
        return titles((await pageCards(page, -1)).state);
      });
    }
    if (t.errors.length) return t.result();

    const modal = visible(page, 'global.modal.container');
    const input = modal.locator(selector('global.universal-search.input')).filter({ visible: true });
    let requested = false, focused = false;
    try {
      if (await step('点击搜索栏打开并聚焦搜索框', async () => {
        await guard(page);
        requested = true;
        await visible(page, 'global.home-header-search-btn').click({ timeout });
        await input.and(page.locator(':focus')).waitFor({ state: 'visible', timeout });
        focused = true;
        return '搜索框获得焦点';
      })) {
        const clear = modal.locator(selector('global.universal-search.clear')).filter({ visible: true });
        const quote = ({ cells }) => cells.join(' ');
        const flow = [
          ['搜索 btc，主币 BTC 排在首位', async () => quote(await searchFor(page, input, 'BTC'))],
          ['清空搜索后回到默认内容', async () => {
            await clear.click({ timeout });
            assert.equal(await input.inputValue({ timeout }), '', '搜索框未清空');
            return waitSearch(page, assertSearchCleared);
          }],
          ['改搜 eth，结果随之更新', async () => quote(await searchFor(page, input, 'ETH'))],
        ];
        for (const [name, fn] of flow) if (!await step(name, fn)) break;
      }
    } finally {
      if (requested) await step('恢复：Esc 退出搜索并核对原标签', async () => {
        await assertNoSearchApproval(page);
        const count = await modal.count();
        if (focused || count) {
          assert.equal(count, 1, '搜索弹窗已消失或出现额外弹窗');
          assert.equal(await input.count(), 1, '当前非本次搜索弹窗');
          await page.keyboard.press('Escape');
          await modal.waitFor({ state: 'hidden', timeout });
        }
        await guard(page);
        await visible(page, 'market.home.tabs').getByText(/^(自选|自選)$/)
          .click({ trial: true, timeout });
        return waitHome(page, state => `已返回 ${initial}：${panelIdentity(state, initial)}`);
      });
    }
    return t.result();
  }

  async function tabs(page) {
    const t = createStepTracker('MARKET-HOME-002');
    const step = (name, fn) => safeStep(page, t, name, fn, screenshotDir);
    let initial;
    if (!await step('前置：进入 Market 并记录初始标签', async () => {
      initial = await enter(page);
      return initial;
    })) return t.result();
    let watchlist;
    try {
      for (const [index, tab] of [...params, '自选'].entries()) {
        if (!await step(`切换至${tab}`, () => select(page, tab))) break;
        if (!await step(`核对${tab}选中态和对应列表`, () => waitHome(page, state => {
          const identity = panelIdentity(state, tab);
          if (tab === '自选') {
            if (watchlist !== undefined) assert.equal(identity, watchlist, '自选首项或空态发生变化');
            watchlist = identity;
          }
          return `${tab}：${identity}`;
        }))) break;
        // Only the navigation result is a prerequisite for the next switch.
        // Keep a missing field as a failed step without suppressing other tabs.
        if (index < params.length) {
          const fields = await step(`核对${tab}筛选和表头`, () => waitHome(page, state => assertPanel(state, tab)));
          if (!fields && t.steps.at(-1).errorName !== 'AssertionError') break;
        }
      }
    } finally {
      await step(`恢复：回到${initial}并核对列表`, async () => {
        await select(page, initial);
        return waitHome(page, state => `已返回 ${initial}：${panelIdentity(state, initial)}`);
      });
    }
    return t.result();
  }
  return { layout, tabs };
}

export {
  assertQuote, enter, foreground, guard, lists, panelIdentity, searchFor, selector, sidebar, simplify,
  timeout, visible, waitFor, waitHome, select, expectedColumns,
};
