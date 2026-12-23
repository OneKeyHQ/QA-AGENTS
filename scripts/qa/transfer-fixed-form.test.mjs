import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { createFixedForm } from './transfer-fixed-form.mjs';

const native = { chain: 'cosmos', prefix: 'osmo', networkId: 'local:osmosis', from: 'sender',
  assetId: 'native', token: 'OSMO', feeAssetId: 'native', feeToken: 'OSMO', memoLimit: 512,
  decimals: 6, feeDecimals: 6, step: '1', minimum: '1', price: '2' };
const token = { ...native, chain: 'evm', networkId: 'local:137', assetId: 'local:137/usdc',
  token: 'USDC', feeToken: 'POL', feeDecimals: 18, memoLimit: 0, price: '1' };
const recipient = t => encodeRecipient(t, new Uint8Array(20).fill(7));
const change = (op, value, mode = 'type') => ({ op, value, mode });
const open = { op: 'open', snapshot: { balance: '1', gas: '1', fee: '0.001', version: 1 } };
const preview = { op: 'preview' }, back = { op: 'back' }, cancel = { op: 'cancel' };

function bind(t, profile, dom) {
  const form = createFixedForm(profile, { dom });
  t.after(() => form.close());
  return form.perform;
}

test('Fixed editor keeps a pasted principal exact, invalidates excess precision and reserves the native fee once', t => {
  for (const dom of [false, true]) {
    const run = bind(t, native, dom);
    assert.deepEqual(run(open).issues, ['address', 'empty']);
    run(change('address', recipient(native)));
    assert.equal(run(change('enter', '0.9990000', 'paste')).disabled, false);
    assert.equal(run(preview).receipt.amount, '0.9990000');
    run(back);
    for (const [raw, error] of [['0.999001', 'excess'], ['0.9990001', 'precision'], ['', 'empty'], ['0.0000', 'zero']]) {
      const state = run(change('enter', raw, 'paste'));
      assert.deepEqual(state.issues, [error]);
      assert.equal(state.value, raw);
      assert.deepEqual(run(preview), state);
    }
    run(change('enter', '0.000001'));
    assert.deepEqual(run({ op: 'fiat' }).fiat, { value: '0.000001', converted: '0.000002', estimate: '<$0.01' });
    assert.equal(run(preview).receipt.amount, '0.000001');
    assert.deepEqual(run(cancel), { screen: 'home', submitted: false, history: 0, previewOpen: false, balance: '1', gas: '1' });
  }
});

test('Fixed editor lists independent address and Memo errors and erases whole graphemes', t => {
  for (const dom of [false, true]) {
    const run = bind(t, native, dom);
    const good = recipient(native);
    run(open);
    run(change('address', good));
    run(change('enter', '0.01'));
    const prefix = 'x'.repeat(512);
    for (const ending of ['e\u0301', '👩🏽‍💻', '👌']) {
      const invalid = run(change('memo', prefix + ending, 'paste'));
      assert.equal(invalid.bytes, 512 + Buffer.byteLength(ending));
      assert.deepEqual(invalid.issues, ['memo']);
      const wrong = recipient({ ...native, prefix: 'cosmos' });
      assert.deepEqual(run(change('address', wrong)).issues, ['address', 'memo']);
      assert.deepEqual(run({ op: 'erase' }).issues, ['address']);
      assert.equal(run(preview).receipt, undefined);
      run(change('address', good, 'paste'));
      assert.equal(run(preview).receipt.memo, prefix);
      run(back);
      assert.equal(run(change('memo', '')).to, good);
      assert.equal(run(preview).receipt.memo, '');
      run(back);
    }
  }
});

test('Fixed tokens keep a separate gas balance. Changing quotes, assets or drafts cannot leak prior values', t => {
  for (const dom of [false, true]) {
    const run = bind(t, token, dom);
    assert.equal(run(open).memoVisible, false);
    assert.throws(() => run(change('memo', 'x')));
    run(change('address', recipient(token)));
    run(change('enter', '0'));
    const short = { op: 'balance', balance: '1', gas: '0.000999999999999999' };
    assert.deepEqual(run(short).issues, ['zero', 'fee']);
    assert.deepEqual(run(change('enter', '1')).issues, ['fee']);
    assert.equal(run({ ...short, gas: '0.001' }).disabled, false);
    const request = version => ({ op: 'request', version, fee: '0.0005' });
    const resolve = version => ({ op: 'resolve', version });
    run(request(2));
    run({ ...request(3), fee: '0.0007' });
    assert.deepEqual(run(preview).issues, ['pending']);
    run(resolve(3));
    assert.equal(run(resolve(2)).fee, '0.0007');
    assert.equal(run(preview).receipt.amount, '1');
    run(back);
    run(request(4));
    const target = { ...token, assetId: 'local:8453/usdc', networkId: 'local:8453', feeToken: 'ETH' };
    const state = run({ op: 'switch', target, snapshot: { ...open.snapshot, version: 5 } });
    assert.deepEqual(state.issues, ['address', 'empty']);
    assert.deepEqual(run(resolve(4)), state);
    run(change('address', recipient(token)));
    run(change('enter', '0.5'));
    assert.equal(run(preview).receipt.assetId, target.assetId);
    run(back);
    run(request(6));
    run(request(7));
    const home = run(cancel);
    assert.deepEqual(run(resolve(7)), home);
    const reopened = run(open);
    assert.equal(reopened.assetId, token.assetId);
    assert.deepEqual(run(resolve(6)), reopened);
  }
});

test('Fixed minimum, step and lifecycle are distinct checks', () => {
  const { perform: run, stats, close } = createFixedForm({ ...native, minimum: '10', step: '5' });
  run(open);
  run(change('address', recipient(native)));
  assert.deepEqual(run(change('enter', '0.000005')).issues, ['minimum']);
  assert.deepEqual(run(change('enter', '0.000011')).issues, ['precision']);
  run(change('enter', '0.00001'));
  run(preview);
  assert.throws(() => run(change('enter', '0')));
  assert.throws(() => run({ op: 'submit' }));
  run(cancel);
  close();
  close();
  assert.throws(() => run(open));
  assert.deepEqual(stats, { opens: 1, cancels: 1, previews: 1, faults: 0, closed: true });
});
