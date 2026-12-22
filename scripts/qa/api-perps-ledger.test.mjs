import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../../src/tests/api/modules/perps-ledger.mjs';
import { recipientAddress } from '../../src/tests/api/modules/perps-recipient.mjs';

export const displayName = 'Perps 账户历史与收款账户模式离线校验';

const [ledger, mode] = cases;
const query = ledger.query;
const owner = recipientAddress.toLowerCase();
const other = '0x' + 'a'.repeat(40);
const third = '0x' + 'b'.repeat(40);
const mixedOwner = '0x' + owner.slice(2).toUpperCase();
const deposit = { type: 'deposit', usdc: '100.00000001' };
const row = (delta = deposit, n = 1) => ({
  time: query.endTime - n, hash: '0x' + n.toString(16).padStart(64, '0'), delta,
});

function expectLedger(rows, status, snapshot = query) {
  const result = ledger.check(rows, snapshot);
  assert.equal(result.status, status, result.reason);
  assert.doesNotMatch(result.reason, /0x[a-f\d]{40}|fixture-private/i);
  return result.reason;
}

test('两个 InfoClient 查询仅使用登记的账户和各自参数，时间为客户端两年毫秒窗口', () => {
  assert.deepEqual(cases.map(c => c.id), ['API-PERPS-018', 'API-PERPS-019']);
  for (const tc of cases) {
    assert.deepEqual([tc.module, tc.service, tc.method, tc.path, tc.sourceIds],
      ['perps', 'hyperliquid', 'POST', '/info', []]);
    assert.ok(tc.query.user === owner);
    tc.query.user = third;
    assert.ok(tc.query.user === owner);
  }
  assert.deepEqual(Object.keys(mode.query).sort(), ['type', 'user']);
  assert.equal(mode.query.type, 'userAbstraction');
  const before = Date.now();
  const body = ledger.query;
  assert.deepEqual(Object.keys(body).sort(), ['endTime', 'startTime', 'type', 'user']);
  assert.equal(body.type, 'userNonFundingLedgerUpdates');
  assert.ok(Number.isSafeInteger(body.startTime) && Number.isSafeInteger(body.endTime));
  assert.equal(body.endTime % 10000, 0);
  assert.ok(body.endTime <= Date.now() && body.endTime > before - 10000);
  assert.equal(body.endTime - body.startTime, 63_072_000_000);
});

test('拒绝账户替换、错请求、额外字段或错时间单位，空结果不能掩盖错参', () => {
  for (const patch of [{ user: third }, { type: 'userAbstraction' }, { limit: 200 },
    { startTime: query.startTime + 1 }, { endTime: String(query.endTime) },
    { startTime: query.startTime / 1000, endTime: query.endTime / 1000 },
    { startTime: query.startTime - 1, endTime: query.endTime - 1 }]) {
    expectLedger([], 'failed', { ...query, ...patch });
  }
  for (const request of [query, { ...mode.query, user: other }, { ...mode.query, extra: 1 }, null]) {
    assert.equal(mode.check('default', request).status, 'failed');
  }
});

test('原生数组与 OneKey 包装分开检查，账本空列表和仅含隐藏类型分别跳过', () => {
  for (const body of [null, { code: 0, data: [] }, { error: 'fixture-private' }, 'disabled', [null],
    [{ ...row(), delta: {} }], [row({ type: ' ' })]]) expectLedger(body, 'failed');
  assert.match(expectLedger([row({ type: 'funding', usdc: '0.01' })], 'failed'), /资金费流水/);
  assert.match(expectLedger([], 'skipped'), /无非资金费/);
  const hidden = ['spotTransfer', 'vaultDistribution', 'vaultWithdraw', 'vaultDeposit',
    'spotGenesis', 'cStakingTransfer', 'vaultLeaderCommission', 'rewardsClaim']
    .map((type, i) => row({ type }, i + 1));
  assert.match(expectLedger(hidden, 'skipped'), /不展示/);
  expectLedger([...hidden, row(deposit, 10)], 'passed');
});

test('按原请求快照核对时间两端，拒绝越界一毫秒、秒级时间及错误 L1 哈希', () => {
  const previous = { ...query, startTime: query.startTime - 10000, endTime: query.endTime - 10000 };
  for (const time of [previous.startTime, previous.endTime]) {
    expectLedger([{ ...row(), time }], 'passed', previous);
  }
  for (const time of [previous.startTime - 1, previous.endTime + 1, previous.endTime / 1000,
    previous.endTime - 0.5, String(previous.endTime)]) {
    expectLedger([{ ...row(), time }], 'failed', previous);
  }
  for (const hash of [undefined, '', other, '0x' + 'g'.repeat(64), row().hash + '0']) {
    expectLedger([{ ...row(), hash }], 'failed');
  }
});

