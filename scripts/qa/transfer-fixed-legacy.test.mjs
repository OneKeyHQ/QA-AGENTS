import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyFixed, legacyFixedCases } from './transfer-fixed-legacy.mjs';

test('isolated fixed preview decisions on six original inputs and fee, address, amount and Memo changes', async () => {
  const adjacent = {
    'COSMOS-L32':'0.010001', 'COSMOS-L34':'0.000101', 'COSMOS-L35':'0.000201',
    'COSMOS-L36':'1.000001', 'EVM-009':'0.000002', 'EVM-016':'0.000100000000000001',
  };
  assert.equal(Object.keys(legacyFixedCases).length,7);
  for (const [id,next] of Object.entries(adjacent)) {
    const tc = legacyFixedCases[id];
    const prefix = tc.line ? 'fixture1' : '0xaa00';
    const base = {amount:tc.amount,fee:'0.003',memo:tc.memo,expectedTo:prefix + 'a'.repeat(36)};
    const probe = changes => legacyFixed(id,{...base,...changes});
    const control = await probe({});
    assert.equal(control.status,'passed',control.reason);
    // The ordinary EVM helper tolerates numerical differences below 1e-12.
    assert.equal((await probe({amount:next})).status,id === 'EVM-016' ? 'passed' : 'failed',id);
    assert.equal((await probe({fee:'0.004'})).status,'passed',id);
    assert.equal((await probe({fee:undefined})).status,tc.line ? 'blocked' : 'passed',id);
    assert.equal((await probe({to:prefix + 'b'.repeat(32) + 'aaaa'})).status,tc.line ? 'failed' : 'passed',id);
    assert.equal((await probe({to:prefix + 'b'.repeat(36)})).status,'failed',id);
    if (tc.memo) {
      const changed = await probe({memo:'wrong'});
      assert.equal(changed.status,'failed',id);
      assert.match(changed.reason,/预览备注/);
    }
  }
});

test('OP zero callback checks disabled state even if the warning is missing', async () => {
  const probe = (textMatched,disabled) => legacyFixed('EVM-012',{textMatched,disabled});
  assert.equal((await probe(true,true)).status,'passed');
  assert.equal((await probe(false,true)).status,'passed');
  assert.equal((await probe(true,false)).status,'failed');
  assert.equal((await probe(false,false)).status,'failed');
  assert.equal((await probe(false,undefined)).status,'blocked');
  await assert.rejects(legacyFixed('EVM-001',{}),/Unknown fixed/);
});
