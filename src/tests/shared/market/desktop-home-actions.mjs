// Desktop 6.9.0 宽屏 Market 首页交互冒烟，依据 2026-01-21_Market-首页测试.md。
// MARKET-HOME-003 §3 L98–99：热门时间选项与表头联动、快捷网络筛选。
// MARKET-HOME-004 §3 L101、§4 L111–114、§5.5 L154：合约、主流币、股票、自选的二级筛选及合约行字段。
// MARKET-HOME-005 §5.6 L165–166、§7 L187–188：可排序列、降序→升序→默认、切换排序列、上下滚动、股票分页加载。
// L154、L189 的切换后滚动回顶与 6.9.0 实现不符（OK-70912），暂不断言。
// MARKET-HOME-006 §8 L197–199：四类详情跳转与返回；排序保持按普通代币详情页用例 §1 在热门列表核对。
// 主流币排序箭头离开后会丢失（K-664），排序只在同一次停留内核对并复位。价格一致性无容差口径，只核对身份与格式。
// MARKET-HOME-007 §5.5 L157 及 2026-01-21_Market-Token收藏取消收藏.md §2、§3、§6：临时收藏一个未收藏资产，
//   在自选、搜索、详情核对后从详情取消，结束时恢复原自选集合。
// K-071、K-073、K-160、K-184、K-219、K-230、K-259、K-267、K-664。
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { assertNoSearchApproval } from '../utility/universal-search-platform.mjs';
import {
  enter, exactNativeSearchRow, expectedColumns, foreground, guard, lists, searchFor, select, selector, sidebar,
  simplify, timeout, visible, waitFor,
} from './desktop-home.mjs';

const slow = 15000;
const dom = {
  page: selector('market.market-page'),
  tabs: selector('market.home.tabs'),
  header: selector('market.home.header'),
  column: selector('market.home.column'),
  row: selector('market.home.row'),
  host: selector('market.home.row-host'),
  cell: selector('market.home.cell'),
  star: selector('market.home.row-star'),
  subscript: selector('market.home.subscript'),
  add: selector('market.market-confirm-button-btn'),
  time: selector('market.home.time'),
  network: selector('market.home.network-option'),
  panels: Object.entries(lists).map(([tab, key]) => [tab, selector(key)]),
};

// Reads the active list in one snapshot, including rows rendered below the fold.
// `scroll` moves the shared scroller before reading.
export function readList({ s, scroll }) {
  const shown = el => !el.closest('[aria-hidden="true"], [inert]') &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    el.getBoundingClientRect().width > 0;
  const inView = el => {
    const r = el.getBoundingClientRect();
    return shown(el) && r.left >= 0 && r.right <= innerWidth + 1;
  };
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const filled = el => !/^(transparent|rgba\(.*,\s*0\))$/.test(getComputedStyle(el).backgroundColor);
  const homes = all(document, s.page);
  const home = homes.length === 1 ? homes[0] : null;
  const bar = home && all(home, s.tabs)[0];
  if (!bar) return null;
  const header = all(home, s.header)[0];
  const active = s.panels.flatMap(([tab, css]) => [...home.querySelectorAll(css)].filter(inView).map(el => [tab, el]));
  const [tab, panel] = active.length === 1 ? active[0] : [];
  let scroller = panel ?? bar;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (scroller && scroll !== undefined) scroller.scrollTop = scroll === 'end' ? scroller.scrollHeight : scroll;
  const chips = header ? [...header.querySelectorAll('span')]
    .filter(el => !el.children.length && text(el) && !el.closest(s.column))
    .map(el => ({ label: text(el), on: filled(el.parentElement) })) : [];
  const columns = header ? [...header.querySelectorAll(s.column)].map(el => ({
    key: el.dataset.testid.replace('list-column-', ''),
    labels: [...el.querySelectorAll('span')].filter(n => !n.children.length && text(n)).map(text),
    sorts: [...el.querySelectorAll('use')].map(use => use.getAttribute('href'))
      .filter(href => /Chevron(GrabberVer|DownSmall|TopSmall)Outline/.test(href))
      .map(href => href.includes('Down') ? 'desc' : href.includes('Top') ? 'asc' : ''),
  })) : [];
  // Subscript zero counts are plain digits in innerText: $0.0₁₀3024 reads $0.0103024.
  const cell = el => {
    // Keep innerText's line breaks: one wrapper can hold both market cap and price.
    const out = lines(el);
    let from = 0;
    for (const sub of el.querySelectorAll(s.subscript)) {
      const whole = sub.parentElement.textContent.trim();
      const digits = sub.textContent;
      let offset = 0;
      for (const n of sub.parentElement.childNodes) {
        if (n === sub) break;
        offset += n.textContent.length;
      }
      offset -= sub.parentElement.textContent.length - sub.parentElement.textContent.trimStart().length;
      const marked = whole.slice(0, offset) + [...digits].map(d => '₀₁₂₃₄₅₆₇₈₉'[d] ?? d).join('') +
        whole.slice(offset + digits.length);
      const i = out.findIndex((line, n) => n >= from && line.includes(whole));
      if (i < 0) continue;
      out[i] = out[i].replace(whole, () => marked);
      from = i;
    }
    return out;
  };
  const rows = panel ? [...panel.querySelectorAll(s.row)].map(row => {
    const host = row.closest(s.host);
    const r = row.getBoundingClientRect();
    const star = row.querySelector(s.star)?.getAttribute('aria-pressed');
    return {
      id: row.dataset.testid,
      key: host?.dataset.nativeListRowKey?.replace(/^s:/, '') ?? '',
      index: Number(host?.dataset.nativeListRowIndex ?? NaN),
      star: star == null ? null : star === 'true',
      inView: r.top >= (header?.getBoundingClientRect().bottom ?? 0) - 1 && r.bottom <= innerHeight,
      height: r.height,
      cells: Object.fromEntries([...row.querySelectorAll(s.cell)].map(c => [c.dataset.columnKey, cell(c)])),
    };
  }).sort((a, b) => a.index - b.index) : [];
  const body = panel?.querySelector(s.host)?.parentElement;
  const empty = panel && !rows.length ? text(panel) : '';
  return {
    tab, panels: active.map(([name]) => name), chips, columns, rows, empty,
    add: text(all(home, s.add)[0]),
    time: text(all(bar, s.time)[0]),
    networks: all(bar, s.network).map(el => ({ id: el.dataset.testid.replace('market-network-', ''), on: filled(el) })),
    top: scroller?.scrollTop ?? 0,
    max: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    bodyHeight: body?.getBoundingClientRect().height ?? 0,
  };
}

