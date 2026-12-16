import test from 'node:test';
import assert from 'node:assert/strict';
import { cases, panelKlines } from '../../src/tests/api/modules/market-kline.mjs';

export const displayName = 'Market 面板多链 K 线与已收盘时间窗口';
const day = 86400;
const spans = { '1m': 7200, '15m': day, '1H': 7 * day, '4H': 14 * day, '1D': 90 * day, '1W': 365 * day };
const candle = t => ({ t, o: 5, h: 6, l: 4, c: 6, v: 0 });
const candles = (...points) => ({ points, total: points.length });

test('all 19 panel IDs are traced to 18 distinct requests, separate from the nine USDC periods', () => {
  const refs = (key, size) => Array.from({ length: size }, (_, i) => key + String(i + 1).padStart(3, '0'));
  assert.deepEqual(panelKlines.flatMap(tc => tc.panelRefs).sort(), [
    ...refs('MARKET-KLINE-', 13), ...refs('MARKET-KLINE-INT-', 6),
  ].sort());
  assert.deepEqual(panelKlines[0].panelRefs, ['MARKET-KLINE-001', 'MARKET-KLINE-INT-003']);
  const identities = new Set([...cases, ...panelKlines].map(({ query }) =>
    [query.networkId, query.tokenAddress, query.interval].join('/')));
  assert.equal(identities.size, cases.length + panelKlines.length);
  assert.equal(panelKlines.length, 18);
  const hourly = panelKlines.slice(0, 13);
  assert.ok(hourly.every(tc => tc.query.interval === '1H'));
  assert.deepEqual(hourly.map(tc => tc.query.networkId), [
    'sol--101','sol--101','evm--56','evm--1','evm--1','evm--8453','evm--8453','evm--42161',
    'evm--42161','evm--43114','evm--43114','evm--10','evm--10',
  ]);
  const trump = panelKlines.filter(tc => tc.query.tokenAddress === hourly[0].query.tokenAddress);
  assert.deepEqual(trump.map(tc => tc.query.interval), ['1H', '1m', '15m', '4H', '1D', '1W']);
  for (const [index, tc] of panelKlines.entries()) {
    assert.equal(tc.id, 'API-MARKET-' + (301 + index));
    assert.equal(tc.path, '/utility/v2/market/token/kline');
    assert.deepEqual(tc.sourceIds, [7554032]);
    assert.ok(Object.isFrozen(tc.panelRefs));
  }
});

test('each read captures fresh closed intervals while validation uses its own request snapshot', t => {
  const now = Date.parse('2026-12-15T06:30:23Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const initial = panelKlines.map(tc => tc.query);
  t.mock.timers.tick(4 * day * 1000);
  for (const [i, tc] of panelKlines.entries()) {
    const q = initial[i], start = Number(q.timeFrom), end = Number(q.timeTo) + 1;
    assert.equal(end - start, spans[q.interval]);
    assert.ok(end <= now / 1000);
    assert.equal(Number(tc.query.timeTo), end - 1 + 4 * day);
    const check = (data, snapshot = q) => tc.check({ code: 0, data }, snapshot).status;
    const valid = candles(candle(start));
    assert.equal(check(valid), 'passed');
    assert.equal(check(valid, tc.query), 'failed');
    assert.equal(check(valid, { ...q, timeFrom: String(start - 1) }), 'failed');
    for (const data of [{}, [], { points: [], total: 1 }, candles(candle(end)), candles(candle(start - 1)),
      candles(candle(start), candle(start)), candles(candle(start + 1)), candles({ ...candle(start), h: 4 }),
      candles({ ...candle(start), v: -1 }), { ...valid, interval: '1s' }]) {
      assert.equal(check(data), 'failed', tc.id);
    }
    assert.equal(check(candles()), 'skipped');
    for (const patch of [{ tokenAddress: 'other' }, { networkId: 'other' }, { interval: '1s' }]) {
      assert.equal(check({ ...valid, ...patch }), 'failed');
      assert.equal(check(valid, { ...q, ...patch }), 'failed');
    }
    const upper = q.tokenAddress.toUpperCase();
    if (upper !== q.tokenAddress) {
      assert.equal(check({ ...valid, tokenAddress: upper }), q.networkId.startsWith('evm--') ? 'passed' : 'failed');
    }
  }
});
