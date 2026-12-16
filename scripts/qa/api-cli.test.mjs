import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Run the real CLI and API modules in a copy with no UI suites or live transport.
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-api-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const path of ['package.json', 'src/cli', 'src/core', 'src/converters', 'src/utils',
    'src/dashboard', 'src/tests/helpers', 'src/tests/api']) {
    cpSync(new URL('../../' + path, import.meta.url), join(cwd, path), { recursive: true });
  }
  symlinkSync(new URL('../../node_modules', import.meta.url), join(cwd, 'node_modules'), 'junction');
  mkdirSync(join(cwd, 'src/tests/desktop'));
  writeFileSync(join(cwd, 'src/tests/desktop/probe.test.mjs'),
    "import { writeFileSync } from 'node:fs'; writeFileSync('ui-loaded', '');");
  writeFileSync(join(cwd, 'offline.mjs'), `
    import { appendFileSync } from 'node:fs';
    globalThis.fetch = async (url, { method }) => {
      appendFileSync('requests', method + ' ' + new URL(url).host + '\\n');
      const data = method === 'POST' ? {tx:'fixture'} :
        [{provider:'SwapOKX', toAmount:'2', fromFiatValue:10, toFiatValue:9}];
      return Response.json({code:0, data});
    };
  `);
  return (command, input, base='https://swap.onekeytest.com') => {
    writeFileSync(join(cwd, '.env'), 'SWAP_API_BASE=' + base);
    writeFileSync(join(cwd, 'requests'), '');
    const result = spawnSync(process.execPath,
      ['--import', 'tsx', '--import', './offline.mjs', 'src/cli/index.ts', command, input, '--json'],
      { cwd, encoding:'utf8', timeout:15000, env:{PATH:process.env.PATH} });
    return { ...result, ui:existsSync(join(cwd, 'ui-loaded')), calls:readFileSync(join(cwd, 'requests'), 'utf8') };
  };
}

const swap = 'okx-ethereum-native-usdc';

test('generic CLI refuses inherited production Swap before dispatching the queue', t => {
  const run = fixture(t);
  for (const command of ['run-suite', 'run-case']) {
    const input = command === 'run-suite' ? 'BORROW-01,' + swap : swap;
    const result = run(command, input, 'https://swap.onekeycn.com');
    assert.equal(result.calls, '');
    assert.equal(result.status, 1, result.stderr);
    assert.match(JSON.parse(result.stdout).cases[0].error, /测试环境/);
  }
});

test('an invalid API selection emits JSON without dispatching or loading UI suites', t => {
  const result = fixture(t)('run-suite', 'API-PERPS-018,API-UNKNOWN-001');
  assert.equal(result.ui, false);
  assert.equal(result.calls, '');
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).error, /API-UNKNOWN-001/);
});

test('API filters and IDs never import UI suites and emit one JSON document', t => {
  const run = fixture(t);
  for (const [command, input] of [['run-suite', swap], ['run-suite','API-PERPS-018'], ['run-case','BORROW-01']]) {
    const result = run(command, input);
    assert.equal(result.ui, false);
    const { cases } = JSON.parse(result.stdout);
    assert.deepEqual(cases.map(c => c.id), [input]);
    if (input === swap) {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.calls, 'GET swap.onekeytest.com\nPOST swap.onekeytest.com\n');
    }
  }
});
