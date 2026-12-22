import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyCases, probeLegacy } from './transfer-legacy-probe.mjs';

test('six source mappings retain their original fixed inputs and roles', () => {
  assert.deepEqual(Object.values(legacyCases).map(r =>
    [r.id, r.network, r.token, r.type, r.amount, r.verifyFiat]), [
    ['EVM-001', 'BNB Chain', 'BNB', 'preview', '0.000001', true],
    ['EVM-003', 'BNB Chain', 'BNB', 'invalid-amounts', null, false],
    ['EVM-004', 'BNB Chain', 'USDT', 'invalid-amount', '0', false],
    ['EVM-007', 'Polygon', 'POL', 'preview', '0.000000000000000001', true],
    ['TRON-002', 'Tron', 'TRX', 'preview', '0.001', true],
    ['TRON-003', 'Tron', 'TRX', 'invalid-amount', '0', false],
  ]);
});

test('offline legacy probes have working controls and report observations without requiring old defects', async () => {
  const report = await probeLegacy();
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  const { amounts, invalid } = report;
  const [correct, wrong, feeOnly, zero, max] = amounts;
  assert.equal(correct.valid, true);
  assert.equal(wrong.valid, false);
  assert.equal(feeOnly.actual, wrong.actual);
  assert.equal(feeOnly.fee, correct.expected);
  assert.equal(zero.expected, legacyCases['EVM-007'].amount);
  assert.equal(max.expected, 'Max');
  assert.equal(max.actual, '0');
  assert.equal(zero.actual, '0');
  for (const r of [...amounts, ...invalid]) assert.equal(typeof r.valid, 'boolean');
  for (const id of ['EVM-004', 'TRON-003']) {
    const [ok, missing, enabled] = invalid.filter(r => r.id === id);
    assert.equal(ok.valid, true);
    assert.equal(enabled.valid, false);
    assert.equal(missing.disabled, true);
    assert.equal(missing.textMatched, false);
  }
});
