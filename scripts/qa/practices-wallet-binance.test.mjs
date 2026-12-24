// Exercise the registered functions against local DOM events. Never import the
// Desktop setup, open CDP, send a request, or click a live token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { createReceiveFromExchangeTests, runReceiveCases } from '../../src/tests/shared/wallet/receive-from-exchange.mjs';

function registered(prefix = 'WALLET-RECV') {
  const { testCases } = createReceiveFromExchangeTests({ prefix, goToWallet: async () => assert.fail('unexpected navigation') });
  assert.deepEqual(testCases.map(c => c.id), ['001','002','003','004','005'].map(n => prefix + '-' + n));
  return [testCases[1], testCases[4]];
}
const [single, all] = registered();
const eth = 'evm--1', arb = 'evm--42161';
const assets = { [eth]: { ETH: { withdrawEnable: true }, USDT: { withdrawEnable: true }, DAI: { withdrawEnable: true } },
  [arb]: { ETH: { withdrawEnable: false } } };

function localPage(t, { multi = false, fault, label = 'Ethereum' } = {}) {
  const network = multi ? '<div data-testid="all-networks-manager-trigger">+3</div>'
    : '<div data-testid="account-network-trigger-button" aria-label="' + label + '"></div>';
  const { window } = new JSDOM(network + '<div data-testid="AccountSelectorTriggerBase">' +
    '<span id="wallet">Wallet 1</span><div data-testid="account-name">A</div></div>' +
    '<div data-testid="Wallet-Tab-Header"><button data-testid="home-receive-button">接收</button></div>',
  { runScripts: 'outside-only' });
  t.after(() => window.close());
  const doc = window.document;
  const page = new EventEmitter(), clicks = [];
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: this.hidden ? 0 : 50, height: 40, left: 0, top: 0 };
  };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const modal = doc.createElement('div');
  modal.dataset.testid = 'APP-Modal-Screen';
  const button = (id, text) => '<button data-testid="' + id + '">' + text + '</button>';
  function receive() {
    doc.body.appendChild(modal);
    modal.innerHTML = button('nav-header-close', '关闭') +
      '<div data-testid="receive-exchange-list">' + button('receive-exchange-item', 'Binance') + '</div>';
  }
  function tokens() {
    const data = structuredClone(assets);
    if (fault === 'disabled') data[eth].USDT.withdrawEnable = false;
    if (fault === 'preOrder') page.emit('request', {
      url: () => 'https://example.invalid/wallet/v1/exchange/binance/pre-order',
    });
    if (fault !== 'cache') page.emit('request', {
      url: () => 'https://example.invalid/wallet/v1/exchange/binance/supported-assets', method: () => 'GET',
      response: async () => ({ ok: () => fault !== 'catalogError', json: async () => ({ code: 0, data }) }),
    });
    const name = symbol => symbol === 'USDT' ? 'Tether USD' : symbol;
    const row = symbol => button('asset-selector-token-item-' +
      (multi && symbol === 'ETH' ? 'aggregate--0' : eth) + '-' + symbol, symbol + '\n' + name(symbol));
    modal.innerHTML = button('nav-header-back', '返回') + '<input data-testid="nav-header-search">' +
      '<div data-testid="asset-selector-token-list"></div>';
    const list = modal.lastElementChild, input = modal.querySelector('input');
    const tokens = ['ETH', 'USDT', 'DAI'];
    list.innerHTML = tokens.map(row).join('');
    if (fault === 'noInput') input.remove();
    input.oninput = () => {
      if (fault === 'lock') { modal.innerHTML = '<input type="password">'; return; }
      const q = input.value;
      if (!q && fault === 'staleReset') return;
      const matches = tokens.filter(s => s.includes(q) || name(s).toUpperCase().includes(q));
      if (matches.length) list.innerHTML = matches.map(row).join('') + (q && fault === 'wrong' ? row('DAI') : '');
      else if (fault === 'error') list.innerHTML = '<div data-testid="TokenSelector-Search-Error">No results</div>';
      else list.innerHTML = '<div data-testid="TokenSelector-Search-Empty">No results</div>' + (fault === 'stale' ? row('ETH') : '');
    };
  }
  doc.addEventListener('click', ({ target }) => {
    const id = target.dataset.testid;
    clicks.push(id);
    if (id === 'home-receive-button') receive();
    if (id === 'receive-exchange-item') tokens();
    if (id === 'nav-header-back' && fault !== 'restore') receive();
    if (id === 'nav-header-close') {
      modal.remove();
      if (fault === 'wallet') doc.getElementById('wallet').textContent = 'Wallet 2';
      if (fault === 'account') doc.querySelector('[data-testid="account-name"]').textContent = 'B';
    }
  });
  if (fault === 'approval') doc.body.insertAdjacentHTML('beforeend', '<div data-testid="sig-confirm-tx-page"></div>');
  page.evaluate = (fn, arg) => window.eval('(' + fn.toString() + ')')(arg);
  page.locator = selector => {
    const el = doc.querySelector(selector.replaceAll(':visible', ''));
    assert.equal(el?.tagName, 'INPUT');
    return {
      evaluate: fn => fn(el),
      press(key) { assert.equal(key, 'Backspace'); el.value = ''; el.oninput(); },
      pressSequentially(text) { el.value += text; el.oninput(); },
    };
  };
  return { page, clicks, modal };
}

