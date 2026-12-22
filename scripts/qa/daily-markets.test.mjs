import assert from 'node:assert/strict';
import test from 'node:test';
import { runDailyMarkets } from '../../src/tests/api/borrow/daily-markets.mjs';

const target = { networkId: 'sol--101', provider: 'kamino' };
const sampleAddress = label => ('Sensitive' + label).padEnd(42, 'Z');
const marketAddress = sampleAddress('AB');
const reserveAddress = 'ReserveSensitiveAB';
const market = (address = marketAddress) => ({ ...target, name: 'Kamino', marketAddress: address });
const ok = data => ({ status: 200, body: { code: 0, data } });
const markets = (...items) => ok({ markets: items });
const directory = (...addresses) => ({
  overview: {},
  supply: { assets: addresses.map(address => ({ reserveAddress: address })) },
  borrow: { assets: [] },
});
const reserves = (...addresses) => ok(directory(...addresses));

// Only the injected transport runs. Inspect calls outside it so adapter error handling
// cannot swallow an assertion made by the fake.
async function run(responses, options) {
  const calls = [];
  let pending = 0;
  let peak = 0;
  const rows = await runDailyMarkets(async (endpoint, params) => {
    const response = responses[calls.length];
    calls.push([endpoint, { ...params }]);
    peak = Math.max(peak, ++pending);
    await Promise.resolve();
    pending--;
    if (response instanceof Error) throw response;
    return response;
  }, options);
  assert.ok(peak <= 1);
  assert.equal(calls.length, responses.length);
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  assert.doesNotMatch(JSON.stringify(rows), /sensitive|private|stack|onekey\.test/i);
  for (const row of rows) {
    assert.match(row.id, /^[A-Za-z0-9-]+$/);
    assert.match(row.reason, /[\u4e00-\u9fff]/);
    assert.ok([0, 1, 2].includes(row.attempts));
    assert.equal('firstReason' in row, row.attempts === 2);
  }
  return { calls, rows, statuses: rows.map(row => row.status) };
}

test('invalid or unresolved selectors never trigger discovery as a fallback', async () => {
  const malformed = await run([], { marketAddress: 'short' });
  assert.deepEqual(malformed.statuses, ['blocked', 'blocked']);
  for (const invalid of ['', ' ', '{{old}}', 'a&accountAddress=private', 1, false]) {
    for (const opts of [{ marketAddress: invalid }, { reserveAddress: invalid }]) {
      const { rows, statuses } = await run([], opts);
      assert.deepEqual(statuses, ['blocked', 'blocked']);
      assert.deepEqual(rows.map(row => row.attempts), [0, 0]);
    }
  }
  for (const list of [markets(), markets({ ...market(), provider: 'aave' }), markets({ ...market(), networkId: 'sol--102' })]) {
    const { rows, statuses } = await run([list]);
    assert.deepEqual(statuses, ['blocked', 'blocked']);
    assert.deepEqual(rows.map(row => row.attempts), [1, 0]);
  }
});

test('fresh anonymous requests use only the exact case-sensitive Kamino Solana market', async () => {
  const ignored = [{ ...market(), provider: 'aave' }, { ...market(), networkId: 'evm--1' }];
  const { rows, statuses, calls } = await run([
    markets(...ignored, market(marketAddress.toLowerCase()), market()),
    reserves('other', reserveAddress),
  ], { marketAddress, reserveAddress });
  assert.deepEqual(statuses, ['passed', 'passed']);
  assert.deepEqual(rows.map(row => row.id), ['BORROW-01', 'BORROW-03']);
  assert.deepEqual(calls, [
    ['markets', {}],
    ['reserves', { ...target, marketAddress }],
  ]);
  const next = await run([markets(market(sampleAddress('NewMarket'))), reserves()]);
  assert.deepEqual(next.statuses, ['passed', 'passed']);
  assert.equal(next.calls[1][1].marketAddress, sampleAddress('NewMarket'));
});

test('a market cannot authorize downstream requests when its nested network conflicts', async () => {
  const entry = { ...market(), network: { networkId: target.networkId } };
  assert.deepEqual((await run([markets(entry), reserves()])).statuses, ['passed', 'passed']);
  for (const networkId of ['evm--1', 'sol--102', null]) {
    const result = await run([markets({ ...entry, network: { networkId } })], { marketAddress });
    assert.deepEqual(result.statuses, ['failed', 'blocked']);
    assert.deepEqual(result.rows.map(row => row.attempts), [1, 0]);
    assert.match(result.rows[0].reason, /网络.*不一致/);
  }
});

