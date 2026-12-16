import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
