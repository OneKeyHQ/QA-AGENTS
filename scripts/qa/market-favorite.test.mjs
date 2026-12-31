import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { testCases, run } from '../../src/tests/desktop/market/favorite.test.mjs';
import {
  assertAdded, assertFavoriteRow, assertGroups, assertMenu, assertOrder, assertRecommend, assertRemoved,
  assertSideOrder, assertSideSort, assertSidebar, ident, moved, sideKind,
} from '../../src/tests/shared/market/desktop-favorite.mjs';

const token = 'evm--1:0xAbCdEf0000000000000000000000000000001234:0';
const list = ['asset:btc', 'stock:AAPL', 'perps:ETH'];

test('Desktop favorite command selects the seven registered cases; invalid IDs fail before connection', async () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
  const ids = Array.from({ length: 7 }, (_, i) => `MARKET-FAV-00${i + 1}`);
  assert.deepEqual(scripts['test:market:favorite'].split(' ').slice(3), ids);
  assert.deepEqual(testCases.map(tc => tc.id), ids);
  await assert.rejects(run(['MARKET-FAV-000']), /编号/);
  await assert.rejects(run(['MARKET-FAV-002', 'MARKET-FAV-002']), /重复/);
});

test('identity ignores EVM case and row counters only', () => {
  assert.equal(ident(token), ident(token.toLowerCase().replace(/:0$/, '')));
  assert.notEqual(ident(token), ident(token.replace('evm--1', 'evm--56')));
  assert.notEqual(ident('sol--101:AbC:0'), ident('sol--101:abc:0'));
  assert.notEqual(ident('asset:btc'), ident('perps:btc'));
  assert.equal(ident('perps:xyz:DRAM'), 'perps:xyz:DRAM');
});

test('adding puts one entry on top and removing keeps the rest', () => {
  assert.equal(assertAdded(list, ['asset:eth', ...list], 'asset:eth'), 'asset:eth');
  assert.throws(() => assertAdded(list, [...list, 'asset:eth'], 'asset:eth'), /首位/);
  assert.throws(() => assertAdded(list, list, 'asset:eth'), /新增 1 项/);
  assert.throws(() => assertAdded(list, ['asset:btc', ...list], 'asset:btc'), /重复/);
  assert.throws(() => assertAdded(list, ['asset:eth', ...list.toReversed()], 'asset:eth'), /顺序/);
  assertRemoved(list, ['asset:btc', 'perps:ETH'], 'stock:AAPL');
  assert.throws(() => assertRemoved(list, list, 'stock:AAPL'), /顺序/);
  assert.throws(() => assertRemoved(list, list, 'stock:V'), /原本不在/);
  assert.deepEqual(moved(list, 2, 0), ['perps:ETH', 'asset:btc', 'stock:AAPL']);
  assert.throws(() => assertOrder(moved(list, 0, 1), list), /顺序/);
});

test('groups partition the list in order', () => {
  const all = ['asset:eth', token, ...list];
  const parts = { 加密货币: ['asset:eth', token, 'asset:btc'], 股票: ['stock:AAPL'], 合约: ['perps:ETH'] };
  assertGroups(all, parts);
  assertGroups(all, { ...parts, 加密货币: ['asset:eth', 'asset:btc'], 股票: [token, 'stock:AAPL'] });
  assert.throws(() => assertGroups(all, { ...parts, 加密货币: parts.加密货币.toReversed() }), /顺序/);
  assert.throws(() => assertGroups(all, { ...parts, 股票: [token, 'stock:AAPL'] }), /多个分组/);
  assert.throws(() => assertGroups(all, { ...parts, 合约: [] }), /分组之和/);
  assert.throws(() => assertGroups(all, { ...parts, 股票: ['stock:AAPL', 'perps:ETH'], 合约: [] }), /不应出现/);
});

test('favorite rows need a lit star, valid figures and type markers', () => {
  const row = (key, name, extra = {}) => ({ key, star: true, cells: { name, price: ['$10'], change24h: ['+1.20%'], turnover: ['$3M'], ...extra } });
  assertFavoriteRow(row(token, ['ABC', 'Abc', '0xabcd...1234']));
  assertFavoriteRow(row('perps:xyz:DRAM', ['DRAM', '20x', 'xyz']));
  assertFavoriteRow(row('stock:AAPL', ['苹果', 'AAPL']));
  assert.throws(() => assertFavoriteRow({ ...row('asset:btc', ['BTC']), star: false }), /星标/);
  assert.throws(() => assertFavoriteRow(row('asset:btc', ['BTC'], { price: ['¥10'] })), /价格/);
  assert.throws(() => assertFavoriteRow(row('asset:btc', ['BTC'], { change24h: ['1.2'] })), /涨跌幅/);
  assert.throws(() => assertFavoriteRow(row('perps:ETH', ['ETH'])), /杠杆/);
  assert.throws(() => assertFavoriteRow(row('perps:xyz:DRAM', ['DRAM', '20x'])), /来源/);
  assert.throws(() => assertFavoriteRow(row(token, ['ABC', '0xabcd...9999'])), /地址/);
});

