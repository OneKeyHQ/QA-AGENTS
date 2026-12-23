// Exercise the serialized evidence boundary using only synthetic offline forms.
import assert from 'node:assert/strict';
import test from 'node:test';
import { blocked } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { auditRow } from '../../src/tests/shared/transfer/generative/observations.mjs';
import { exercise } from './transfer-controlled.mjs';
import { profiles } from './transfer-profiles.mjs';

const pair = profiles.find(t => t.id === 'EVM-001');
const repair = profiles.find(t => t.id === 'EVM-003');

async function snapshot(t, options) {
  const json = JSON.stringify(await exercise(t, options));
  const row = JSON.parse(json);
  assert.equal(row.status, 'passed', row.firstFailure?.reason);
  assert.equal(auditRow(row, t), true);
  assert.equal(JSON.stringify(row), json, 'auditing must not repair or mutate evidence');
  return row;
}

// Start each mutation with the same known-good JSON. A failure constructing
// the mutation or a TypeError inside the audit must not count as a rejection.
function reject(row, t, label, change) {
  const copy = structuredClone(row);
  change(copy);
  assert.throws(() => auditRow(copy, t), err => err instanceof Error && !(err instanceof TypeError), label);
}

function requireFields(row, t, name, select, keys) {
  for (const key of keys) {
    const value = select(row)[key];
    assert.notEqual(value, undefined, name + '.' + key);
    reject(row, t, name + ' missing ' + key, r => { delete select(r)[key]; });
    reject(row, t, name + ' changed ' + key, r => {
      select(r)[key] = typeof value === 'boolean' ? !value :
        typeof value === 'number' ? value + 1 : String(value) + '-changed';
    });
  }
}

test('all six pilots survive JSON round trips, including a local DOM run', async () => {
  assert.equal(profiles.length, 6);
  for (const t of profiles) {
    const row = await snapshot(t, { seed: -42, dom: t === pair });
    assert.equal(row.layer, t === pair ? 'local-dom' : 'memory');
    assert.equal(row.context.fixed.completed, 1);
    assert.equal(row.context.generation.completed, 2);
  }
});

function* readingLocations(record) {
  for (const [i, sample] of record.samples.entries()) {
    for (const [j, event] of sample.observations.entries()) {
      for (const source of ['before', 'actual']) {
        for (const key of Object.keys(event[source] ?? {})) yield { i, j, op: event.op, source, key };
      }
    }
  }
}

test('no earlier observation can substitute for a missing reading in any pilot or round', async ctx => {
  let deletions = 0;
  for (const t of profiles) {
    const row = await snapshot(t, { seed: 20261221 });
    for (const phase of ['fixed', 'generation']) {
      for (const { i, j, op, source, key } of readingLocations(row.context[phase])) {
        const location = [t.id, phase, i, j, op, source, key].join('.');
        reject(row, t, location, r => {
          delete r.context[phase].samples[i].observations[j][source][key];
        });
        deletions++;
      }
    }
  }
  assert.ok(deletions > 0);
  ctx.diagnostic('Individual reading deletions rejected: ' + deletions);
});

test('each command requires its own readings, including identities before opening and on return', async () => {
  const row = await snapshot(pair);
  const identity = ['networkId', 'assetId', 'from', 'to', 'balance'];
  const home = [...identity, 'history', 'submitted', 'previewOpen', 'feeBalance'];
  const input = ['value', 'disabled', 'zero', 'insufficient'];
  const fields = {
    open: [...identity, 'input'], enter: input, invalid: input,
    fiat: ['value', 'converted', 'estimate'],
    preview: ['networkId', 'assetId', 'token', 'feeAssetId', 'feeToken', 'from', 'to', 'amount', 'fee'],
    back: ['value', 'previewOpen'], cancel: home,
  };
  const event = (r, op) => r.context.generation.samples[0].observations.find(e => e.op === op);
  for (const [op, keys] of Object.entries(fields)) {
    requireFields(row, pair, op, r => event(r, op).actual, keys);
    reject(row, pair, op + ' missing observation', r => { delete event(r, op).actual; });
  }
  requireFields(row, pair, 'before', r => event(r, 'open').before, home);
  requireFields(row, pair, 'cleanup', r => r.cleanup.home, home);
});

test('a different scenario, rule, token precision or source cannot reuse a passing row', async () => {
  const row = await snapshot(pair);
  assert.throws(() => auditRow(row, repair), { blocked: true });
  requireFields(row, pair, 'row', r => r, ['id', 'layer', 'status']);
  requireFields(row, pair, 'rules', r => r.context.rules, Object.keys(pair));
  reject(row, pair, 'extra rule', r => { r.context.rules.allowZeroFee = true; });
  reject(row, pair, 'missing context', r => { delete r.context; });
});

