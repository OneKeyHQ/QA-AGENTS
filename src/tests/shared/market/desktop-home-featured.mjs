// Desktop 6.9.0 宽屏 Market 首页热点与板块冒烟，依据 2026-01-21_Market-首页测试.md、market-rules.md §2.5。
// MARKET-HOME-008 §1.1 L47–56：资讯条轮播与悬停暂停、两处点击打开「市场热点」并定位、内容与滚动、
//   来源浮层、免责声明、正文展开收起（仅有超长正文时）、收藏往返、三类资产跳转、关闭。来源外链会打开外部浏览器，只核对不点击。
// MARKET-HOME-009 §1.2 L64–71：悬停「更多」、两处点击进入板块列表、表头与行字段、标签切换、排序、滚动、
//   详情往返、收藏往返。板块由服务端配置，按实际类型各取一个样本。
// K-024、K-071、K-134、K-292、K-664、K-665。
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertNoSearchApproval } from '../utility/universal-search-platform.mjs';
import { committedFiber } from '../perps/react-projection.mjs';
import {
  assertQuote, expectedColumns, guard, panelIdentity, select, selector, sidebar, simplify, timeout, visible, waitFor, waitHome,
} from './desktop-home.mjs';
import {
  assertDetail, assertPerpRow, assertSorted, click, goHome, homeFlows, onHome, open, park, pick, read,
  sortPlan, sortState, sortable, starOn, waitDetail, waitWatchlist, watchlist,
} from './desktop-home-actions.mjs';

const slow = 15000;
const dom = {
  modal: selector('global.modal.container'),
  strip: selector('market.home.news'),
  active: selector('market.news.active'),
  header: selector('market.news.header'),
  close: selector('market.news.close'),
  disclaimer: selector('market.news.disclaimer'),
  scroll: selector('market.news.scroll'),
  card: selector('market.news.card'),
  info: selector('market.news.info'),
  toggle: selector('market.news.toggle'),
  asset: selector('market.news.asset'),
  popover: selector('market.news.popover'),
  star: selector('market.banner.star'),
  back: selector('global.nav.back'),
  body: selector('market.banner.body'),
  tab: selector('market.banner.tab'),
  column: selector('market.home.column'),
  banner: selector('market.home.card'),
  bannerTitle: selector('market.home.card-title'),
  bannerRow: selector('market.home.card-row'),
  bannerScroller: selector('market.home.card-scroller'),
  resolveFiber: committedFiber.toString(),
};

const leverage = /^\d+x$/;
const usd = /^\$\s*\d[\d,]*(?:\.[\d₀-₉]+)?$/;
const percent = /^[+−-]?\d[\d,]*(?:\.\d+)?%$/;

// ── Highlights ───────────────────────────────────────────────

export function readStrip(s) {
  const strip = [...document.querySelectorAll(s.strip)].find(el => el.getBoundingClientRect().width);
  if (!strip) return null;
  const items = [...strip.querySelectorAll('[role="button"]')];
  const parse = el => {
    const [title, assets] = el.children;
    return {
      title: title?.textContent.trim() ?? '',
      assets: [...(assets?.children ?? [])].map(a => a.innerText.split(/\n+/).map(v => v.trim()).filter(Boolean)),
    };
  };
  const center = el => {
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  };
  const active = strip.querySelector(s.active);
  // The carousel appends a copy of the first item for a seamless loop.
  const count = items.length > 1 ? items.length - 1 : items.length;
  return {
    items: items.slice(0, count).map(parse),
    index: active ? items.indexOf(active) % count : -1,
    current: active ? parse(active) : null,
    title: active ? center(active.children[0]) : null,
    asset: active?.children[1]?.firstElementChild ? center(active.children[1].firstElementChild) : null,
  };
}

export function assertStrip(state) {
  assert.ok(state?.items.length && state.current, '缺少顶部资讯动态条');
  assert.ok(state.items.length <= 5, `资讯条轮播 ${state.items.length} 条，超过 5 条`);
  for (const item of state.items) {
    assert.ok(item.title, '资讯标题为空');
    assert.ok(item.assets.length <= 2, `${item.title}：资讯条显示 ${item.assets.length} 个资产，超过 2 个`);
    for (const cells of item.assets) assertQuote(cells, item.title);
  }
  return state;
}

