import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

// Exercise the actual CLI → executor → dynamically imported module path. The
// temporary tree has no CDP, Appium, wallet, or network implementation.
async function fixture(t, { mobileUnavailable = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-executor-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(file, source) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
  write('package.json', '{"type":"module"}');
  for (const name of ['dashboard/test-executor', 'cli/run-handler']) {
    const source = read('src/' + name + '.ts');
    write(name + '.js', ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  write('dashboard/test-registry.js', 'export const groups = []; export const getTestRegistry = () => groups;');
  write('tests/helpers/platform-session.mjs', `
    export const platformFromFile = file => file.split('/')[0];
    export const connectPlatform = async (platform, options) => ({ page: { platform, strict: options?.strictTarget } });
    export const assertTargetPage = () => {};
    export function assertStrictTargetPage(page) {
      if (!page.strict) throw Error('Not a strict session');
    }
  `);
  write('tests/shared/utility/universal-search-platform.mjs', `
    export const unlockSearchWalletIfNeeded = async () => {};
    export const assertNoSearchApproval = async () => {};
  `);
  write('tests/mobile/_appium.mjs', `
    export const connectDriver = async () => {
      if (${mobileUnavailable}) throw Error('device offline');
      return { platform: 'mobile' };
    };
    export const disconnectDriver = async () => {};
  `);
  write('tests/state.mjs', 'export const calls = []; export const reports = {};');
  write('tests/helpers/index.mjs', `
    import { calls } from '../state.mjs';
    export const RESULTS_DIR = import.meta.dirname;
    export const connectCDP = async () => ({ page: {} });
    export const unlockWalletIfNeeded = async () => {};
    export const dismissOverlays = async () => {};
    export const registry = { resolve: async () => { calls.push('assert'); return { isVisible: () => true }; } };
  `);
  write('tests/helpers/preconditions.mjs', `
    import { reports } from '../state.mjs';
    export const runPreconditions = () => reports.template;
  `);
  for (const name of ['components', 'execution-policy']) {
    const path = new URL('../../src/tests/helpers/' + name + '.mjs', import.meta.url);
    write('tests/helpers/' + name + '.mjs', 'export * from ' + JSON.stringify(path.href));
  }
  const load = path => import(pathToFileURL(join(root, path)));
  const { groups } = await load('dashboard/test-registry.js');
  const { runCases, resolveIds } = await load('cli/run-handler.js');
  const { getState } = await load('dashboard/test-executor.js');
  function register(file, ids, source) {
    write('tests/' + file, source);
    groups.push({ file, platform: file.split('/')[0], category: 'sample', group: 'sample',
      cases: ids.map(id => ({ id, name: id })) });
  }
  return {
    ...await load('tests/state.mjs'), register, getState, resolveIds,
    run: (...ids) => runCases(ids, true),
    template: read('.claude/CLAUDE.md').split('## Test Module Contract')[1].split('```javascript\n')[1].split('```')[0],
  };
}

test('explicit ID lists reject unknown and duplicate entries before any case runs', async t => {
  const f = await fixture(t);
  f.register('api/swap/example.test.mjs', ['A-001', 'A-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = ['A-001','A-002'].map(id => ({
      id, fn: () => { calls.push(id); return { status: 'passed' }; }
    }));
  `);
  await assert.rejects(f.resolveIds('   '), /filter/i);
  for (const second of ['UNKNOWN-002', 'A-001']) {
    const ids = ['A-001', second];
    await assert.rejects(f.resolveIds(ids.join(', ')), new RegExp(second));
    const output = await f.run(...ids);
    assert.equal(output.ok, false);
    assert.equal(output.exitCode, 1);
    assert.match(output.cases[0].error, new RegExp(second));
    assert.deepEqual(f.calls, []);
  }
  const ids = await f.resolveIds('A-002, A-001');
  assert.equal((await f.run(...ids)).ok, true);
  assert.deepEqual(f.calls, ['A-002', 'A-001']);
});

test('Desktop Market home requires an existing verified session on the CLI → Dashboard path', async t => {
  const f = await fixture(t);
  f.register('desktop/market/home.test.mjs', ['MARKET-HOME-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = [{ id: 'MARKET-HOME-002', fn(page) {
      calls.push(page.strict);
      return { status: 'passed', steps: [{ name: '首页', status: 'passed' }] };
    } }];
  `);
  const output = await f.run('MARKET-HOME-002');
  assert.equal(output.ok, true);
  assert.deepEqual(f.calls, [true]);
});

test('Desktop Market search requires an existing verified session on the CLI → Dashboard path', async t => {
  const f = await fixture(t);
  f.register('desktop/market/search.test.mjs', ['MARKET-SEARCH-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = [{ id: 'MARKET-SEARCH-002', fn(page) {
      calls.push(page.strict);
      return { status: 'passed', steps: [{ name: '首页', status: 'passed' }] };
    } }];
  `);
  const output = await f.run('MARKET-SEARCH-002');
  assert.equal(output.ok, true);
  assert.deepEqual(f.calls, [true]);
});

test('Desktop Market chart requires an existing verified session on the CLI → Dashboard path', async t => {
  const f = await fixture(t);
  f.register('desktop/market/chart.test.mjs', ['MARKET-CHART-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = [{ id: 'MARKET-CHART-002', fn(page) {
      calls.push(page.strict);
      return { status: 'passed', steps: [{ name: '首页', status: 'passed' }] };
    } }];
  `);
  const output = await f.run('MARKET-CHART-002');
  assert.equal(output.ok, true);
  assert.deepEqual(f.calls, [true]);
});

