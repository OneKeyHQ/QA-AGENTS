import test from 'node:test';
import assert from 'node:assert/strict';
import { NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';
import { recipientAddress } from '../../src/tests/api/modules/perps-recipient.mjs';
import {
  quoteQuery, checkQuote, statusQuery, checkStatus, isDirectDeposit,
} from '../../src/tests/api/modules/perps-wallet-deposit.mjs';

export const displayName = '钱包转入合约账户的报价、直充与订单查询离线契约';
const { ethereum, arbitrum, polygon, base, optimism, solana } = NETWORKS;
const target = '0x' + '23'.repeat(20);
const txId = '0x' + 'ab'.repeat(32);
const relay = { networkId: ethereum.id, txId, isArbUSDCToken: false, orderId: 'private-order' };
const direct = { networkId: arbitrum.id, txId, isArbUSDCToken: true };
const token = network => ({
  networkId: network.id, contractAddress: network.usdc, symbol: 'USDC', decimals: 6, isNative: false,
});
const result = {
  info: { provider: 'fixture', providerName: 'Example' }, fromAmount: '20.000000', toAmount: '19.123456',
  fromTokenInfo: token(ethereum), toTokenInfo: { ...token(arbitrum), networkId:'evm--1337' },
};
const quote = { result, orderId: 'private-order' };
const ok = data => ({ code: 0, data });
function expect(verdict, status = 'failed') {
  assert.equal(verdict.status, status, verdict.reason);
  assert.deepEqual(Object.keys(verdict).sort(), ['reason', 'status']);
  assert.doesNotMatch(verdict.reason, /private|0x[a-f\d]{12,}/i);
}

test('wallet quote is a single fixed human-unit request without wallet credentials or build parameters', () => {
  const params = quoteQuery();
  assert.deepEqual(Object.keys(params).sort(),
    ['fromNetworkId', 'fromTokenAddress', 'fromTokenAmount', 'receivingAddress', 'tradeSource', 'userAddress']);
  assert.equal(params.fromNetworkId, ethereum.id);
  assert.equal(params.tradeSource, 'perps');
  assert.equal(params.fromTokenAmount, '20');
  assert.ok(params.userAddress === recipientAddress && params.receivingAddress === recipientAddress);
  assert.ok(params.fromTokenAddress === ethereum.usdc);
  for (const patch of [{ userAddress: target }, { receivingAddress: target }, { fromTokenAddress: '' },
    { tradeSource: 'swapBridge' }, { accountId: 'private' }, { fromTokenAmount: '20000000' }]) {
    expect(checkQuote(ok(quote), { ...params, ...patch }));
  }
});

test('only Arbitrum USDC takes the direct path, never USDC.e, a ticker, or a lookalike on another chain', () => {
  // Bridged USDC contract from simulators/testdata/builtin-tokens/arb-top-50.json.
  const bridged = '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8';
  assert.ok(isDirectDeposit(arbitrum.id, arbitrum.usdc.toUpperCase()));
  for (const address of [bridged, ethereum.usdc, '', 'USDC', null]) assert.ok(!isDirectDeposit(arbitrum.id, address));
  assert.ok(!isDirectDeposit(ethereum.id, arbitrum.usdc));
  expect(checkQuote(ok(quote), { ...quoteQuery(), fromNetworkId: arbitrum.id, fromTokenAddress: arbitrum.usdc }));
});

test('flat and nested quotes require a positive estimate and an exact, unrounded input for the right assets', () => {
  const q = quoteQuery();
  expect(checkQuote(ok(quote), q), 'skipped');
  expect(checkQuote(ok({ tx:'encoded', result: { ...result, result: { info: result.info }, toAmount: '0.000001' } }), q), 'passed');
  for (const patch of [
    { fromAmount: '20.000000000000000001' }, { fromAmount: '2e1' }, { toAmount: '-0.1' }, { toAmount: '0' },
    { toAmount: 'NaN' }, { toAmount: 12 }, { fromTokenInfo: token(arbitrum) },
    { toTokenInfo: token(arbitrum) }, { toTokenInfo:{ ...result.toTokenInfo, decimals:8 } },
    { toTokenInfo: { ...result.toTokenInfo, contractAddress:target } },
    { fromTokenInfo: { ...token(ethereum), decimals: 18 } }, { info: { provider: '' } },
    { errorMessage: 'private failure' }, { result: { errorMessage: 'private failure' } },
    { userAddress: target }, { result: { receivingAddress: target } }, { result: { fromAmount: '19' } },
  ]) expect(checkQuote(ok({ result: { ...result, ...patch } }), q));
  expect(checkQuote(ok({ ...quote, tradeSource: 'swap' }), q));
});

test('an optional allowance, reset hint and returned transaction are checked without execution', () => {
  const q = quoteQuery();
  const allowance = { allowanceTarget: target, amount: '20', shouldResetApprove: true };
  const tx = { from: recipientAddress, to: target, value: '0x0', data: '0x1234' };
  const withAllowance = allowanceResult => ({ result: { ...result, allowanceResult }, tx });
  expect(checkQuote(ok(withAllowance(allowance)), q), 'passed');
  expect(checkQuote(ok({ ...quote, tx: 'opaque-encoded-transaction' }), q), 'passed');
  for (const patch of [{ amount: '-1' }, { allowanceTarget: '' }, { shouldResetApprove: 'false' }]) {
    expect(checkQuote(ok(withAllowance({ ...allowance, ...patch })), q));
  }
  for (const patch of [{ orderId: ' ' }, { tx: {} }, { tx: { ...tx, value: '-1' } },
    { tx: { ...tx, from: target } }, { tx: { ...tx, data: '0x1' } }]) {
    expect(checkQuote(ok({ ...quote, ...patch }), q));
  }
});

test('status maps the original source and recipient, and omits missing IDs for direct or legacy records', () => {
  const q = statusQuery(direct);
  assert.ok(q.receivedAddress === recipientAddress);
  // Official deposit contract, distinct from both the receiving account and the USDC token.
  assert.ok(q.toPerpDepositTokenAddress === '0x2df1c51e09aecf9cacb7bc98cb1742757f163df7');
  assert.ok(!('receivingAddress' in q) && !('orderId' in q));
  assert.equal(new URLSearchParams(q).get('isArbUSDCToken'), 'true');
  assert.ok(statusQuery(relay).orderId === relay.orderId);
  for (const source of [ethereum, arbitrum, optimism, base, polygon, NETWORKS.bsc, {id:'evm--999'}]) {
    const legacy = statusQuery({ networkId: source.id, txId, isArbUSDCToken: false });
    assert.ok(legacy.txId === txId && legacy.networkId === source.id && !('orderId' in legacy));
    assert.equal(new URLSearchParams(legacy).get('isArbUSDCToken'), 'false');
  }
});

test('status rejects wrong source networks, substituted order/session IDs, malformed hashes and extra fields', () => {
  for (const sample of [null, {}, { ...relay, networkId: 'hyperliquid--1' }, { ...relay, txId: relay.orderId },
    { ...relay, txId: '0x' + '00'.repeat(32) }, { ...relay, txId: txId.slice(1) }, { ...relay, orderId: txId },
    { ...relay, orderId: 'abc\ndef' }, { ...relay, sessionId: 'private' }, { ...relay, receivedAddress: target },
    { ...relay, isArbUSDCToken: true }, { ...direct, isArbUSDCToken: 'true' }, { ...relay, txId: undefined }]) {
    assert.ok(statusQuery(sample) === undefined);
  }
});

test('Solana requires a 64-byte base58 signature and case-sensitive source identity, never an EVM hex hash', () => {
  // Construct a synthetic 64-byte base58 value. An all-zero signature is not a transaction.
  const signature = '1'.repeat(63) + 'a';
  const sample = { ...relay, networkId: solana.id, txId: signature };
  const q = statusQuery(sample);
  assert.ok(q.txId === signature);
  expect(checkStatus(ok({ state: 'pending', txId: signature }), q), 'passed');
  expect(checkStatus(ok({ state: 'pending', txId: signature.toUpperCase() }), q));
  for (const bad of [txId, '1'.repeat(64), '1'.repeat(63) + '0', 'z'.repeat(88), 'A'.repeat(44), signature + 'b']) {
    assert.ok(!statusQuery({ ...sample, txId: bad }));
  }
});

test('order query validates known lifecycle states and does not equate query success with a credit', () => {
  const q = statusQuery(relay);
  expect(checkStatus(ok({state:'failed',stateDetail:'Tx-State invalid orderId'}),q),'blocked');
  for (const state of ['success', 'failed', 'pending', 'expired', 'refunded', 'depositSuccess',
    'partiallyFilled', 'canceling', 'canceled']) {
    const verdict = checkStatus(ok({ state, swapOrderHash: { fromTxHash: txId.toUpperCase() } }), q);
    expect(verdict, 'passed');
    assert.ok(verdict.reason.includes(state));
  }
  for (const patch of [{ state: 'private' }, { txId: 'private' }, { receivedAddress: target },
    { networkId: arbitrum.id }, { isArbUSDCToken: true }, { orderId: 'wrong' }, { timestamp: -1 },
    { swapOrderHash: { fromTxHash: target } }, { dealReceiveAmount: '-1' }, { gasFee: true }]) {
    expect(checkStatus(ok({ state: 'success', ...patch }), q));
  }
  expect(checkStatus(ok({ state: 'success' }), { ...q, toPerpDepositTokenAddress: target }));
});

test('both contracts reject failures even when a nested data object looks valid', () => {
  for (const [check, query, data] of [[checkStatus, statusQuery(direct), { state: 'success' }],
    [checkQuote, quoteQuery(), quote]]) {
    for (const patch of [{ code: '0' }, { code: 422 }, { data: null }, { data: [] },
      { success: false }, { error: 'private' }]) expect(check({ ...ok(data), ...patch }, query));
  }
});
