import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeeForm } from './transfer-fees-form.mjs';

const common = { networkId: 'local:56', feeAssetId: 'local:56/BNB', feeToken: 'BNB',
  decimals: 18, feeDecimals: 18, step: '1' };
const usd1 = { ...common, policy: 'always', assetId: 'local:56/USD1', token: 'USD1' };
const usdt = { ...common, policy: 'quota', assetId: 'local:56/USDT', token: 'USDT', threshold: '0.1', limit: 2 };
const trx = { policy: 'resources', networkId: 'local:tron', assetId: 'local:tron/USDT', token: 'USDT',
  feeAssetId: 'local:tron/TRX', feeToken: 'TRX', decimals: 6, feeDecimals: 6, step: '1' };
const open = (patch = {}) => ({ op: 'open', snapshot: { from: 'sender-1', to: 'receiver', day: 'D1',
  used: 0, balance: '8', gas: '0', value: '0.1', quote: { version: 1, baseFee: '0.001' }, ...patch } });
const request = (version, patch, target) => ({ op: 'request', mode: 'paste', patch, target,
  quote: { version, baseFee: '0.001' } });
const resolve = version => ({ op: 'resolve', version });
const preview = { op: 'preview' }, back = { op: 'back' }, cancel = { op: 'cancel' };
const gas = gas => ({ op: 'balance', gas });

function bind(t, profile, dom) {
  const form = createFeeForm(profile, { dom });
  t.after(() => form.close());
  return form.perform;
}

test('Sponsored transfers use strict integer thresholds, account usage and the selected token', t => {
  for (const dom of [false, true]) {
    const run = bind(t, usdt, dom);
    assert.deepEqual(run(open()).issues, ['fee']);
    assert.equal(run(preview).screen, 'edit');
    assert.equal(run(request(2, { value: '0.100000000000000001', used: 1 })).fee, null);
    assert.deepEqual(run(preview).issues, ['pending']);
    assert.equal(run(resolve(2)).sponsored, true);
    const sponsored = run(preview).receipt;
    assert.equal(sponsored.version, 2);
    assert.equal(sponsored.amount, '0.100000000000000001');
    assert.equal(sponsored.fee, '0');
    assert.equal(sponsored.sponsored, true);
    assert.equal(sponsored.resources, null);
    run(back);
    run(request(3, { used: 2 }));
    assert.deepEqual(run(resolve(3)).issues, ['fee']);
    run(request(4, {}, usd1));
    assert.equal(run(resolve(4)).sponsored, true);
    assert.equal(run(preview).receipt.assetId, usd1.assetId);
    run(back);
    run(request(5, { from: 'sender-2', used: 0, day: 'D2' }, usdt));
    assert.equal(run(resolve(5)).sponsored, true);
    assert.equal(run(preview).receipt.from, 'sender-2');
    assert.deepEqual(run(cancel), { screen: 'home', history: 0, submitted: false, previewOpen: false,
      day: 'D2', used: 0, from: 'sender-2', balance: '8', gas: '0' });
  }
});

test('Invalid USD1 amounts stay blocked even with a standing offer', t => {
  const run = bind(t, usd1, true);
  const zero = run(open({ value: '0', used: 10 }));
  assert.deepEqual(zero.issues, ['zero']);
  assert.equal(zero.sponsored, false);
  run(request(2, { value: '8.000000000000000001' }));
  assert.deepEqual(run(resolve(2)).issues, ['excess']);
  run(request(3, { value: '8' }));
  assert.equal(run(resolve(3)).disabled, false);
  assert.equal(run(preview).receipt.fee, '0');
});

test('TRC20 caps coverage, adds only deficits and gates the preview at a single TRX base unit', t => {
  const energy = { required: '700', available: '697', rate: '3' };
  const bandwidth = { required: '15', available: '13', rate: '20' };
  const quote = { energy, bandwidth, version: 1 };
  for (const dom of [false, true]) {
    const run = bind(t, trx, dom);
    const both = run(open({ gas: '0.000048', quote }));
    assert.deepEqual(both.issues, ['fee']);
    assert.equal(both.fee, '0.000049');
    assert.equal(run(gas('0.000049')).disabled, false);
    const receipt = run(preview).receipt;
    assert.deepEqual(receipt.resources, {
      energy: { required: '700', covered: '697', deficit: '3', rate: '3' },
      bandwidth: { required: '15', covered: '13', deficit: '2', rate: '20' },
    });
    assert.equal(receipt.amount, '0.1');
    assert.equal(receipt.sponsored, false);
    run(back);
    let version = 1;
    for (const [power, bytes, fee] of [['700', '13', '0.00004'], ['697', '20', '0.000009'], ['999', '15', '0']]) {
      version++;
      const pending = run({ op: 'request', mode: 'type', patch: { to: 'receiver-' + version },
        quote: { version, energy: { ...energy, available: power }, bandwidth: { ...bandwidth, available: bytes } } });
      assert.equal(pending.resources, null);
      assert.equal(pending.sponsored, null);
      assert.equal(run(resolve(version)).fee, fee);
      const next = run(preview).receipt;
      assert.equal(next.to, 'receiver-' + version);
      assert.equal(next.fee, fee);
      assert.equal(next.sponsored, false);
      if (fee === '0') assert.equal(next.resources.energy.covered, '700');
      run(back);
    }
    run(cancel);
  }
});

test('Superseded deliveries, cancellation and reopening cannot apply stale quotes or consume usage', t => {
  const run = bind(t, usdt, true);
  run(open({ used: 1 }));
  run(request(2, { value: '0.2' }));
  run(request(3, { value: '0.1' }));
  assert.deepEqual(run(resolve(2)).issues, ['pending']);
  assert.deepEqual(run(resolve(3)).issues, ['fee']);
  run(request(4, { value: '0.3' }));
  run(request(5, { value: '0.4' }));
  const current = run(resolve(5));
  assert.deepEqual(run(resolve(4)), current);
  run(request(6, { used: 2 }));
  assert.equal(run(cancel).used, 2);
  const fresh = run(open({ used: 1 }));
  assert.deepEqual(run(resolve(6)), fresh);
  assert.equal(run(cancel).used, 1);
});

test('Fees form rejects non-preview operations, incomplete resource quotes and commands after close', () => {
  const form = createFeeForm(trx);
  try {
    assert.throws(() => form.perform(open({ quote: { version: 1 } })));
    assert.throws(() => form.perform({ op: 'submit' }));
  } finally {
    form.close();
  }
  assert.ok(form.stats.closed);
  assert.throws(() => form.perform(open()));
});