export function readNews({ s, scroll }) {
  const shown = el => el.getBoundingClientRect().width > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const modals = all(document, s.modal);
  const modal = modals.find(m => m.querySelector(s.header));
  const popovers = all(document, s.popover).map(p => ({
    text: text(p),
    links: [...p.querySelectorAll('[role="link"]')].map(a => ({ label: text(a), icon: Boolean(a.querySelector('svg')) })),
  }));
  if (!modal) return { modals: modals.length, open: false, cards: [], popovers };
  const header = modal.querySelector(s.header);
  const scroller = all(modal, s.scroll)[0];
  if (scroller && scroll !== undefined) scroller.scrollTop = scroll === 'end' ? scroller.scrollHeight : scroll;
  const view = scroller?.getBoundingClientRect() ?? { top: 0, bottom: 0, height: 0 };
  const cards = scroller ? [...scroller.querySelectorAll(s.card)].map((card, index) => {
    const [head, desc] = card.children;
    const [title, time] = [...head.firstElementChild.children].map(text);
    const full = desc.querySelector(':scope > [aria-hidden="true"]');
    const body = [...desc.children].find(el => el !== full && !el.matches(s.toggle));
    const toggle = desc.querySelector(s.toggle);
    const r = card.getBoundingClientRect();
    return {
      index, title, time: time ?? '', info: text(head.querySelector(s.info)),
      desc: text(body), full: full?.textContent.trim() ?? '',
      height: body?.getBoundingClientRect().height ?? 0, fullHeight: full?.getBoundingClientRect().height ?? 0,
      line: body ? parseFloat(getComputedStyle(body).lineHeight) : 0,
      toggle: toggle?.getAttribute('aria-label') ?? '',
      offset: r.top - view.top, seen: r.top >= view.top - 1 && r.top < view.bottom - 20, end: r.bottom <= view.bottom + 1,
      assets: [...card.querySelectorAll(s.asset)].map(a => ({
        key: a.dataset.testid.replace('market-highlights-asset-', ''),
        cells: lines(a),
        star: a.parentElement.querySelector(s.star)?.querySelector('use')?.getAttribute('href') ?? '',
      })),
    };
  }) : [];
  return {
    modals: modals.length, open: true, popovers, cards,
    title: text(header), close: all(header, s.close).length === 1, disclaimer: all(header, s.disclaimer).length === 1,
    top: scroller?.scrollTop ?? 0, max: scroller ? scroller.scrollHeight - scroller.clientHeight : 0, view: view.height,
  };
}

const assetKind = key => key.startsWith('stock:') ? '股票' : key.startsWith('perps:') ? '合约' : key.startsWith('asset:') ? '主流币' : '热门';

export function assertNews(state) {
  assert.ok(state.open && state.modals === 1, '未打开唯一的市场热点弹窗');
  assert.match(state.title, /^(市场热点|市場熱點)$/, '弹窗标题不符');
  assert.ok(state.close && state.disclaimer, '弹窗头部缺少关闭或免责声明按钮');
  assert.ok(state.cards.length, '市场热点列表为空');
  for (const card of state.cards) {
    assert.ok(card.title, `第 ${card.index + 1} 条资讯缺少标题`);
    assert.ok(card.time, `${card.title}：缺少发布时间`);
    assert.ok(card.desc && card.desc === card.full, `${card.title}：缺少正文`);
    assert.ok(!card.info || /^(详情|詳情)$/.test(card.info), `${card.title}：来源入口文案不符 ${card.info}`);
    const long = card.fullHeight > card.line * 3 + 1;
    assert.equal(Boolean(card.toggle), long, `${card.title}：正文展开入口与行数不符`);
    assert.ok(card.assets.length <= 3, `${card.title}：显示 ${card.assets.length} 个资产，超过 3 个`);
    for (const asset of card.assets) {
      assertQuote(asset.cells, `${card.title} ${asset.key}`);
      assert.equal(asset.cells.slice(1).some(v => leverage.test(v)), assetKind(asset.key) === '合约', `${asset.key}：杠杆标识不符`);
      starOn(asset.star);
    }
  }
  return state;
}

// useInitialHighlightScroll.ts puts the clicked item 40px below the top, clamped at both ends.
export function assertAnchored(state, item) {
  const card = state.cards[item.index];
  assert.equal(card?.title, item.title, `第 ${item.index + 1} 条资讯与所点不符`);
  const want = item.index === 0 ? 0 : Math.max(0, Math.min(state.top + card.offset - 40, state.max));
  assert.ok(Math.abs(state.top - want) <= 24, `未定位到所点资讯「${item.title}」：滚动位置 ${Math.round(state.top)}，期望 ${Math.round(want)}`);
  assert.deepEqual(card.assets.slice(0, item.assets.length).map(a => a.cells[0]), item.assets.map(c => c[0]), '资讯资产与资讯条不符');
  return card;
}

export function assertAssetDetail(state, asset) {
  const kind = assetKind(asset.key);
  const [symbol] = asset.cells;
  if (kind === '合约' || kind === '热门') return assertDetail(state, kind, { key: asset.key, id: '', cells: { name: [symbol] } });
  const url = new URL(state.url);
  assert.deepEqual(state.kinds, [kind], `未打开${kind}详情布局`);
  if (kind === '股票') assert.equal(decodeURIComponent(url.pathname), `/market/stock/${asset.key.slice(6)}`, '详情股票代码不符');
  else assert.equal(`asset:${url.searchParams.get('marketTokenId')}`, asset.key, '详情资产标识不符');
  assert.ok(state.title.includes(symbol), `详情缺少 ${symbol}：${state.title}`);
  assert.ok(state.price.some(v => /^\$\d/.test(v)) && state.price.some(v => /\d%$/.test(v)), '详情缺少价格或涨跌幅');
  return `${state.title.join(' ')} ${state.price[0]}`;
}

// ── Banners ──────────────────────────────────────────────────

export function readBanners(s) {
  const lines = el => (el?.innerText ?? '').split(/\n+/).map(v => v.trim()).filter(Boolean);
  const scroller = [...document.querySelectorAll(s.bannerScroller)].find(el => el.getBoundingClientRect().width);
  if (!scroller) return [];
  const view = scroller.getBoundingClientRect();
  return [...scroller.querySelectorAll(s.banner)].map((card, index) => {
    const r = card.getBoundingClientRect();
    const head = card.querySelector(s.bannerTitle);
    const more = [...(head?.querySelectorAll('span') ?? [])].find(el => el.textContent.trim() === '更多');
    return {
      index, title: card.getAttribute('aria-label') ?? '', clickable: card.getAttribute('role') === 'button',
      badge: lines(head).some(v => /^\d+x$/.test(v)),
      more: Boolean(more?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })),
      seen: r.left >= view.left - 1 && r.right <= view.right + 1,
      assets: [...card.querySelectorAll(s.bannerRow)].map(row => lines(row)[0]),
    };
  });
}

