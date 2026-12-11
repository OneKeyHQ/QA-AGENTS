import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { assertStrictTargetPage, connectPlatform } from '../../helpers/platform-session.mjs';
import * as searchPlatform from './universal-search-platform.mjs';

function securityPage(html, route = '#/wallet', afterFill = '') {
  const { window } = new JSDOM(html);
  const actions = [];
  const locator = read => ({
    filter: () => locator(() => read().filter(element => !element.closest('[hidden]'))),
    locator: selector => locator(() => read().flatMap(element => [...element.querySelectorAll(selector)])),
    count: async () => read().length,
    waitFor: async ({ state }) => assert.equal(read().length, state === 'hidden' ? 0 : 1),
    fill: async () => {
      actions.push(['fill', read()[0].dataset.testid]);
      window.document.body.insertAdjacentHTML('beforeend', afterFill);
    },
    click: async () => {
      actions.push(['click', read()[0].dataset.testid]);
      read()[0].closest('[data-testid="unlock-screen"]')?.remove();
    },
  });
  const page = {
    url: () => `chrome-extension://${'a'.repeat(32)}/ui-side-panel.html${route}`,
    locator: selector => locator(() => [...window.document.querySelectorAll(selector)]),
  };
  return { page, actions };
}

const emptyDom = { locator: () => ({ filter: () => ({ count: async () => 0 }) }) };

test('search never submits a signature or ambiguous password prompt in a main side panel', async () => {
  const lock = `<section data-testid="unlock-screen">
    <input data-testid="password-input" type="password">
    <button data-testid="verifying-password"></button>
  </section>`;
  const approval = '<section data-testid="sig-confirm-tx-page"></section>';
  const password = '<input data-testid="password-input" type="password">';
  const forbiddenPassword = () => assert.fail('Pending approval must not read the wallet password');
  const testPassword = () => 'synthetic test input';
  for (const [html, route] of [
    [approval + lock],
    [approval],
    [password],
    [password + lock],
    [lock, '#/modal/SignatureConfirmModal/TxConfirmFromDApp'],
    [lock, '#/modal/signature-confirm/tx-confirm-from-dapp'],
  ]) {
    const { page, actions } = securityPage(html, route);
    await assert.rejects(() => searchPlatform.unlockSearchWalletIfNeeded(page, forbiddenPassword), /approval|password prompt/i);
    assert.deepEqual(actions, []);
  }
  const interrupted = securityPage(lock, undefined, approval);
  await assert.rejects(() => searchPlatform.unlockSearchWalletIfNeeded(interrupted.page, testPassword), /pending approval/);
  assert.deepEqual(interrupted.actions, [['fill', 'password-input']]);

  const { page, actions } = securityPage(lock);
  assert.equal(await searchPlatform.unlockSearchWalletIfNeeded(page, testPassword), true);
  assert.deepEqual(actions, [['fill', 'password-input'], ['click', 'verifying-password']]);
  assert.equal(await searchPlatform.unlockSearchWalletIfNeeded(page, forbiddenPassword), false);
});

test('CLI rejects a pending approval before invoking search setup', async () => {
  const { runUniversalSearch } = await import('./universal-search-cli.mjs');
  const resultsDir = mkdtempSync(join(tmpdir(), 'universal-search-entry-'));
  const { page, actions } = securityPage('<section data-testid="sig-confirm-tx-page"></section>');
  try {
    await assert.rejects(runUniversalSearch({
      platform: 'desktop',
      resultsDir,
      connect: async () => ({ page: { ...page, url: () => 'file:///index.html', evaluate: async () => 'file:///index.html' } }),
      setup: async () => assert.fail('Search must never set up on a pending approval'),
      testCases: [{ id: 'SEARCH', fn: async () => assert.fail('Search must never act on a pending approval') }],
    }), /pending approval/);
    assert.deepEqual(actions, []);
  } finally {
    rmSync(resultsDir, { recursive: true, force: true });
  }
});