test('optional reserve identity must agree at every echoed scope, including each asset network', async () => {
  const expected = { ...target, marketAddress };
  const opts = { marketAddress, reserveAddress };
  const snapshot = () => {
    const data = { ...directory(reserveAddress), ...expected, market: market() };
    data.supply.assets[0].token = { networkId: target.networkId, address: 'other' };
    data.borrow.assets.push({ ...expected, reserveAddress });
    return { status: 200, body: { ...expected, code: 0, data } };
  };
  assert.deepEqual((await run([markets(market()), snapshot()], opts)).statuses, ['passed', 'passed']);
  for (const change of [
    body => { body.networkId = 'evm--1'; },
    body => { body.data.marketAddress = marketAddress.toLowerCase(); },
    body => { body.data.networkId = 'sol--102'; },
    body => { body.data.provider = 'aave'; },
    body => { body.data.market.marketAddress = sampleAddress('Other'); },
    body => { body.data.market.network = { networkId: null }; },
    body => { body.data.supply.assets[0].token.networkId = 'private'; },
    body => { body.data.borrow.assets[0].provider = ''; },
    body => { body.data.supplied = { assets: [{ token: { networkId: 101 } }] }; },
  ]) {
    const response = snapshot();
    change(response.body);
    const { rows, statuses } = await run([markets(market()), response], opts);
    assert.deepEqual(statuses, ['passed', 'failed']);
    assert.equal(rows[1].attempts, 1);
    assert.match(rows[1].reason, /不一致/);
  }
});

test('a cross-market snapshot cannot count as recovery or trigger a missing-reserve retry', async () => {
  const wrong = { marketAddress: sampleAddress('Z') };
  const opts = { marketAddress, reserveAddress };
  const mismatch = await run([markets(market()), ok({ ...directory(), ...wrong })], opts);
  assert.deepEqual(mismatch.statuses, ['passed', 'failed']);
  const retry = await run([markets(market()), reserves(), ok({ ...directory(reserveAddress), ...wrong })], opts);
  assert.deepEqual(retry.statuses, ['passed', 'failed']);
  assert.match(retry.rows[1].firstReason, /缺少/);
  assert.match(retry.rows[1].reason, /不一致/);
  const stale = ok({ ...directory(), marketAddress });
  const discovery = await run([markets(market(), market(wrong.marketAddress)), stale, stale]);
  assert.deepEqual(discovery.statuses, ['passed', 'passed', 'failed']);
});

test('discovery stays serial and stable as the list changes and names incomplete coverage', async () => {
  const items = Array.from('GFEDCBA', letter => market(sampleAddress(letter)));
  const first = await run([markets(items.at(-1)), reserves('a', 'b')]);
  const full = await run([markets(...items), ...Array.from({ length: 5 }, () => reserves('a', 'b'))]);
  assert.equal(first.rows[1].id, full.rows[1].id);
  assert.deepEqual(full.calls.slice(1).map(([, query]) => query.marketAddress),
    Array.from('ABCDE', sampleAddress));
  assert.deepEqual(full.statuses, [...Array(6).fill('passed'), 'blocked']);
  assert.equal(full.rows.at(-1).attempts, 0);
  assert.match(full.rows.at(-1).reason, /2/);
  const ambiguous = await run([markets(...items)], { reserveAddress });
  assert.deepEqual(ambiguous.statuses, ['passed', 'blocked']);
  const pinned = await run([markets(...items), reserves()], { marketAddress: sampleAddress('G') });
  assert.deepEqual(pinned.statuses, ['passed', 'passed']);
  assert.equal(pinned.calls[1][1].marketAddress, sampleAddress('G'));
});

