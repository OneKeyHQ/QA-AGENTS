import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { testCases, run } from '../../src/tests/desktop/market/search.test.mjs';
import {
  activeChip, assertAddress, assertBrowse, assertContract, assertDefault, assertLanding, assertMiss, assertNative,
  assertRecent, assertResults, assertSort, assertStockHit, assertStockRow, assertTokenRow, assertTypeTab, columns,
  nativeFavoriteHit, samples, trendingTarget,
} from '../../src/tests/shared/market/desktop-search.mjs';

const star = '#StarOutline';
const token = (symbol, { name = symbol, address = '', liq = '$1M', price = '$10', cap = '$2B', vol = '$3M', ...rest } = {}) => ({
  index: 0, id: `market-token-row-${symbol}`, kind: 'token', star, verified: true, address, trade: '',
  cells: [[symbol, name, address].filter(Boolean), [liq], [price, '+1.20%'], [cap], [vol]], ...rest,
});
const stock = (id, name = id) => ({
  id: `market-stock-selector-row-${id}`, kind: 'stock', star, address: '', trade: '',
  cells: [[name, 'US', id], [], ['$339.98', '-1.00%'], ['$4.94T'], ['$9.33B']],
});
const trending = (symbol, address = '0x1234567890abcdef') => ({
  id: `universal-search-market-token-evm--1-${address}`, kind: 'trending', star, starId: `market-token-star-${symbol}`,
  address: address ? '0x1234...cdef' : '', cells: [], lines: [symbol, '$4.52', '+5.68%', '$1.99M', '$676.39K'],
});
const head = (name, sorts = []) => ({ labels: columns[name].split('、'), sorts, offset: 0 });
const tabs = (names, on = names[0]) => names.map(label => ({ label, on: label === on }));
const base = (kind, extra) => ({
  open: true, roots: 1, kind, retry: 0, value: '', clear: false, close: true, title: '搜索', tabs: [], chips: [],
  panel: '', sections: [], more: [], headers: [], rows: [], perps: [], recent: [], clearRecent: false, text: '', ...extra,
});
const home = extra => base('global', { placeholder: '搜索任何内容', text: '搜索\n热门', headers: [head('trending')], rows: [trending('BTC', ''), trending('VVV')], ...extra });
const btc = token('BTC', { name: 'Bitcoin' });
const aapl = stock('AAPL', '苹果');
const results = (kind, extra) => base(kind, {
  value: 'bt', clear: true, tabs: tabs(['全部', '股票', '代币']), sections: ['股票', '代币'],
  headers: [head('stock'), head('token')], rows: [aapl, btc], ...extra,
});
const many = n => Array.from({ length: n }, (_, i) => token(`T${i}`));
const more = { id: 'market-token-selector-market-search-show-more', label: '显示更多' };

test('Desktop search command selects the eight registered cases; invalid IDs fail before connection', async () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
  const ids = Array.from({ length: 8 }, (_, i) => `MARKET-SEARCH-00${i + 1}`);
  assert.deepEqual(scripts['test:market:search'].split(' ').slice(3), ids);
  assert.deepEqual(testCases.map(tc => tc.id), ids);
  await assert.rejects(run(['MARKET-SEARCH-000']), /编号/);
  await assert.rejects(run(['MARKET-SEARCH-002', 'MARKET-SEARCH-002']), /重复/);
});

test('default view rejects stale input, duplicates and mismatched history', () => {
  assertDefault(home());
  assertDefault(home({ headers: [head('trendingLegacy')], rows: [{ ...trending('VVV'), lines: ['VVV', '$4.52', '1.99M', '676.39K'] }] }));
  assert.throws(() => assertDefault(home({ headers: [head('token')] })), /表头不符/);
  assert.deepEqual(trendingTarget(trending('BTC', '')), { network: 'evm--1', address: '', symbol: 'BTC' });
  assert.throws(() => assertDefault(home({ value: 'btc' })), /仍有内容/);
  assert.throws(() => assertDefault(home({ roots: 2 })), /多个弹层/);
  assert.throws(() => assertDefault(home({ rows: [trending('VVV'), trending('VVV')] })), /重复/);
  assert.throws(() => assertDefault(home({ clearRecent: true })), /清空最近搜索/);
  assert.throws(() => assertDefault(home({ rows: [{ ...trending('VVV'), lines: ['VVV', '$0.00', '1M', '2M'] }] })), /有效价格/);
  assert.throws(() => assertDefault(base('detail', { placeholder: '搜索代币 / 股票 / 地址', tabs: tabs(['自选', '股票', '代币']), panel: 'tokens' })), /不符/);
});

