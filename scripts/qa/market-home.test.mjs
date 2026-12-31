import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mustStopAfterResult } from '../../src/tests/helpers/execution-policy.mjs';
import {
  assertCards, assertLayout, assertPanel, assertSearch, assertSearchCleared, desktopHomeSmoke,
  exactNativeSearchRow, readMarketHome, readSearch, selectedTab,
} from '../../src/tests/shared/market/desktop-home.mjs';
import {
  assertAnchored, assertAssetDetail, assertBanner, assertBannerDetail, assertNews, assertStrip, bannerRow, missingPreview,
} from '../../src/tests/shared/market/desktop-home-featured.mjs';
import {
  activeChip, assertDetail, assertDisjoint, assertNetwork, assertPerpRow, assertRows, assertSorted,
  assertWatchlist, isUnstarredNative, parseNumber, sortState, starOn,
} from '../../src/tests/shared/market/desktop-home-actions.mjs';
import { assertShareClipboard, detailAssetKey, withClipboard } from '../../src/tests/shared/market/desktop-detail.mjs';

test('native favorites use live rows without reusing an existing favorite or a same-symbol contract', () => {
  const row = { key: 'asset:avax', star: false, cells: { name: ['AVAX', 'Avalanche'] } };
  assert.equal(isUnstarredNative(row, ['asset:btc', 'asset:eth', 'asset:sol']), true);
  assert.equal(isUnstarredNative(row, ['asset:avax']), false);
  assert.equal(isUnstarredNative({ ...row, star: true }, []), false);
  assert.equal(isUnstarredNative({ ...row, star: null }, []), false);
  assert.equal(isUnstarredNative({ ...row, key: 'evm--43114:0xabc:0' }, []), false);
  assert.equal(isUnstarredNative({ ...row, cells: { name: ['AVAX'] } }, []), false);
});

const tabs = ['自选', '热门', '股票', '主流币', '合约'];
const header = {
  自选: ['全部、加密货币、股票、合约', '#、名称、价格、24h 涨跌、24h 成交额'],
  热门: ['', '#、名称/创建时长、市值、/ 价格、1h 涨跌、流动性、1h 交易数、1h 成交额'],
  股票: ['全部、AI 科技、ETF', '#、公司、价格、涨跌、市值、成交额、当日价格范围'],
  主流币: ['全部、公链、DeFi 与基础设施', '#、名称、价格、24h 涨跌、7d 涨跌、市值、24h 成交额、24 小时价格范围'],
  合约: ['热门、新上架、加密货币、股票、贵金属、指数、大宗商品、外汇、Pre-IPO、预上线、ETFs',
    '#、名称、价格、24h 涨跌、资金费率、24h 成交额、合约持仓量'],
};
function snapshot(tab = '热门') {
  return {
    labels: tabs.map(label => ({ label, weight: tab === label ? 600 : 500 })),
    panels: [{ tab, cells: ['BTC', '$91,234.56', '-1.25%'] }],
    filters: header[tab][0].split('、').filter(Boolean), columns: header[tab][1].split('、'), time: '1h', network: true,
    placeholder: '搜索任何内容', shortcut: '⌘K',
    news: ['英伟达季度营收', 'NVDA', '10x', '$140.42', '-1.08%'],
    hasNext: true, next: true, hasPrev: false, prev: false, menuActive: true,
    cards: [{ title: '科技龙头', rows: ['AAPL', 'MSFT', 'NVDA'].map(name => [name, '$23.44', '+1.2%']) }],
  };
}

