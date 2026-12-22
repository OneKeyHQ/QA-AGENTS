import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// Execute the documented module with the real tracker and summary policy.
// Isolate CDP and the wallet preconditions at the import boundary.
test('the desktop template propagates failures, skips and fatal restoration to the runner', async t => {
  const root = mkdtempSync(join(tmpdir(), 'qa-template-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const guide = readFileSync(new URL('../../.claude/CLAUDE.md', import.meta.url), 'utf8');
  const source = guide.split('## Test Module Contract')[1].split('```javascript\n')[1].split('```')[0];
  const file = join(root, 'desktop/swap/example.mjs');
  mkdirSync(join(root, 'desktop/swap'), { recursive: true });
  mkdirSync(join(root, 'helpers'));
  writeFileSync(file, source);
  for (const name of ['components', 'execution-policy']) {
    const path = new URL('../../src/tests/helpers/' + name + '.mjs', import.meta.url);
    writeFileSync(join(root, 'helpers', name + '.mjs'), 'export * from ' + JSON.stringify(path.href));
  }
  writeFileSync(join(root, 'helpers/index.mjs'), `
    export const RESULTS_DIR = import.meta.dirname;
    export const connectCDP = async () => ({ page: {} });
    export const unlockWalletIfNeeded = async () => {};
    export const dismissOverlays = async () => {};
    export const registry = { resolve: async () => ({ isVisible: async () => true }) };
  `);
  writeFileSync(join(root, 'helpers/preconditions.mjs'), `
    export const runPreconditions = async () => ({ canRun: true, shouldSkip: id => id === 'skip' });
  `);
  const { run, testCases } = await import(pathToFileURL(file));
  assert.equal((await run()).status, 'passed');
  const skipped = { id: 'skip', fn: () => assert.fail('precondition ignored') };
  testCases.push(skipped);
  assert.equal((await run()).status, 'skipped');
  for (const result of [undefined, { status: 'passed', steps: [] },
    { status: 'passed', steps: [{ status: 'skipped' }] }, { status: 'failed' }]) {
    testCases.splice(0, testCases.length, { id: 'failure', fn: async () => result });
    assert.equal((await run()).status, 'failed');
  }
  let nextRan = false;
  testCases.splice(0, testCases.length,
    { id: 'restore', fn: async () => ({ status: 'failed', steps: [{ name: '恢复账户', status: 'failed' }] }) },
    { id: 'next', fn: () => { nextRan = true; } },
  );
  const summary = await run();
  assert.equal(summary.status, 'failed');
  assert.equal(summary.fatalRestore, true);
  assert.equal(summary.notRun, 1);
  assert.equal(nextRan, false);
});

test('Desktop CLI lists without importing and executes only the selected visible subtree', t => {
  const root = mkdtempSync(join(tmpdir(), 'qa cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'helpers'));
  for (const file of ['run.mjs', 'helpers/execution-policy.mjs']) {
    copyFileSync(new URL('../../src/tests/' + file, import.meta.url), join(root, file));
  }
  for (const dir of ['desktop/a/nested', 'desktop/ab', 'desktop/a/.old', 'mobile', 'api']) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'x.test.mjs'),
      `console.log('loaded ${dir}'); export async function run() { return { status: 'passed' }; }`);
  }
  const cli = (...args) => spawnSync(process.execPath, [join(root, 'run.mjs'), ...args], { encoding: 'utf8' });
  const list = cli();
  assert.equal(list.status, 0, list.stderr);
  assert.doesNotMatch(list.stdout, /loaded /);
  const names = list.stdout.split('\n').map(line => line.trim()).filter(line => /^(desktop|mobile|api)\//.test(line));
  assert.deepEqual(names, ['desktop/a/nested/x', 'desktop/ab/x']);
  const selected = cli('desktop/a');
  assert.equal(selected.status, 0, selected.stderr);
  assert.deepEqual(selected.stdout.match(/^loaded .+/gm), ['loaded desktop/a/nested']);
});