test('Desktop Market favorite requires an existing verified session on the CLI → Dashboard path', async t => {
  const f = await fixture(t);
  f.register('desktop/market/favorite.test.mjs', ['MARKET-FAV-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = [{ id: 'MARKET-FAV-002', fn(page) {
      calls.push(page.strict);
      return { status: 'passed', steps: [{ name: '首页', status: 'passed' }] };
    } }];
  `);
  const output = await f.run('MARKET-FAV-002');
  assert.equal(output.ok, true);
  assert.deepEqual(f.calls, [true]);
});

test('Desktop Market detail requires an existing verified session on the CLI → Dashboard path', async t => {
  const f = await fixture(t);
  f.register('desktop/market/detail.test.mjs', ['MARKET-DETAIL-002'], `
    import { calls } from '../../state.mjs';
    export const testCases = [{ id: 'MARKET-DETAIL-002', fn(page) {
      calls.push(page.strict);
      return { status: 'passed', steps: [{ name: '详情页', status: 'passed' }] };
    } }];
  `);
  const output = await f.run('MARKET-DETAIL-002');
  assert.equal(output.ok, true);
  assert.deepEqual(f.calls, [true]);
});

test('returned steps cannot erase tracker failures, skips or a failed restoration', async t => {
  const f = await fixture(t);
  const ids = ['normal', 'failure', 'skip', 'restore', 'next'];
  f.register('desktop/market/group.test.mjs', ids, `
    import { createStepTracker } from '../../helpers/components.mjs';
    import { calls } from '../../state.mjs';
    export const testCases = ${JSON.stringify(ids)}.map(id => ({ id, fn: () => {
      calls.push(id);
      const t = createStepTracker(id);
      if (id === 'normal') console.log('  [OK] helper ready');
      t.add('加载市场', 'passed', 'ready');
      const result = t.result();
      result.steps = [...result.steps];
      if (id === 'failure') t.add('行情核对', 'failed', 'mismatch');
      if (id === 'skip') t.skip('检查明细', 'no sample');
      if (id === 'restore') t.add('恢复自选', 'failed', 'not restored');
      return { ...result, errors: [] };
    }}));
  `);
  const output = await f.run(...ids);
  assert.deepEqual(output.cases.map(c => c.status), ['passed', 'failed', 'skipped', 'failed', 'skipped']);
  assert.deepEqual(f.calls, ids.slice(0, -1));
  assert.equal(output.cases[2].partial, true);
  const { queue } = f.getState();
  assert.equal(queue[0].steps.length, 1);
  assert.equal(queue[1].steps.at(-1).detail, 'mismatch');
  assert.equal(queue[1].summary.failed, 1);
  assert.equal(queue[3].fatalRestore, true);
  assert.match(queue[4].error, /恢复/);
});

test('a lowercase Swap API ID runs alone without UI setup or duplicate tracker evidence', async t => {
  const f = await fixture(t);
  const id = 'okx-ethereum-native-usdc';
  f.register('api/swap/okx.test.mjs', [id], `
    import { createStepTracker } from '../../helpers/components.mjs';
    export const setup = () => { throw Error('API does not use UI setup'); };
    export const testCases = [{ id: '${id}', fn: (...args) => {
      const t = createStepTracker('${id}');
      t.add('询价', args.length ? 'failed' : 'passed', 'HTTP 200');
      t.add('命中渠道', 'passed', 'fixture');
      return t.result();
    }}];
  `);
  const ids = await f.resolveIds(id);
  assert.deepEqual(ids, [id]);
  assert.equal((await f.run(...ids)).ok, true);
  const item = f.getState().queue[0];
  assert.equal(item.steps.length, 2);
  assert.equal(item.summary.passed, 2);
});

for (const mode of ['stop', 'restore']) {
  test(`${mode} preserves a later platform's preconnection failure`, async t => {
    const f = await fixture(t, { mobileUnavailable: true });
    f.register('desktop/sample/group.test.mjs', ['first', 'next'], `
      import { stopRun } from '../../../dashboard/test-executor.js';
      export const setup = () => { if ('${mode}' === 'stop') stopRun(); };
      export const testCases = ['first','next'].map(id => ({
        id, fn: () => ({ status: 'failed', fatalRestore: true })
      }));
    `);
    f.register('mobile/modules/example/test/group.test.mjs', ['mobile'], '');
    const output = await f.run('first', 'mobile', 'next');
    assert.deepEqual(output.cases.map(c => c.status), ['failed', 'failed', 'skipped']);
    assert.match(output.cases[1].error, /device offline/);
    assert.equal(f.getState().queue[1].status, 'failed');
  });
}

