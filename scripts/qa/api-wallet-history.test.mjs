import test from 'node:test';
import assert from 'node:assert/strict';
import { allHistoryBody, checkHistory, historyBody } from '../../src/tests/api/modules/wallet-history.mjs';

export const displayName = 'Wallet 单链和所有网络交易历史';
const eth = { networkId: 'evm--1', accountAddress: 'example-address' };
const sol = { networkId: 'sol--101', accountAddress: 'example-sol' };
const btc = { networkId: 'btc--0', xpub: 'example-xpub' };
const filters = { onlySafe: true, withoutDust: true, isForceRefresh: false, limit: 20 };
const row = {
  tx: 'example-hash', networkId: eth.networkId, key: 'evm--1_example-address',
  riskLevel: 0, timestamp: 1710000000000, status: '1', sends: [], receives: [],
};
const page = { data: [row], tokens: {}, nfts: {}, addressMap: {}, hasMore: true, hasMoreSource: true, next: 42 };

test('history first page uses only public identity fields and explicit client filters', () => {
  const source = { ...eth, label: 'private', limit: 1, isForceRefresh: true, cursor: 'old' };
  assert.deepEqual(historyBody(source), { ...eth, ...filters, isAllNetwork: false });
  assert.deepEqual(historyBody(btc, false), { ...btc, ...filters, isAllNetwork: false, onlySafe: false });
  const all = allHistoryBody([source, sol, btc]);
  assert.deepEqual(all, {
    networkId: 'onekeyall--0', accountAddress: 'AllNetworkMockAddress',
    allNetworkAccounts: [eth, sol, btc], ...filters, isAllNetwork: true,
  });
  assert.throws(() => { all.allNetworkAccounts[0].networkId = 'other'; }, TypeError);
  assert.throws(() => { all.allNetworkAccounts.push(eth); }, TypeError);
  assert.throws(() => historyBody({ networkId: 'evm--1' }));
  assert.throws(() => historyBody(eth, 'false'));
  assert.throws(() => allHistoryBody([]));
  assert.throws(() => allHistoryBody([eth, { networkId: 'sol--101', accountAddress: ' ' }]));
});

test('history validates the required response and metadata before skipping empty rows', () => {
  const query = historyBody(eth);
  const empty = { data: [], tokens: {} };
  assert.equal(checkHistory(empty, query).status, 'skipped');
  for (const invalid of [null, {}, [], { data: [] }, { tokens: {} }, { ...empty, tokens: [] },
    { ...empty, data: {} }, { ...empty, nfts: [] }, { ...empty, addressMap: 1 },
    { ...empty, hasMore: 1 }, { ...empty, hasMoreSource: 'true' },
    { ...empty, success: false }, { ...empty, error: 'upstream error' }]) {
    assert.equal(checkHistory(invalid, query).status, 'failed');
  }
});

test('history supports page-only chains, string cursors, numeric offsets and terminal cursors', () => {
  const query = historyBody(eth);
  for (const next of [undefined, null, '', 0, 20, 'opaque-cursor']) {
    assert.equal(checkHistory({ ...page, next }, query).status, 'passed');
  }
  for (const next of ['  ', false, {}, [], -1, 1.1, Infinity]) {
    assert.equal(checkHistory({ ...page, next }, query).status, 'failed');
  }
});

test('onlySafe and unfiltered history check every row and keep private values out of reasons', () => {
  for (const onlySafe of [true, false]) {
    const query = historyBody(eth, onlySafe);
    for (const [field, value] of [['tx', ' '], ['timestamp', -1], ['status', 'unknown'],
      ['networkId', 'sol--101'], ['riskLevel', undefined], ['riskLevel', null], ['riskLevel', -1],
      ['riskLevel', 0.1], ['riskLevel', '0'],
      ['sends', {}], ['receives', [null]]]) {
      const result = checkHistory({ ...page, data: [row, { ...row, tx: 'private-hash', [field]: value }] }, query);
      assert.equal(result.status, 'failed');
      assert.match(result.reason, /data\[1\]/);
      assert.match(result.reason, new RegExp(field));
      assert.doesNotMatch(result.reason, /private-hash|example-address|example-hash/);
    }
    assert.equal(checkHistory({ ...page, data: [null] }, query).status, 'failed');
  }
  const unfiltered = { ...page, data: [{ ...row, status: '0', riskLevel: 1000 }] };
  assert.equal(checkHistory(unfiltered, historyBody(eth, false)).status, 'passed');
});

test('filtered history accepts omitted risk markers without claiming they were verified', () => {
  const withoutRisk = { ...row };
  delete withoutRisk.riskLevel;
  for (const query of [historyBody(eth), allHistoryBody([eth])]) {
    const result = checkHistory({ ...page, data: [withoutRisk, withoutRisk] }, query);
    assert.equal(result.status, 'passed');
    assert.match(result.reason, /2 条交易历史/);
    assert.match(result.reason, /未返回风险标记/);
    assert.equal(Object.hasOwn(withoutRisk, 'riskLevel'), false);
  }
});

test('unfiltered risk checks skip only when every valid row lacks a marker', () => {
  const query = historyBody(eth, false);
  const withoutRisk = { ...row };
  delete withoutRisk.riskLevel;
  const missing = checkHistory({ ...page, data: [withoutRisk, withoutRisk] }, query);
  assert.equal(missing.status, 'skipped');
  assert.match(missing.reason, /未返回风险标记/);
  assert.equal(Object.hasOwn(withoutRisk, 'riskLevel'), false);
  for (const onlySafe of [false, true]) {
    const partial = checkHistory({ ...page, data: [withoutRisk, row] }, historyBody(eth, onlySafe));
    assert.equal(partial.status, 'passed');
    assert.match(partial.reason, /风险标记.*1.*2/);
    const invalidRow = checkHistory({ ...page, data: [withoutRisk, { ...withoutRisk, status: '?' }] },
      historyBody(eth, onlySafe));
    assert.equal(invalidRow.status, 'failed');
    assert.match(invalidRow.reason, /data\[1\]\.status/);
  }
  const invalid = checkHistory({ ...page, data: [{ ...row, riskLevel: null }] }, query);
  assert.equal(invalid.status, 'failed');
  assert.match(invalid.reason, /riskLevel 应为非负整数/);
});

test('single-chain history can infer its network, aggregate rows need a matching network and account key', () => {
  const query = allHistoryBody([eth, sol, btc]);
  const { networkId, key, ...legacy } = row;
  assert.equal(checkHistory({ ...page, data: [legacy] }, historyBody(eth)).status, 'passed');
  // A finite first page need not contain transactions from all requested networks.
  assert.equal(checkHistory(page, query).status, 'passed');
  const utxo = { ...row, networkId: btc.networkId, key: 'btc--0_example-xpub', status: '2' };
  assert.equal(checkHistory({ ...page, data: [utxo] }, query).status, 'passed');
  for (const invalid of [{ ...legacy, networkId }, { ...legacy, key },
    { ...row, networkId: 'evm--56' }, { ...utxo, key: 'btc--0_wrong-account' }]) {
    const result = checkHistory({ ...page, data: [row, invalid] }, query);
    assert.equal(result.status, 'failed');
    assert.doesNotMatch(result.reason, /wrong-account|example-xpub/);
  }
});
