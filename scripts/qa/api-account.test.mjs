import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../../src/tests/api/modules/account.mjs';
import { ACCOUNTS, NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';

export const displayName = '公开钱包和返佣接口离线契约';

const byId = id => cases.find(item => item.id === 'API-' + id);
const wallet = n => byId('WALLET-' + String(n).padStart(3, '0'));
const ok = data => ({ code: 0, message: 'private', data });
const recipient = (address, time = 100) => ({ address, time, amount: '0.000000000000000001' });
const eth = '0x' + 'ab'.repeat(20);
const sol = 'Sensitive'.padEnd(42, 'Z');
const recent = (...data) => ok({ supported: true, data });

function check(item, body, expected = 'failed') {
  const result = item.check(body);
  assert.equal(result.status, expected, item.id);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.match(result.reason, /[\u4e00-\u9fff]/);
  assert.doesNotMatch(result.reason, /private|sensitive|0x[0-9a-f]{40}/i);
  assert.ok(!Object.values(ACCOUNTS).some(value => result.reason.includes(value)));
}

test('only allow reviewed paths and existing public fixtures, with unique IDs and inputs', () => {
  const keys = new Set();
  const allowed = new Set([
    '/wallet/v1/health', '/wallet/v1/account/validate-address', '/wallet/v1/account/get-account',
    '/wallet/v1/account/transfer-recipient', '/wallet/v1/fiat-pay/list', '/wallet/v1/account/interacted',
  ]);
  assert.equal(new Set(cases.map(item => item.id)).size, cases.length);
  const walletCases = cases.filter(item => item.module === 'wallet');
  for (const n of [1,2,3,4,5,6,7,8,9,10]) assert.equal(wallet(n)?.module,'wallet','Wallet '+n);
  assert.equal(byId('REBATE-001')?.module,'rebate');
  for (const item of walletCases) {
    assert.match(item.id, /^API-WALLET-\d{3}$/);
    assert.equal(item.module, 'wallet');
    assert.ok(allowed.has(item.path));
    assert.ok(item.sourceIds.every(Number.isSafeInteger));
    assert.ok(Object.values(item.query).every(value => typeof value === 'string' && value.length > 0));
    if (item.query.accountAddress) {
      const wanted = item.query.networkId === NETWORKS.ethereum.id ? ACCOUNTS.evm : ACCOUNTS.sol;
      assert.ok(item.query.accountAddress === wanted);
    }
    keys.add(item.path + '?' + new URLSearchParams(item.query));
  }
  assert.equal(keys.size, walletCases.length);
  assert.ok(wallet(10).query.toAccountAddress === NETWORKS.ethereum.usdc);
  for (const n of [5, 6, 7]) assert.deepEqual(wallet(n).sourceIds, [8145020]);
});

test('missing, empty or unrelated envelopes never pass', () => {
  for (const item of cases) {
    for (const body of [null, {}, [], 'private', { code: '0' }, { code: 1, message: 'private' }]) {
      check(item, body);
    }
    if (item.module === 'wallet') {
      check(item, ok(null));
      check(item, ok({}));
    }
  }
});

test('rebate health only checks service availability, with no user or authentication data', () => {
  const item = byId('REBATE-001');
  assert.equal(item.module, 'rebate');
  assert.equal(item.path, '/rebate/v1/health');
  assert.deepEqual(item.query, {});
  assert.deepEqual(item.sourceIds, []);
  check(item, ok('ok'), 'passed');
  check(item, { code: 0, error: 'private' });
  check(item, { code: 0, success: false });
  check(item, { code: 500, message: 'private' });
  assert.match(item.check(ok('ok')).reason, /可用性/);
});

test('health checks the actual marker and validation requires a positive boolean', () => {
  check(wallet(1), ok('ok'), 'passed');
  for (const body of [ok('down'), { ...ok('ok'), code: 2 }, { code: 0, data: 'ok' }]) check(wallet(1), body);
  for (const n of [2, 3]) {
    const item = wallet(n);
    check(item, ok({ ...item.query, isValid: true }), 'passed');
    for (const isValid of ['true', false, 1, null]) check(item, ok({ isValid }));
    for (const patch of [{ accountAddress: 'private' }, { networkId: 'evm--56' }]) {
      check(item, ok({ isValid: true, ...patch }));
      check(item, { ...ok({ isValid: true }), ...patch });
    }
  }
});

test('Apifox allows account details without address but still checks the returned fields', () => {
  const item = wallet(4);
  const data = { balance: '0', balanceParsed: '0', isContract: false };
  check(item, ok(data), 'passed');
  assert.doesNotMatch(item.check(ok(data)).reason, /已核对地址|账户身份|地址一致/);
  assert.ok(!Object.hasOwn(data, 'address'));
  for (const value of [{ balance: '0' }, { balanceParsed: '0.01' }, { txCount: 0 },
    { transactionCount: 0 }, { isContract: false }]) check(item, ok(value), 'passed');
  for (const invalid of [[], 'private', 0, { unrelated: true }, { isContract: 'false' }]) {
    check(item, ok(invalid));
  }
  for (const patch of [{ networkId: 'evm--56' }, { accountAddress: eth },
    { balance: -1 }, { balanceParsed: 'NaN' }, { txCount: -1 }, { transactionCount: 0.1 }]) {
    check(item, ok({ ...data, ...patch }));
  }
  check(item, { ...ok(data), code: 1 });
});

test('a returned address must match even if other account fields are valid', () => {
  const data = { address: ACCOUNTS.evm.toLowerCase(), balance: '0', txCount: 0 };
  check(wallet(4), ok(data), 'passed');
  check(wallet(4), ok({ address: ACCOUNTS.evm }), 'passed');
  for (const address of [null, '', ' ', false, 0, eth]) check(wallet(4), ok({ ...data, address }));
  for (const patch of [{ balance: '-1' }, { balance: ' ' }, { txCount: -1 }, { txCount: 1.5 }]) {
    check(wallet(4), ok({ ...data, ...patch }));
  }
});

test('account interaction accepts only the documented status strings', () => {
  for (const status of ['0', '1', '2']) check(wallet(10), ok({ status }), 'passed');
  for (const status of [0, '3', null]) check(wallet(10), ok({ status }));
  check(wallet(10), ok({ status: '1', toAccountAddress: eth }));
});

test('client-side contract filtering does not mask other recipient checks', () => {
  const row = { ...recipient(eth), networkId: 'evm--42161', isContract: true };
  check(wallet(5), recent(recipient(ACCOUNTS.evm), row), 'passed');
  check(wallet(6), recent({ ...recipient(sol), isContract: true }), 'passed');
  check(wallet(7), recent(row), 'passed');
  for (const patch of [
    { address: '' }, { networkId: 'sol--101' }, { amount: '0' }, { isScam: true },
    { status: 'Failed' }, { type: 'functionCall' }, { isContract: 'true' },
  ]) check(wallet(5), recent({ ...row, ...patch }));
  check(wallet(5), recent(row, recipient(eth, 50)));
  check(wallet(5), recent(row, recipient(ACCOUNTS.evm, 150)));
});

test('recent recipients use the nested client contract, EVM cross-chain pool and observable filters', () => {
  const item = wallet(5);
  const row = { ...recipient(eth), networkId: 'evm--42161' };
  check(item, recent(row, recipient(ACCOUNTS.evm, 50)), 'passed');
  check(item, recent(), 'skipped');
  check(item, ok([row]));
  check(item, ok({ supported: false, data: [row] }));
  check(item, ok({ data: [row] }));
  for (const patch of [
    { address: '' }, { networkId: 'sol--101' }, { time: '123' }, { time: NaN },
    { amount: '0.0000' }, { amount: 0 }, { amount: 'NaN' }, { isScam: true }, { isContract: null },
    { status: 'Failed' }, { status: 'Dropped' }, { type: 'functionCall' }, { txType: 'swap' },
  ]) check(item, recent({ ...row, ...patch }));
  check(item, recent(row, { ...row, address: '0x' + 'AB'.repeat(20), networkId: 'evm--1' }));
  check(item, recent(row, recipient(ACCOUNTS.evm, 150)));
  check(wallet(7), recent(row), 'passed');
  check(wallet(7), recent(row, recipient(ACCOUNTS.evm, 50)));
});

test('Robinhood is a valid source for both Ethereum recent recipient limits', () => {
  const latest = { ...recipient(eth), networkId: 'evm--4663' };
  const older = { ...recipient(ACCOUNTS.evm, 50), networkId: 'evm--56' };
  check(wallet(5), recent(latest, older), 'passed');
  check(wallet(7), recent(latest), 'passed');
  check(wallet(5), recent(latest, { ...older, networkId: 'evm--999999999' }));
  check(wallet(7), { ...recent(latest), networkId: latest.networkId });
  check(wallet(6), recent({ ...recipient(sol), networkId: latest.networkId }));
});

test('Solana recipient addresses are case-sensitive and cannot be replaced by EVM addresses', () => {
  const item = wallet(6);
  check(item, recent(recipient(sol), recipient(sol.toLowerCase())), 'passed');
  check(item, recent(recipient(sol), recipient(sol)));
  check(item, recent(recipient(eth)));
  check(item, recent({ ...recipient(sol), networkId: 'evm--1' }));
  check(item, { ...recent(recipient(sol)), accountAddress: 'private' });
});

test('both fiat token lists check all rows, tolerate native tokens and reject cross-network entries', () => {
  const token = { address: '', symbol: 'ETH', networkId: 'evm--1', name: 'Ethereum' };
  for (const n of [8, 9]) {
    const item = wallet(n);
    check(item, ok([token, { ...token, address: eth, symbol: 'USDC' }]), 'passed');
    check(item, ok([]), 'blocked');
    for (const patch of [{ networkId: 'sol--101' }, { symbol: ' ' }, { address: null }, { name: '' }]) {
      check(item, ok([token, { ...token, ...patch }]));
    }
    check(item, { ...ok([token]), type: n === 8 ? 'sell' : 'buy' });
  }
});