test('the desktop template respects the same blocked, skipped and ready states via Dashboard and CLI', async t => {
  const f = await fixture(t);
  f.register('desktop/swap/example.test.mjs', ['SWAP-001'], f.template);
  for (const [expected, canRun, skip] of [['failed', false, true], ['skipped', true, true], ['passed', true, false]]) {
    f.calls.length = 0;
    f.reports.template = { canRun, shouldSkip: id => skip && id === 'SWAP-001' };
    const output = await f.run('SWAP-001');
    assert.deepEqual(f.calls, expected === 'passed' ? ['assert'] : []);
    assert.equal(f.getState().queue[0].status, expected);
    assert.equal(output.cases[0].status, expected);
    assert.equal(output.ok, expected === 'passed');
    assert.equal(output.exitCode, expected === 'failed' ? 1 : 0);
    if (expected !== 'passed') assert.match(output.cases[0].error, /前置/);
  }
});

test('setup is shared within one file, checked per case, and refreshed after switching files', async t => {
  const f = await fixture(t);
  f.register('desktop/sample/group.test.mjs', ['a', 'b', 'c'], `
    import { calls } from '../../state.mjs';
    export function setup() {
      calls.push('setup');
      return { shouldSkip: id => id === 'b' };
    }
    export const testCases = ['a', 'b', 'c'].map(id => ({ id, fn: () => {
      calls.push(id); return {status: 'passed'};
    }}));
  `);
  f.register('web/sample/group.test.mjs', ['web'], `
    export function setup() { throw Error('setup failed'); }
    export const testCases = [{ id:'web', fn: () => ({status:'passed'}) }];
  `);
  const output = await f.run('a', 'b', 'web', 'c');
  assert.deepEqual(f.calls, ['setup', 'a', 'setup', 'c']);
  assert.deepEqual(output.cases.map(c => c.status), ['passed', 'skipped', 'failed', 'passed']);
});

test('a blocked setup stays blocked for every case in the group', async t => {
  const f = await fixture(t);
  f.register('desktop/sample/blocked.test.mjs', ['one', 'two'], `
    import { calls } from '../../state.mjs';
    export function setup() {
      calls.push('setup');
      return { canRun: false, shouldSkip: () => true };
    }
    export const testCases = ['one','two'].map(id => ({ id, fn: () => calls.push(id) }));
  `);
  const output = await f.run('one', 'two');
  assert.deepEqual(f.calls, ['setup']);
  assert.equal(output.summary.failed, 2);
  assert.equal(output.summary.skipped, 0);
});

test('a stop during setup prevents dispatch and is visible in CLI results', async t => {
  const f = await fixture(t);
  f.register('desktop/sample/stopped.test.mjs', ['one', 'two'], `
    import { calls } from '../../state.mjs';
    import { stopRun } from '../../../dashboard/test-executor.js';
    export async function setup() { stopRun(); }
    export const testCases = ['one','two'].map(id => ({ id, fn: () => calls.push(id) }));
  `);
  const output = await f.run('one', 'two');
  assert.deepEqual(f.calls, []);
  assert.deepEqual(output.cases.map(c => c.status), ['failed', 'skipped']);
  assert.match(output.cases[0].error, /Stopped/);
  assert.equal(output.exitCode, 1);
});