const scale = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
export function parseNumber(value) {
  const raw = String(value ?? '').replace(/[,\s]/g, '').replace('−', '-');
  if (/^>\+?99,?999%$/.test(raw)) return Infinity;
  const sub = raw.match(/^\$0\.0([₀-₉]+)(\d+)$/);
  if (sub) return Number(`0.${'0'.repeat(Number([...sub[1]].map(d => '₀₁₂₃₄₅₆₇₈₉'.indexOf(d)).join('')))}${sub[2]}`);
  const m = raw.match(/^([+-]?)\$?([+-]?)(\d+(?:\.\d+)?)([KMBT%]?)(?:e([+-]?\d+))?$/);
  if (!m) return null;
  return Number(`${m[1] || m[2]}${m[3]}e${m[5] ?? 0}`) * (scale[m[4]] ?? 1);
}

// Which line of a cell carries the sorted value.
const sortValue = (row, key, part = 0) => {
  const cells = row.cells[key] ?? [];
  return key === 'change24h' ? cells.find(v => v.endsWith('%')) : cells[part];
};

export function assertSorted(rows, key, order, part = 0) {
  const raw = rows.map(row => sortValue(row, key, part));
  const values = [];
  let missing = false;
  for (const value of raw) {
    if (value === '--') { missing = true; continue; }
    const n = parseNumber(value);
    assert.ok(n !== null, `${key}：无法解析数值 ${value}`);
    assert.ok(!missing, `${key}：缺失值排在有效值 ${value} 之前`);
    values.push(n);
  }
  assert.ok(values.length >= 3, `${key}：可比较的数值不足 3 个`);
  for (let i = 1; i < values.length; i += 1) {
    const ok = order === 'desc' ? values[i - 1] >= values[i] : values[i - 1] <= values[i];
    assert.ok(ok, `${key} ${order === 'desc' ? '降序' : '升序'}错误：${raw[i - 1]} 排在 ${raw[i]} 之前`);
  }
  return `${raw[0]} … ${raw.at(-1)}`;
}

export function sortState(state) {
  const on = state.columns.flatMap(c => c.sorts.flatMap((order, part) => order ? [{ key: c.key, part, order }] : []));
  assert.ok(on.length <= 1, `同时有多列处于排序状态：${on.map(o => o.key).join('、')}`);
  return on[0] ? `${on[0].key}:${on[0].part}:${on[0].order}` : '';
}

// market-rules.md §2.2; stocks default to market cap descending (marketConsts.ts).
const sortable = {
  热门: ['marketCapPrice', 'marketCapPrice', 'change24h', 'liquidity', 'transactions', 'turnover'],
  股票: ['price', 'priceChange24hPercent', 'marketCap', 'volume24h'],
  主流币: ['price', 'priceChange24hPercent', 'priceChange7dPercent', 'marketCap', 'volume24h'],
  合约: ['price', 'change24h', 'fundingRate', 'volume24h', 'openInterest'],
};
const defaultSort = tab => tab === '股票' ? 'marketCap:0:desc' : '';
const sortPlan = {
  热门: [['marketCapPrice', 1], ['turnover', 0]],
  股票: [['volume24h', 0], ['priceChange24hPercent', 0]],
  主流币: [['priceChange24hPercent', 0], ['marketCap', 0]],
  合约: [['change24h', 0], ['volume24h', 0]],
};

const noData = /^(暂无数据|暫無數據)$/;
const kind = key => key.startsWith('stock:') ? '股票' : key.startsWith('perps:') ? '合约' : '加密货币';
const nameOf = row => (row.cells.name ?? row.cells.company ?? row.cells.nameTokenAge ?? []);
const symbolOf = row => row.id.replace(/^market-(?:token|stock|top-coins)-row-/, '');

// App presetNetworks shortcode, used in /market/token/{shortcode}/{address}.
const NETWORK_ROUTE = {
  'evm--1': 'eth', 'evm--56': 'bsc', 'evm--137': 'polygon', 'evm--42161': 'arbitrum', 'evm--43114': 'avalanche',
  'evm--10': 'optimism', 'evm--324': 'zksyncera', 'evm--204': 'opbnb', 'evm--196': 'okb', 'evm--167000': 'taiko',
  'evm--534352': 'scr', 'evm--2020': 'ronin', 'evm--369': 'pulse', 'evm--800001': 'octa', 'evm--4200': 'merlinmainnet',
  'evm--5000': 'mantle', 'evm--169': 'mantapacific', 'evm--59144': 'linea', 'evm--2222': 'kava', 'evm--4689': 'iotex',
  'evm--14': 'flare', 'evm--314': 'fevm', 'evm--10001': 'ethw', 'evm--11155111': 'sepolia', 'evm--61': 'etc',
  'evm--648': 'ace', 'evm--7560': 'cyeth', 'evm--25': 'cronos', 'evm--1030': 'cfxespace', 'evm--288': 'boba',
  'evm--200901': 'btr', 'evm--8453': 'base', 'evm--60808': 'bob', 'evm--747474': 'katana', 'evm--1313161554': 'aurora',
  'evm--47763': 'neox', 'evm--9798': 'dtc', 'evm--146': 'sonic', 'evm--177': 'hsk', 'evm--1329': 'sei',
  'evm--130': 'unichain', 'evm--480': 'worldchain', 'evm--999': 'hyperevm', 'evm--560048': 'hoodi', 'btc--0': 'btc',
  'tbtc--0': 'tbtc', 'tbtc--1': 'sbtc', 'doge--0': 'doge', 'bch--0': 'bch', 'zec--0': 'zec', 'xmr--0': 'xmr',
  'ltc--0': 'ltc', 'neurai--0': 'xna', 'cosmos--theta-testnet-001': 'tatom', 'cosmos--cosmoshub-4': 'cosmoshub',
  'cosmos--osmosis-1': 'osmosis', 'cosmos--akashnet-2': 'akash',
  'cosmos--crypto-org-chain-mainnet-1': 'cronosposchain', 'cosmos--fetchhub-4': 'fetch', 'cosmos--juno-1': 'juno',
  'cosmos--secret-4': 'secretnetwork', 'cosmos--celestia': 'celestia', 'cosmos--bbn-1': 'bbn',
  'cosmos--bbn-test-5': 'tbbn', 'cosmos--noble-1': 'noble', 'lightning--0': 'lightning', 'tlightning--0': 'tlightning',
  'algo--4160': 'algo', 'ada--0': 'ada', 'xrp--0': 'xrp', 'tron--0x2b6653dc': 'trx', 'tron--0xcd8690dc': 'ttrx',
  'near--0': 'near', 'sol--101': 'sol', 'dot--astar': 'astar', 'dot--manta': 'manta', 'dot--hydration': 'hydration',
  'dot--asset-hub': 'assetHub', 'dot--kusama-assethub': 'ksmAssetHub', 'dot--bifrost-ksm': 'bifrost',
  'dot--bifrost': 'dot-bifrost', 'kaspa--kaspa': 'kaspa', 'cfx--1029': 'cfx', 'nexa--0': 'nexa', 'dynex--0': 'dnx',
  'sui--mainnet': 'sui', 'fil--314': 'fil', 'aptos--1': 'apt', 'nervos--mainnet': 'ckb', 'ton--mainnet': 'ton',
  'scdo--net1': 'scdo', 'alph--mainnet': 'alph', 'bfc--mainnet': 'bfc', 'neo--3': 'neon3',
  'stellar--mainnet': 'stellar', 'stellar--testnet': 'tstellar',
};