test('Desktop Market commands use the registered cases; invalid IDs fail before connection', async () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
  for (const [command, file, prefix, count] of [
    ['smoke', 'home', 'HOME', 9],
    ['search', 'search', 'SEARCH', 8],
    ['favorite', 'favorite', 'FAV', 7],
    ['chart', 'chart', 'CHART', 12],
    ['detail', 'detail', 'DETAIL', 19],
  ]) {
    const path = `src/tests/desktop/market/${file}.test.mjs`;
    assert.equal(scripts[`test:market:${command}`], `node --env-file-if-exists=.env ${path}`);
    const { testCases, run } = await import(`../../${path}`);
    const ids = Array.from({ length: count }, (_, i) => `MARKET-${prefix}-${String(i + 1).padStart(3, '0')}`);
    assert.deepEqual(testCases.map(tc => tc.id), ids);
    assert.ok(testCases.every(tc => typeof tc.fn === 'function'));
    await assert.rejects(run([`MARKET-${prefix}-000`]), /编号/);
    await assert.rejects(run([ids[0], ids[0]]), /重复/);
  }
});

test('only main labels count; duplicate, missing and ambiguous active labels fail', () => {
  const s = snapshot();
  assert.equal(selectedTab(s), '热门');
  assert.throws(() => selectedTab({ ...s, labels: s.labels.filter(x => x.label !== '主流币') }), /主流币/);
  assert.throws(() => selectedTab({ ...s, labels: [...s.labels, { label: '現貨' }] }), /现货/);
  assert.throws(() => selectedTab({ ...s, labels: [...s.labels, s.labels[2]] }), /股票/);
  s.labels[0].weight = 600;
  assert.throws(() => selectedTab(s), /唯一选中/);
});

test('a literal dollar in a ticker cannot substitute for the price or the name', () => {
  const s = snapshot('股票');
  s.cards[0].rows = [['$WIF', '$0.1209', '+10.49%'], ['$BANANA', '$0.005211', '+7.99%'], ['1INCH', '$1', '0%']];
  assert.match(assertLayout(s), /股票/);
  assert.match(assertPanel(s, '股票'), /当日价格范围/);
  s.columns[5] = '市盈率';
  assert.throws(() => assertPanel(s, '股票'), /股票表头不符/);
  s.cards[0].rows[0] = ['$WIF', '+10.49%'];
  assert.throws(() => assertLayout(s), /USD/);
  s.cards[0].rows[0] = ['$1.5M', '$0.1209', '+10.49%'];
  assert.throws(() => assertLayout(s), /名称/);
});

test('an unrelated quote, stale panel, incomplete card or wrong filters cannot pass', () => {
  assert.match(assertLayout(snapshot()), /板块/);
  for (const tab of tabs) assertPanel(snapshot(tab), tab);
  const s = snapshot();
  assert.throws(() => assertPanel({ ...s, panels: snapshot('股票').panels }, '热门'), /旧列表/);
  assert.throws(() => assertPanel({ ...s, panels: [...s.panels, ...snapshot('合约').panels] }, '热门'), /旧列表/);
  assert.throws(() => assertPanel({ ...s, network: false }, '热门'), /网络/);
  assert.throws(() => assertPanel({ ...s, time: '24h' }, '热门'), /热门表头不符/);
  assert.throws(() => assertPanel({ ...snapshot('主流币'), columns: snapshot('股票').columns }, '主流币'), /表头不符/);
  assert.throws(() => assertPanel({ ...snapshot('股票'), filters: ['全部'] }, '股票'), /二级筛选/);
  assert.throws(() => assertPanel({ ...snapshot('自选'), filters: ['全部', '现货', '合约'] }, '自选'), /二级筛选/);
  const perps = snapshot('合约');
  assert.throws(() => assertPanel({ ...perps, filters: perps.filters.filter(f => f !== '预上线') }, '合约'), /二级筛选/);
  assert.throws(() => assertPanel({ ...perps, columns: perps.columns.toReversed() }, '合约'), /表头不符/);
  assert.match(assertPanel({ ...s, columns: '#、名稱/建立時長、市值、/ 價格、1h 漲跌、流動性、1h 交易數、1h 成交額'.split('、') }, '热门'), /热门/);
  assert.equal(assertPanel({ ...snapshot('自选'), panels: [], add: '新增 8 個代幣' }, '自选'), '自选推荐添加入口');
  for (const cells of [[], ['BTC', '-1%'], ['BTC', '¥1.00', '-1%'], ['BTC', '$1'], ['$1', '1%']]) {
    assert.throws(() => assertLayout({ ...s, panels: [{ tab: '热门', cells }] }), /缺少/);
  }
  s.cards[0].rows.pop();
  assert.throws(() => assertLayout(s), /3 行/);
  assert.throws(() => assertPanel({ ...s, panels: [], add: '添加 3 个代币' }, '热门'), /列表/);
});

