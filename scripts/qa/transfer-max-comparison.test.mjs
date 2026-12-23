import assert from 'node:assert/strict';
import test from 'node:test';
import { compareMax } from './transfer-max-comparison.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';

test('nine fixed Max previews retain controls and detect every one-unit and zero mutation', async () => {
  const rows = await compareMax();
  assert.equal(rows.length, 27);
  for (const { id, decimals } of maxProfiles) {
    const batch = rows.filter(r => r.id === id);
    assert.deepEqual(batch.map(r => r.kind), ['control', 'minusOne', 'zero']);
    const [control, low, zero] = batch;
    const units = text => {
      const [whole, digits = ''] = text.split('.');
      assert.ok(digits.length <= decimals);
      return BigInt(whole + digits.padEnd(decimals, '0'));
    };
    assert.equal(units(control.amount) - units(low.amount), 1n);
    assert.equal(zero.amount, '0');
    assert.equal(control.before, 'passed', control.beforeReason);
    assert.equal(control.after, 'passed', control.afterReason);
    for (const r of [low, zero]) {
      assert.deepEqual([r.balance, r.fee, r.reserve], [control.balance, control.fee, control.reserve]);
      assert.equal(r.after, 'failed', id);
      assert.match(r.afterReason, /金额不一致/);
      if (id === 'COSMOS-L31') {
        assert.equal(r.before, 'failed');
        assert.match(r.beforeReason, /金额不一致/);
      } else {
        assert.equal(r.before, 'passed', r.beforeReason);
      }
    }
  }
});