test('failure evidence outranks skips, incomplete results cannot pass, and legacy status-only results still work', async t => {
  const f = await fixture(t);
  const passed = { status: 'passed' };
  const rows = [
    [undefined, 'failed'], [{}, 'failed'], [{ status: 'other' }, 'failed'],
    [{ ...passed, steps: [] }, 'failed'], [{ ...passed, summary: { total: 0 } }, 'failed'],
    [{ ...passed, partial: true }, 'skipped'], [{ ...passed, steps: [{ status: 'skipped' }] }, 'skipped'],
    [{ ...passed, steps: [passed, { ...passed, detail: 'SKIP: sample' }] }, 'skipped'],
    [{ ...passed, summary: { passed: 1, skipped: 1, total: 2 } }, 'skipped'],
    [{ ...passed, rowResults: [{ ...passed, complete: false }] }, 'skipped'],
    [{ status: 'skipped', steps: [{ status: 'failed', detail: 'broken' }] }, 'failed'],
    [{ ...passed, partial: true, summary: { failed: 1 } }, 'failed'],
    [{ ...passed, errors: ['assertion failed'] }, 'failed'],
    [{ ...passed, steps: [passed], summary: { total: 2, passed: 2 } }, 'failed'],
    [{ ...passed, blocked: true }, 'skipped'],
    [{ ...passed, notRun: ['unavailable'] }, 'skipped'],
    [{ ...passed, notRun: [] }, 'passed'],
    [passed, 'passed'], [{ ...passed, steps: [passed] }, 'passed'],
    [{ ...passed, steps: [passed], summary: { total: 1, passed: 0, failed: 0, skipped: 0 } }, 'failed'],
    [{ ...passed, summary: { total: 2, passed: 1, failed: 0, skipped: 0 } }, 'failed'],
    [{ ...passed, total: 2, passed: 1, failed: 0, skipped: 0 }, 'failed'],
    [{ ...passed, summary: { total: 1, passed: 1, failed: 0, skipped: 0 } }, 'passed'],
  ];
  const ids = rows.map((_, i) => String(i));
  f.register('desktop/sample/results.test.mjs', ids, `
    export const testCases = ${JSON.stringify(rows.map(([r]) => r))}.map((r,i) => ({
      id: String(i), fn: async () => r ?? undefined
    }));
  `);
  const output = await f.run(...ids);
  assert.deepEqual(output.cases.map(c => c.status), rows.map(([, expected]) => expected));
  assert.equal(f.getState().queue[7].partial, true);
  assert.equal(output.ok, false);
});

test('API and mobile dispatch retain distinct signatures, mobile skipped checks and fatal restoration stop', async t => {
  const f = await fixture(t);
  f.register('api/swap/group.test.mjs', ['api'], `
    export const setup = () => { throw Error('API setup should not run'); };
    export const testCases = [{ id:'api', fn: (...args) => ({status: args.length ? 'failed' : 'passed'}) }];
  `);
  f.register('mobile/modules/example/test/group.test.mjs', ['mobile'], `
    export const platform = 'mobile';
    export const setup = () => ({ shouldSkip: () => false });
    export const testCases = [{ id:'mobile', fn: driver => ({
      status: driver.platform === 'mobile' ? 'passed' : 'failed',
      steps: [{status:'passed'}, {status:'skipped', detail:'not verified'}]
    }) }];
  `);
  f.register('desktop/sample/run.test.mjs', ['restore'], `
    export const run = () => ({ status:'passed', fatalRestore:true });
  `);
  f.register('desktop/sample/next.test.mjs', ['next'], `
    export const testCases = [{id:'next', fn: () => {throw Error('must not run')}}];
  `);
  const output = await f.run('api', 'mobile', 'restore', 'next');
  assert.deepEqual(output.cases.map(c => c.status), ['passed', 'skipped', 'failed', 'skipped']);
  assert.equal(output.cases[1].partial, true);
  assert.match(output.cases[1].error, /not verified/);
  assert.match(output.cases[3].error, /恢复/);
});
