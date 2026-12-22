import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { CHANNELS, pairCases, SMOKE_CHANNELS } from '../../src/tests/api/swap/data/channels.mjs';
import { runDailyQuotes } from '../../src/tests/api/daily-quotes.mjs';

const params = pairCases('0x')[0].params;
const ids = ['0x', '1inch', 'okx'].map(key => key + '-ethereum-native-usdc');
const valid = [
  { provider: 'Swap0x', toAmount: '0.000000000000000001' },
  { info: { provider: '1inch', toAmount: '1.2' } },
  { info: { provider: 'OKX' }, toAmount: 2 },
];
const quotes = data => ({ status: 200, body: { code: 0, data } });
const ok = quotes(valid);

async function replay(responses, expected) {
  const calls = [];
  const rows = await runDailyQuotes(async (route, query) => {
    calls.push({ route, query: { ...query } });
    const next = responses[calls.length - 1];
    if (next instanceof Error) throw next;
    return next;
  });
  assert.equal(calls.length, responses.length);
  assert.ok(calls.every(call => call.route === 'quote' && isDeepStrictEqual(call.query, params)));
  assert.deepEqual(rows.map(r => r.id), ids);
  assert.deepEqual(rows.map(r => r.status), expected);
  for (const row of rows) {
    assert.equal(row.attempts, responses.length);
    assert.match(row.reason, /[\u4e00-\u9fff]/);
    assert.doesNotMatch(JSON.stringify(row), /private|0x[\da-f]{40}|0\.000000000000000001/i);
  }
  return rows;
}

test('the three smoke channels share one JSON quote and accept exact provider aliases', async () => {
  await replay([ok], ['passed', 'passed', 'passed']);
  await replay([quotes(valid.map((v, i) => ({
    provider: ['0x', 'Swap1inch', 'SwapOKX'][i], toAmount: '1.00',
  })))], ['passed', 'passed', 'passed']);
});

test('a changed channel list, case ID, provider or request blocks the complete plan before I/O', async () => {
  const original = [...SMOKE_CHANNELS];
  const okx = CHANNELS.okx;
  for (const change of [
    () => SMOKE_CHANNELS.pop(),
    () => SMOKE_CHANNELS.splice(2, 1, '0x'),
    () => SMOKE_CHANNELS.push('fusion'),
    () => { CHANNELS.okx = undefined; },
    () => { CHANNELS.okx = { ...okx, provider: 'Swap1inchFusion' }; },
    () => { CHANNELS.okx = { ...okx, quoteMode: 'sse' }; },
    () => { CHANNELS.okx = { ...okx, networks: [] }; },
    () => { CHANNELS.okx = { ...okx, networks: ['arbitrum'] }; },
    () => { CHANNELS.okx = { ...okx, pairs: [] }; },
    () => { CHANNELS.okx = { ...okx, extraQuoteParams: { kind: 'buy' } }; },
  ]) {
    try {
      change();
      let calls = 0;
      const rows = await runDailyQuotes(async () => { calls++; return ok; });
      assert.equal(calls, 0);
      assert.deepEqual(rows.map(row => row.id), ids);
      assert.ok(rows.every(row => row.attempts === 0 && row.status === 'blocked'));
    } finally {
      SMOKE_CHANNELS.splice(0, SMOKE_CHANNELS.length, ...original);
      CHANNELS.okx = okx;
    }
  }
});

test('an in-flight registry edit cannot replace the planned provider', async () => {
  const okx = CHANNELS.okx;
  try {
    const rows = await runDailyQuotes(async () => {
      CHANNELS.okx = { ...okx, provider: 'Swap1inchFusion' };
      return quotes([...valid.slice(0, 2), { provider: 'Swap1inchFusion', toAmount: '1' }]);
    });
    assert.equal(rows[2].status, 'skipped');
  } finally {
    CHANNELS.okx = okx;
  }
});

test('token identities accept native ETH as an empty address, including mixed-case USDC', async () => {
  const identity = {
    kind: 'sell', expirationTime: 0,
    fromTokenInfo: { networkId: params.fromNetworkId, contractAddress: '', isNative: true },
    toTokenInfo: { networkId: params.toNetworkId, contractAddress: params.toTokenAddress.toUpperCase(), isNative: false },
  };
  await replay([quotes([{ ...valid[0], ...identity }, ...valid.slice(1)])], Array(3).fill('passed'));
});

test('wrong token networks, addresses, direction or malformed nested fields cannot pass a positive quote', async () => {
  for (const patch of [
    { toTokenInfo: { networkId: 'evm--56' } }, { fromTokenInfo: { networkId: 'sol--101' } },
    { fromTokenInfo: { contractAddress: params.toTokenAddress } }, { toTokenInfo: { contractAddress: '' } },
    { toTokenInfo: { contractAddress: [params.toTokenAddress] } }, { fromTokenInfo: { contractAddress: null } },
    { fromTokenInfo: { isNative: false } }, { toTokenInfo: { isNative: true } },
    { kind: 'buy' }, { kind: ['sell'] }, { toTokenInfo: [] }, { fromTokenInfo: null },
  ]) {
    for (const echo of [patch, { info: patch }]) {
      await replay([quotes([{ ...valid[0], ...echo }, ...valid.slice(1)])], ['failed', 'passed', 'passed']);
    }
  }
});

test('a near match, an input amount alone or a zero output never counts as a sell quote', async () => {
  const response = quotes([
    { provider: 'Swap0x', fromAmount: params.fromTokenAmount },
    { provider: 'Swap1inchFusion', toAmount: '10' },
    { provider: 'SwapOKX', toAmount: '0.00' },
  ]);
  const rows = await replay([response, response], Array(3).fill('skipped'));
  assert.ok(rows.every(row => row.firstReason));
  await replay([quotes([]), quotes([])], Array(3).fill('skipped'));
  const incomplete = quotes([{ provider: '0x', fromAmount: '1' }, ...valid.slice(1)]);
  await replay([incomplete, incomplete], ['skipped', 'passed', 'passed']);
});

