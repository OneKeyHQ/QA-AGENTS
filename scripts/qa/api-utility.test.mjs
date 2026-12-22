import test from 'node:test';
import assert from 'node:assert/strict';
import { NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';
import { cases } from '../../src/tests/api/modules/utility.mjs';

export const displayName = '行情、浏览器与合约接口离线契约';

const { id: networkId, usdc: address } = NETWORKS.solana;
// The original checks keep their IDs even when additional periods and networks are added.
const baseline = ['MARKET-001','MARKET-002','MARKET-003','MARKET-004','MARKET-005','MARKET-006',
  'BROWSER-001','BROWSER-002','PERPS-001'].map(key => cases.find(item => item.id === 'API-' + key));
const [list, detail, chart, trades, holders, search, dappSearch, home, perps] = baseline;
const token = { networkId, address, symbol: 'USDC', decimals: 6, name: 'USD Coin', price: '1.01' };
const dapp = { dappId: 'app', name: 'Uniswap', url: 'https://example.invalid/app' };
const trade = {
  hash: 'synthetic', owner: 'B'.repeat(44), type: 'sell', timestamp: 1700000000,
  from: { symbol: 'USDC', address, amount: '2.1', price: '1' },
  to: { symbol: 'SOL', address: 'A'.repeat(44), amount: '0.02', price: '105' },
};
const holder = { accountAddress: 'C'.repeat(44), amount: '123', fiatValue: '122.95', amountRatio: '0.25' };
const envelope = data => ({ code: 0, data });
function expect(item, data, status = 'failed', query = item.query) {
  const result = item.check(envelope(data), query);
  assert.equal(result.status, status, item.id);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.match(result.reason, /[\u4e00-\u9fff]/);
  for (const secret of ['private', address, trade.owner, holder.accountAddress, dapp.url]) {
    assert.ok(!result.reason.includes(secret));
  }
}

test('nine public Utility cases map to the reviewed scenario IDs and use only declared query keys', () => {
  const plan = [
    [7549742, '/v2/market/token/list', 'networkId sortBy sortType page limit'],
    [7549758, '/v2/market/token/detail', 'networkId tokenAddress'],
    [7554032, '/v2/market/token/kline', 'networkId tokenAddress interval timeFrom timeTo'],
    [7560813, '/v3/market/token/transactions', 'networkId tokenAddress limit'],
    [7560817, '/v2/market/token/top-holders', 'networkId tokenAddress'],
    [7590067, '/v2/market/search', 'query'],
    [6894049, '/v1/discover/dapp/search', 'keyword'],
    [6896082, '/v1/discover/dapp/homepage', ''],
    [7642500, '/v1/perp-config', 'assetTypeVersion'],
  ];
  assert.equal(baseline.length, plan.length);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  for (const [i, item] of baseline.entries()) {
    const [source, path, keys] = plan[i];
    const query = item.query;
    assert.match(item.id, new RegExp('^API-' + item.module.toUpperCase() + '-[0-9]{3}$'));
    assert.deepEqual(item.sourceIds, [source]);
    assert.equal(item.path, '/utility' + path);
    assert.deepEqual(Object.keys(query).sort(), keys.split(' ').filter(Boolean).sort());
    assert.ok(Object.values(query).every(value => typeof value === 'string' && value.trim()));
    if (query.tokenAddress) assert.equal(query.tokenAddress, address);
    if (query.networkId) assert.equal(query.networkId, networkId);
    for (const body of [null, undefined, [], {}, { code: 0 }, envelope(null), envelope({})]) {
      const { check } = item;
      assert.equal(check(body).status, 'failed');
    }
  }
});

test('valid payloads still require numeric zero success codes, with no response data in results', () => {
  const q = chart.query;
  const data = [
    { list: [token], total: 1 }, { token, websocket: { txs: true, kline: false } },
    { points: [{ t: +q.timeFrom, o: 1, h: 2, l: 1, c: 1, v: 0 }], total: 1 },
    { list: [trade] }, { list: [holder] }, [{ ...token, network: networkId, isNative: false }],
    [dapp], { categories: [{ categoryId: 'defi', name: 'DeFi', dapps: [dapp] }], banners: [] },
    { referrerConfig: { agentTTL: 123 }, tokenSelectorTabs: [{ tabId: 'a', name: 'Crypto', tokens: ['BTC'] }] },
  ];
  for (const [i, item] of baseline.entries()) {
    const query = item === chart ? q : item.query;
    expect(item, data[i], 'passed', query);
    for (const code of [1, '0', null, undefined, false]) {
      const result = item.check({ code, data: data[i], message: 'private' }, query);
      assert.equal(result.status, 'failed');
      assert.ok(!result.reason.includes('private'));
    }
  }
});

test('list, detail and search reject cross-chain or lookalike tokens and malformed prices', () => {
  expect(list, { list: [token], total: 0 });
  expect(list, { list: [token, { ...token, networkId: 'evm--1' }], total: 2 });
  expect(list, { list: [], total: 0 }, 'skipped');
  for (const patch of [{ address: address.toLowerCase() }, { networkId: 'evm--1' }, { symbol: 'OTHER' },
    { decimals: 9 }, { price: '1e99' }, { price: true }, { price: '-1' }, { price: '0' }]) {
    expect(detail, { token: { ...token, ...patch }, websocket: { txs: true, kline: true } });
  }
  expect(search, [{ ...token, network: 'evm--1', isNative: false }]);
  expect(search, [{ ...token, address: 'D'.repeat(44), network: networkId, isNative: false }]);
  expect(search, [{ ...token, network: networkId, isNative: false }, { ...token, network: networkId, isNative: true }]);
  expect(search, { token_list: [{ ...token, price: 1, network: networkId, isNative: false }] }, 'passed');
});

test('only complete hourly OHLCV points in the original request window qualify', () => {
  const q = chart.query;
  assert.equal(q.interval, '1H');
  assert.ok(+q.timeFrom < +q.timeTo && +q.timeTo < Date.now() / 1000);
  const point = { time: +q.timeFrom, open: '1.1', close: '1', high: '2', low: '0.99', volume: '5' };
  expect(chart, { points: [point], total: 1 }, 'passed', q);
  for (const patch of [{ low: '1.2' }, { high: '1' }, { close: 'bad' }, { volume: '-1' },
    { time: +q.timeFrom - 3600 }, { time: +q.timeTo + 1 }, { time: +q.timeFrom + 1 }, { open: undefined }]) {
    expect(chart, { points: [{ ...point, ...patch }], total: 1 }, 'failed', q);
  }
  expect(chart, { points: [point, point], total: 2 }, 'failed', q);
  expect(chart, { points: [], total: 0 }, 'skipped', q);
});

test('market records require the requested token and valid holder units without copying addresses', () => {
  for (const patch of [{ type: 'other' }, { hash: '' }, { owner: '' }, { timestamp: -1 },
    { from: { ...trade.from, address: 'D'.repeat(44) } }, { to: { ...trade.to, amount: '-1' } }]) {
    expect(trades, { list: [{ ...trade, ...patch }] });
  }
  const { amountRatio, ...base } = holder;
  expect(holders, { list: [{ ...base, percentage: '10.31' }] }, 'passed');
  for (const patch of [{ amountRatio: '1.1' }, { percentage: '101' }, { fiatValue: 'private' },
    { amount: '-2' }, { accountAddress: '' }]) expect(holders, { list: [{ ...holder, ...patch }] });
});

test('DApp checks inspect metadata only and Perps requires a recognized public configuration', () => {
  expect(dappSearch, [{ ...dapp, name: 'Other' }]);
  expect(dappSearch, [{ ...dapp, url: 'javascript:alert(1)' }]);
  expect(home, { categories: [{ name: 'a', categoryId: 'a', dapps: [{}] }], banners: [] });
  expect(home, { categories: [{ name: 'a', categoryId: 'a', dapps: [dapp] }], banners: [null] });
  expect(home, { categories: [], banners: [] }, 'skipped');
  expect(home, { categories: [], banners: [], trending: [dapp], hot: [] }, 'passed');
  expect(home, { categories: [], banners: [], trending: [], hot: [dapp] }, 'passed');
  expect(home, { categories: [], banners: [], trending: [null], hot: [dapp] });
  expect(home, { categories: [], banners: [], trending: [dapp], hot: [{}] });
  for (const data of [{ referrerConfig: [] }, { referrerConfig: {} }, { referrerConfig: { agentTTL: -1 } },
    { referrerConfig: { agentTTL: 1 }, tokenSelectorTabs: [{ tokens: [false] }] }]) expect(perps, data);
});

test('Perps accepts numeric and text versions while checking other configuration fields', () => {
  for (const configVersion of [2, '2', 'v2']) {
    expect(perps, { referrerConfig: { agentTTL: 1, configVersion } }, 'passed');
    expect(perps, { referrerConfig: { configVersion } }, 'passed');
  }
  for (const configVersion of ['', ' ', null, false, {}, [], NaN, Infinity]) {
    expect(perps, { referrerConfig: { configVersion } });
  }
  expect(perps, { referrerConfig: { configVersion: 2, agentTTL: -1 } });
  expect(perps, { referrerConfig: { configVersion: 2, referrerRate: -1 } });
  expect(perps, { referrerConfig: { configVersion: 2 }, commonConfig: { disablePerp: 'false' } });
  assert.equal(perps.check({ code: 1, data: { referrerConfig: { configVersion: 2 } } }).status, 'failed');
});
