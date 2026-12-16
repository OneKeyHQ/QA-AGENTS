import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../../src/tests/api/modules/earn.mjs';
import { requestFor } from '../../src/tests/api/modules/index.mjs';

export const displayName = 'DeFi 公开目录与收益图表离线校验';

const baseline = ['API-DEFI-001','API-DEFI-002','API-DEFI-003','API-DEFI-004']
  .map(id=>cases.find(c=>c.id===id));
const [assets, protocols, history, faq] = baseline;
const ok = data => ({ code: 0, message: 'private', data });
const asset = { type: 'normal', networkId: 'evm--1', symbol: 'sUSDe', provider: 'pendle' };
const aggregate = { protocolId: 'aave', supportedActions: ['claim'], supportedNetworks: ['evm--1'] };
const flat = { protocolId: 'aave', action: 'claim', networkId: 'evm--1', positionCategory: 'rewards' };
const point = { timestamp: 1775000000000, apy: '0' };
const question = { question: '如何查看收益？', answer: '打开资产详情' };

function check(item, body, expected = 'failed') {
  const result = item.check(body);
  assert.equal(result.status, expected, item.id);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.match(result.reason, /[\u4e00-\u9fff]/);
  assert.doesNotMatch(result.reason, /private|0x[0-9a-f]{40}/i);
}

test('only anonymous read paths and the reviewed Pendle selectors are configured', () => {
  assert.deepEqual(baseline.map(c => [c.id, c.module, c.path, c.query, c.sourceIds]), [
    ['API-DEFI-001', 'defi', '/earn/v2/available-assets', {}, [7588623]],
    ['API-DEFI-002', 'defi', '/earn/v1/defi/supported-protocols', {}, [7588630]],
    ['API-DEFI-003', 'defi', '/earn/v1/apy/history', { networkId: 'evm--1', provider: 'pendle', symbol: 'sUSDe' }, [7999602]],
    ['API-DEFI-004', 'defi', '/earn/v1/faq/list', {}, []],
  ]);
  for (const item of cases) {
    assert.equal(item.module,'defi');
    assert.equal(item.method ?? 'GET','GET');
    assert.deepEqual(requestFor(item.id),{service:'earn',path:item.path,query:item.query});
  }
});

test('empty responses and unrelated errors with residual data never count as healthy', () => {
  const samples = new Map([[assets.path,{ assets: [asset] }],[protocols.path,{ protocols: [aggregate] }],
    [history.path,[point]],[faq.path,{ list: [question] }]]);
  for (const item of cases) {
    const good=samples.get(item.path);
    assert.ok(good,'新增收益接口需配置独立有效样本 '+item.id);
    check(item, ok(good), 'passed');
    for (const body of [undefined, null, {}, ok(null), ok({}), ok([]), { message: 'private' }]) {
      check(item, body);
    }
    for (const code of [undefined, '0', false, 7, null]) check(item, { ...ok(good), code });
    if (item.path !== faq.path) check(item, { code: 0, data: good });
  }
});

test('assets distinguish normal products and airdrops, including malformed later rows', () => {
  check(assets, ok({ tokens: [asset] }));
  check(assets, ok({ assets: [] }), 'blocked');
  check(assets, ok({ assets: [asset, { ...asset, type: 'airdrop' }] }), 'passed');
  for (const patch of [{ networkId: 'evm' }, { symbol: ' ' }, { type: 'old' },
    { provider: null }, { vault: ['private'] }, { networkId: '{{networkId}}' },
    { symbol: '{{symbol}}' }, { vault: '{{vault}}' }]) {
    check(assets, ok({ assets: [asset, { ...asset, ...patch }] }));
  }
});

test('both documented protocol shapes require network, identity and usable actions', () => {
  check(protocols, ok({ protocols: [flat] }), 'passed');
  check(protocols, ok({ protocols: [] }), 'blocked');
  for (const row of [null, { protocolId: 'aave' }, { ...flat, networkId: '' },
    { ...flat, action: 'private' }, { ...aggregate, supportedActions: [] },
    { ...aggregate, supportedNetworks: ['evm--1', ''] }, { ...aggregate, protocolId: ' ' },
    { ...flat, supportedActions: [] }]) check(protocols, ok({ protocols: [row] }));
  check(protocols, ok({ protocols: [aggregate, flat] }));
});

test('Pendle validates every APY point and rejects conflicting market echoes', () => {
  check(history, ok([]));
  check(history, ok([point, { apy: '-0.001', timestamp: point.timestamp + 1 }]), 'passed');
  for (const patch of [{ apy: null }, { apy: '' }, { apy: 'NaN' }, { apy: '3%' },
    { apy: '0x12' }, { timestamp: 0 }, { timestamp: '2026-01-01' }, { timestamp: Infinity },
    { timestamp: Number.MAX_SAFE_INTEGER },
    { networkId: 'evm--56' }, { provider: 'other' }, { symbol: 'USDe' }]) {
    check(history, ok([point, { ...point, timestamp: point.timestamp + 1, ...patch }]));
  }
  check(history, { ...ok([point]), symbol: 'USDe' });
});

test('public FAQ validates both fields of each item and leaves an empty list unverified', () => {
  check(faq, ok({ list: [] }), 'blocked');
  for (const bad of [null, {}, { question: 'private' }, { ...question, answer: ' ' }, { ...question, question: 1 }]) {
    check(faq, ok({ list: [question, bad] }));
  }
});