test('layout requires news and the paging arrow for each reachable direction', () => {
  const s = snapshot();
  assert.throws(() => assertLayout({ ...s, news: [] }), /资讯/);
  assert.throws(() => assertLayout({ ...s, news: ['仅标题'] }), /USD/);
  assert.throws(() => assertLayout({ ...s, next: false }), /右侧翻页/);
  assert.throws(() => assertLayout({ ...s, hasPrev: true }), /左侧翻页/);
  assert.match(assertLayout({ ...s, hasNext: false, next: false, hasPrev: true, prev: true }), /板块/);
});

// No browser or wallet: only implement the page operations the tab flow owns.
function fakePage(fail = []) {
  const clicks = [];
  let current = '主流币';
  const locator = {
    filter: () => locator, count: async () => 0, locator: () => locator,
    getByText(pattern) {
      const target = tabs.find(tab => pattern.test(tab));
      return { filter: () => ({ click: async () => {
        clicks.push(target);
        if (fail.includes(target)) throw new Error(`blocked: ${target}`);
        current = target;
      } }) };
    },
  };
  return {
    url: () => 'file:///index.html', locator: () => locator, clicks,
    evaluate: async fn => fn === readMarketHome ? snapshot(current) : 'file:///index.html',
  };
}

test('tab flow restores the original selection and stops dependent actions on failure', async () => {
  const page = fakePage();
  assert.equal((await desktopHomeSmoke().tabs(page)).status, 'passed');
  assert.deepEqual(page.clicks, [...tabs, '自选', '主流币']);
  for (const failures of [['股票'], ['股票', '主流币']]) {
    const blocked = fakePage(failures);
    const result = await desktopHomeSmoke().tabs(blocked);
    assert.deepEqual(blocked.clicks, ['自选', '热门', '股票', '主流币']);
    assert.equal(result.status, 'failed');
    assert.match(result.errors[0], /blocked: 股票/);
    assert.equal(mustStopAfterResult(result), failures.length === 2);
  }
});

test('search flow closes its own modal even after an input error, never dismisses a foreign prompt', async () => {
  const map = JSON.parse(readFileSync(new URL('../../shared/ui-semantic-map.json', import.meta.url))).elements;
  for (const mode of ['normal', 'input-error', 'foreign', 'menu']) {
    const page = fakePage();
    const keys = [];
    let open = false, value = '', left = 0;
    page.keyboard = { press: async key => { keys.push(key); open = false; } };
    page.evaluate = async fn => {
      if (fn === readSearch) return found(value.toUpperCase());
      if (fn !== readMarketHome) return 'file:///index.html';
      const s = { ...snapshot('主流币'), scrollLeft: left, menuActive: mode !== 'menu' };
      if (!left) return s;
      return { ...s, hasNext: false, next: false, hasPrev: true, prev: true, cards: [{ ...s.cards[0], title: '能源' }] };
    };
    page.locator = css => {
      const locator = {
        filter: () => locator, and: () => locator, locator: page.locator, getByText: () => locator,
        count: async () => {
          if (css === map['global.modal.container'].primary) return Number(open);
          if (css === map['global.universal-search.input'].primary) return Number(open && mode !== 'foreign');
          return 0;
        },
        waitFor: async ({ state }) => {
          assert.equal(await locator.count(), state === 'visible' ? 1 : 0);
        },
        click: async opts => {
          if (css === map['market.home.card-next'].primary) { left = 300; return; }
          if (css === map['market.home.card-prev'].primary) { left = 0; return; }
          if (css === map['global.universal-search.clear'].primary) { value = ''; return; }
          if (css !== map['global.home-header-search-btn'].primary) return assert.equal(opts.trial, true);
          keys.push('open');
          open = true;
        },
        inputValue: async () => value,
        pressSequentially: async text => {
          if (mode === 'input-error') throw Error('input lost');
          value = text;
        },
      };
      return locator;
    };
    const result = await desktopHomeSmoke().layout(page);
    assert.deepEqual(keys, { menu: [], foreign: ['open'] }[mode] ?? ['open', 'Escape']);
    assert.equal(result.status, mode === 'normal' ? 'passed' : 'failed');
    assert.equal(mustStopAfterResult(result), mode === 'foreign');
  }
});