// Banner tables reuse list-column-* for header and body cells, and perps rows carry no testid.
export function readBanner({ s, scroll }) {
  const shown = el => el.getBoundingClientRect().width > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const body = [...document.querySelectorAll(s.body)].filter(shown).at(-1);
  if (!body) return null;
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
      let at = [...sub.parentElement.childNodes].slice(0, [...sub.parentElement.childNodes].indexOf(sub))
        .reduce((n, node) => n + node.textContent.length, 0);
      at -= sub.parentElement.textContent.length - sub.parentElement.textContent.trimStart().length;
      out[i] = whole.slice(0, at) + [...sub.textContent].map(d => '₀₁₂₃₄₅₆₇₈₉'[d]).join('') + whole.slice(at + sub.textContent.length);
    }
    return out;
  };
  const cells = [...body.querySelectorAll(s.column)].filter(shown);
  const first = cells[0]?.dataset.testid;
  const groups = cells.filter(c => c.dataset.testid === first);
  const rowOf = c => {
    let r = c;
    while (r.parentElement !== body && r.parentElement.querySelectorAll(`[data-testid="${first}"]`).length === 1) r = r.parentElement;
    return r;
  };
  const key = c => c.dataset.testid.replace('list-column-', '');
  const [head, ...rest] = groups.map(rowOf);
  let scroller = rest[0];
  while (scroller && scroller !== body && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (scroller === body) scroller = null;
  if (scroller && scroll !== undefined) scroller.scrollTop = scroll === 'end' ? scroller.scrollHeight : scroll;
  const view = scroller?.getBoundingClientRect();
  const columns = head ? [...head.querySelectorAll(s.column)].map(c => ({
    key: key(c),
    labels: [...c.querySelectorAll('span')].filter(n => !n.children.length && text(n)).map(text),
    sorts: [...c.querySelectorAll('use')].map(use => use.getAttribute('href'))
      .filter(href => /Chevron(GrabberVer|DownSmall|TopSmall)Outline/.test(href))
      .map(href => href.includes('Down') ? 'desc' : href.includes('Top') ? 'asc' : ''),
  })) : [];
  // The banner's desktop Table does not have the homepage NativeList row key.
  // Read only the committed Table row's data, never infer a network from a ticker or logo.
  const resolveFiber = s.resolveFiber && Function(`return (${s.resolveFiber})`)();
  const tokenKey = (row, symbol) => {
    if (!resolveFiber || !symbol) return '';
    const node = [row, ...row.querySelectorAll('[data-testid^="market-token-row-"]')]
      .find(el => el.dataset.testid === `market-token-row-${symbol}`);
    const raw = node && Object.keys(node).find(k => k.startsWith('__reactFiber$'));
    if (!raw) return '';
    let fiber;
    try { fiber = resolveFiber(node[raw]); } catch { return ''; }
    const keys = new Set();
    for (let f = fiber; f; f = f.return) {
      const item = f.memoizedProps?.item;
      if (item?.symbol === symbol && /^[\w]+--[\w-]+$/.test(item.networkId ?? '') && typeof item.address === 'string') {
        keys.add(`${item.networkId}:${item.address}:${item.isNative ? 1 : 0}`);
      }
    }
    return keys.size === 1 ? [...keys][0] : '';
  };
  const rows = rest.map((row, i) => {
    const r = row.getBoundingClientRect();
    const star = row.querySelector(s.star);
    return {
      slot: i + 1,
      index: view ? Math.round((r.top - view.top + scroller.scrollTop) / r.height) : i,
      id: star?.dataset.testid ?? '',
      star: star?.querySelector('use')?.getAttribute('href') ?? '',
      inView: Boolean(view) && r.top >= view.top - 1 && r.bottom <= view.bottom + 1,
      nativeKey: (row.closest('[data-native-list-row-key]')?.getAttribute('data-native-list-row-key') ?? '').replace(/^s:/, '') ||
        (first === 'list-column-nameTokenAge' || columns.some(c => c.key === 'nameTokenAge')
          ? tokenKey(row, star?.dataset.testid?.replace(/^market-token-star-/, '')) : ''),
      cells: Object.fromEntries([...row.querySelectorAll(s.column)].map(c => [key(c), cell(c)])),
    };
  });
  return {
    url: location.href, title: text(body.firstElementChild), first, columns, rows,
    tabs: [...body.querySelectorAll(s.tab)].map(t => ({
      id: t.dataset.testid.replace('market-banner-detail-tab-', ''), label: text(t), on: t.getAttribute('aria-selected') === 'true',
    })),
    headerTop: head?.getBoundingClientRect().top ?? -1,
    top: scroller?.scrollTop ?? 0, max: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
  };
}

const bannerColumns = { ...expectedColumns, 热门: expectedColumns.热门.replace('名称/创建时长', '名称').replaceAll('{t}', '24h') };
const mixed = { stock_perps: '股票', mixed: '股票', ticker_perps: '热门' };

