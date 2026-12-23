import assert from 'node:assert/strict';
import test from 'node:test';
import { createMaxForm } from './transfer-max-form.mjs';

const native = {
  policy: 'reserve', networkId: 'fixture-chain', from: 'fixture-sender',
  assetId: 'native', feeAssetId: 'native', token: 'UNIT', feeToken: 'UNIT',
  decimals: 6, feeDecimals: 6, step: '1', numerator: '3', denominator: '2',
};
const recipient = 'fixture-receiver';
const quote = (fields, version = 1) => ({ version, to: recipient, ...fields });
const open = (balance, fields, gas = balance) => ({ op: 'open', snapshot: { balance, gas, quote: quote(fields) } });

function form(t, overrides, options) {
  const driver = createMaxForm({ ...native, ...overrides }, options);
  t.after(() => driver.close());
  return driver.perform;
}

test('Max keeps integer precision and previews the charge, not the rounded reserve', t => {
  for (const dom of [true, false]) {
    const run = form(t, { step: '5' }, { dom });
    assert.equal(run(open('54', { fee: '3' })).reason, 'empty');
    // ceil(3 * 3 / 2) = 5. Of the 49 remaining units only 45 are selectable.
    assert.equal(run({ op: 'max' }).value, '0.000045');
    assert.deepEqual(run({ op: 'preview' }).receipt, {
      networkId: native.networkId, from: native.from, to: recipient,
      assetId: 'native', feeAssetId: 'native', token: 'UNIT', feeToken: 'UNIT',
      fee: '0.000003', amount: '0.000045',
    });
    assert.equal(run({ op: 'back' }).selected, true);
    for (const balance of ['4', '5', '9']) {
      const row = run({ op: 'balance', balance, gas: balance });
      assert.equal(row.value, '0');
      assert.equal(row.reason, 'zero');
      assert.deepEqual(run({ op: 'preview' }), row);
    }
    assert.equal(run({ op: 'balance', balance: '10', gas: '10' }).value, '0.000005');
    assert.equal(run({ op: 'preview' }).receipt.amount, '0.000005');
    run({ op: 'back' });
    const misaligned = run({ op: 'enter', mode: 'type', value: '0.000004' });
    assert.equal(misaligned.disabled, true);
    assert.deepEqual(run({ op: 'preview' }), misaligned);
  }
});

test('network pricing, inclusive L1, resource coverage and zero fees have exact fixed examples', t => {
  const resource = { bandwidth: '8', covered: '6', unitPrice: '2', activated: false, activation: '7' };
  for (const [policy, fields, amount, fee] of [
    ['cap', { gasLimit: '2', base: '5', tip: '1' }, '89', '12'],
    ['split', { l1: '6', l2: '5' }, '90', '11'],
    ['inclusive', { total: '12', l1: '3' }, '89', '12'],
    ['resource', resource, '90', '11'],
    ['resource', { ...resource, activated: true }, '97', '4'],
    ['resource', { ...resource, covered: '9' }, '94', '7'],
    ['resource', { ...resource, covered: '8', activated: true }, '101', '0'],
  ]) {
    const run = form(t, { policy, decimals: 0, feeDecimals: 0 }, { dom: true });
    run(open('101', fields));
    assert.equal(run({ op: 'max' }).value, amount);
    assert.equal(run({ op: 'preview' }).receipt.fee, fee);
  }
  const run = form(t, { policy: 'gas', decimals: 18, feeDecimals: 18 });
  run(open('9007199254740993000000000000063001', { gasLimit: '21000', gasPrice: '3' }));
  assert.equal(run({ op: 'max' }).value, '9007199254740993.000000000000000001');
  assert.equal(run({ op: 'preview' }).receipt.fee, '0.000000000000063');
});

test('separate fees gate preview without reducing principal and keep their own precision', t => {
  const run = form(t, { policy: 'split', assetId: 'token', token: 'TOKEN', feeDecimals: 18 }, { dom: true });
  assert.equal(run(open('1000001', { l1: '1', l2: '2' }, '2')).reason, 'empty');
  const short = run({ op: 'max' });
  assert.equal(short.value, '1.000001');
  assert.equal(short.reason, 'fee');
  assert.deepEqual(run({ op: 'preview' }), short);
  for (const gas of ['3', '4']) {
    assert.equal(run({ op: 'balance', balance: '1000001', gas }).disabled, false);
    const { receipt } = run({ op: 'preview' });
    assert.equal(receipt.amount, '1.000001');
    assert.equal(receipt.fee, '0.000000000000000003');
    assert.equal(receipt.feeAssetId, 'native');
    run({ op: 'back' });
  }
});