function fastClock(t) {
  // Keep poll counts/order, omit wall-clock sleeps in the in-memory fixture.
  const timer = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', fn => timer(fn, 0));
}

for (const prefix of ['WALLET-RECV', 'EXT-WALLET-RECV']) {
  for (const [index, tc] of registered(prefix).entries()) {
    test(tc.id + ' read-only search and restore never certify withdrawal', async t => {
      fastClock(t);
      const multi = index === 1;
      const { page, clicks, modal } = localPage(t, { multi });
      const result = await tc.fn(page);
      assert.equal(result.status, 'skipped');
      assert.equal(result.partial, true);
      assert.equal(result.summary.passed, 8);
      assert.ok(result.steps.some(s => s.detail === '3 个可见币种行'));
      // ETH matches both the symbol ETH and the name Tether USD.
      assert.ok(result.steps.some(s => s.detail === '2 个匹配行'));
      assert.equal(result.summary.skipped, multi ? 3 : 2);
      assert.equal(result.fatalRestore, false);
      assert.deepEqual(clicks, ['home-receive-button', 'receive-exchange-item', 'nav-header-back', 'nav-header-close']);
      assert.equal(modal.isConnected, false);
      assert.equal(page.listenerCount('request'), 0);
    });
  }
}

test('Binance rejects rows from a different network and skips unrecognized network labels', async t => {
  fastClock(t);
  const wrong = await single.fn(localPage(t, { label: 'Solana' }).page);
  assert.equal(wrong.status, 'failed');
  assert.ok(wrong.steps.some(s => s.status === 'failed' && /跨网络/.test(s.detail)));
  const unknown = await single.fn(localPage(t, { label: 'Unknown network' }).page);
  assert.ok(unknown.steps.some(s => s.status === 'skipped' && /网络名称/.test(s.detail)));
});

test('Binance wrong mode, Web and an unknown modal cause no click', async t => {
  const {page, clicks} = localPage(t);
  for (const tc of [all, ...registered('WEB-WALLET-RECV')]) {
    assert.equal((await tc.fn(page)).status, 'skipped');
  }
  const hiddenWallet = localPage(t);
  const header = await hiddenWallet.page.evaluate(() => document);
  header.getElementById('wallet').remove();
  const missing = await single.fn(hiddenWallet.page);
  assert.equal(missing.status, 'skipped');
  assert.deepEqual(hiddenWallet.clicks, []);
  const other = localPage(t, { multi: true });
  assert.equal((await single.fn(other.page)).status, 'skipped');
  assert.deepEqual(other.clicks, []);
  const doc = await page.evaluate(() => document);
  doc.body.insertAdjacentHTML('beforeend','<div data-testid="APP-Modal-Screen">Unknown</div>');
  assert.equal((await single.fn(page)).fatalRestore, true);
  assert.deepEqual(clicks, []);
});