const found = symbol => symbol
  ? { tabs: 3, text: '', rows: [{ cells: [symbol, 'Coin', '--', '$50,000.00', '+1.00%'] }] }
  : { tabs: 0, text: '最近搜索\n热门', rows: [{ cells: ['BTC', 'Bitcoin', '$50,000.00', '+1.00%'] }] };

test('search rejects the default list, a stale query and a non-native first row', () => {
  assert.equal(assertSearch(found('BTC'), 'BTC').cells[0], 'BTC');
  assert.throws(() => assertSearch(found(''), 'BTC'), /分类/);
  assert.throws(() => assertSearch(found('BTC'), 'ETH'), /首位/);
  assert.throws(() => assertSearch(found('cbBTC'), 'BTC'), /首位/);
  assert.throws(() => assertSearchCleared(found('BTC')), /清空/);
  assert.throws(() => assertCards({ ...snapshot(), prev: true }), /首页/);
});

test('home favorite sync ignores a same-name contract result and requires a real star', () => {
  const native = { cells: ['TRX', 'TRON', '$0.285', '+1.00%'], contract: false, star: '#onekey-StarOutline' };
  const wrapped = { ...native, contract: true, star: '#onekey-StarSolid' };
  assert.equal(exactNativeSearchRow({ tabs: 3, rows: [wrapped, native] }, 'TRX', 'TRON'), native);
  assert.throws(() => exactNativeSearchRow({ tabs: 3, rows: [wrapped] }, 'TRX', 'TRON'), /命中 0 条/);
  assert.throws(() => exactNativeSearchRow({ tabs: 3, rows: [{ ...native, star: '' }] }, 'TRX', 'TRON'), /收藏图标/);
});

const row = (key, cells = {}, index = 0) => ({ key, index, id: `market-token-row-${cells.name?.[0] ?? 'X'}`, cells: { name: ['X'], ...cells } });
const col = (...values) => values.map((v, i) => row(`k${i}`, { v: [v] }, i));

test('sorting compares raw values across units, signs and subscript prices', () => {
  assert.equal(parseNumber('$1.59B'), 1.59e9);
  assert.equal(parseNumber('-1,234.5%'), -1234.5);
  assert.equal(parseNumber('$0.0₅1234'), 0.000001234);
  assert.equal(parseNumber('abc'), null);
  assertSorted(col('$557.35M', '$1.59B', '$2T'), 'v', 'asc');
  assertSorted(col('+2%', '-1%', '-5%', '--'), 'v', 'desc');
  assert.throws(() => assertSorted(col('$1.59B', '$557.35M', '$2T'), 'v', 'asc'), /升序错误/);
  assert.throws(() => assertSorted(col('-1%', '-5%', '+2%'), 'v', 'asc'), /升序错误/);
  assert.throws(() => assertSorted(col('$3', '--', '$2', '$1'), 'v', 'desc'), /缺失值/);
  assert.throws(() => assertSorted(col('$3', 'n/a', '$1'), 'v', 'desc'), /无法解析/);
  assert.throws(() => sortState({ columns: [{ key: 'a', sorts: ['desc'] }, { key: 'b', sorts: ['asc'] }] }), /多列/);
});