test('pending quotes, stale replies, manual edits and cancellation stay isolated per editor', t => {
  for (const dom of [true, false]) {
    const run = form(t, {}, { dom });
    const start = open('100', { fee: '2' });
    const request = (version, fee) => run({ op: 'request', quote: quote({ fee }, version) });
    const resolve = version => run({ op: 'resolve', version });
    run(start);
    assert.equal(run({ op: 'max' }).value, '0.000097');
    const pending = request(2, '4');
    assert.equal(pending.reason, 'pending');
    assert.equal(pending.quote.version, 1);
    assert.equal(pending.value, '0.000097');
    assert.deepEqual(run({ op: 'preview' }), pending);
    assert.deepEqual(request(3, '6'), resolve(2));
    assert.equal(resolve(3).value, '0.000091');
    request(4, '8');
    request(5, '10');
    assert.deepEqual(resolve(5), resolve(4));
    assert.equal(run({ op: 'preview' }).receipt.amount, '0.000085');
    run({ op: 'back' });
    const manual = run({ op: 'enter', mode: 'paste', value: '0.0000840' });
    assert.equal(manual.selected, false);
    request(6, '12');
    assert.equal(resolve(6).reason, 'excess');
    assert.equal(run({ op: 'preview' }).screen, 'edit');
    assert.equal(run({ op: 'balance', balance: '102', gas: '102' }).value, manual.value);
    assert.equal(run({ op: 'preview' }).receipt.amount, manual.value);
    run({ op: 'back' });
    request(7, '2');
    const home = run({ op: 'cancel' });
    assert.deepEqual(home, { screen: 'home', submitted: false, history: 0, previewOpen: false,
      balance: '102', gas: '102' });
    const reopened = run(start);
    assert.equal(reopened.value, '');
    assert.deepEqual(resolve(7), reopened);
    run({ op: 'max' });
    assert.throws(() => run({ op: 'enter', mode: 'type', value: '0.0000001' }));
    assert.equal(run({ op: 'preview' }).reason, 'empty');
    assert.equal(run({ op: 'enter', mode: 'type', value: '0' }).reason, 'zero');
    request(8, '12');
    assert.deepEqual(run({ op: 'cancel' }), resolve(8));
  }
});

test('cleanup faults do not leave an editor available or trigger twice', () => {
  const driver = createMaxForm(native, { fault: 'cleanup', dom: true });
  driver.perform(open('90', { fee: '2' }));
  assert.throws(() => driver.close(), /恢复失败/);
  driver.close();
  assert.equal(driver.stats.closed, true);
  assert.equal(driver.stats.faults, 1);
  assert.throws(() => driver.perform({ op: 'max' }), /表单已关闭/);
});

test('switching context refreshes Max, discards stale fees and ignores the previous network balance', t => {
  const target = { ...native, networkId: 'other-chain', policy: 'split', step: '10',
    assetId: 'token', feeDecimals: 18, price: '2' };
  const start = open('1000003', { fee: '2' });
  const change = { op: 'switch', target, snapshot: open('500009', { l1: '7', l2: '3' }, '10').snapshot };
  for (const dom of [true, false]) {
    const run = form(t, {}, { dom });
    const original = run(start);
    const selected = run({ op: 'max' });
    run({ op: 'request', quote: quote({ fee: '12' }, 2) });
    const switched = run(change);
    assert.equal(switched.selected, true);
    assert.equal(switched.pending, false);
    assert.equal(switched.networkId, target.networkId);
    assert.equal(switched.assetId, target.assetId);
    assert.equal(switched.value, '0.5');
    assert.deepEqual(run({ op: 'resolve', version: 2 }), switched);
    assert.deepEqual(run({ op: 'balance', networkId: native.networkId, balance: '1', gas: '1' }), switched);
    run({ op: 'request', quote: quote({ l1: '7', l2: '4' }, 3) });
    assert.deepEqual(run({ op: 'discard' }), switched);
    assert.deepEqual(run({ op: 'resolve', version: 3 }), switched);
    assert.deepEqual(run({ op: 'fiat' }), { ...switched, fiat: { value: '0.5', converted: '1', estimate: '$1.00' } });
    assert.equal(run({ op: 'preview' }).receipt.networkId, target.networkId);
    run({ op: 'back' });
    assert.deepEqual(run({ op: 'switch', target: native, snapshot: start.snapshot }), selected);
    run(change);
    run({ op: 'cancel' });
    assert.deepEqual(run(start), original);
  }
});

test('fiat rounding and switch residue can each be injected exactly once', t => {
  const start = open('1000003', { fee: '2' });
  const fiat = form(t, { price: '3' }, { fault: 'fiatDrift' });
  fiat(start);
  fiat({ op: 'max' });
  assert.equal(fiat({ op: 'fiat' }).value, '1.000001');
  fiat({ op: 'max' });
  assert.equal(fiat({ op: 'fiat' }).value, '1');
  const run = form(t, {}, { fault: 'switchResidue' });
  const change = { op: 'switch', target: { ...native, networkId: 'next' }, snapshot: start.snapshot };
  run(start);
  run({ op: 'max' });
  assert.equal(run(change).networkId, native.networkId);
  assert.equal(run(change).networkId, 'next');
});
