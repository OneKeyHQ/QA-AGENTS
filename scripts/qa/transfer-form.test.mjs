import assert from 'node:assert/strict';
import test from 'node:test';
import { createForm } from './transfer-offline-form.mjs';

const asset = {
  networkId: 'fixture-chain', assetId: 'token-1', token: 'TOKEN',
  feeAssetId: 'native', feeToken: 'GAS', from: 'fixture-1', to: 'fixture-2',
  decimals: 18, feeDecimals: 6, fee: '0.00001', available: '9007199254740993', price: '1.25', feeBalance: '2',
};

function form(t, options) {
  const driver = createForm(asset, options);
  t.after(() => driver.close());
  driver.open();
  return driver;
}

test('local editor applies the same numeric rules to input, paste and rejection commands', t => {
  const d = form(t);
  const empty = { value: '', disabled: true, zero: false, insufficient: false };
  assert.deepEqual(d.reject('-', 'minus'), empty);
  assert.deepEqual(d.reject('-5', 'minus'), empty);
  assert.deepEqual(d.reject('-5', 'zero'), empty);
  assert.deepEqual(d.reject('0.0', 'zero'), { ...empty, value: '0.0', zero: true });
  assert.deepEqual(d.reject('', 'empty'), empty);
  const above = '9007199254740993.000000000000000001';
  // The editor must not simply echo whatever result the model predicted.
  assert.deepEqual(d.enter(above, 'paste'), { ...empty, value: above, insufficient: true });
  assert.throws(() => d.preview());
  assert.equal(d.reject('1', 'excess').disabled, false);
  assert.equal(d.enter(asset.available).disabled, false);
  assert.throws(() => d.enter('0.0000000000000000001'));
  assert.throws(() => d.preview());
  assert.throws(() => d.fiat());
  d.enter('0.5');
  assert.equal(d.preview().amount, '0.5');
  d.restore();
  assert.equal(d.home().previewOpen, false);
});

test('DOM and memory previews agree after editing and exact fiat round trips', t => {
  for (const dom of [false, true]) {
    const d = form(t, { dom });
    const tiny = '0.0000000000000000010';
    d.enter(tiny, 'paste');
    assert.deepEqual(d.fiat(), { value: tiny, converted: '0.00000000000000000125', estimate: '<$0.01' });
    const row = d.preview();
    assert.equal(row.amount, tiny);
    assert.equal(row.assetId, asset.assetId);
    assert.equal(row.feeAssetId, asset.feeAssetId);
    assert.deepEqual(d.back(), { value: tiny, previewOpen: false });
    d.enter('0.008');
    assert.equal(d.fiat().estimate, '$0.01');
    d.enter('0.012');
    assert.deepEqual(d.fiat(), { value: '0.012', converted: '0.015', estimate: '$0.02' });
    assert.equal(d.preview().amount, '0.012');
    d.cancel();
    assert.equal(d.home().previewOpen, false);
    assert.equal(d.home().feeBalance, asset.feeBalance);
    assert.equal(d.open().input, '');
    d.restore();
    d.close();
    assert.equal(d.stats.closes, 1);
    assert.equal(d.stats.opens, d.stats.cancels);
    assert.throws(() => d.open());
  }
});

test('a late quote becomes observable only after a cancelled preview and never fires twice', t => {
  const d = form(t, { fault: 'lateQuote' });
  d.cancel();
  assert.equal(d.home().previewOpen, false);
  for (const leak of [true, false]) {
    d.open();
    d.enter('0.5');
    d.preview();
    d.cancel();
    assert.equal(d.home().previewOpen, leak);
  }
  assert.equal(d.stats.faults, 1);
});