for (const fault of ['preOrder', 'catalogError', 'noInput', 'error', 'wrong', 'stale', 'staleReset', 'disabled', 'cache', 'approval', 'lock', 'account', 'wallet', 'restore']) {
  test('Binance handles ' + fault + ' without selecting an asset', async t => {
    fastClock(t);
    const { page, clicks, modal } = localPage(t, { fault });
    const result = await single.fn(page);
    assert.equal(result.status, fault === 'cache' ? 'skipped' : 'failed');
    if (fault === 'cache') assert.ok(result.steps.some(s => s.status === 'skipped' && s.detail.includes('清单')));
    assert.equal(result.fatalRestore, ['preOrder', 'lock', 'approval', 'account', 'wallet', 'restore'].includes(fault));
    assert.equal(modal.isConnected, ['lock', 'restore'].includes(fault));
    if (fault === 'approval') assert.deepEqual(clicks, []);
    assert.equal(clicks.some(id => id.startsWith('asset-selector-')), false);
    assert.equal(page.listenerCount('request'), 0);
  });
}

test('Binance isolated selection checks commonSymbol, members, eligibility and the only positive fiat shortcut', () => {
  const a = { networkId: eth, $key: 'a' }, b = { networkId: arb, $key: 'b' };
  const token = { ...a, symbol: 'other', commonSymbol: 'eth' };
  const input = { token: { ...token, isAggregateToken: true }, assets, owned: [a, b] };
  const direct = { networkId: eth }, picker = { networks: [eth] };
  const values = { a: { fiatValue: '0.01' }, b: { fiatValue: '0' } };
  assert.equal(single.verifySelection({ token, assets }, direct), 'direct');
  assert.equal(all.verifySelection({ token, assets }, direct), 'direct');
  assert.throws(() => single.verifySelection(input, direct));
  assert.throws(() => single.verifySelection({ token, assets }, picker));
  assert.equal(all.verifySelection({ ...input, owned: [a], global: [a] }, direct), 'direct');
  assert.equal(all.verifySelection({ ...input, values }, direct), 'direct');
  for (const sample of [input, { ...input, values, global: [b] },
    { ...input, values: { ...values, b: { fiatValue: '1' } } }]) {
    assert.equal(all.verifySelection(sample, picker), 'networks');
    assert.throws(() => all.verifySelection(sample, direct));
    assert.throws(() => all.verifySelection(sample, { networks: [eth, arb] }));
  }
  assert.throws(() => all.verifySelection({ ...input, owned: [b] }, { networkId: arb }));
  assert.throws(() => all.verifySelection({ ...input, owned: [] }, picker));
});

test('Binance CLI keeps partial evidence, honors preconditions and stops after failed recovery', async t => {
  fastClock(t);
  const resultsDir = mkdtempSync(join(tmpdir(), 'receive-cli-'));
  t.after(() => rmSync(resultsDir, { recursive: true, force: true }));
  let count = 0;
  const getPage = () => localPage(t, { multi: count === 1, fault: count++ ? 'restore' : 'cache' }).page;
  const run = await runReceiveCases([single, all, single], { getPage, resultsDir });
  assert.deepEqual(run.results.map(r => r.status), ['skipped', 'failed']);
  assert.equal(run.results[0].partial, true);
  assert.equal(run.fatalRestore, true);
  assert.equal(run.notRun, 1);
  assert.equal(run.passed, 0);
  const pre = { canRun: false };
  assert.equal((await runReceiveCases([single], { getPage, resultsDir, pre })).skipped, 1);
  assert.equal(count, 2);
  const broken = [undefined, { status: 'passed', steps: [] }, { status: 'failed', partial: true, steps: [{ status: 'skipped' }] }];
  const results = await runReceiveCases(broken.map(value => ({ ...single, fn: async () => value })), {
    getPage: () => ({}), resultsDir,
  });
  assert.equal(results.failed, 3);
});
