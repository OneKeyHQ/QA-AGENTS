// Strict synthetic editor contract. These rules are local assumptions only,
// including the 120-character limit, decimal notation and negative input policy.
import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { createForm } from './transfer-offline-form.mjs';

const asset = {
  networkId: 'fixture-chain', assetId: 'token-1', token: 'TOKEN',
  feeAssetId: 'native', feeToken: 'GAS', from: 'fixture-1', to: 'fixture-2',
  feeDecimals: 6, fee: '0.00001', available: '2', price: '1.25',
};

function editor(t, decimals) {
  const d = createForm({ ...asset, decimals });
  t.after(() => d.close());
  d.open();
  return d;
}

function blockedThenCorrected(d, mode, replacement, label) {
  assert.throws(() => d.fiat(), undefined, label);
  assert.throws(() => d.preview(), undefined, label);
  assert.deepEqual(d.enter(replacement, mode), {
    value: replacement, disabled: false, zero: false, insufficient: false,
  });
  assert.equal(d.fiat().value, replacement);
  assert.equal(d.preview().amount, replacement);
  d.back();
}

for (const decimals of [6, 18]) for (const mode of ['type', 'paste']) {
  const name = mode + ' / ' + decimals + ' decimals';
  const unit = '0.' + '0'.repeat(decimals - 1) + '1';

  test(name + ' rejects malformed text without keeping a spendable previous amount', t => {
    const d = editor(t, decimals);
    const malformed = [
      ' ', '\t', ' 1', '1 ', '1\n', '1\u200b2',
      '.', '.5', '1.', '1..2', '1.2.3',
      '1,000', '0,5', '1_0', '1 000',
      '1e-6', '1E+1', '+1', '−1', '１２', '1．2',
      'NaN', 'Infinity', '0x1', '1 TOKEN',
      unit + '1', unit + '001', '0'.repeat(120) + '1',
    ];
    for (const text of malformed) {
      d.enter('1', mode);
      assert.throws(() => d.enter(text, mode), undefined, JSON.stringify(text));
      blockedThenCorrected(d, mode, unit, JSON.stringify(text));
    }
  });

  test(name + ' clears stale amounts after negative, empty, zero and excess inputs', t => {
    const d = editor(t, decimals);
    const excess = '2' + unit.slice(1);
    for (const text of ['-', '-5', '-0.5', '', '0', '000.000', excess]) {
      d.enter('1', mode);
      assert.deepEqual(d.enter(text, mode), {
        value: text.startsWith('-') ? '' : text, disabled: true,
        zero: text === '0' || text === '000.000', insufficient: text === excess,
      });
      blockedThenCorrected(d, mode, '0.5', text);
    }
  });

  test(name + ' keeps the exact minimum unit and accepts up to 120 characters', t => {
    const d = editor(t, decimals);
    for (const text of [unit, '00' + unit + '00', '0'.repeat(119) + '1', '2.000']) {
      assert.equal(d.enter(text, mode).disabled, false);
      assert.equal(d.preview().amount, text);
      d.back();
    }
  });

  test(name + ' uses exact USD around one cent and the half-cent rounding boundary', t => {
    const d = editor(t, decimals);
    // Fixed USD price 1.25. Exercise each boundary ± one unit of the asset.
    const cases = decimals === 6 ? [
      ['0.007999', '0.00999875', '<$0.01'],
      ['0.008', '0.01', '$0.01'],
      ['0.008001', '0.01000125', '$0.01'],
      ['0.011999', '0.01499875', '$0.01'],
      ['0.012', '0.015', '$0.02'],
      ['0.012001', '0.01500125', '$0.02'],
    ] : [
      ['0.007999999999999999', '0.00999999999999999875', '<$0.01'],
      ['0.008', '0.01', '$0.01'],
      ['0.008000000000000001', '0.01000000000000000125', '$0.01'],
      ['0.011999999999999999', '0.01499999999999999875', '$0.01'],
      ['0.012', '0.015', '$0.02'],
      ['0.012000000000000001', '0.01500000000000000125', '$0.02'],
    ];
    for (const [value, converted, estimate] of cases) {
      d.enter(value, mode);
      assert.deepEqual(d.fiat(), { value, converted, estimate });
      assert.equal(d.preview().amount, value);
      d.back();
    }
  });

  test(name + ' generated padded amounts survive correction after a nonzero subunit', () => {
    const quantities = fc.bigInt({ min: 1n, max: 10n ** BigInt(decimals) - 1n });
    const padding = fc.integer({ min: 0, max: 12 });
    fc.assert(fc.property(quantities, padding, padding, (n, left, right) => {
      const d = createForm({ ...asset, decimals });
      try {
        const value = '0.' + String(n).padStart(decimals, '0');
        const padded = '0'.repeat(left) + value + '0'.repeat(right);
        d.open();
        d.enter(value, mode);
        const expected = d.fiat();
        assert.throws(() => d.enter(padded + '1', mode));
        blockedThenCorrected(d, mode, padded, padded);
        assert.deepEqual(d.fiat(), { ...expected, value: padded });
      } finally {
        d.close();
      }
    }), { seed: 20261221 + decimals, numRuns: 64 });
  });
}
