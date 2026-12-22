import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyMax, legacyMaxCases } from './transfer-max-legacy.mjs';

const base = { balance: '10', reserve: '0.001', fee: '0.001', referenceFee: '0.001', ratio: '1' };

test('Max controls and isolated legacy assertions for outgoing amount mutations', async t => {
  assert.equal(Object.keys(legacyMaxCases).length, 9);
  for (const tc of Object.values(legacyMaxCases)) {
    const { id, network, token } = tc;
    const correct = token === 'USDC' ? '10' : '9.999';
    const wrong = token === 'USDC' ? '9.999999'
      : token === 'JUNO' || token === 'TRX' ? '9.998999' : '9.998999999999999999';
    const [control, low, zero] = await Promise.all([correct, wrong, '0'].map(amount => legacyMax(id, { ...base, amount })));
    t.diagnostic([id, network, token, control.layer, control.status, low.status, zero.status].join(' '));
    assert.equal(control.status, 'passed', control.reason);
    if (id === 'COSMOS-L31') {
      for (const probe of [low, zero]) {
        assert.equal(probe.status, 'failed');
        assert.match(probe.reason, /金额不一致/);
      }
    } else {
      assert.deepEqual(control.fields, ['network', 'token']);
      assert.equal(low.status, 'passed');
      assert.equal(zero.status, 'passed');
    }
  }
});

test('Juno checks an independent reserve rounded up to micro units and blocks drift or missing data', async () => {
  const row = { ...base, ratio: '1.0001', reserve: '0.001001', amount: '9.998999' };
  const probe = update => legacyMax('COSMOS-L31', { ...row, ...update });
  assert.equal((await probe({})).status, 'passed');
  for (const update of [{ reserve: '0.001' }, { reserve: undefined }, { referenceFee: undefined }, { balance: undefined },
    { balance: row.reserve }, { fee: '0' }, { fee: '0.001001' }]) {
    assert.equal((await probe(update)).status, 'blocked');
  }
  await assert.rejects(legacyMax('UNKNOWN', row), /Unknown Max case/);
});