// Normalises a table row into the shape the home assertions use.
export function bannerRow(row, kind) {
  const symbol = row.id.replace(/^market-(stock|token)-star-/, '');
  let cells = (kind === '股票' ? row.cells.company : kind === '合约' ? row.cells.name : row.cells.nameTokenAge) ?? [];
  // A missing logo falls back to the first letter of the name.
  if (cells.length > 1 && cells[0].length === 1 && cells[1].length > 1 && cells[1][0].toUpperCase() === cells[0].toUpperCase()) cells = cells.slice(1);
  if (kind === '合约') {
    const dex = cells[2] && /^[a-z0-9]+$/.test(cells[2]) ? `${cells[2]}:` : '';
    return { ...row, id: cells[0] ?? '', key: `perps:${dex}${cells[0]}`, cells: { ...row.cells, name: cells } };
  }
  if (kind === '股票') return { ...row, id: `market-stock-row-${symbol}`, key: `stock:${symbol}`, cells: { ...row.cells, company: cells } };
  assert.ok(row.nativeKey && /--/.test(row.nativeKey.split(':')[0] ?? ''), '板块代币行缺少网络标识');
  return { ...row, id: `market-token-row-${symbol}`, key: row.nativeKey, cells: { ...row.cells, nameTokenAge: cells } };
}
const rowName = row => (row.cells.company ?? row.cells.name ?? row.cells.nameTokenAge)[0];

export function assertBanner(state, { title, tab = 'spot' } = {}) {
  assert.ok(state, '未进入板块列表页');
  const url = new URL(state.url);
  assert.match(url.pathname, /^\/market\/banner\/[^/]+$/, '未进入板块列表页');
  if (title) {
    assert.equal(state.title, title, '板块标题不符');
    assert.equal(url.searchParams.get('title'), title, '板块路由标题不符');
  }
  const type = url.searchParams.get('type');
  const keys = state.columns.map(c => c.key);
  const kind = keys.includes('company') ? '股票' : keys.includes('fundingRate') ? '合约' : keys.includes('nameTokenAge') ? '热门' : '';
  assert.ok(kind && state.rows.length, `${state.title}：板块列表没有数据`);
  if (mixed[type]) {
    assert.deepEqual(state.tabs.map(t => [t.id, simplify(t.label)]),
      [['spot', mixed[type] === '股票' ? '股票' : '加密货币'], ['perps', '合约']], '板块标签不符');
    assert.deepEqual(state.tabs.filter(t => t.on).map(t => t.id), [tab], '板块选中标签不符');
    assert.equal(kind, tab === 'perps' ? '合约' : mixed[type], '板块列表类型与标签不符');
  } else {
    assert.deepEqual(state.tabs, [], '单一类型板块不应显示切换标签');
    assert.equal(kind, type === 'perps' ? '合约' : type === 'stock' ? '股票' : '热门', `板块类型 ${type} 与列表不符`);
  }
  assert.equal(state.columns.flatMap(c => c.labels).map(simplify).join('、'), bannerColumns[kind], `${kind}板块表头不符`);
  assert.deepEqual(state.columns.flatMap(c => c.sorts.map(() => c.key)), sortable[kind], `${kind}板块可排序列不符`);
  const rows = state.rows.map(r => bannerRow(r, kind));
  for (const row of rows) {
    assert.ok(rowName(row), `${state.title}：第 ${row.index + 1} 行缺少名称`);
    starOn(row.star);
    if (kind === '合约') { assertPerpRow(row); continue; }
    const price = kind === '股票' ? row.cells.price?.[0] : row.cells.marketCapPrice?.[1];
    const change = (kind === '股票' ? row.cells.priceChange24hPercent : row.cells.change24h)?.[0];
    assert.match(price ?? '', usd, `${rowName(row)}：价格格式不符`);
    assert.match(change ?? '', percent, `${rowName(row)}：涨跌幅格式不符`);
  }
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length, `${state.title}：列表有重复行`);
  return { ...state, kind, rows, path: url.pathname, mixed: Boolean(mixed[type]) };
}

export function missingPreview(assets, rows) {
  const names = new Set(rows.flatMap(r => [rowName(r), r.id.replace(/^market-(stock|token)-row-/, '')]));
  return assets.filter(a => !names.has(a));
}

export function assertBannerDetail(state, kind, row) {
  if (kind === '合约' || kind === '股票') return assertDetail(state, kind, row);
  const name = row.cells.nameTokenAge ?? row.cells.name ?? [];
  const short = name.at(-1)?.match(/^(\w+)\.{3}(\w+)$/);
  const address = decodeURIComponent(new URL(state.url).pathname).split('/').at(-1);
  if (short) assert.ok(address.toLowerCase().startsWith(short[1].toLowerCase()) && address.toLowerCase().endsWith(short[2].toLowerCase()),
    `详情合约地址不符：${address}`);
  return assertDetail(state, kind, row);
}

// ── Interactions ─────────────────────────────────────────────

const waitStrip = (page, check, limit = slow) => waitFor(page, readStrip, dom, check, limit);
const readNewsNow = (page, scroll) => page.evaluate(readNews, { s: dom, scroll });
const waitNews = (page, check, limit = slow) => waitFor(page, readNews, { s: dom }, check, limit);
const newsCard = (page, index) => visible(page, 'global.modal.container').locator(dom.card).nth(index);
const newsAsset = (page, index, key) => newsCard(page, index).locator(`[data-testid="market-highlights-asset-${key}"]`);
const newsStar = (page, index, key) => newsAsset(page, index, key).locator('xpath=..').locator(dom.star);

async function still(wait, check, sign) {
  let last;
  return wait(state => {
    const value = check(state);
    const now = JSON.stringify(sign(value));
    const same = now === last;
    last = now;
    assert.ok(same, '界面仍在变化');
    return value;
  });
}
const settledNews = (page, check = assertNews) => still(fn => waitNews(page, fn), check, s => [s.top, s.cards.length]);