test('re-audit catches a matching fee hiding a wrong principal and cross-chain unit errors', async () => {
  for (const [id, amount] of [['EVM-001', '0.000002'], ['EVM-007', '0'], ['TRON-002', '0.001001']]) {
    const t = profiles.find(p => p.id === id);
    const row = await snapshot(t);
    const preview = r => r.context.fixed.samples[0].observations.find(e => e.op === 'preview').actual;
    assert.notEqual(preview(row).amount, amount);
    reject(row, t, id + ' wrong principal', r => { preview(r).amount = amount; });
    reject(row, t, id + ' wrong fee', r => { preview(r).fee = '0.000003'; });
  }
  const token = profiles.find(t => t.id === 'EVM-004');
  const row = await snapshot(token);
  assert.notEqual(token.assetId, token.feeAssetId);
  reject(row, token, 'charged in the token instead of its gas asset', r => {
    const preview = r.context.generation.samples[0].observations.find(e => e.op === 'preview').actual;
    preview.feeAssetId = preview.assetId;
  });
});

for (const phase of ['fixed', 'generation']) {
  test(phase + ' is bound to the seed, version, samples, commands and final state', async () => {
    const row = await snapshot(pair);
    const record = r => r.context[phase];
    const sample = r => record(r).samples[0];
    requireFields(row, pair, phase, record,
      ['randomSeed', 'rowSeed', 'version', 'planned', 'completed', 'commands', 'previews']);
    requireFields(row, pair, 'sample', sample, ['state', 'executed']);
    reject(row, pair, 'incomplete command', r => { sample(r).current = 'preview'; });
    reject(row, pair, 'cleared pending marker', r => { sample(r).current = ''; });
    reject(row, pair, 'counterexample', r => { record(r).counterexamplePath = '0'; });
    reject(row, pair, 'omitted sample', r => record(r).samples.pop());
    reject(row, pair, 'missing action', r => sample(r).observations.pop());
    reject(row, pair, 'changed label', r => { sample(r).path[1] = 'cancel'; });
    reject(row, pair, 'changed operation', r => { sample(r).observations[1].op = 'cancel'; });
    reject(row, pair, 'wrong form', r => { sample(r).observations[1].form++; });
    for (const [select, key] of [[record, 'samples'], [sample, 'observations'], [sample, 'path']]) {
      reject(row, pair, key + ' must be an array', r => {
        const values = select(r)[key];
        select(r)[key] = { ...values, length: values.length };
      });
    }
  });
}

test('matching counters cannot hide an omitted conversion, a reused round or a changed command', async () => {
  const row = await snapshot(pair);
  const draws = r => r.context.generation.samples;
  reject(row, pair, 'replayed first round', r => { draws(r)[1] = structuredClone(draws(r)[0]); });
  reject(row, pair, 'skipped fiat', r => {
    const first = draws(r)[0];
    const i = first.path.indexOf('fiat');
    assert.ok(i >= 0);
    first.path.splice(i, 1);
    first.observations.splice(i, 1);
    first.executed--;
    r.context.generation.commands--;
    r.stats.fiats--;
  });
  requireFields(row, pair, 'enter', r => draws(r)[0].observations.find(e => e.op === 'enter'), ['mode', 'value']);
  const invalid = r => r.context.fixed.samples[0].observations.find(e => e.kind === 'excess');
  const negative = await snapshot(repair);
  requireFields(negative, repair, 'excess', invalid, ['kind', 'value']);
  reject(negative, repair, 'missing excess warning', r => { invalid(r).actual.insufficient = false; });
  reject(negative, repair, 'enabled invalid input', r => { invalid(r).actual.disabled = false; });
});

test('cleanup and per-action totals must match the recorded transitions', async () => {
  const row = await snapshot(pair);
  requireFields(row, pair, 'stats', r => r.stats,
    ['opens', 'previews', 'backs', 'cancels', 'fiats', 'faults', 'closes']);
  requireFields(row, pair, 'cleanup', r => r.cleanup, ['restored', 'closed']);
  reject(row, pair, 'cleanup must be an object', r => { r.cleanup = true; });
  for (const key of ['restored', 'closed']) {
    reject(row, pair, key + ' string flag', r => { r.cleanup[key] = 'false'; });
  }
});

test('a passing trace cannot override a failure, incomplete status or cleanup error', async () => {
  const row = await snapshot(pair);
  for (const status of ['failed', 'blocked']) {
    reject(row, pair, status, r => { r.status = status; });
  }
  reject(row, pair, 'first failure', r => { r.firstFailure = { phase: 'fixed', reason: 'mismatch' }; });
  reject(row, pair, 'cleanup error', r => { r.cleanup.error = 'cleanup failed'; });
});

test('real offline failures and interruptions cannot be relabelled as successful', async () => {
  for (const options of [{ fault: 'feeOnly' }, { fault: 'pasteLoss' }, { fault: 'restore' },
    { stop() { throw blocked('interrupted'); } }]) {
    const row = JSON.parse(JSON.stringify(await exercise(pair, options)));
    assert.equal(row.status, options.stop ? 'blocked' : 'failed');
    assert.ok(row.firstFailure.reason);
    assert.throws(() => auditRow(row, pair));
    reject(row, pair, row.firstFailure.phase, r => { r.status = 'passed'; });
  }
});