export function tokenKeyParts(key) {
  const raw = String(key ?? '').replace(/^s:/, '');
  if (!raw.includes(':')) return { chain: '', address: raw };
  const chain = raw.slice(0, raw.indexOf(':'));
  let address = raw.slice(chain.length + 1);
  // 热门/自选行键是 network:address:isNative，末尾 :0/:1 不是合约。SUI 地址本身含冒号。
  if (/:[01]$/.test(raw) && raw.split(':').length >= 3) address = address.replace(/:[01]$/, '');
  return { chain, address };
}

export function networkRoute(chain) {
  const route = NETWORK_ROUTE[chain];
  assert.ok(route, `未知网络短码：${chain}`);
  return route;
}

export function chainOfRoute(route) {
  const hit = Object.entries(NETWORK_ROUTE).find(([, value]) => value === route);
  return hit?.[0] ?? '';
}

const sameTokenAddress = (shown, full, chain) => {
  if (!shown || !full) return false;
  if (chain.startsWith('evm--') || /^0x[0-9a-fA-F]{40}$/.test(full)) return shown.toLowerCase() === full.toLowerCase();
  return shown === full;
};

export function assertRows(state, tab, { allowEmpty = false } = {}) {
  assert.ok(state, '未找到 Market 首页');
  assert.deepEqual(state.panels, [tab], `${tab}：列表未就绪`);
  if (allowEmpty && !state.rows.length && noData.test(state.empty)) return state;
  assert.ok(state.rows.length, `${tab}：列表没有数据${state.empty ? `（${state.empty}）` : ''}`);
  for (const row of state.rows) {
    assert.ok(row.key && Number.isInteger(row.index), `${row.id}：缺少行标识`);
    assert.ok(nameOf(row)[0], `${row.id}：缺少名称`);
  }
  assert.equal(new Set(state.rows.map(r => r.key)).size, state.rows.length, `${tab}：列表有重复行`);
  return state;
}

export function activeChip(state) {
  const on = state.chips.filter(c => c.on);
  assert.equal(on.length, 1, `无法确认唯一选中的二级筛选：${on.map(c => c.label).join('、')}`);
  return on[0].label;
}

const chipNamed = (state, name) => {
  const chip = state.chips.find(c => simplify(c.label) === simplify(name));
  assert.ok(chip, `缺少二级筛选「${name}」`);
  return chip.label;
};

export function assertDisjoint(a, b, label) {
  const keys = new Set(a.map(r => r.key));
  const shared = b.filter(r => keys.has(r.key)).map(symbolOf);
  assert.deepEqual(shared, [], `${label} 混入相同资产`);
}

export function assertNetwork(state, id) {
  const on = state.networks.filter(n => n.on).map(n => n.id);
  assert.deepEqual(on, [id], '网络筛选选中态不符');
  assertRows(state, '热门', { allowEmpty: true });
  if (id === state.networks[0].id) return state;
  const other = state.rows.filter(r => !r.key.startsWith(`${id}:`)).map(r => r.key);
  assert.deepEqual(other, [], `列表混入 ${id} 以外的代币`);
  return state;
}

export function assertPerpRow(row) {
  const [, leverage] = nameOf(row);
  assert.match(leverage ?? '', /^\d+x$/, `${row.id}：缺少杠杆倍数`);
  assert.match(row.cells.fundingRate?.[0] ?? '', /^[+-]?\d+\.\d{4}%$/, `${row.id}：资金费率格式不符`);
  const [abs, , pct] = row.cells.change24h ?? [];
  assert.ok(parseNumber(abs) !== null && /%$/.test(pct ?? ''), `${row.id}：24h 涨跌格式不符`);
  for (const key of ['price', 'volume24h', 'openInterest']) {
    assert.match(row.cells[key]?.[0] ?? '', /^\$\d/, `${row.id}：${key} 格式不符`);
  }
}

const detailDom = {
  page: selector('market.market-detail-page'),
  kinds: { 主流币: selector('market.detail.top-coins'), 热门: selector('market.detail.token'), 股票: selector('market.detail.stock') },
  title: selector('market.detail.title'),
  price: selector('market.detail.price'),
  star: selector('market.detail.star'),
  back: selector('global.nav.back'),
  perp: selector('perps.perp-token-selector'),
  perpRoot: selector('perps.layout.root'),
};

