import assert from 'node:assert/strict';
import test from 'node:test';
import { exerciseAdvanced } from './transfer-advanced.mjs';

test('Polygon settings validate pending, lower, higher and cleared nonce without invalidating first open', async () => {
  const row = await exerciseAdvanced();
  const [ordinary,contract] = row.context.generation.samples;
  assert.equal(contract.observations[0].actual.disabled,false);
  assert.equal(row.status,'passed');
  for (const sample of [ordinary,contract]) {
    const edited = sample.observations.filter(e => e.op === 'nonce').map(e => e.actual);
    assert.deepEqual(edited.map(o => o.error), ['low','high',...(sample === contract ? ['pending'] : []),'','']);
    assert.equal(edited.at(-1).nonce,'');
    const lastOpen = sample.observations.filter(e => e.op === 'open').at(-1).actual;
    assert.equal(lastOpen.nonce,sample.snapshot.current);
    assert.equal(lastOpen.data,'');
    assert.equal(lastOpen.maxBaseFee,'30');
    assert.equal(lastOpen.gasLimit,'21000');
    assert.equal(lastOpen.priorityFee,'1');
  }
});

test('native data is UTF-8 or raw Hex, contract inputs reject text and recover by replacement', async () => {
  const [ordinary,contract] = (await exerciseAdvanced()).context.generation.samples;
  const previews = sample => sample.observations.filter(e => e.op === 'preview').map(e => e.actual);
  const [text,hex,empty,reopened] = previews(ordinary);
  assert.match(text.data,/转账🙂/);
  assert.equal(Buffer.from(text.hexData.slice(2),'hex').toString('utf8'),text.data);
  assert.equal(hex.hexData,hex.data);
  assert.equal(empty.hexData,'');
  assert.equal(reopened.hexData,'');
  const malformed = contract.observations.slice(1,3);
  assert.ok(malformed.every(e => e.op === 'data' && e.actual.disabled && e.actual.error === 'hex'));
  const recovered = previews(contract)[0];
  assert.equal(recovered.disabled,false);
  assert.equal(recovered.hexData,recovered.data);
  assert.match(recovered.hexData,/^0x([\da-f]{2})+$/);
});

test('exact Polygon caps, identities and editor transitions hold across 32 seeds', async () => {
  const to = 'fixture-third';
  let large = false;
  const paths = new Set();
  for (let seed = 0; seed < 32; seed++) {
    const row = await exerciseAdvanced({seed,to});
    assert.equal(row.status,'passed');
    assert.deepEqual(JSON.parse(JSON.stringify(row)),row);
    const g = row.context.generation;
    assert.equal(g.completed,2);
    assert.equal(g.commands,62);
    assert.equal(g.previews,7);
    for (const s of g.samples) {
      assert.equal(s.state,'home');
      assert.equal(s.executed,s.path.length);
      assert.equal(s.executed,s.observations.length);
      paths.add(s.path.join(' '));
      const limits = s.observations.filter(e => e.op === 'gasLimit').map(e => e.actual);
      assert.deepEqual(limits.slice(0,3).map(o => [o.gasLimit,o.disabled]),
        [['20999',true],['21000',false],['21001',false]]);
      for (const field of ['maxBaseFee','priorityFee']) {
        const edits = s.observations.filter(e => e.op === field).map(e => e.actual);
        assert.deepEqual(edits.map(o => o.disabled),[true,true,false,false]);
        assert.equal(edits[2][field],'0.000000001');
      }
      for (const {actual:o} of s.observations) {
        assert.equal(o.to,to);
        assert.equal(o.amount,'0.000000000000000001');
        if (o.disabled || o.screen === 'home') {
          assert.ok(!('feeCapWei' in o));
        } else {
          const cap = BigInt(o.maxFeeWei) * BigInt(o.gasLimit);
          assert.equal(String(cap),o.feeCapWei);
          if (cap > BigInt(Number.MAX_SAFE_INTEGER)) large = true;
        }
      }
    }
  }
  assert.ok(large);
  assert.equal(paths.size,64);
});

test('faults stop on first mismatch and missing evidence is blocked', async () => {
  const faults = {staleFee:'feeCapWei',priorityAboveMax:'maxFeeWei',hexDrift:'hexData',
    wrongRecipient:'to',amountDrift:'amount',nonceResidue:'nonce',pendingAccepted:'error',
    contractText:'旧费用',missingFee:'feeCapWei'};
  for (const [fault,key] of Object.entries(faults)) {
    const row = await exerciseAdvanced({fault});
    assert.equal(row.status,fault === 'missingFee' ? 'blocked' : 'failed');
    assert.ok(row.firstFailure.reason.includes(key),fault);
    const g = row.context.generation;
    assert.ok(g.completed < g.planned);
    assert.equal(g.samples.length,g.completed + 1);
    assert.equal(g.samples.at(-1).current,row.firstFailure.command);
    assert.match(g.counterexamplePath,/^[01]$/);
    assert.deepEqual(await exerciseAdvanced({fault}),row);
  }
  for (const input of [{to:''},{to:'0x01…ff'},{amount:'0'},{seed:2 ** 31},{fault:'typo'}])
    assert.equal((await exerciseAdvanced(input)).status,'blocked');
});