test('stdin and eval imports register the three platform suites without contacting UI', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { chromium } from 'playwright-core';
    import { createRequire, syncBuiltinESMExports } from 'node:module';
    const calls = [];
    globalThis.fetch = (...args) => { calls.push('fetch'); return new Promise(() => {}); };
    chromium.connectOverCDP = () => { calls.push('CDP'); return new Promise(() => {}); };
    const childProcess = createRequire(import.meta.url)('node:child_process');
    for (const method of ['spawn', 'spawnSync', 'execSync', 'execFile']) {
      childProcess[method] = () => { calls.push(method); throw new Error('Unexpected child process'); };
    }
    syncBuiltinESMExports();

    const loaded = [];
    for (const platform of ['desktop', 'web', 'extension']) {
      loaded.push(await import('./src/tests/' + platform + '/utility/universal-search.test.mjs'));
    }
    assert.deepEqual(calls, [], 'Module import must not touch a browser or network');

    const suffixes = Array.from({length: 11}, (_, i) => String(i + 1).padStart(3, '0'));
    const desktopSuffixes = Array.from({length: 18}, (_, i) => String(i + 1).padStart(3, '0'));
    const expected = [desktopSuffixes, ['001', '003', '004', '008', '009', '010', '011'], suffixes];
    for (const [index, suite] of loaded.entries()) {
      assert.equal(suite.platform, ['desktop', 'web', 'extension'][index]);
      assert.equal(typeof suite.setup, 'function');
      assert.equal(typeof suite.run, 'function');
      assert.deepEqual(suite.testCases.map(tc => tc.id.slice(-3)), expected[index]);
      assert.ok(suite.testCases.every(tc => tc.fn.length === 1));
    }
  `;
  for (const input of [['--input-type=module', '-e', script], ['--input-type=module']]) {
    const child = spawnSync(process.execPath, input, {
      cwd: new URL('../../../../', import.meta.url),
      input: script,
      timeout: 8000,
      encoding: 'utf8',
      env: { ...process.env, EXT_CDP_URL: 'http://127.0.0.1:9224' },
    });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, '');
  }
});

test('strict session selection rejects wrong and ambiguous pages and never launches desktop', async () => {
  const extensionId = 'a'.repeat(32);
  const makePage = (url, shell = url) => ({ url: () => url, evaluate: async () => shell });
  const desktop = makePage('file:///perps', 'file:///index.html');
  const desktopOta = makePage('file:///perps', 'file:///Users/test/onekey-bundle/6.9.0-8/build/index.html');
  const desktopTray = makePage('file:///', 'file:///index.html?render=tray');
  const unrelatedFile = makePage('file:///Users/test/Downloads/index.html');
  const lookalike = makePage('https://app.onekeytest.com.example/market');
  const webMarket = makePage('https://app.onekeytest.com/market');
  const webPerps = makePage('https://app.onekeytest.com/perps');
  const wrongExtension = makePage(`chrome-extension://${'b'.repeat(32)}/ui-expand-tab.html`);
  const extension = makePage(`chrome-extension://${extensionId}/ui-expand-tab.html`);
  const restrictedExtensionPages = ['ui-standalone-window.html', 'ui-passkey.html', 'background.html']
    .map(name => makePage(`chrome-extension://${extensionId}/${name}`));
  const endpoints = [];
  let executable = process.execPath;
  let pages = [desktop, lookalike, wrongExtension];
  const deps = {
    strictTarget: true,
    env: { ONEKEY_EXT_ID: extensionId, ONEKEY_BIN: process.execPath, CDP_URL: 'http://127.0.0.1:19922' },
    chromium: {
      async connectOverCDP(endpoint) {
        endpoints.push(endpoint);
        return {
          contexts: () => [{ pages: () => pages }],
          newBrowserCDPSession: async () => ({
            send: async command => {
              assert.equal(command, 'SystemInfo.getProcessInfo');
              return { processInfo: [{ type: 'browser', id: 1234 }] };
            },
            detach: async () => {},
          }),
        };
      },
    },
    desktopExecutable: async pid => { assert.equal(pid, 1234); return executable; },
    desktopConnect: () => assert.fail('Strict selection must not auto-launch Desktop'),
  };

  await assert.rejects(connectPlatform('web', deps), /found 0/);
  await assert.rejects(connectPlatform('extension', deps), /found 0/);
  await assert.rejects(connectPlatform('extension', { ...deps, env: { ONEKEY_EXT_ID: 'invalid' } }), /ONEKEY_EXT_ID/);
  pages = [desktop, webMarket, webPerps, extension, ...restrictedExtensionPages];
  await assert.rejects(connectPlatform('web', deps), /found 2/);
  assert.equal((await connectPlatform('extension', deps)).page, extension);
  for (const document of ['ui-popup.html', 'ui-side-panel.html']) {
    await assertStrictTargetPage(makePage(`chrome-extension://${extensionId}/${document}#/perps`), 'extension', deps.env);
  }
  pages = restrictedExtensionPages;
  await assert.rejects(connectPlatform('extension', deps), /found 0/);
  pages = [desktop, desktopTray, unrelatedFile];
  assert.equal((await connectPlatform('desktop', deps)).page, desktop);
  pages = [desktopOta, desktopTray, unrelatedFile];
  assert.equal((await connectPlatform('desktop', deps)).page, desktopOta);
  executable = '/bin/ps';
  await assert.rejects(connectPlatform('desktop', deps), /selected OneKey executable/);
  assert.deepEqual(endpoints, [9223, 9224, 9223, 9224, 9224, 19922, 19922, 19922]
    .map(port => `http://127.0.0.1:${port}`));
});