export function readDetail(s) {
  const shown = el => {
    const r = el.getBoundingClientRect();
    return !el.closest('[aria-hidden="true"], [inert]') &&
      r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const all = (root, css) => [...root.querySelectorAll(css)].filter(shown);
  const lines = el => (el?.innerText ?? '').split(/\n+/).map(v => v.trim()).filter(Boolean);
  const pages = all(document, s.page);
  const page = pages.length === 1 ? pages[0] : null;
  const perp = all(document, s.perpRoot)[0];
  return {
    url: location.href,
    kinds: page ? Object.entries(s.kinds).filter(([, css]) => all(page, css).length).map(([k]) => k) : [],
    title: page ? lines(all(page, s.title)[0]) : [],
    price: page ? lines(all(page, s.price)[0]) : [],
    star: page ? all(page, s.star)[0]?.querySelector('use')?.getAttribute('href') ?? '' : '',
    perp: perp ? lines(all(perp, s.perp)[0]) : [],
  };
}

export function assertDetail(state, tab, row) {
  const url = new URL(state.url);
  const path = decodeURIComponent(url.pathname);
  const name = nameOf(row);
  if (tab === '合约') {
    assert.match(path, /^\/perps/, '未进入合约交易页');
    const coin = row.key.replace(/^perps:/, '').split(':');
    assert.ok(state.perp[0]?.startsWith(name[0]) && /^(USD[A-Z0-9]*|\/.*)?$/.test(state.perp[0].slice(name[0].length)),
      `合约交易对不符：期望 ${name[0]}，实际 ${state.perp[0]}`);
    if (coin.length > 1) assert.ok(state.perp.includes(coin[0]), `合约来源不符：期望 ${coin[0]}`);
    return state.perp.join(' ');
  }
  assert.deepEqual(state.kinds, [tab], `未打开${tab}详情布局`);
  if (tab === '主流币') {
    assert.equal(`asset:${url.searchParams.get('marketTokenId')}`, row.key, '详情资产标识不符');
    assert.deepEqual(state.title.slice(0, 2), name.slice(0, 2), '详情名称不符');
  } else if (tab === '股票') {
    assert.equal(path, `/market/stock/${row.key.replace(/^stock:/, '')}`, '详情股票代码不符');
    assert.ok(state.title.includes(name[0]) && state.title.includes(symbolOf(row)), `详情公司名或代码不符：${state.title}`);
  } else {
    const { chain, address } = tokenKeyParts(row.key);
    const parts = path.split('/').filter(Boolean);
    assert.equal(parts[0], 'market', `未进入代币详情：${path}`);
    assert.equal(parts[1], 'token', `未进入代币详情：${path}`);
    const shownRoute = parts[2] ?? '';
    const shownAddress = decodeURIComponent(parts.slice(3).join('/'));
    assert.ok(shownRoute && shownAddress, `详情缺少网络或合约：${path}`);
    assert.ok(chain && /--/.test(chain), `详情缺少来源网络：${row.key}`);
    assert.equal(shownRoute, networkRoute(chain), `详情网络不符：${path}`);
    assert.ok(sameTokenAddress(shownAddress, address, chain), `详情合约地址不符：${path}`);
    assert.equal(state.title[0], name[0], '详情代币名称不符');
  }
  assert.ok(state.price.some(v => /^\$\d/.test(v)), '详情缺少 USD 价格');
  assert.ok(state.price.some(v => /\d%$/.test(v)), '详情缺少涨跌幅');
  return `${state.title.join(' ')} ${state.price[0]}`;
}

export function starOn(href) {
  assert.match(href, /Star(Solid|Outline)$/, `无法识别收藏星标：${href}`);
  return href.endsWith('StarSolid');
}

export function assertWatchlist(actual, expected) {
  assert.deepEqual(actual, expected, '自选内容或顺序不符');
  return `${actual.length} 项`;
}

// ── Interactions ─────────────────────────────────────────────

const read = (page, scroll) => page.evaluate(readList, { s: dom, scroll });
const waitList = (page, check, limit = slow) => waitFor(page, readList, { s: dom }, check, limit);
const waitDetail = (page, check) => waitFor(page, readDetail, detailDom, check, slow);
const header = page => foreground(page, 'market.home.header');
const panel = (page, tab) => foreground(page, 'market.market-page').locator(selector(lists[tab]));
const rowOf = (page, tab, row) => panel(page, tab).locator(`[data-native-list-row-key="s:${row.key}"]`);
const park = page => page.mouse.move(5, 300);

async function click(page, locator) {
  await locator.click({ timeout });
  await park(page);
}

// Two identical snapshots in a row, so a half-applied filter is not accepted.
async function settled(page, check) {
  let last;
  return waitList(page, state => {
    check(state);
    const now = JSON.stringify([state.tab, state.rows.map(r => r.key), state.empty, state.top]);
    const same = now === last;
    last = now;
    assert.ok(same, '列表仍在变化');
    return state;
  });
}

async function open(page, tab, opts) {
  await select(page, tab);
  await park(page);
  await waitList(page, state => assertRows(state, tab, opts));
  await read(page, 0);
  return settled(page, state => assertRows(state, tab, opts));
}

async function pick(page, tab, label, opts) {
  const state = await waitList(page, s => { assertRows(s, tab, { allowEmpty: true }); activeChip(s); return s; });
  if (activeChip(state) !== label) await click(page, header(page).getByText(label, { exact: true }));
  return settled(page, s => {
    assertRows(s, tab, opts);
    assert.equal(activeChip(s), label, `${tab}：「${label}」未选中`);
  });
}

const sortIcon = (page, key, part) => header(page).locator(`[data-testid="list-column-${key}"] svg`).nth(part);

async function cycle(page, tab, key, part, order) {
  await click(page, sortIcon(page, key, part));
  const want = order ? `${key}:${part}:${order}` : defaultSort(tab);
  return settled(page, s => {
    assertRows(s, tab);
    assert.equal(sortState(s), want, `${tab} ${key}：排序箭头不符`);
    if (order) assertSorted(s.rows, key, order, part);
  });
}

async function restoreSort(page, tab, want) {
  for (let i = 0; i < 4; i += 1) {
    const now = sortState(await open(page, tab));
    if (now === want) return want || '默认排序';
    const target = (want && (now === defaultSort(tab) || now.startsWith(want.replace(/:\w+$/, ':')))) ? want : now;
    const [key, part] = target.split(':');
    await click(page, sortIcon(page, key, Number(part)));
    await waitList(page, s => assert.notEqual(sortState(s), now, '排序未切换'));
  }
  const now = sortState(await open(page, tab));
  assert.equal(now, want, `${tab}：无法恢复排序 ${want || '默认'}`);
  return want || '默认排序';
}

const timeOptions = page => visible(page, 'market.home.time-option');

async function openTime(page) {
  await click(page, visible(page, 'market.home.time'));
  await timeOptions(page).first().waitFor({ state: 'visible', timeout });
  return (await timeOptions(page).allInnerTexts()).map(v => v.trim());
}

async function setTime(page, value) {
  if ((await read(page)).time !== value) {
    await openTime(page);
    await click(page, timeOptions(page).filter({ hasText: new RegExp(`^${value}$`) }));
    await timeOptions(page).first().waitFor({ state: 'hidden', timeout });
  }
  return waitList(page, s => {
    assertRows(s, '热门', { allowEmpty: true });
    assert.equal(s.time, value, '时间筛选未切换');
    const columns = s.columns.flatMap(c => c.labels).map(simplify).join('、');
    assert.equal(columns, expectedColumns.热门.replaceAll('{t}', value), '表头时间前缀未同步');
    return s;
  });
}

async function setNetwork(page, id) {
  const now = await read(page);
  if (!now.networks.find(n => n.id === id)?.on) {
    assert.match(id, /^[\w-]+$/, '热门筛选网络 ID 不合法');
    const control = foreground(page, 'market.home.network');
    const quick = control.getByTestId(`market-network-${id}`).filter({ visible: true });
    if (await quick.count()) {
      await click(page, quick);
    } else {
      // The selected chain is appended to the shortcuts and can disappear as soon as it is deselected.
      const more = control.locator('xpath=.//*[local-name()="use" and contains(@href,"ChevronDownSmallOutline")]/ancestor::*[local-name()="svg"][1]').filter({ visible: true });
      await click(page, more);
      const option = page.getByTestId(`select-item-${id}`).filter({ visible: true });
      try {
        await click(page, option);
        await option.waitFor({ state: 'hidden', timeout });
      } catch (error) {
        const expanded = control.locator('svg:has(use[href*="ChevronTopSmallOutline"])').filter({ visible: true });
        if (await expanded.count() === 1) await click(page, expanded);
        throw error;
      }
    }
  }
  return settled(page, s => assertNetwork(s, id));
}

async function openDetail(page, tab, row) {
  await guard(page);
  const key = Object.keys(row.cells).find(k => k !== 'star' && !/name|company/.test(k));
  await click(page, rowOf(page, tab, row).locator(`[data-column-key="${key}"]`));
  return waitDetail(page, s => assertDetail(s, tab, row));
}

const onHome = page => /^\/market\/?$/.test(new URL(page.url()).pathname);

async function goHome(page) {
  await guard(page);
  if (onHome(page)) return;
  if (/^\/perps/.test(new URL(page.url()).pathname)) {
    await sidebar(page, 'market').click({ timeout });
  } else {
    assert.match(new URL(page.url()).pathname, /^\/market\//, `停在意外页面 ${page.url()}`);
    // Covered copies of the back button keep their size; only one takes hits.
    const index = await waitFor(page, css => [...document.querySelectorAll(css)].flatMap((el, i) => {
      const r = el.getBoundingClientRect();
      return r.width && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? [i] : [];
    }), detailDom.back, hits => { assert.equal(hits.length, 1, '未找到唯一可点击的返回按钮'); return hits[0]; });
    await page.locator(detailDom.back).nth(index).click({ timeout });
  }
  await page.waitForURL(url => /^\/market\/?$/.test(url.pathname), { timeout, waitUntil: 'commit' });
  await park(page);
}

async function scrollBy(page, dy) {
  const box = await header(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 120);
  await page.mouse.wheel(0, dy);
}

// Start at the top even if the previous renderer or test left the list scrolled down.
async function findListRows(page, tab, accept, limit = 1) {
  const check = s => assertRows(s, tab);
  await waitList(page, check);
  await read(page, 0);
  let state = await settled(page, s => { check(s); assert.ok(s.top <= 1, '列表未恢复到顶部'); });
  const matches = new Map();
  for (let i = 0; i < 80; i++) {
    for (const row of state.rows) {
      if (row.inView && !matches.has(row.key) && accept(row, [...matches.values()])) matches.set(row.key, row);
      if (matches.size === limit) return [...matches.values()];
    }
    if (state.top >= state.max - 1) return [...matches.values()];
    const previous = state.top;
    await read(page, Math.min(state.max, previous + 250));
    state = await settled(page, s => { check(s); assert.ok(s.top > previous || s.top >= s.max - 1, '列表未向下滚动'); });
  }
  throw new Error(`${tab}：列表遍历超出上限`);
}

async function revealListRow(page, tab, keyMatches) {
  const [row] = await findListRows(page, tab, keyMatches);
  assert.ok(row, `${tab}：完整扫描后未找到目标行`);
  return row;
}

function isUnstarredNative(row, watchKeys) {
  const [symbol, name] = nameOf(row);
  return row.star === false && !watchKeys.includes(row.key) && /^[A-Z][A-Z0-9]{1,14}$/.test(symbol ?? '') &&
    Boolean(name) && row.key === `asset:${symbol.toLowerCase()}`;
}

// The list is virtualised, so walk it to collect every key.
async function allKeys(page, tab) {
  let state = await open(page, tab, { allowEmpty: true });
  const keys = new Map();
  let complete = false;
  for (let i = 0; i < 60; i += 1) {
    for (const row of state.rows) keys.set(row.index, row.key);
    if (state.top >= state.max - 1) { complete = true; break; }
    // Short lists render every row at once, so there is nothing more to collect.
    const last = state.rows.at(-1);
    if (last && keys.size === last.index + 1 && state.bodyHeight > 0 && state.bodyHeight < (last.index + 2) * last.height) {
      complete = true;
      break;
    }
    const next = state.top + 500;
    const from = state.top;
    await read(page, next);
    // A list that is still refreshing may snap back; scroll again instead of waiting on the stale offset.
    state = await settled(page, s => {
      assertRows(s, tab);
      if (s.top <= from + 1 && s.top < s.max - 1) {
        read(page, next).catch(() => {});
        assert.fail('列表未滚动');
      }
    });
  }
  await read(page, 0);
  const list = [...keys.keys()].sort((a, b) => a - b);
  assert.ok(complete && list.every((v, i) => v === i), `${tab}：未能读全列表`);
  return list.map(i => keys.get(i));
}

const isRecommend = state => /(添加|新增).*代[币幣]/.test(state?.add ?? '');

async function watchlist(page) {
  await select(page, '自选');
  await park(page);
  const state = await waitList(page, s => {
    if (isRecommend(s) && !s.rows.length) return s;
    return assertRows(s, '自选', { allowEmpty: true });
  });
  if (isRecommend(state) && !state.rows.length) return { keys: [], chip: null };
  const chip = activeChip(state);
  try {
    await pick(page, '自选', chipNamed(state, '全部'));
    return { keys: await allKeys(page, '自选'), chip };
  } catch (error) {
    if (chip && chip !== '全部') await pick(page, '自选', chip, { allowEmpty: true }).catch(() => {});
    throw error;
  }
}

async function waitWatchlist(page, expected) {
  const end = Date.now() + timeout;
  for (;;) {
    const { keys } = await watchlist(page);
    try { return assertWatchlist(keys, expected); } catch (error) { if (Date.now() > end) throw error; }
    await delay(500);
  }
}

const searchModal = page => visible(page, 'global.modal.container');
const searchInput = page => searchModal(page).locator(selector('global.universal-search.input')).filter({ visible: true });

async function closeSearch(page) {
  await assertNoSearchApproval(page);
  if (!await searchModal(page).count()) return;
  assert.equal(await searchInput(page).count(), 1, '当前非本次搜索弹窗');
  await page.keyboard.press('Escape');
  await searchModal(page).waitFor({ state: 'hidden', timeout });
}

async function searchStar(page, row, want, { preflight = false } = {}) {
  const [symbol, name] = nameOf(row);
  await guard(page);
  await visible(page, 'global.home-header-search-btn').click({ timeout });
  await searchInput(page).waitFor({ state: 'visible', timeout });
  try {
    await searchFor(page, searchInput(page), symbol, hit => {
      assert.equal(starOn(hit.star), want, `搜索结果中 ${symbol} 的收藏状态不符`);
    }, { selectRow: state => exactNativeSearchRow(state, symbol, name), settleFirst: preflight });
    return `${symbol} ${want ? '已收藏' : '未收藏'}`;
  } finally {
    await closeSearch(page);
  }
}

const rowStar = (page, tab, row, want) => waitList(page, s => {
  const now = assertRows(s, tab).rows.find(r => r.key === row.key);
  assert.ok(now, `${tab}：找不到 ${symbolOf(row)}`);
  assert.equal(now.star, want, `${tab}：${symbolOf(row)} 星标状态不符`);
  return now;
});

// ── Flows ────────────────────────────────────────────────────

export function homeFlows(screenshotDir) {
  // Each flow records what it changed in `undo`; undo runs in reverse even on failure.
  const flow = (id, body) => async page => {
    const t = createStepTracker(id);
    const step = (name, fn) => safeStep(page, t, name, fn, screenshotDir);
    const must = async (name, fn) => {
      let value;
      if (!await step(name, async () => { value = await fn(); return typeof value === 'string' ? value : value?.detail ?? ''; })) {
        throw Object.assign(new Error(name), { stopped: true });
      }
      return value;
    };
    const undo = [];
    let initial;
    if (!await step('前置：进入 Market 并记录初始标签', async () => (initial = await enter(page)))) return t.result();
    try {
      await body({ page, step, must, undo, initial });
    } catch (error) {
      if (error.fatal) return t.result();
      if (!error.stopped) t.add('执行中断', 'failed', error.message);
    }
    for (const [name, fn, done] of undo.reverse()) {
      if (done?.()) continue;
      if (!await step(`恢复：${name}`, fn)) return t.result();
    }
    await step(`恢复：回到${initial}`, async () => {
      await goHome(page);
      await select(page, initial);
      await read(page, 0);
      return initial;
    });
    return t.result();
  };

  // Independent groups: a failed group does not hide the others, but its state is restored first.
  const group = async (ctx, body) => {
    const mark = ctx.undo.length;
    try { await body(); } catch (error) {
      if (!error.stopped) await ctx.step('执行中断', () => { throw error; });
    }
    while (ctx.undo.length > mark) {
      const [name, fn, done] = ctx.undo.pop();
      if (done?.()) continue;
      if (!await ctx.step(`恢复：${name}`, fn)) throw Object.assign(new Error(name), { stopped: true, fatal: true });
    }
  };

  const keepChip = async (ctx, tab, state) => {
    const chip = activeChip(state);
    ctx.undo.push([`${tab}筛选「${chip}」`, async () => { await goHome(ctx.page); await open(ctx.page, tab, { allowEmpty: true }); await pick(ctx.page, tab, chip, { allowEmpty: true }); return chip; }]);
    return chip;
  };
  const keepSort = (ctx, tab, state) => {
    const sort = sortState(state);
    ctx.undo.push([`${tab}排序`, async () => { await goHome(ctx.page); return restoreSort(ctx.page, tab, sort); }]);
    return sort;
  };
  const keepHome = ctx => ctx.undo.push(['离开详情页', async () => { await goHome(ctx.page); return '首页'; }, () => onHome(ctx.page)]);

  return { flow, group, keepHome, keepChip, keepSort };
}

export function desktopHomeActions(screenshotDir) {
  const { flow, group, keepHome, keepChip, keepSort } = homeFlows(screenshotDir);

  const trending = flow('MARKET-HOME-003', async ({ page, must, undo }) => {
    const start = await must('进入热门列表', async () => {
      const s = await open(page, '热门', { allowEmpty: true });
      assert.ok(s.networks.length >= 5, `快捷网络不足 4 个：${s.networks.length - 1}`);
      assert.equal(s.networks.filter(n => n.on).length, 1, '无法确认选中的网络');
      return { ...s, detail: `${s.time}｜${s.networks.find(n => n.on).id}` };
    });
    const network = start.networks.find(n => n.on).id;
    undo.push(['热门时间与网络筛选', async () => {
      if (await timeOptions(page).count()) {
        await page.keyboard.press('Escape');
        await timeOptions(page).first().waitFor({ state: 'hidden', timeout });
      }
      await open(page, '热门', { allowEmpty: true });
      await setTime(page, start.time);
      await setNetwork(page, network);
      return `${start.time}｜${network}`;
    }]);
    const ranges = ['5m', '1h', '4h', '24h'];
    await must('展开时间筛选并核对选项', async () => {
      const options = await openTime(page);
      assert.deepEqual(options, ranges, '时间选项不符');
      await click(page, timeOptions(page).filter({ hasText: new RegExp(`^${start.time}$`) }));
      await timeOptions(page).first().waitFor({ state: 'hidden', timeout });
      return options.join('、');
    });
    for (const value of ranges.filter(v => v !== start.time)) {
      await must(`切换到 ${value}，表头同步`, async () => {
        const s = await setTime(page, value);
        return s.columns.flatMap(c => c.labels).filter(l => l.startsWith(value)).join('、');
      });
    }
    await must('切回原时间', async () => (await setTime(page, start.time)).time);
    const all = start.networks[0].id;
    const targets = start.networks.slice(1).map(n => n.id).filter(id => id !== network).slice(0, 2);
    for (const id of targets) {
      await must(`筛选网络 ${id}`, async () => {
        const s = await setNetwork(page, id);
        return s.rows.length ? `${s.rows.length} 行均属于 ${id}` : s.empty;
      });
    }
    await must('切回全部网络', async () => `${(await setNetwork(page, all)).rows.length} 行`);
  });

  const filters = flow('MARKET-HOME-004', async ctx => {
    const { page, must } = ctx;
    const count = s => s.rows.length ? `${s.rows.length} 行：${s.rows.slice(0, 4).map(r => nameOf(r)[0]).join('、')}` : s.empty;
    const pair = async (tab, base, [a, b], check = () => {}) => {
      const s = await must(`进入${tab}列表`, async () => { const s = await open(page, tab); return { ...s, detail: activeChip(s) }; });
      await keepChip(ctx, tab, s);
      const pickNamed = async name => { const r = await pick(page, tab, chipNamed(s, name)); r.rows.forEach(check); return r; };
      const first = await must(`${tab}筛选「${a}」`, async () => { const r = await pickNamed(a); return { ...r, detail: count(r) }; });
      await must(`${tab}筛选「${b}」，与「${a}」不混排`, async () => {
        const r = await pickNamed(b);
        assertDisjoint(first.rows, r.rows, `${a}/${b}`);
        return count(r);
      });
      await must(`${tab}切回「${base}」`, async () => count(await pickNamed(base)));
    };
    await group(ctx, () => pair('合约', '热门', ['加密货币', '股票'], assertPerpRow));
    await group(ctx, () => pair('主流币', '全部', ['公链', 'DeFi 与基础设施']));
    await group(ctx, async () => {
      const s = await must('进入股票列表', async () => { const s = await open(page, '股票'); return { ...s, detail: activeChip(s) }; });
      await keepChip(ctx, '股票', s);
      const [base, ...rest] = s.chips.map(c => c.label);
      assert.ok(rest.length, '股票缺少分类');
      const all = await pick(page, '股票', base);
      await must(`股票筛选「${rest[0]}」`, async () => {
        await pick(page, '股票', rest[0]);
        return count(await settled(page, now => {
          assertRows(now, '股票');
          assert.notDeepEqual(now.rows.map(x => x.key), all.rows.map(x => x.key), '切换分类后列表未变化');
        }));
      });
    });
    await group(ctx, async () => {
      const w = await must('读取全部自选', async () => { const w = await watchlist(page); return { ...w, detail: `${w.keys.length} 项` }; });
      if (!w.chip) return ctx.step('自选无收藏，推荐页没有二级筛选', async () => '推荐添加入口');
      ctx.undo.push([`自选筛选「${w.chip}」`, async () => { await open(page, '自选', { allowEmpty: true }); await pick(page, '自选', w.chip, { allowEmpty: true }); return w.chip; }]);
      const s = await read(page);
      for (const name of ['加密货币', '股票', '合约']) {
        await must(`自选筛选「${name}」`, async () => {
          const want = w.keys.filter(k => kind(k) === name);
          await pick(page, '自选', chipNamed(s, name), { allowEmpty: true });
          await settled(page, now => {
            assertRows(now, '自选', { allowEmpty: true });
            assert.deepEqual(now.rows.map(r => r.key), want.slice(0, now.rows.length), `${name}分组内容不符`);
            assert.equal(now.rows.length === 0, want.length === 0, `${name}分组空态不符`);
          });
          return want.length ? assertWatchlist(await allKeys(page, '自选'), want) : '暂无数据';
        });
      }
    });
  });

  const sorting = flow('MARKET-HOME-005', async ctx => {
    const { page, must, step } = ctx;
    for (const [tab, [[a, pa], [b, pb]]] of Object.entries(sortPlan)) {
      await group(ctx, async () => {
        const s = await must(`${tab}：核对可排序列`, async () => {
          const s = await open(page, tab);
          assert.deepEqual(s.columns.flatMap(c => c.sorts.map(() => c.key)), sortable[tab], `${tab}可排序列不符`);
          return { ...s, detail: sortable[tab].join('、') };
        });
        keepSort(ctx, tab, s);
        await restoreSort(page, tab, defaultSort(tab));
        const label = (k, p) => s.columns.find(c => c.key === k).labels[p].replace(/^\/\s*/, '');
        await must(`${tab}：${label(a, pa)}降序`, async () => assertSorted((await cycle(page, tab, a, pa, 'desc')).rows, a, 'desc', pa));
        await must(`${tab}：${label(a, pa)}升序`, async () => assertSorted((await cycle(page, tab, a, pa, 'asc')).rows, a, 'asc', pa));
        await must(`${tab}：${label(a, pa)}恢复默认`, async () => (await cycle(page, tab, a, pa, ''), '箭头复位'));
        await must(`${tab}：切换排序列后前一列复位`, async () => {
          await cycle(page, tab, a, pa, 'desc');
          const r = await cycle(page, tab, b, pb, 'desc');
          return `${label(b, pb)} ${assertSorted(r.rows, b, 'desc', pb)}`;
        });
      });
    }
    await group(ctx, async () => {
      const s = await must('主流币：准备滚动', async () => {
        const s = await open(page, '主流币');
        await keepChip(ctx, '主流币', s);
        const all = await pick(page, '主流币', chipNamed(s, '全部'));
        assert.ok(all.max > 300, '列表不足以滚动');
        return { ...all, detail: `可滚动 ${Math.round(all.max)}px` };
      });
      const firstSeen = st => st.rows.find(r => r.inView)?.index ?? -1;
      await must('主流币：向下滚动', async () => {
        await scrollBy(page, 900);
        const r = await settled(page, now => { assertRows(now, '主流币'); assert.ok(firstSeen(now) > firstSeen(s) + 3, '滚动后未出现后续行'); });
        return `首个可见行 ${firstSeen(s) + 1} → ${firstSeen(r) + 1}`;
      });
      await must('主流币：向上滚回顶部', async () => {
        await scrollBy(page, -1500);
        await settled(page, now => { assertRows(now, '主流币'); assert.ok(now.top <= 1 && firstSeen(now) === 0, `未回到顶部：${now.top}`); });
        return '已回到第 1 行';
      });
    });
    await group(ctx, async () => {
      const s = await must('股票：准备分页', async () => {
        const s = await open(page, '股票');
        await keepChip(ctx, '股票', s);
        const all = await pick(page, '股票', s.chips[0].label);
        keepSort(ctx, '股票', all);
        return { ...all, detail: `列表高 ${Math.round(all.bodyHeight)}px` };
      });
      await step('股票：滚到底部加载更多且无重复', async () => {
        await read(page, 'end');
        const before = await read(page);
        await scrollBy(page, 400);
        const r = await settled(page, now => { assertRows(now, '股票'); assert.ok(now.bodyHeight > s.bodyHeight + 1, '滚到底部后未加载更多'); });
        await read(page, 'end');
        const end = await settled(page, now => assertRows(now, '股票'));
        const last = before.rows.at(-1).index;
        assert.ok(end.rows.at(-1).index > last, '未出现新加载的行');
        const known = new Map(before.rows.map(x => [x.key, x.index]));
        for (const x of end.rows) if (known.has(x.key)) assert.equal(x.index, known.get(x.key), `${symbolOf(x)} 重复出现`);
        await read(page, 0);
        return `列表高 ${Math.round(s.bodyHeight)} → ${Math.round(r.bodyHeight)}px`;
      });
    });
  });

  const details = flow('MARKET-HOME-006', async ctx => {
    const { page, must } = ctx;
    const back = async (tab, check) => {
      await goHome(page);
      return settled(page, s => { assertRows(s, tab); check?.(s); });
    };
    await group(ctx, async () => {
      const s = await must('主流币：选择公链分类', async () => {
        const s = await open(page, '主流币');
        await keepChip(ctx, '主流币', s);
        const r = await pick(page, '主流币', chipNamed(s, '公链'));
        return { ...r, detail: activeChip(r) };
      });
      keepHome(ctx);
      await must('主流币：进入详情', () => openDetail(page, '主流币', s.rows[0]));
      await must('主流币：返回后保留筛选', async () => activeChip(await back('主流币', now => assert.equal(activeChip(now), activeChip(s), '返回后筛选丢失'))));
    });
    await group(ctx, async () => {
      const s = await must('热门：按成交额降序', async () => {
        const s = await open(page, '热门');
        keepSort(ctx, '热门', s);
        await restoreSort(page, '热门', 'turnover:0:desc');
        const now = await settled(page, x => assertRows(x, '热门'));
        return { ...now, detail: assertSorted(now.rows, 'turnover', 'desc') };
      });
      const row = s.rows.find(r => r.inView && /:0$/.test(r.key) && r.key.split(':')[1]);
      assert.ok(row, '热门列表没有可见的合约代币');
      keepHome(ctx);
      await must('热门：进入详情', () => openDetail(page, '热门', row));
      await must('热门：返回后保留排序', async () => assertSorted((await back('热门', now => assert.equal(sortState(now), 'turnover:0:desc', '返回后排序丢失'))).rows, 'turnover', 'desc'));
    });
    for (const tab of ['股票', '合约']) {
      await group(ctx, async () => {
        const s = await must(`进入${tab}列表`, async () => { const s = await open(page, tab); return { ...s, detail: activeChip(s) }; });
        keepHome(ctx);
        await must(`${tab}：进入${tab === '合约' ? '交易页' : '详情'}`, () => openDetail(page, tab, s.rows[0]));
        await must(`${tab}：返回后保留标签和筛选`, async () => activeChip(await back(tab, now => assert.equal(activeChip(now), activeChip(s), '返回后筛选丢失'))));
      });
    }
  });

  const favorite = flow('MARKET-HOME-007', async ctx => {
    const { page, must, undo } = ctx;
    const w = await must('记录原自选集合', async () => { const w = await watchlist(page); return { ...w, detail: `${w.keys.length} 项` }; });
    if (w.chip) undo.push([`自选筛选「${w.chip}」`, async () => { await open(page, '自选', { allowEmpty: true }); await pick(page, '自选', w.chip, { allowEmpty: true }); return w.chip; }]);
    const { row, symbol } = await must('选择列表和搜索都可确认的未收藏主流币', async () => {
      const s = await open(page, '主流币');
      await keepChip(ctx, '主流币', s);
      await pick(page, '主流币', chipNamed(s, '全部'));
      const candidates = await findListRows(page, '主流币', r => isUnstarredNative(r, w.keys), 10);
      const rejected = [];
      for (const row of candidates) {
        const [symbol, name] = nameOf(row);
        try {
          await searchStar(page, row, false, { preflight: true });
          await revealListRow(page, '主流币', candidate => candidate.key === row.key);
          return { row, symbol, detail: `${symbol} ${name}／搜索确认为未收藏` };
        } catch (error) {
          if (error.code !== 'ERR_ASSERTION' || !/主流币命中 [0-9]+ 条/.test(error.message)) throw error;
          rejected.push(`${symbol}：${error.actual} 条`);
        }
      }
      return { detail: `SKIP: 没有可从全局搜索唯一识别的未收藏主流币样本${rejected.length ? `（${rejected.join('、')}）` : ''}` };
    });
    if (!row) return;
    const star = rowOf(page, '主流币', row).locator(dom.star);
    const detailStar = want => waitDetail(page, s => { assertDetail(s, '主流币', row); assert.equal(starOn(s.star), want, `详情页 ${symbol} 收藏状态不符`); return `${symbol} ${want ? '已收藏' : '未收藏'}`; });
    undo.push(['原自选集合', async () => {
      await closeSearch(page);
      await goHome(page);
      await open(page, '主流币');
      const now = await revealListRow(page, '主流币', r => r.key === row.key);
      assert.ok(now && now.star !== null, `找不到 ${symbol} 的星标，无法确认已取消收藏`);
      if (now.star) {
        await click(page, star);
        await rowStar(page, '主流币', row, false);
      }
      return waitWatchlist(page, w.keys);
    }]);
    await must(`在列表收藏 ${symbol}`, async () => {
      await click(page, star);
      await rowStar(page, '主流币', row, true);
      assert.ok(onHome(page), '点击星标误入详情页');
      return '星标已点亮，停留在列表';
    });
    await must('自选新增 1 项', () => waitWatchlist(page, [row.key, ...w.keys]));
    await must('搜索结果同步为已收藏', () => searchStar(page, row, true));
    await must('详情页同步为已收藏', async () => {
      await open(page, '主流币');
      await revealListRow(page, '主流币', r => r.key === row.key);
      await openDetail(page, '主流币', row);
      return detailStar(true);
    });
    await must(`在详情页取消收藏 ${symbol}`, async () => {
      await click(page, foreground(page, 'market.market-detail-page').locator(detailDom.star).filter({ visible: true }));
      return detailStar(false);
    });
    await must('列表同步为未收藏', async () => {
      await goHome(page);
      await revealListRow(page, '主流币', r => r.key === row.key);
      await rowStar(page, '主流币', row, false);
      return `${symbol} 未收藏`;
    });
    await must('自选移除 1 项', () => waitWatchlist(page, w.keys));
    await must('搜索结果同步为未收藏', () => searchStar(page, row, false));
  });

  return { trending, filters, sorting, details, favorite };
}

export {
  allKeys, chipNamed, click, cycle, findListRows, goHome, isRecommend, isUnstarredNative, kind, nameOf, onHome, open, openDetail, park, pick, read, revealListRow,
  restoreSort, rowOf, rowStar, setNetwork, settled, sortable, sortPlan, symbolOf, waitDetail, waitList, waitWatchlist, watchlist,
};