test('存款与提现使用十进制文本，提现费可以变化，记录不依赖固定日期、金额或交易笔数', () => {
  for (const fee of ['0', '0.01', '1', '1.000001']) {
    expectLedger([row({ type: 'withdraw', usdc: '2.5', fee, nonce: 1 })], 'passed');
  }
  expectLedger([row({ type: 'deposit', usdc: '9007199254740993.000001' })], 'passed');
  for (const value of [null, undefined, '1e-3', 123, '-0.01', 'NaN', '']) {
    expectLedger([row({ ...deposit, usdc: value })], 'failed');
    expectLedger([row({ type: 'withdraw', usdc: '2', fee: value })], 'failed');
    expectLedger([row({ type: 'withdraw', usdc: value, fee: '0.01' })], 'failed');
  }
});

test('内部转账、子账户及跨 DEX 转账识别双方，允许自转与大小写差异', () => {
  const send = { type: 'send', amount: '0.2', token: 'ETH', usdcValue: '500', fee: '1',
    sourceDex: '', destinationDex: 'spot', nativeTokenFee: '0', feeToken: 'USDC' };
  for (const delta of [send, { type: 'internalTransfer', usdc: '1', fee: '0' },
    { type: 'subAccountTransfer', usdc: '0.01' }]) {
    for (const [user, destination] of [[owner, other], [other, mixedOwner], [owner, owner]]) {
      expectLedger([row({ ...delta, user, destination })], 'passed');
    }
    expectLedger([row({ ...delta, user: other, destination: third })], 'failed');
    expectLedger([row({ ...delta, user: owner, destination: 'fixture-private' })], 'failed');
  }
  for (const patch of [{ amount: -1 }, { amount: '0x1' }, { token: '' }, { fee: null },
    { usdcValue: '-1' }, { nativeTokenFee: 'NaN' }]) {
    expectLedger([row({ ...send, ...patch, user: owner, destination: other })], 'failed');
  }
});

test('划转方向必须为布尔值，清算允许负账户价值，其他类型不套用存款字段', () => {
  for (const toPerp of [true, false]) {
    expectLedger([row({ type: 'accountClassTransfer', toPerp, usdc: '5' })], 'passed');
  }
  for (const toPerp of ['false', undefined, 0]) {
    expectLedger([row({ type: 'accountClassTransfer', toPerp, usdc: '5' })], 'failed');
  }
  expectLedger([row({ type: 'liquidation', accountValue: '-0.004' })], 'passed');
  expectLedger([row({ type: 'liquidation', accountValue: null })], 'failed');
  expectLedger([row({ type: 'borrowLend', token: 'USDC', amount: '2' })], 'passed');
  expectLedger([row({ type: 'fixture-private' })], 'passed');
});

test('倒序取最新 200 笔再按哈希去重，重复行和范围外的旧行仍做字段校验', () => {
  const rows = Array.from({ length: 201 }, (_, i) => row(deposit, i + 1)).reverse();
  const copy = structuredClone(rows);
  assert.match(expectLedger(rows, 'passed'), /200 条/);
  assert.deepEqual(rows, copy);
  const repeated = { ...rows.at(-1), time: query.endTime };
  assert.match(expectLedger([...rows, repeated], 'passed'), /199 条/);
  expectLedger([...rows, { ...repeated, delta: { type: 'deposit' } }], 'failed');
  rows[0].delta = { type: 'withdraw', usdc: '1' };
  assert.match(expectLedger(rows, 'failed'), /第 1 条.*fee/);
});

test('仅 unifiedAccount 对应现货，Portfolio Margin 和其余已识别模式对应永续，未知模式拒绝推断', () => {
  const spot = mode.check('unifiedAccount', mode.query);
  assert.equal(spot.status, 'passed');
  assert.match(spot.reason, /现货/);
  for (const value of ['portfolioMargin', 'disabled', 'default', 'dexAbstraction']) {
    const result = mode.check(value, mode.query);
    assert.equal(result.status, 'passed');
    assert.match(result.reason, /永续/);
  }
  for (const value of [null, false, [], '', 'fixture-private', ' unifiedAccount', { code: 0, data: 'default' }]) {
    const result = mode.check(value, mode.query);
    assert.equal(result.status, 'failed');
    assert.doesNotMatch(result.reason, /fixture-private|现货|永续/);
  }
});
