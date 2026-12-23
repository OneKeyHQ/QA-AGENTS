import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { controlled, exercise, parseArgs } from './transfer-controlled.mjs';
import { legacyCases } from './transfer-legacy-probe.mjs';
import { compareChecks, compareFaults, minimizePaste } from './transfer-comparison.mjs';
import { profiles } from './transfer-profiles.mjs';
import { scenarioSeed } from '../../src/tests/shared/transfer/generative/inputs.mjs';
import { blocked, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { runSequence, runRecord } from '../../src/tests/shared/transfer/generative/model.mjs';

const blockedOnly = error => error.blocked === true;

test('offline transfer modes never inspect wallet configuration, even during import', () => {
  // Start with an empty module cache and intercept configuration access before
  // loading the catalog. The real wallet file is never opened by this probe.
  const script = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import assert from 'node:assert/strict';
    const accesses = [];
    for (const method of ['existsSync', 'readFileSync']) {
      const original = fs[method];
      fs[method] = (file, ...args) => {
        if (!String(file).endsWith('runtime-config.json')) return original(file, ...args);
        accesses.push(method);
        return method === 'existsSync' ? true : '{}';
      };
    }
    syncBuiltinESMExports();
    const { controlled } = await import('./transfer-controlled.mjs');
    for (const mode of [{}, {fields:true}, {max:true}, {fixed:true}, {fees:true}]) {
      assert.ok((await controlled({...mode, dom:false})).passed);
    }
    assert.deepEqual(accesses, []);
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script],
    { cwd:import.meta.dirname, env:{}, encoding:'utf8', timeout:15000 });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
});

test('registered source intents match the six synthetic profiles, with no catch-all selector', async () => {
  assert.deepEqual(profiles.map(t => t.id), Object.keys(legacyCases));
  for (const t of profiles) {
    for (const [key, value] of Object.entries(legacyCases[t.id])) assert.equal(t[key], value);
  }
  for (const args of [['--id','EVM-002'],['--id','evm-001'],['--id','EVM-001,TRON-002'],
    ['--id','EVM-001','--id','EVM-004'],['--all'],['--mode','submit'],['--seed'],
    ['--seed','2147483648'],['--seed','1e2'],['--seed','0','--seed','1']])
    assert.throws(() => parseArgs(args), blockedOnly);
  await assert.rejects(controlled({id:'TRON-*'}), blockedOnly);
  assert.deepEqual(parseArgs(['--seed','-2147483648','--id','TRON-002']),
    {id:'TRON-002', seed:-2147483648});
});

test('a local DOM run reads the same six complete traces as memory and one-at-a-time replay', async () => {
  const local = await controlled();
  const fast = await controlled({dom:false});
  assert.ok(local.passed && fast.passed);
  assert.equal(local.rowResults.length, 6);
  for (const [i, row] of local.rowResults.entries()) {
    assert.deepEqual(row, {...fast.rowResults[i], layer:'local-dom'});
    assert.deepEqual((await controlled({id:row.id, dom:false})).rowResults[0], fast.rowResults[i]);
    assert.equal(row.context.fixed.completed, 1);
    assert.equal(row.context.generation.completed, 2);
    assert.notEqual(scenarioSeed(local.seed, profiles[i]),
      scenarioSeed(local.seed, {...profiles[i],scenarioVersion:2}));
  }
});

test('32 additional seeds hit all mandatory input transitions and both entry methods on every row', async () => {
  let samples = 0;
  for (let seed = 0; seed < 32; seed++) {
    const suite = await controlled({seed, dom:false});
    assert.ok(suite.passed);
    for (const [i, row] of suite.rowResults.entries()) {
      const t = profiles[i];
      const units = value => toUnits(value, t.decimals);
      const draws = row.context.generation.samples;
      samples += draws.length;
      const events = draws.flatMap(s => s.observations);
      const methods = new Set(events.filter(e => e.op === 'enter').map(e => e.mode));
      assert.deepEqual(methods, new Set(['type','paste']));
      const path = events.map(e => e.kind ?? e.op).join(' ');
      assert.match(path, /back/);
      assert.match(path, /empty/);
      const values = events.filter(e => e.op === 'preview').map(e => units(e.actual.amount));
      if (t.verifyFiat) {
        const a = units(t.amount);
        assert.deepEqual(values.slice(0,3), [a,a+1n,a]);
        assert.equal(values.at(-2) - values.at(-1), 1n);
        assert.equal(events.filter(e => e.op === 'fiat').length, values.length);
        assert.match(path, /preview cancel open enter fiat preview/);
      } else if (t.scenario === 'repair') {
        assert.match(path, /zero excess enter preview/);
        assert.match(path, /zero minus enter preview/);
        const excess = events.filter(e => e.kind === 'excess').map(e => units(e.actual.value)-units(t.available));
        assert.equal(excess[0], 1n);
        assert.ok(excess.length === 3 && excess.slice(1).every(n => n >= 2n && n <= 16n));
      } else {
        for (const s of draws) {
          const trace = s.observations.map(e => e.kind ?? e.op).join(' ');
          assert.match(trace, /zero enter preview back zero empty enter preview/);
          assert.match(trace, /cancel open enter preview cancel$/);
        }
      }
    }
  }
  assert.equal(samples, 384);
});