test('menu and recommendation states', () => {
  const menu = disabled => [{ label: '移至顶部', disabled }, { label: '从观察列表中移除', disabled: false }];
  assertMenu(menu(true), true);
  assertMenu(menu(false), false);
  assert.throws(() => assertMenu(menu(false), true), /不可用/);
  assert.throws(() => assertMenu(menu(true).slice(0, 1), true), /2 项/);
  const rec = (n, extra) => ({
    cards: Array.from({ length: 8 }, (_, i) => ({ lines: [`T${i}`, 'Token'], on: i < n })),
    add: `添加 ${n} 个代币`, disabled: n === 0, ...extra,
  });
  assertRecommend(rec(8));
  assertRecommend(rec(0), 0);
  assert.throws(() => assertRecommend(rec(7)), /勾选数量/);
  assert.throws(() => assertRecommend(rec(0, { disabled: false }), 0), /可用状态/);
  assert.throws(() => assertRecommend(rec(7, { add: '添加 8 个代币' }), 7), /文案/);
  assert.throws(() => assertRecommend(rec(0, { cards: [] })), /1–8/);
});

const side = (symbol, name, change = '+1.00%') => ({ symbol, name, price: '$10', change, star: '#StarSolid', on: false });
const coin = side('BTC', ['BTC', '$20B'], '+3.00%');
const eth = side('ETH', ['ETH', '$7B'], '+2.00%');
const stock = side('AAPL', ['苹果', 'US', 'AAPL']);
const perp = side('ETH', ['ETH', '25x', '$1B'], '-1.00%');
const bar = (rows, sort = {}) => ({
  open: true, title: '自选', filter: '全部', search: '搜索代币 / 股票 / 地址', close: true,
  heads: ['名称 / 成交额', '涨跌'], sort: { volume: '', change: '', ...sort }, rows, text: '',
});

test('sidebar mirrors the home list', () => {
  const rows = [coin, stock, perp];
  assert.deepEqual(rows.map(sideKind), ['加密货币', '股票', '合约']);
  assertSidebar(bar(rows));
  assertSideOrder(bar(rows), list);
  assert.throws(() => assertSideOrder(bar([coin, perp, stock]), list), /不符/);
  assert.throws(() => assertSideOrder(bar([coin]), list), /条数/);
  const link = side('LINK', ['LINK', '0xAbCd...1234', '$1B']);
  assertSideOrder(bar([link]), [token]);
  assert.throws(() => assertSideOrder(bar([side('LINK', ['LINK', '$1B'])]), [token]), /缺少合约地址/);
  assert.throws(() => assertSideOrder(bar([stock]), [token]), /不符/);
  assert.throws(() => assertSidebar(bar([])), /没有数据/);
  assert.throws(() => assertSidebar(bar([{ ...coin, star: '#StarOutline' }])), /星标/);
  assertSidebar({ ...bar([]), text: '自选\n未找到结果' }, { allowEmpty: true });
});

test('sidebar sorting keeps stocks last by volume and restores order', () => {
  const base = ['股票:苹果 US AAPL', '加密货币:BTC', '加密货币:ETH', '合约:ETH 25x'];
  assertSideSort(bar([coin, eth, perp, stock], { volume: 'desc' }), 'volume', 'desc', base);
  assertSideSort(bar([perp, eth, coin, stock], { volume: 'asc' }), 'volume', 'asc', base);
  assertSideSort(bar([stock, coin, eth, perp]), 'volume', '', base);
  assert.throws(() => assertSideSort(bar([stock, coin, eth, perp], { volume: 'desc' }), 'volume', 'desc', base), /缺失值/);
  assert.throws(() => assertSideSort(bar([perp, eth, coin, stock], { change: 'desc' }), 'change', 'desc', base), /降序错误/);
  assert.throws(() => assertSideSort(bar([coin, stock, eth, perp]), 'change', '', base), /原顺序/);
  assert.throws(() => assertSideSort(bar([coin, eth, perp, stock]), 'change', 'desc', base), /箭头/);
});