test('filters reject foreign networks, mixed groups and ambiguous selection', () => {
  const list = (...keys) => ({ tab: '热门', panels: ['热门'], rows: keys.map((k, i) => row(k, {}, i)), empty: '',
    networks: [{ id: 'all', on: false }, { id: 'evm--1', on: true }] });
  assertNetwork(list('evm--1:0xa:0'), 'evm--1');
  assert.throws(() => assertNetwork(list('evm--1:0xa:0', 'evm--10:0xb:0'), 'evm--1'), /以外/);
  assert.throws(() => assertRows(list('a', 'a'), '热门'), /重复/);
  assert.throws(() => assertRows({ ...list(), empty: '暂无数据' }, '热门'), /没有数据/);
  assertRows({ ...list(), empty: '暂无数据' }, '热门', { allowEmpty: true });
  assert.throws(() => assertRows({ ...list(), empty: '加载失败' }, '热门', { allowEmpty: true }), /加载失败/);
  assert.throws(() => assertDisjoint([row('a')], [row('a')], 'A/B'), /混入/);
  assert.throws(() => activeChip({ chips: [{ label: 'a', on: true }, { label: 'b', on: true }] }), /唯一/);
  const perp = { name: ['BTC', '40x'], price: ['$1'], change24h: ['+1', '/', '+1.00%'], fundingRate: ['+0.0013%'], volume24h: ['$1M'], openInterest: ['$1M'] };
  assertPerpRow(row('perps:BTC', perp));
  assert.throws(() => assertPerpRow(row('perps:BTC', { ...perp, fundingRate: ['+0.01%'] })), /资金费率/);
});

test('detail must match the clicked asset and layout; watchlist compares exact sets', () => {
  const eth = row('asset:eth', { name: ['ETH', 'Ethereum'] });
  const page = { url: 'file:///market/token/eth?marketTokenId=eth', kinds: ['主流币'], title: ['ETH', 'Ethereum'], price: ['$1,600', '+1%'] };
  assert.match(assertDetail(page, '主流币', eth), /ETH/);
  assert.throws(() => assertDetail({ ...page, kinds: ['热门'] }, '主流币', eth), /布局/);
  assert.throws(() => assertDetail({ ...page, url: 'file:///market/token/eth?marketTokenId=btc' }, '主流币', eth), /标识/);
  const token = row('evm--1:0xabc:0', { name: ['LINK'] });
  assert.match(assertDetail({ ...page, kinds: ['热门'], title: ['LINK'], url: 'file:///market/token/eth/0xabc' }, '热门', token), /LINK/);
  assert.throws(() => assertDetail({ ...page, kinds: ['热门'], title: ['LINK'], url: 'file:///market/token/eth/0xdef' }, '热门', token), /地址/);
  assert.throws(() => assertDetail({ ...page, kinds: ['热门'], title: ['LINK'], url: 'file:///market/token/bsc/0xabc' }, '热门', token), /网络/);
  assert.throws(() => assertDetail({ ...page, kinds: ['热门'], title: ['LINK'], url: 'file:///market/token/eth/0xabc' }, '热门', row(':0xabc', { name: ['LINK'] })), /来源网络/);
  const nvda = row('perps:xyz:NVDA', { name: ['NVDA', '10x', 'xyz'] });
  assertDetail({ url: 'file:///perps', perp: ['NVDAUSDC', '永续', 'xyz'] }, '合约', nvda);
  assert.throws(() => assertDetail({ url: 'file:///perps', perp: ['BTCDUSDC'] }, '合约', row('perps:BTC', { name: ['BTC'] })), /交易对/);
  assert.equal(starOn('#onekey-StarSolid'), true);
  assert.throws(() => starOn(''), /星标/);
  assertWatchlist(['a', 'b'], ['a', 'b']);
  assert.throws(() => assertWatchlist(['b', 'a'], ['a', 'b']), /顺序/);
  assert.throws(() => assertWatchlist(['a'], ['a', 'b']), /顺序/);
});