test('CLI keeps partial and skipped cases visible and stops remaining cases after failed restoration', async () => {
  const { runUniversalSearch } = await import('./universal-search-cli.mjs');
  const resultsDir = mkdtempSync(join(tmpdir(), 'universal-search-entry-'));
  try {
    let setupCount = 0;
    let attempted = 0;
    const page = { ...emptyDom, url: () => 'file:///index.html', evaluate: async () => 'file:///index.html' };
    const cases = [
      { status: 'passed' },
      { status: 'passed', partial: true },
      { status: 'skipped' },
      { status: 'passed', fatalRestore: true },
      { status: 'passed' },
    ].map((result, index) => ({
      id: `SEARCH-UTIL-00${index + 1}`,
      name: `case ${index + 1}`,
      fn: async () => { attempted++; return result; },
    }));
    const options = {
      platform: 'desktop', testCases: cases, resultsDir,
      connect: async (platform, opts) => {
        assert.equal(platform, 'desktop');
        assert.equal(opts.strictTarget, true);
        return { page, browser: { close: () => assert.fail('User browser must stay open') } };
      },
      setup: async handle => { assert.equal(handle, page); setupCount++; },
    };

    const incomplete = await runUniversalSearch({ ...options, testCases: cases.slice(0, 3) });
    assert.equal(incomplete.status, 'skipped');
    assert.equal(incomplete.partial, true);

    const result = await runUniversalSearch(options);
    assert.deepEqual(
      [result.status, result.passed, result.skipped, result.failed, result.notRun, result.fatalRestore],
      ['failed', 1, 2, 1, 1, true],
    );
    assert.equal(setupCount, 2);
    assert.equal(attempted, 7);
    const partial = JSON.parse(readFileSync(join(resultsDir, 'SEARCH-UTIL-002.json'), 'utf8'));
    const fatal = JSON.parse(readFileSync(join(resultsDir, 'SEARCH-UTIL-004.json'), 'utf8'));
    assert.deepEqual([partial.status, partial.partial, fatal.status, fatal.fatalRestore], ['skipped', true, 'failed', true]);

    let targetUrl = 'file:///index.html';
    const changedTarget = await runUniversalSearch({
      ...options,
      setup: async () => {},
      connect: async () => ({ page: { ...page, url: () => targetUrl } }),
      testCases: [{
        ...cases[0],
        fn: async () => {
          targetUrl = 'https://other.example';
          return { status: 'passed' };
        },
      }],
    });
    assert.equal(changedTarget.status, 'failed');
    assert.equal(changedTarget.fatalRestore, true);

    targetUrl = 'file:///index.html';
    const originalError = new Error('original search assertion');
    const crashed = await runUniversalSearch({
      ...options,
      setup: async () => {},
      connect: async () => ({ page: { ...page, url: () => targetUrl } }),
      testCases: [{
        ...cases[0],
        fn: async () => {
          targetUrl = 'https://other.example';
          throw originalError;
        },
      }, { ...cases[1], fn: async () => assert.fail('Queue must stop after target restoration fails') }],
    });
    assert.equal(crashed.results[0].error, 'original search assertion');
    assert.equal(crashed.results[0].stack, originalError.stack);
    assert.equal(crashed.notRun, 1);
    assert.equal(crashed.fatalRestore, true);
    assert.match(crashed.results[0].errors[0], /恢复平台目标/);
  } finally {
    rmSync(resultsDir, { recursive: true, force: true });
  }
});

test('CLI saves an alternate summary without overwriting the functional one', async () => {
  const { runUniversalSearch } = await import('./universal-search-cli.mjs');
  const resultsDir = mkdtempSync(join(tmpdir(), 'universal-search-entry-'));
  try {
    const options = {
      platform: 'web', resultsDir,
      setup: async () => {},
      connect: async () => ({ page: { ...emptyDom, url: () => process.env.WEB_URL || 'https://app.onekeytest.com/market' } }),
    };
    const makeCase = id => ({ id, name: id, fn: async () => ({ status: 'passed' }) });
    const functional = makeCase('WEB-SEARCH-UTIL-001');
    const batch = makeCase('WEB-SEARCH-UTIL-002');
    const defaultFile = join(resultsDir, 'web-universal-search-summary.json');
    const summaryFile = 'web-universal-search-batch-summary.json';
    await runUniversalSearch({ ...options, testCases: [functional] });
    const original = readFileSync(defaultFile, 'utf8');

    await runUniversalSearch({ ...options, testCases: [batch], summaryFile });
    assert.equal(readFileSync(defaultFile, 'utf8'), original);
    assert.equal(JSON.parse(readFileSync(join(resultsDir, summaryFile), 'utf8')).results[0].testId, batch.id);
    assert.equal(JSON.parse(readFileSync(join(resultsDir, `${batch.id}.json`), 'utf8')).testId, batch.id);
  } finally {
    rmSync(resultsDir, { recursive: true, force: true });
  }
});
