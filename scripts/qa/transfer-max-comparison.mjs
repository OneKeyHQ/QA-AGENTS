// The same three outgoing readings go through both sets of isolated checks.
// These fixed decimal expectations were computed independently of maxReference
// and the local editor. Reserve and fee are denominated in the fee asset.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { checkMaxReceipt, maxReference } from '../../src/tests/shared/transfer/generative/max.mjs';
import { legacyMax, legacyMaxCases } from './transfer-max-legacy.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';

const expected = {
  //                     balance       maximum       fee           reserve
  'COSMOS-L31':          ['2',          '1.998498',   '0.001001',   '0.001502'],
  'EVM-002':             ['1',          '0.999979',   '0.000021',   '0.000021'],
  'EVM-008':             ['1',          '0.999328',   '0.000672',   '0.000672'],
  'EVM-010':             ['12.345678',  '12.345678',  '0.00208',    '0.00208'],
  'EVM-011':             ['1',          '0.999985',   '0.000015',   '0.000015'],
  'EVM-013':             ['1',          '0.999994',   '0.000006',   '0.000006'],
  'EVM-014':             ['12.345678',  '12.345678',  '0.0000105',  '0.0000105'],
  'EVM-015':             ['1',          '0.999991',   '0.000009',   '0.000009'],
  'TRON-004':            ['20',         '19.9',       '0.1',        '0.1'],
};

function observe(t, amount, fee) {
  const { networkId, assetId, token, feeAssetId, feeToken, from } = t;
  const receipt = { networkId, assetId, token, feeAssetId, feeToken, from, to: t.fixed.quote.to, amount, fee };
  try {
    checkMaxReceipt(t, t.fixed, receipt);
    return { after: 'passed', afterReason: '' };
  } catch (err) {
    if (err.name !== 'AssertionError' && err.name !== 'Error') throw err;
    return { after: err.blocked ? 'blocked' : 'failed', afterReason: err.message };
  }
}

export async function compareMax() {
  assert.deepEqual(maxProfiles.map(t => t.id).sort(), Object.keys(expected).sort());
  const results = [];
  for (const t of maxProfiles) {
    const { id, decimals, feeDecimals, feeToken } = t;
    const old = legacyMaxCases[id];
    assert.deepEqual([t.network, t.token], [old.network, old.token], id);
    const [balance, control, fee, reserve] = expected[id];
    const max = toUnits(control, decimals);
    const ref = maxReference(t, t.fixed);
    assert.deepEqual([ref.balance, ref.maximum, ref.fee, ref.reserve, ref.short],
      [toUnits(balance, decimals), max, toUnits(fee, feeDecimals), toUnits(reserve, feeDecimals), false], id);
    const amounts = { control, minusOne: formatUnits(max - 1n, decimals), zero: '0' };
    for (const [kind, amount] of Object.entries(amounts)) {
      const reading = { id, kind, balance, reserve, fee, amount };
      const before = await legacyMax(id, {
        ...reading, feeToken, referenceFee: fee, ratio: id === 'COSMOS-L31' ? '1.5' : undefined,
      });
      results.push({ ...reading, before: before.status, beforeReason: before.reason, ...observe(t, amount, fee) });
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await compareMax(), null, 2));
}