test('highlights reject excess assets, wrong leverage, missed anchors and crossed assets', () => {
  const q = ['NVDA', '$136.67', '-2.46%'];
  const strip = items => ({ items, current: items[0] });
  assertStrip(strip([{ title: 'a', assets: [q] }]));
  assert.throws(() => assertStrip(strip([{ title: 'a', assets: [q, q, q] }])), /超过 2 个/);
  assert.throws(() => assertStrip(strip(Array(6).fill({ title: 'a', assets: [q] }))), /超过 5 条/);
  const asset = { key: 'stock:NVDA', cells: q, star: '#onekey-StarOutline' };
  const card = (index, extra) => ({ index, title: `t${index}`, time: '2 天', info: '', desc: 'd', full: 'd', fullHeight: 60, line: 20, toggle: '', offset: 40, assets: [asset], ...extra });
  const news = (...cards) => ({ open: true, modals: 1, title: '市场热点', close: true, disclaimer: true, top: 200, max: 900, cards });
  assertNews(news(card(0), card(1, { fullHeight: 80, toggle: '显示更多' })));
  assert.throws(() => assertNews(news(card(0, { toggle: '显示更多' }))), /展开入口/);
  assert.throws(() => assertNews(news(card(0, { fullHeight: 80 }))), /展开入口/);
  assert.throws(() => assertNews(news(card(0, { assets: Array(4).fill(asset) }))), /超过 3 个/);
  assert.throws(() => assertNews(news(card(0, { assets: [{ ...asset, key: 'perps:xyz:NVDA' }] }))), /杠杆/);
  const item = { index: 1, title: 't1', assets: [q] };
  assertAnchored(news(card(0), card(1)), item);
  assert.throws(() => assertAnchored(news(card(0), card(1, { offset: 300 })), item), /未定位/);
  assert.throws(() => assertAnchored(news(card(0), card(2)), item), /所点不符/);
  const page = { url: 'file:///market/stock/NVDA', kinds: ['股票'], title: ['英伟达', 'NVDA'], price: ['$140', '-2%'] };
  assertAssetDetail(page, asset);
  assert.throws(() => assertAssetDetail(page, { ...asset, key: 'perps:xyz:NVDA' }), /合约交易页/);
  assert.throws(() => assertAssetDetail({ ...page, url: 'file:///market/stock/AMD' }, asset), /代码/);
});