// Only the text block reacts to hover, and Playwright's own scrolling fights the moving track.
async function holdStrip(page, accept = () => true) {
  await guard(page);
  await read(page, 0);
  await park(page);
  const end = Date.now() + 30000;
  for (;;) {
    const s = await waitStrip(page, st => { assertStrip(st); assert.ok(st.title && accept(st), '等待目标资讯轮播出现'); return st; }, 25000);
    await page.mouse.move(s.title.x, s.title.y);
    await delay(800);
    const held = await page.evaluate(readStrip, dom);
    if (held?.title && accept(held)) return held;
    assert.ok(Date.now() < end, '无法悬停在目标资讯上');
    await park(page);
  }
}

async function openNews(page, { via = 'title', accept } = {}) {
  const s = await holdStrip(page, accept);
  const at = s[via];
  assert.ok(at, '资讯条点击位置不可用');
  await page.mouse.click(at.x, at.y);
  await park(page);
  const item = { ...s.current, index: s.index };
  const state = await settledNews(page, st => { assertAnchored(assertNews(st), item); return st; });
  return { ...state, item, detail: `第 ${item.index + 1} 条：${item.title}` };
}

async function closeNews(page) {
  await assertNoSearchApproval(page);
  await park(page);
  const s = await readNewsNow(page);
  if (!s.modals) return;
  assert.ok(s.open && s.modals === 1, '当前非本次市场热点弹窗');
  if (s.popovers.length) {
    await page.keyboard.press('Escape');
    await waitNews(page, st => assert.equal(st.popovers.length, 0, '浮层未关闭'), timeout);
  }
  await click(page, visible(page, 'market.news.close'));
  await visible(page, 'global.modal.container').waitFor({ state: 'hidden', timeout });
}

async function wheelIn(page, locator, dy) {
  const box = await locator.boundingBox({ timeout });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
  await page.mouse.wheel(0, dy);
}

const bannerBody = page => visible(page, 'market.banner.body');
const readBannerNow = (page, scroll) => page.evaluate(readBanner, { s: dom, scroll });
const settledBanner = (page, opts, check = () => {}) => still(
  fn => waitFor(page, readBanner, { s: dom }, fn, slow),
  st => { const v = assertBanner(st, opts); check(v); return v; },
  v => [v.kind, v.top, v.rows.map(r => r.key), sortState(v)]);
const bannerCell = (page, key, slot = 0) => bannerBody(page).locator(`[data-testid="list-column-${key}"]`).nth(slot);
const bannerStar = (page, state, row) => bannerCell(page, state.first.replace('list-column-', ''), row.slot).locator(dom.star);
const onBanner = page => /^\/market\/banner\//.test(new URL(page.url()).pathname);