test('two different quotes for the same provider are ambiguous in either order', async () => {
  const other = { info: { provider: '0x' }, toAmount: '9' };
  for (const entries of [[...valid, other], [other, ...valid]]) {
    await replay([quotes(entries)], ['failed', 'passed', 'passed']);
  }
});

test('refresh rechecks the entire snapshot, never merging complementary provider sets', async () => {
  const rows = await replay([
    quotes(valid.slice(0, 2)), quotes(valid.slice(1)),
  ], ['skipped', 'passed', 'passed']);
  assert.deepEqual(rows.map(r => Boolean(r.firstReason)), [false, false, true]);
});

test('temporary provider errors and expired quotes keep the first reason on recovery', async () => {
  const first = quotes([
    { ...valid[0], errorMessage: '报价已过期 private' },
    { ...valid[1], info: { ...valid[1].info, errorMessage: 'Provider error private' } },
    valid[2],
  ]);
  const rows = await replay([first, ok], Array(3).fill('passed'));
  assert.deepEqual(rows.map(r => Boolean(r.firstReason)), [true, true, false]);
  assert.match(rows[0].firstReason, /过期/);
});

test('explicit expiry prevents stale amounts from passing. Unsupported pairs stay skipped', async () => {
  const stale = quotes([{ ...valid[0], expired: true }, ...valid.slice(1)]);
  const rows = await replay([stale, stale], ['skipped', 'passed', 'passed']);
  assert.match(rows[0].reason, /过期/);
  const unsupported = quotes([{ ...valid[0], errorMessage: '不支持该交易对' }, ...valid.slice(1)]);
  await replay([unsupported], ['skipped', 'passed', 'passed']);
});

test('quote validity in seconds is distinct from a limit order expiration time', async () => {
  const response = expiredTime => quotes([{ ...valid[0], expiredTime, expirationTime: 0 }, ...valid.slice(1)]);
  await replay([response(1)], Array(3).fill('passed'));
  for (const ttl of [0, -1]) {
    const rows = await replay([response(ttl), response(1)], Array(3).fill('passed'));
    assert.match(rows[0].firstReason, /过期/);
  }
  for (const ttl of ['1', null, false]) {
    await replay([response(ttl)], ['failed', 'passed', 'passed']);
  }
});

test('long fractional amounts retain the significant digit while dropping trailing zeros', async () => {
  const tiny = '0.' + '0'.repeat(8192) + '1';
  const entry = { ...valid[0], toAmount: tiny, info: { toAmount: tiny + '000' } };
  await replay([quotes([entry, ...valid.slice(1)])], Array(3).fill('passed'));
});

test('a stale response with leftover valid entries refreshes without reusing any response fields', async () => {
  for (const patch of [{ expired: true }, { errorMessage: 'Quote expired private' }, { message: '报价不可用' }]) {
    const initial = { status: 200, body: { ...ok.body, ...patch } };
    const rows = await replay([initial, ok], Array(3).fill('passed'));
    assert.ok(rows.every(row => row.firstReason));
  }
  const expired = quotes([{ ...valid[0], errorMessage: '报价已过期' }, ...valid.slice(1)]);
  const rows = await replay([expired, { status: 200, body: null }], Array(3).fill('failed'));
  assert.match(rows[0].firstReason, /过期/);
});

test('invalid responses and business errors cannot be hidden by residual quotes or retries', async () => {
  for (const body of [null, {}, { data: valid }, { code: 0, data: {} }, { code: 0, data: [null] },
    ...[1, false, '0', null, ''].map(code => ({ code, data: valid, message: 'private' }))]) {
    await replay([{ status: 200, body }], Array(3).fill('failed'));
  }
});

test('invalid decimal notation and wrong transaction identities fail even alongside valid entries', async () => {
  for (const patch of [
    ...['-1', '0x10', '1e3', '1,2', ' 1 ', '.2', '1.', 'private', true, [1]].map(toAmount => ({toAmount})),
    { fromNetworkId: 'private' }, { toTokenAddress: 'private' }, { fromAmount: '123456.7' },
    { info: { provider: 'Swap1inchFusion' } }, { info: 'private' },
    { info: { toAmount: '0' } }, { fromTokenAmount: '123456.7' }, { toTokenAddress: [params.toTokenAddress] },
  ]) {
    await replay([quotes([{ ...valid[0], ...patch }, ...valid.slice(1)])], ['failed', 'passed', 'passed']);
  }
});

test('refreshing another channel never heals a contract failure', async () => {
  const first = quotes([{ ...valid[0], toAmount: '-1' }, valid[1]]);
  const rows = await replay([first, ok], ['failed', 'passed', 'passed']);
  assert.ok(rows[0].firstReason);
  assert.ok(rows[2].firstReason);
});

test('transport trouble, rate limits and access errors do not trigger data refresh', async () => {
  for (const [status, outcome] of [[502,'skipped'], [503,'skipped'], [504,'skipped'],
    [401,'blocked'], [403,'blocked'], [429,'blocked'], [400,'failed'], [500,'failed']]) {
    await replay([{ ...ok, status }], Array(3).fill(outcome));
  }
  for (const [code, outcome] of [['TIMEOUT', 'skipped'], ['NETWORK', 'blocked'], ['PARAMS', 'failed']]) {
    const error = Object.assign(new Error('private'), { code });
    await replay([error], Array(3).fill(outcome));
  }
});