test('preview limit applies only with several sections', () => {
  assertResults(results('detail', { rows: [aapl, ...many(5)], more: [more] }), 'bt');
  assert.throws(() => assertResults(results('detail', { rows: [aapl, ...many(6)] }), 'bt'), /超过 5 条/);
  assert.throws(() => assertResults(results('detail', { rows: [aapl, ...many(4)], more: [more] }), 'bt'), /不足 5 条/);
  const lone = { tabs: tabs(['全部', '代币']), sections: ['代币'], headers: [head('token')], rows: many(8) };
  assertResults(results('detail', lone), 'bt');
  assert.throws(() => assertResults(results('detail', { ...lone, more: [more] }), 'bt'), /仅一个分组/);
});

test('results must belong to the query and lead with market sections', () => {
  const withAccount = { tabs: tabs(['全部', '账户', '股票', '代币']) };
  assertResults(results('global', { ...withAccount, sections: ['股票', '代币', '账户'] }), 'bt');
  assert.throws(() => assertResults(results('global', { ...withAccount, sections: ['账户', '股票', '代币'] }), 'bt'), /置顶/);
  assert.throws(() => assertResults(results('global'), 'btc'), /搜索词/);
  assert.throws(() => assertResults(results('global', { tabs: tabs(['全部', '股票', '代币'], '代币') }), 'bt'), /全部/);
  assert.throws(() => assertResults(results('global', { retry: 1 }), 'bt'), /失败/);
});

test('rows and top hits', () => {
  assertTokenRow(token('PEPE', { price: '$0.0₅3996', liq: '--' }));
  assert.throws(() => assertTokenRow(token('PEPE', { price: 'NaN' })), /价格/);
  assert.throws(() => assertStockRow({ ...aapl, cells: [aapl.cells[0], ['$1'], ...aapl.cells.slice(2)] }), /占位/);
  assertNative(results('global'), 'BTC', 'Bitcoin');
  assert.throws(() => assertNative(results('global', { rows: [token('WBTC'), btc] }), 'BTC', 'Bitcoin'), /首位/);
  assertStockHit(results('global'), samples.stock);
  assert.throws(() => assertStockHit(results('global', { rows: [stock('AAP'), aapl] }), samples.stock), /首位/);
});

test('native favorite selection rejects a verified wrapped token with the same symbol and name', () => {
  const native = token('TRX', { name: 'TRON' });
  const wrapped = token('TRX', { name: 'TRON', address: 'GbbesP...LkKc' });
  assert.equal(nativeFavoriteHit(results('global', { rows: [wrapped, native] }), 'TRX', 'TRON'), native);
  assert.throws(() => nativeFavoriteHit(results('global', { rows: [wrapped] }), 'TRX', 'TRON'), /命中 0 条/);
  assert.throws(() => nativeFavoriteHit(results('global', { rows: [native, native] }), 'TRX', 'TRON'), /命中 2 条/);
  assert.throws(() => nativeFavoriteHit(results('global', { rows: [{ ...native, star: '' }] }), 'TRX', 'TRON'), /收藏图标/);
});

test('contract search checks address, chain casing and the trade button', () => {
  const [evm, , sol] = samples.contracts;
  const hit = (c, extra) => token(c.symbol, { address: `${c.address.slice(0, 6)}...${c.address.slice(-4)}`, ...extra });
  const view = (kind, rows) => results(kind, { sections: ['代币'], rows });
  assertContract(view('global', [hit(evm, { trade: '交易' })]), evm);
  const unnamed = { ...hit(evm), id: 'market-token-row-', trade: '' };
  unnamed.cells = [['', '', unnamed.address], ...unnamed.cells.slice(1)];
  assertContract(view('global', [hit(evm, { trade: '交易' }), unnamed]), evm);
  assertContract(view('detail', [hit(evm)]), evm);
  assert.throws(() => assertContract(view('global', [hit(evm)]), evm), /交易/);
  assert.throws(() => assertContract(view('detail', [hit(evm), hit(samples.contracts[1])]), evm), /不符/);
  const fake = hit(evm);
  fake.cells = [['FAKE', 'Fake', fake.address], ...fake.cells.slice(1)];
  fake.id = 'market-token-row-FAKE';
  assert.throws(() => assertContract(view('global', [hit(evm, { trade: '交易' }), fake]), evm), /额外结果/);
  assertAddress('0x5149...86ca', evm.address);
  assert.throws(() => assertAddress('pumpcm...9Dfn', sol.address), /不符/);
});

