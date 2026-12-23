import assert from 'node:assert/strict';
import test from 'node:test';
import { probeLegacyRecipient } from './transfer-recipient-legacy.mjs';
import { compareRecipientChecks } from './transfer-recipient-comparison.mjs';

test('same observations separate wrong readings from unavailable evidence and correct controls',async () => {
  const rows = await compareRecipientChecks();
  assert.equal(rows.length,18);
  for (const r of rows) {
    assert.equal(r.current,r.wanted,r.id+' '+r.name);
    if (r.wanted==='passed') assert.equal(r.previous,'passed');
  }
});

// Deliberately synthetic strings. We test preview identity, not network
// address validity. A future stronger original check may reject more probes.
const recipients = {
  evm:'0x' + 'a'.repeat(40),
  tron:'T' + 'b'.repeat(33),
  cosmos:'cosmos1' + 'c'.repeat(38),
};

for (const [chain, to] of Object.entries(recipients)) {
  test(chain + ' preview baselines distinguish complete, incorrect and unavailable identity', async t => {
    const check = async (label, actual) => {
      const result = await probeLegacyRecipient({chain, expected:{to, memo:''}, actual});
      const {ordinary, controlled} = result;
      assert.equal(ordinary === null, chain === 'cosmos');
      for (const verdict of [ordinary, controlled].filter(Boolean)) {
        assert.ok(['passed','failed','blocked'].includes(verdict.status));
        assert.equal(Boolean(verdict.reason), verdict.status !== 'passed');
      }
      t.diagnostic([label, ordinary?.status ?? 'n/a', controlled.status].join(' · '));
      return result;
    };
    const ok = await check('normal', {to, memo:null});
    assert.equal(ok.controlled.status, 'passed');
    if (ok.ordinary) assert.equal(ok.ordinary.status, 'passed');
    const different = await check('wrong', {to:'w'.repeat(to.length)});
    assert.equal(different.controlled.status, 'failed');
    if (different.ordinary) assert.equal(different.ordinary.status, 'failed');
    const similar = await check('middle changed', {to:to.slice(0,10) + '7' + to.slice(11)});
    assert.equal(similar.controlled.status, 'failed');
    const partial = await check('truncated', {to:to.slice(0,6) + '…' + to.slice(-4)});
    assert.equal(partial.controlled.status, 'blocked');
    const stale = await check('unexpected Memo', {to, memo:'previous note'});
    for (const verdict of [stale.ordinary, stale.controlled].filter(Boolean)) {
      if (verdict.status !== 'passed') assert.match(verdict.reason, /备注|memo/i);
    }
  });
}

test('Cosmos proof already checks the whole nonempty Memo, and missing evidence is blocked', async () => {
  const to = recipients.cosmos;
  const check = async (memo, displayed) => {
    const {controlled} = await probeLegacyRecipient({
      chain:'cosmos', expected:{to, memo}, actual:{to, memo:displayed},
    });
    return controlled;
  };
  for (const memo of ['  中文 & <b>42</b>  ', '0'.repeat(508) + '🚀']) {
    assert.equal((await check(memo, memo)).status, 'passed');
    const mismatch = await check(memo, memo + 'x');
    assert.equal(mismatch.status, 'failed');
    assert.match(mismatch.reason, /备注/);
    assert.equal((await check(memo, null)).status, 'blocked');
  }
});

test('unknown chains and unsupported reference Memo cannot become apparent detections', async () => {
  const expected = {to:recipients.evm, memo:'unsupported'};
  for (const chain of ['invalid', 'evm', 'tron'])
    await assert.rejects(probeLegacyRecipient({chain, expected, actual:expected}), TypeError);
});