test('banner lists reject wrong tabs, mixed asset types and missing preview assets', () => {
  const col = (key, labels, sort = true) => ({ key, labels, sorts: sort ? [''] : [] });
  const columns = [col('company', ['#', '公司'], false), col('price', ['价格']), col('priceChange24hPercent', ['涨跌']),
    col('marketCap', ['市值']), col('volume24h', ['成交额']), col('sparkline', ['当日价格范围'], false)];
  const row = { index: 0, id: 'market-stock-star-AAPL', star: '#onekey-StarOutline', cells: { company: ['苹果', 'AAPL'], price: ['$339.98'], priceChange24hPercent: ['-1.00%'] } };
  const tabs = [{ id: 'spot', label: '股票', on: true }, { id: 'perps', label: '合约', on: false }];
  const state = { url: 'file:///market/banner/1?title=科技&type=stock_perps', title: '科技', columns, rows: [row], tabs };
  const { rows } = assertBanner(state, { title: '科技' });
  assert.throws(() => assertBanner(state, { title: '能源' }), /标题/);
  assert.throws(() => assertBanner(state, { title: '科技', tab: 'perps' }), /选中标签/);
  assert.throws(() => assertBanner({ ...state, tabs: tabs.map(t => ({ ...t, on: !t.on })) }, { tab: 'perps' }), /类型与标签/);
  assert.throws(() => assertBanner({ ...state, url: 'file:///market/banner/1?type=stock' }), /单一类型/);
  assert.throws(() => assertBanner({ ...state, rows: [row, row] }), /重复行/);
  assert.deepEqual(missingPreview(['苹果', '微软'], rows), ['微软']);
  assert.equal(bannerRow({ ...row, cells: { name: ['N', 'NOW', '10x', 'xyz'] } }, '合约').key, 'perps:xyz:NOW');
  const perp = bannerRow({ ...row, cells: { name: ['N', 'NOW', '10x', 'xyz'] } }, '合约');
  assertBannerDetail({ url: 'file:///perps', perp: ['NOWUSDC', '永续', 'xyz'] }, '合约', perp);
  assert.throws(() => assertBannerDetail({ url: 'file:///perps', perp: ['NOWUSDC', '永续'] }, '合约', perp), /来源/);
  assert.throws(() => bannerRow({ ...row, id: 'market-token-star-SHIB', cells: { nameTokenAge: ['SHIB', 'SHIBA INU', '0x95ad...c4ce'] } }, '热门'), /网络标识/);
  const token = bannerRow({ ...row, id: 'market-token-star-SHIB', nativeKey: 'evm--1:0x95ad00c4ce:0', cells: { nameTokenAge: ['SHIB', 'SHIBA INU', '0x95ad...c4ce'] } }, '热门');
  const page = { url: 'file:///market/token/eth/0x95ad00c4ce', kinds: ['热门'], title: ['SHIB'], price: ['$0.05', '+1%'] };
  assertBannerDetail(page, '热门', token);
  assert.throws(() => assertBannerDetail({ ...page, url: 'file:///market/token/eth/0x1111c4ce' }, '热门', token), /地址/);
  assert.throws(() => assertBannerDetail({ ...page, url: 'file:///market/token/bsc/0x95ad00c4ce' }, '热门', token), /网络/);
});

test('share clipboard and detail identity reject stale or mismatched links', () => {
  const page = 'https://web.onekey.so/market/token/eth/0xabc';
  assert.equal(assertShareClipboard('https://app.onekey.so/market/token/eth/0xabc', page), '已复制当前详情链接');
  assert.throws(() => assertShareClipboard('https://app.onekey.so/market/token/bsc/0xabc', page), /当前详情/);
  assert.throws(() => assertShareClipboard('qa-market-clipboard-mark', page), /不是链接/);
  assert.equal(detailAssetKey(page), 'evm--1:0xabc');
  assert.equal(detailAssetKey('https://web.onekey.so/market/stock/AAPL'), 'stock:AAPL');
  assert.equal(detailAssetKey('https://web.onekey.so/market/token/btc?marketTokenId=btc'), 'asset:btc');
});

test('clipboard cleanup reads back the original and stops the queue on failure', async () => {
  const original = 'local clipboard fixture';
  let contents = original;
  let ignoreRestore = false;
  const page = {
    evaluate: async (_fn, value) => {
      if (value === undefined) return contents;
      if (!ignoreRestore || value !== original) contents = value;
    },
  };
  const steps = [];
  const tracker = { add: (name, status, detail) => steps.push({ name, status, detail }) };
  const copy = async () => { contents = 'public copied result'; return 'copied'; };
  assert.equal(await withClipboard(page, tracker, copy), 'copied');
  assert.equal(contents, original);
  assert.deepEqual(steps, []);

  ignoreRestore = true;
  await assert.rejects(withClipboard(page, tracker, copy), /原剪贴板内容未恢复/);
  assert.ok(mustStopAfterResult({ steps }));
  assert.ok(!JSON.stringify(steps).includes(original));

  contents = original;
  const firstError = new Error('copy failed');
  await assert.rejects(withClipboard(page, tracker, async () => { throw firstError; }), error => error === firstError);
});