test('parallel rounds keep targets local and return only sanitized result fields', async () => {
  const rounds = await Promise.all(['A', 'B'].map(sampleAddress).map(async address => {
    const data = directory(reserveAddress);
    data.borrow.assets.push({ reserveAddress });
    const result = await run([markets(market(address)), ok(data)], { reserveAddress });
    assert.deepEqual(result.statuses, ['passed', 'passed']);
    assert.equal(result.calls[1][1].marketAddress, address);
    for (const row of result.rows) {
      assert.deepEqual(Object.keys(row).sort(), ['attempts', 'id', 'reason', 'status']);
    }
    return result.rows[1].id;
  }));
  assert.notEqual(rounds[0], rounds[1]);
});

test('explicit missing market is rechecked once and never replaced by another market', async () => {
  const changed = markets(market(marketAddress.toLowerCase()));
  const recovered = await run([changed, markets(market()), reserves()], { marketAddress });
  assert.deepEqual(recovered.statuses, ['passed', 'passed']);
  assert.equal(recovered.rows[0].attempts, 2);
  assert.match(recovered.rows[0].firstReason, /市场/);
  assert.deepEqual(recovered.calls[0], recovered.calls[1]);
  const missing = await run([changed, changed], { marketAddress });
  assert.deepEqual(missing.statuses, ['blocked', 'blocked']);
  assert.deepEqual(missing.rows.map(row => row.attempts), [2, 0]);
});

test('explicit supply reserve cannot fall back to a different case, borrow list or market', async () => {
  const data = directory(reserveAddress.toLowerCase());
  data.borrow.assets.push({ reserveAddress });
  const opts = { marketAddress, reserveAddress };
  for (const [response, expected] of [
    [reserves(reserveAddress), 'passed'],
    [reserves('other'), 'blocked'],
    [{ status: 500, body: { message: 'private' } }, 'failed'],
  ]) {
    const { rows, calls } = await run([markets(market()), ok(data), response], opts);
    assert.equal(rows[1].status, expected);
    assert.equal(rows[1].attempts, 2);
    assert.match(rows[1].firstReason, /储备/);
    assert.deepEqual(calls[1], calls[2]);
  }
});

test('broken responses fail without retry, exposing no body, URL or exception details', async () => {
  for (const response of [
    { status: 500, body: { message: 'private' } }, { status: 200, body: null },
    { status: 200, body: { code: '0', data: {} } }, { status: 200, body: { code: 7, message: 'private' } },
    Object.assign(new Error('https://onekey.test/private'), { code: 'UNKNOWN' }),
  ]) {
    const brokenMarket = await run([response], { marketAddress });
    assert.deepEqual(brokenMarket.statuses, ['failed', 'blocked']);
    assert.deepEqual(brokenMarket.rows.map(row => row.attempts), [1, 0]);
    const brokenReserve = await run([markets(market()), response], { marketAddress, reserveAddress });
    assert.deepEqual(brokenReserve.statuses, ['passed', 'failed']);
    assert.equal(brokenReserve.rows[1].attempts, 1);
  }
});

test('rejects malformed directories, duplicates and obsolete response fields', async () => {
  for (const response of [
    ok({}), markets(null), markets({ ...target, address: marketAddress, name: 'Kamino' }),
    markets(market(' ')), markets(market('short')), markets(market(sampleAddress('0'))), markets(market(), market()),
  ]) {
    assert.deepEqual((await run([response], { marketAddress })).statuses, ['failed', 'blocked']);
  }
  for (const data of [
    {}, { ...directory(), overview: null }, { ...directory(), supply: { items: [] } },
    { ...directory(), borrow: { assets: [null] } }, directory(' '), directory(reserveAddress, reserveAddress),
  ]) {
    const result = await run([markets(market()), ok(data)], { marketAddress, reserveAddress });
    assert.deepEqual(result.statuses, ['passed', 'failed']);
  }
});

test('access, rate limits and unreachable networks block the affected and remaining checks', async () => {
  for (const response of [
    ...[401, 403, 429].map(status => ({ status, body: null })),
    ...['NETWORK', 'TIMEOUT'].map(code => Object.assign(new Error('https://onekey.test/private'), { code })),
  ]) {
    const initial = await run([response]);
    assert.deepEqual(initial.statuses, ['blocked', 'blocked']);
    const result = await run([markets(market(sampleAddress('a')), market(sampleAddress('b'))), response]);
    assert.deepEqual(result.statuses, ['passed', 'blocked', 'blocked']);
    assert.deepEqual(result.rows.map(row => row.attempts), [1, 1, 0]);
  }
});