async function leave(page) {
  await guard(page);
  if (onHome(page)) return;
  const before = new URL(page.url()).pathname;
  if (/^\/perps/.test(before)) await sidebar(page, 'market').click({ timeout });
  else {
    assert.match(before, /^\/market\//, `停在意外页面 ${page.url()}`);
    const index = await waitFor(page, css => [...document.querySelectorAll(css)].flatMap((el, i) => {
      const r = el.getBoundingClientRect();
      return r.width && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? [i] : [];
    }), dom.back, hits => { assert.equal(hits.length, 1, '未找到唯一可点击的返回按钮'); return hits[0]; });
    await page.locator(dom.back).nth(index).click({ timeout });
  }
  await page.waitForURL(url => url.pathname !== before, { timeout, waitUntil: 'commit' });
  await park(page);
}

async function home(page) {
  for (let i = 0; i < 3 && !onHome(page); i += 1) await leave(page);
  assert.ok(onHome(page), '未能回到 Market 首页');
}

async function openBanner(page, card, via = 'title') {
  await guard(page);
  await read(page, 0);
  await park(page);
  const target = page.locator(dom.banner).nth(card.index);
  await target.hover({ timeout });
  const now = await waitFor(page, readBanners, dom, list => {
    const c = list[card.index];
    assert.equal(c?.title, card.title, '板块卡片顺序已变化');
    assert.ok(c.more, `${card.title}：悬停后未显示「更多」`);
    return c;
  });
  await click(page, target.locator(via === 'title' ? dom.bannerTitle : dom.bannerRow).first());
  const state = await settledBanner(page, { title: card.title }, st => assert.equal(sortState(st), '', '进入板块列表时不应有默认排序'));
  assert.equal(card.badge, new URL(state.url).searchParams.get('type') === 'perps', `${card.title}：卡片杠杆标识与板块类型不符`);
  return { ...state, card: now, detail: `${card.title}｜${state.kind === '热门' ? '加密货币' : state.kind}${state.mixed ? '+合约' : ''}｜${state.rows.length} 行` };
}

async function allBannerRows(page, state, opts, enough = () => false) {
  const rows = new Map(state.rows.map(r => [r.index, r]));
  let s = state;
  for (let i = 0; i < 40 && s.top < s.max - 1 && !enough([...rows.values()]); i += 1) {
    const next = s.top + 800;
    await readBannerNow(page, next);
    s = await settledBanner(page, opts, st => assert.ok(st.top >= Math.min(next, st.max) - 1, '列表未滚动'));
    for (const r of s.rows) rows.set(r.index, r);
  }
  if (s !== state) { await readBannerNow(page, 0); await settledBanner(page, opts, st => assert.ok(st.top <= 1)); }
  return [...rows.values()];
}

async function switchTab(page, tab, title) {
  await click(page, bannerBody(page).locator(`[data-testid="market-banner-detail-tab-${tab}"]`));
  return settledBanner(page, { title, tab });
}

async function sortBanner(page, opts, key, part, order) {
  await click(page, bannerCell(page, key).locator('svg').nth(part));
  return settledBanner(page, opts, st => {
    assert.equal(sortState(st), order ? `${key}:${part}:${order}` : '', `${key}：排序箭头不符`);
    if (order) assertSorted(st.rows, key, order, part);
  });
}

// ── Flows ────────────────────────────────────────────────────

export function desktopHomeFeatured(screenshotDir) {
  const { flow, group, keepHome } = homeFlows(screenshotDir);
  const backHome = (page, initial) => waitHome(page, st => `已返回 ${initial}：${panelIdentity(st, initial)}`);
  const keepWatchChip = (ctx, w) => {
    if (w.chip) ctx.undo.push([`自选筛选「${w.chip}」`, async () => {
      await closeNews(ctx.page); await home(ctx.page);
      await open(ctx.page, '自选', { allowEmpty: true });
      await pick(ctx.page, '自选', w.chip, { allowEmpty: true });
      return w.chip;
    }]);
  };

  const highlights = flow('MARKET-HOME-008', async ctx => {
    const { page, must, undo, initial } = ctx;
    const w = await must('记录原自选集合', async () => { const w = await watchlist(page); return { ...w, detail: `${w.keys.length} 项` }; });
    keepWatchChip(ctx, w);
    await must('回到原标签', async () => { await select(page, initial); await read(page, 0); return backHome(page, initial); });
    undo.push(['关闭市场热点弹窗', async () => { await closeNews(page); await goHome(page); return '已关闭'; }, () => onHome(page)]);

    const strip = await must('核对资讯条内容', async () => {
      await park(page);
      const s = await waitStrip(page, assertStrip);
      return { ...s, detail: `${s.items.length} 条轮播` };
    });
    const count = strip.items.length;
    if (count > 1) {
      await must('资讯条按顺序自动轮播', async () => {
        const from = (await waitStrip(page, assertStrip)).index;
        const to = await waitStrip(page, s => { assert.notEqual(assertStrip(s).index, from, '资讯条未自动轮播'); return s.index; }, 10000);
        assert.equal(to, (from + 1) % count, '资讯条轮播顺序不符');
        return `第 ${from + 1} 条 → 第 ${to + 1} 条`;
      });
      await must('悬停暂停轮播，移开后继续', async () => {
        const held = await holdStrip(page);
        await delay(5000);
        assert.equal((await page.evaluate(readStrip, dom))?.index, held.index, '悬停期间仍在轮播');
        await park(page);
        await waitStrip(page, s => assert.notEqual(s?.index, held.index, '移开后未恢复轮播'), 8000);
        return `停留在第 ${held.index + 1} 条 5 秒`;
      });
    }
    const news = await must('点击资讯标题，打开市场热点并定位', () => openNews(page, { accept: s => count < 2 || s.index > 0 }));
    await must('核对资讯列表内容', async () => {
      assert.deepEqual(news.cards.slice(0, count).map(c => c.title), strip.items.map(i => i.title), '资讯条与列表前几条不一致');
      const assets = news.cards.reduce((n, c) => n + c.assets.length, 0);
      const long = news.cards.filter(c => c.toggle).length;
      return `${news.cards.length} 条资讯、${assets} 个资产、${long ? `${long} 条可展开` : '无超过 3 行的正文'}`;
    });
    if (news.max > 1) {
      await must('滚动到底部再回到顶部', async () => {
        const list = visible(page, 'market.news.scroll');
        await wheelIn(page, list, news.max + 500);
        await settledNews(page, s => { assert.ok(s.top >= s.max - 1 && s.cards.at(-1).end, '未滚动到最后一条'); return s; });
        await wheelIn(page, list, -(news.max + 500));
        await settledNews(page, s => { assert.ok(s.top <= 1 && s.cards[0].seen, '未回到第一条'); return s; });
        return `滚动 ${Math.round(news.max)}px`;
      });
    }
    const sourced = news.cards.find(c => c.info);
    if (sourced) await must('悬停「详情」查看来源', async () => {
      const info = newsCard(page, sourced.index).locator(dom.info);
      await info.scrollIntoViewIfNeeded({ timeout });
      await info.hover({ timeout });
      const links = await waitNews(page, s => {
        assert.equal(s.popovers.length, 1, '来源浮层未出现');
        const { links } = s.popovers[0];
        assert.ok(links.length && links.every(l => l.label && l.icon), '来源缺少名称或外链图标');
        return links;
      }, timeout);
      await park(page);
      await waitNews(page, s => assert.equal(s.popovers.length, 0, '移开后来源浮层未收起'), timeout);
      return links.map(l => l.label).join('、');
    });
    await must('查看免责声明，Esc 只收起浮层', async () => {
      await visible(page, 'market.news.disclaimer').click({ timeout });
      await waitNews(page, s => {
        assert.equal(s.popovers.length, 1, '免责声明未出现');
        assert.match(s.popovers[0].text, /免[责責][声聲]明.*不[构構]成投[资資]建[议議]/s, '免责声明内容不符');
      }, timeout);
      await page.keyboard.press('Escape');
      await waitNews(page, s => { assert.equal(s.popovers.length, 0, '免责声明未收起'); assert.ok(s.open, '弹窗被一并关闭'); }, timeout);
      await delay(500);
      assert.ok((await readNewsNow(page)).open, '弹窗被一并关闭');
      return '浮层已收起，弹窗保留';
    });
    const long = news.cards.find(c => c.toggle);
    if (long) await must('展开并收起超长正文', async () => {
      const toggle = newsCard(page, long.index).locator(dom.toggle);
      assert.match(long.toggle, /^(显示更多|顯示更多)$/);
      assert.ok(long.height <= long.line * 3 + 1, '正文未折叠为 3 行');
      await click(page, toggle);
      await waitNews(page, s => { const c = s.cards[long.index]; assert.match(c.toggle, /^(显示较少|顯示較少)$/); assert.ok(c.height >= c.fullHeight - 1, '正文未完全展开'); }, timeout);
      await click(page, toggle);
      await waitNews(page, s => { const c = s.cards[long.index]; assert.equal(c.toggle, long.toggle); assert.ok(c.height <= c.line * 3 + 1, '正文未收起'); }, timeout);
      return long.title;
    });
    await must('关闭弹窗回到首页', async () => { await closeNews(page); return backHome(page, initial); });
    await must('点击资讯条资产标签，同样打开市场热点', async () => {
      const s = await openNews(page, { via: 'asset', accept: st => st.current.assets.length > 0 });
      await closeNews(page);
      return s.detail;
    });

    const assets = news.cards.flatMap(c => c.assets.map(a => ({ ...a, card: c.index })));
    const pickable = assets.filter(a => assetKind(a.key) !== '热门' && !starOn(a.star) && !w.keys.includes(a.key));
    const fav = pickable.find(a => assets.filter(b => b.key === a.key).length > 1) ?? pickable[0];
    await group(ctx, async () => {
      await must('选择未收藏的热点资产', async () => { assert.ok(fav, '热点资产都已收藏，没有可用样本'); return fav.cells[0]; });
      const same = s => assertNews(s).cards.flatMap(c => c.assets).filter(a => a.key === fav.key).map(a => starOn(a.star));
      const expectStar = want => waitNews(page, s => { const all = same(s); assert.ok(all.length && all.every(v => v === want), `${fav.cells[0]} 星标状态不符`); return `${all.length} 处同步为${want ? '已' : '未'}收藏`; });
      let clean = false;
      ctx.undo.push(['原自选集合', async () => {
        await closeNews(page); await goHome(page);
        const s = await openNews(page);
        if (same(s).some(Boolean)) {
          const card = s.cards.find(c => c.assets.some(a => a.key === fav.key));
          await click(page, newsStar(page, card.index, fav.key));
          await expectStar(false);
        }
        await closeNews(page);
        return waitWatchlist(page, w.keys);
      }, () => clean]);
      await must(`在弹窗收藏 ${fav.cells[0]}`, async () => { await openNews(page); await click(page, newsStar(page, fav.card, fav.key)); return expectStar(true); });
      await must('自选新增 1 项', async () => { await closeNews(page); return waitWatchlist(page, [fav.key, ...w.keys]); });
      await must(`重新打开弹窗取消收藏 ${fav.cells[0]}`, async () => { await openNews(page); await expectStar(true); await click(page, newsStar(page, fav.card, fav.key)); return expectStar(false); });
      await must('自选移除 1 项', async () => { await closeNews(page); const r = await waitWatchlist(page, w.keys); clean = true; return r; });
    });

    await select(page, initial);
    for (const kind of ['股票', '主流币', '合约', '热门']) {
      const asset = assets.find(a => assetKind(a.key) === kind && (kind !== '热门' || a.key.split(':')[1]));
      if (!asset) continue;
      await group(ctx, async () => {
        keepHome(ctx);
        ctx.undo.push(['关闭市场热点弹窗', async () => { await closeNews(page); return '已关闭'; }, () => onHome(page)]);
        await must(`${kind}：从热点进入 ${asset.cells[0]}`, async () => {
          await openNews(page);
          await click(page, newsAsset(page, asset.card, asset.key));
          await visible(page, 'global.modal.container').waitFor({ state: 'hidden', timeout });
          return waitDetail(page, s => assertAssetDetail(s, asset));
        });
        await must(`${kind}：返回首页并保留原标签`, async () => { await goHome(page); return backHome(page, initial); });
      });
    }
  });

  const banners = flow('MARKET-HOME-009', async ctx => {
    const { page, must, undo, initial } = ctx;
    const w = await must('记录原自选集合', async () => { const w = await watchlist(page); return { ...w, detail: `${w.keys.length} 项` }; });
    keepWatchChip(ctx, w);
    await select(page, initial);
    undo.push(['回到首页', async () => { await home(page); return '首页'; }, () => onHome(page)]);
    const cards = await must('读取可进入的板块卡片', async () => {
      await read(page, 0);
      const list = await waitFor(page, readBanners, dom, l => { const c = l.filter(x => x.seen && x.clickable); assert.ok(c.length, '没有可进入的板块卡片'); return c; }, slow);
      assert.ok(list.every(c => !c.more), '未悬停时不应显示「更多」');
      return { list, detail: list.map(c => c.title).join('、') };
    });

    const done = new Set();
    let scrolled = false, entered = 0, sample;
    const exercise = async (state, opts) => {
      const { kind } = state;
      const label = `${state.title}/${kind === '热门' ? '加密货币' : kind}`;
      const [[a, pa], [b, pb]] = sortPlan[kind];
      if (state.rows.length >= 3) await must(`${label}：排序三态与切换排序列`, async () => {
        const desc = assertSorted((await sortBanner(page, opts, a, pa, 'desc')).rows, a, 'desc', pa);
        await sortBanner(page, opts, a, pa, 'asc');
        await sortBanner(page, opts, a, pa, '');
        await sortBanner(page, opts, a, pa, 'desc');
        await sortBanner(page, opts, b, pb, 'desc');
        await sortBanner(page, opts, b, pb, 'asc');
        await sortBanner(page, opts, b, pb, '');
        return `${a} ${desc}`;
      });
      if (!scrolled && state.max > 300) {
        await must(`${label}：上下滚动且表头固定`, async () => {
          await wheelIn(page, bannerBody(page), 800);
          const s = await settledBanner(page, opts, st => {
            assert.ok(st.rows.find(r => r.inView)?.index > 3, '滚动后未出现后续行');
            assert.ok(Math.abs(st.headerTop - state.headerTop) <= 1, '表头未固定');
          });
          await wheelIn(page, bannerBody(page), -1500);
          await settledBanner(page, opts, st => assert.ok(st.top <= 1 && st.rows.find(r => r.inView)?.index === 0, '未回到顶部'));
          await park(page);
          return `首个可见行 → ${s.rows.find(r => r.inView).index + 1}`;
        });
        scrolled = true;
      }
      const row = await must(`${label}：进入${kind === '合约' ? '合约交易页' : '详情'}`, async () => {
        const s = await settledBanner(page, opts);
        const row = s.rows.find(r => r.inView);
        assert.ok(row, '没有可见行');
        await click(page, bannerCell(page, kind === '热门' ? 'marketCapPrice' : 'price', row.slot));
        return { ...row, detail: await waitDetail(page, d => assertBannerDetail(d, kind, row)) };
      });
      await must(`${label}：返回原板块列表和标签`, async () => {
        await leave(page);
        await settledBanner(page, opts, st => assert.equal(st.path, state.path, '未返回原板块列表'));
        return rowName(row);
      });
      done.add(kind);
    };

    let switched = false;
    for (const card of cards.list) {
      await group(ctx, async () => {
        ctx.undo.push(['回到首页', async () => { await home(page); return '首页'; }, () => onHome(page)]);
        const via = entered++ % 2 ? 'row' : 'title';
        const opts = { title: card.title, tab: 'spot' };
        const s = await must(`${card.title}：点击${via === 'title' ? '标题' : '资产行'}进入板块列表`, () => openBanner(page, card, via));
        await must(`${card.title}：列表包含卡片展示的资产`, async () => {
          const rows = await allBannerRows(page, s, opts, r => !missingPreview(s.card.assets, r).length);
          assert.deepEqual(missingPreview(s.card.assets, rows), [], '列表缺少卡片上的资产');
          return s.card.assets.join('、');
        });
        if (!done.has(s.kind)) await exercise(s, opts);
        const fav = !sample && s.kind === '股票' && s.rows.find(r => r.inView && !starOn(r.star) && !w.keys.includes(r.key));
        if (fav) sample = { card, opts, fav };
        if (s.mixed && (!switched || !done.has('合约'))) {
          const p = await must(`${card.title}：切换到合约标签`, async () => { const p = await switchTab(page, 'perps', card.title); return { ...p, detail: `${p.rows.length} 行合约` }; });
          if (!done.has('合约')) await exercise(p, { title: card.title, tab: 'perps' });
          await must(`${card.title}：切回${s.tabs[0].label}`, async () => `${(await switchTab(page, 'spot', card.title)).rows.length} 行`);
          switched = true;
        }
        await must(`${card.title}：返回首页并保留原标签`, async () => { await home(page); return backHome(page, initial); });
      });
    }
    await group(ctx, async () => {
      await must('选择未收藏的板块股票', async () => { assert.ok(sample, '首屏板块没有可收藏的股票样本'); return rowName(sample.fav); });
      const { card, opts, fav } = sample;
      const find = want => settledBanner(page, opts, x => {
        const r = x.rows.find(y => y.key === fav.key);
        assert.ok(r, `找不到 ${rowName(fav)}`);
        if (want !== undefined) assert.equal(starOn(r.star), want, `${rowName(fav)} 星标状态不符`);
      }).then(x => [x, x.rows.find(y => y.key === fav.key)]);
      const toggle = async want => { const [x, r] = await find(!want); await click(page, bannerStar(page, x, r)); await find(want); assert.ok(onBanner(page), '点击星标离开了板块列表'); return want ? '星标已点亮' : '星标已恢复'; };
      let clean = false;
      ctx.undo.push(['原自选集合', async () => {
        await home(page);
        await openBanner(page, card);
        const [, r] = await find();
        if (starOn(r.star)) await toggle(false);
        await home(page);
        return waitWatchlist(page, w.keys);
      }, () => clean]);
      await must(`${card.title}：收藏 ${rowName(fav)}`, async () => { await openBanner(page, card); return toggle(true); });
      await must('自选新增 1 项', async () => { await home(page); return waitWatchlist(page, [fav.key, ...w.keys]); });
      await must(`${card.title}：重新进入并取消收藏`, async () => { await openBanner(page, card); return toggle(false); });
      await must('自选移除 1 项', async () => { await home(page); const r = await waitWatchlist(page, w.keys); clean = true; return r; });
    });
  });

  return { highlights, banners };
}