test('input step may be larger than the smallest representable unit', async () => {
  const t = {...profiles[1], step:'100'};
  const row = await exercise(t);
  assert.equal(row.status,'passed');
  const events = row.context.generation.samples.flatMap(s => s.observations);
  const units = e => toUnits(e.value,t.decimals);
  assert.equal(units(events.find(e => e.kind === 'excess')) - toUnits(t.available,t.decimals), 100n);
  assert.ok(events.filter(e => e.op === 'enter').every(e => units(e) % 100n === 0n));
});

test('missing prices, balances, fee rules, input precision and impossible ranges cannot count as passes', async () => {
  for (const [index, bad] of [[0,{price:''}], [3,{decimals:6}], [0,{fee:'0'}],
    [2,{feeBalance:'0'}], [2,{feeMode:'native'}], [2,{feeDecimals:undefined}],
    [0,{step:'0'}], [0,{available:''}], [0,{fee:undefined}], [4,{ceiling:'0.000004'}],
    [4,{feeBalance:undefined}], [5,{from:''}], [5,{assetId:''}]]) {
    const row = await exercise({...profiles[index], ...bad});
    assert.equal(row.status,'blocked');
    assert.equal(row.context.generation.commands,0);
    assert.equal(row.context.fixed.commands,0);
  }
});

test('illegal jumps and stops cannot be silently skipped, retried or counted as completed', async () => {
  const record = runRecord(0,0,1);
  await assert.rejects(runSequence([{op:'preview'}], {}, record), /非法模型转换/);
  assert.equal(record.commands, 0);
  let calls = 0;
  const row = await exercise(profiles[0], {stop() { if (++calls === 16) throw blocked('停止'); }});
  assert.equal(row.status,'blocked');
  assert.equal(row.firstFailure.reason,'停止');
  assert.equal(row.context.generation.completed,0);
  assert.equal(row.context.generation.samples.length,1);
  assert.equal(calls,16);
  assert.ok(row.cleanup.restored && row.cleanup.closed);
});

test('new checks reject isolated mismatches and accept controls against the original source examples', async () => {
  const {amounts, invalid, excess} = await compareChecks();
  for (const r of amounts) assert.equal(r.accepted, r.probe === 'correct');
  for (const r of invalid) assert.equal(r.accepted, r.textMatched && r.disabled);
  for (const r of excess) {
    assert.deepEqual(r.inputs, ['-5','0','999999']);
    assert.equal(r.accepted,r.disabled);
  }
  for (const r of [...amounts,...invalid,...excess]) {
    assert.equal(typeof r.oldAccepted,'boolean');
    if (r.accepted) assert.ok(r.oldAccepted);
  }
});

test('an isolated paste drift shrinks to one unit and replays in a fresh editor', () => {
  const r = minimizePaste();
  assert.equal(r.minimal, '0.000000000000000001');
  assert.equal(r.observed, '0');
  assert.ok(r.shrinks > 0);
});

test('sixteen single faults fail at the observation in both layers, with reproducible first failures', async () => {
  const fast = await compareFaults(false);
  const local = await compareFaults(true);
  assert.equal(fast.length,16);
  for (const [i,r] of fast.entries()) {
    assert.equal(r.status,'failed',r.fault);
    assert.equal(r.firstFailure.phase,r.expected);
    assert.equal(r.stats.faults,1);
    assert.equal(r.stats.closes,1);
    assert.equal(r.cleanup.restored,r.fault !== 'restore');
    assert.deepEqual(local[i],{...r, layer:'local-dom'});
    if (r.expected === 'generated') {
      assert.match(r.path,/^\d+$/);
      assert.ok(r.trace.current);
      const t = profiles.find(t => t.id === r.id);
      const replay = await exercise(t, {fault:r.fault, seed:r.seed});
      assert.deepEqual(replay.firstFailure,r.firstFailure);
      assert.equal(replay.context.generation.counterexamplePath, r.path);
      assert.deepEqual(replay.context.generation.samples.at(-1), r.trace);
    }
  }
});