test('a miss is only accepted once loading has finished', () => {
  const q = 'ABCDEFG123';
  const none = base('detail', { value: q, tabs: tabs(['全部']), text: '全部\n未找到结果' });
  assert.equal(assertMiss(none, q), '未找到结果');
  assert.throws(() => assertMiss({ ...none, text: '全部' }, q), /未找到结果/);
  assert.throws(() => assertMiss(base('global', { value: q }), q), /未结束/);
  assert.throws(() => assertMiss(base('global', { value: q, tabs: tabs(['全部', '代币']), text: q }), q), /行情分类/);
  assert.throws(() => assertMiss(base('global', { value: q, tabs: tabs(['全部', 'dApps']), text: `搜索 "${q}"`, perps: [['BTC', '40x', '$1']] }), q), /合约/);
  assertMiss(base('global', { value: q, tabs: tabs(['全部', 'dApps']), text: `搜索 "${q}"` }), q);
});

test('type tabs and sorting', () => {
  const sorts = order => [1, 3, 4].map(index => ({ index, order: index === 1 ? order : '' }));
  const view = (order, values) => base('global', {
    tabs: tabs(['全部', '代币'], '代币'), headers: [head('token', sorts(order))], rows: values.map((liq, i) => token(`T${i}`, { liq })),
  });
  const desc = view('desc', ['$3B', '$2M', '$1K', '--']);
  assertTypeTab(desc, '代币');
  assertSort(desc, 'liquidity', 'desc');
  assert.throws(() => assertTypeTab({ ...desc, rows: [btc, aapl] }, '代币'), /混入/);
  assert.throws(() => assertSort(desc, 'liquidity', 'asc'), /箭头/);
  assert.throws(() => assertSort(view('asc', ['--', '$1K', '$2M', '$3B']), 'liquidity', 'asc'), /缺失值/);
  assert.throws(() => assertSort(view('asc', ['$3B', '$2M', '$1K']), 'liquidity', 'asc'), /升序错误/);
  assertTypeTab(base('global', { tabs: tabs(['全部', '合约'], '合约'), perps: [['BTC', '40x', '$50,000']] }), '合约');
});

test('browse lists', () => {
  const row = { ...btc, cells: [['BTC', 'Bitcoin'], ['$50,000'], ['+5%'], ['$1T'], ['$30B']] };
  const view = base('detail', {
    placeholder: '搜索代币 / 股票 / 地址', tabs: tabs(['自选', '股票', '代币'], '代币'), panel: 'tokens',
    headers: [head('coins')], rows: [row], chips: [{ label: '热门', on: false }, { label: '主流币', on: true }],
  });
  assertBrowse(view, '代币', 'coins');
  assert.equal(activeChip(view), '主流币');
  assert.throws(() => assertBrowse(view, '代币', 'hot'), /表头/);
  assert.throws(() => assertBrowse({ ...view, rows: [] }, '代币', 'coins'), /没有数据/);
});

test('landing page must match chain, contract and type', () => {
  const [, bsc, sol] = samples.contracts;
  const page = (path, title) => ({ url: `https://app${path}`, kinds: ['热门'], title: [title], price: ['$1', '+1%'] });
  const target = c => ({ kind: '热门', ...c });
  assertLanding(page(`/market/token/bsc/${bsc.address}`, 'ASTER'), target(bsc));
  assert.throws(() => assertLanding(page(`/market/token/eth/${bsc.address}`, 'ASTER'), target(bsc)), /网络/);
  assert.throws(() => assertLanding(page(`/market/token/sol/${sol.address.toLowerCase()}`, 'PUMP'), target(sol)), /合约地址/);
  assert.throws(() => assertLanding(page('/market/stock/AAPL', '苹果'), { kind: '股票', symbol: 'AAPL', name: '苹果' }), /股票详情/);
  assert.throws(() => assertLanding(page(`/market/token/bsc/${bsc.address}`, 'ASTER'), { kind: '热门', symbol: 'ASTER', address: bsc.address }), /网络或合约/);
});

test('recent search moves to the front once', () => {
  const eth = { id: 'asset:eth', label: 'ETH' }, rec = { id: 'asset:btc', label: 'BTC' };
  const view = recent => home({ recent, clearRecent: true, text: '搜索\n最近搜索\n热门' });
  assertRecent(view([rec, eth]), [eth, rec], rec);
  assert.throws(() => assertRecent(view([eth, rec]), [eth], rec), /首项/);
  assert.throws(() => assertRecent(view([rec]), [eth, rec], rec), /顺序/);
  const sol = { id: 'asset:sol', label: 'SOL' };
  assert.throws(() => assertRecent(view([rec, eth]), [eth, sol], rec), /顺序/);
  const filled = Array.from({ length: 21 }, (_, i) => ({ id: `asset:t${i}`, label: `T${i}` }));
  assert.throws(() => assertRecent(view(filled), filled.slice(1), filled[0]), /20/);
  assert.throws(() => assertRecent(view([rec, { id: '0xabc', label: 'btc' }]), [], rec), /重复/);
  assert.throws(() => assertRecent(view([{ id: 'asset:eth', label: 'BTC' }]), [], rec), /资产/);
});
