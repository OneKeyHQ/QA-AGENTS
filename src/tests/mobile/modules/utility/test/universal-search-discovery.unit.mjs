import assert from 'node:assert/strict';
import { test } from 'node:test';

import { UniversalSearchDiscoveryPage } from '../pages/universal-search-discovery.mjs';
import { assertNewWebsiteTab, testCases } from './universal-search-discovery.test.mjs';

test('checks the selected website in the only added browser tab', () => {
  const before = { ids: ['existing'], activeId: 'existing' };
  const after = { ids: ['existing', 'new'], activeId: 'new' };
  const expectedOrigin = 'https://app.uniswap.org';

  assert.equal(
    assertNewWebsiteTab(before, after, 'https://app.uniswap.org/swap', expectedOrigin),
    'new',
  );
  assert.throws(() => assertNewWebsiteTab(before, {
    ...after, activeId: 'existing',
  }, 'https://app.uniswap.org/swap', expectedOrigin), /新增标签未激活/);
  assert.throws(() => assertNewWebsiteTab(before, before,
    'https://app.uniswap.org/swap', expectedOrigin), /新增一个标签/);
  assert.throws(() => assertNewWebsiteTab(before, {
    ids: ['replacement', 'new'], activeId: 'new',
  }, 'https://app.uniswap.org/swap', expectedOrigin), /原有标签/);
  assert.throws(() => assertNewWebsiteTab(before, after,
    'https://app.uniswap.org.example/swap', expectedOrigin), /网站不符/);
  assert.throws(() => assertNewWebsiteTab(before, after,
    'blob:https://app.uniswap.org/document', expectedOrigin), /网站不符/);
});

const original = { ids: ['existing'], activeId: 'existing', pinnedIds: [] };
const newActive = { ids: ['existing', 'new'], activeId: 'new', pinnedIds: [] };

function mockDiscovery(t, { snapshots, openError, url = 'https://app.uniswap.org/swap' }) {
  const page = UniversalSearchDiscoveryPage.prototype;
  for (const name of [
    'enterDiscovery', 'openBrowserDashboard', 'openDefi', 'openUniversalSearch',
    'waitForWebsiteView', 'closeSearchIfOpen', 'websiteVisible', 'minimizeWebsite',
    'restoreActiveTab',
  ]) {
    t.mock.method(page, name, async () => {});
  }
  t.mock.method(page, 'searchForWebsite', async (query) => query);
  t.mock.method(page, 'selectWebsite', async () => {});
  t.mock.method(page, 'waitForWebsite', async () => {
    if (openError) throw openError;
  });
  t.mock.method(page, 'readWebsiteUrl', async () => url);
  const tabSnapshots = [...snapshots];
  t.mock.method(page, 'captureBrowserTabs', async () => {
    assert.ok(tabSnapshots.length, 'unexpected browser tab snapshot');
    return tabSnapshots.shift();
  });
  return {
    select: page.selectWebsite.mock,
    close: t.mock.method(page, 'closeAddedTab', async () => {}).mock,
    restore: page.restoreActiveTab.mock,
  };
}

const driver = { async saveScreenshot() {} };

test('leaves an unmatched new tab alone after a failed attempt to open the website', async (t) => {
  const { close } = mockDiscovery(t, {
    snapshots: [original, { ...newActive, ids: ['existing', 'unrelated'], activeId: 'unrelated' }],
    openError: new Error('the selected website did not open'),
  });

  const result = await testCases[0].fn(driver);

  assert.equal(result.status, 'failed');
  assert.equal(close.callCount(), 0);
  assert.match(result.errors.join('\n'), /无法确认新增标签由本用例打开/);
});

test('fails before opening a new tab if the original active pinned tab cannot be identified', async (t) => {
  const { select, close } = mockDiscovery(t, {
    snapshots: [{ ids: ['pinned'], activeId: null, pinnedIds: ['pinned'] }],
  });

  const result = await testCases[0].fn(driver);

  assert.equal(result.status, 'failed');
  assert.equal(select.callCount(), 0);
  assert.equal(close.callCount(), 0);
  assert.match(result.errors.join('\n'), /无法确认原有固定标签的活动状态/);
});

test('rejects a site observation if the active tab changes while reading its address', async (t) => {
  const changed = { ...newActive, activeId: 'existing' };
  const { close } = mockDiscovery(t, { snapshots: [original, newActive, changed, changed] });

  const result = await testCases[0].fn(driver);

  assert.equal(result.status, 'failed');
  assert.equal(close.callCount(), 0);
  assert.match(result.errors.join('\n'), /读取地址期间活动标签发生变化/);
});

test('closes the verified new tab and reselects the original active tab', async (t) => {
  const { close, restore } = mockDiscovery(t, {
    snapshots: [original, newActive, newActive, newActive, original],
  });

  const result = await testCases[0].fn(driver);

  assert.equal(result.status, 'passed');
  assert.deepEqual(close.calls.map(({ arguments: args }) => args[0]), ['new']);
  assert.deepEqual(restore.calls.map(({ arguments: args }) => args[0]), ['existing']);
});

test('cleans up its own verified tab while preserving a concurrently opened tab and its selection', async (t) => {
  const concurrentTab = { ids: ['existing', 'new', 'unrelated'], activeId: 'unrelated', pinnedIds: [] };
  const { close, restore } = mockDiscovery(t, {
    snapshots: [original, newActive, newActive, concurrentTab],
  });

  const result = await testCases[0].fn(driver);

  assert.equal(result.status, 'failed');
  assert.deepEqual(close.calls.map(({ arguments: args }) => args[0]), ['new']);
  assert.equal(restore.callCount(), 0);
  assert.match(result.errors.join('\n'), /发现其他新增标签/);
});
