import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';

export const displayName = '面板只读接口执行范围';
const html = await readFile(new URL('../../src/dashboard/index.html', import.meta.url), 'utf8');
const readId = 'API-MARKET-001';
const swapId = '0x-ethereum-native-usdc';
const apiRun = { runId: 'offline', environment: 'test', mode: 'readonly' };
function expectedPosts(action, mode = 'readonly', id = readId) {
  const input = { action, mode, environment: 'test', cases: [id] };
  const path = '/api/' + action + (mode === 'readonly' ? '?readOnly=1' : '');
  return [['/api/api-preview', {...input,version:'v1'}], [path, { ...input, token: 'offline' }]];
}
const groups = [
  { platform: 'api', file: 'api/modules/market.test.mjs', group: '行情', cases: [{ id: readId, name: '查询', apiModule: 'market', readOnly: true }] },
  { platform: 'api', file: 'api/swap/0x.test.mjs', group: 'Swap', cases: [{ id: swapId, name: '构建', apiModule: 'swap', skipBuild: false }] },
];

// Execute the real page script with inert timers, event streams and local response fixtures.
async function panel(t, registry = groups, url = 'about:blank') {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url });
  t.after(() => dom.window.close());
  const { window } = dom;
  const posts = [], alerts = [];
  const fixtures = {
    '/api/cdp-status': { desktop: {} },
    '/api/tests': registry, '/api/run-state': { state: 'idle' },
    '/api/api-sync?version=': {version:'v1',groups:registry.filter(g=>g.platform==='api'),options:{dailyIds:[],quoteIds:[]}},
    '/api/api-sync?version=v1': {version:'v1'},
    '/api/checklists': { checklists: [
      { id: 'mixed', platform: 'api', items: [{ caseIds: [readId, swapId] }] },
      { id: 'safe', name: 'A', platform: 'api', items: [{ label: '查询', caseIds: [readId] }] },
    ] },
  };
  // Explicitly accept each preview. Cancellation is covered by api-dashboard-ui.
  window.document.getElementById('apiPreview').showModal = () => {
    queueMicrotask(() => window.document.getElementById('apiConfirm').click());
  };
  window.alert = message => alerts.push(message);
  window.requestAnimationFrame = fn => fn();
  window.setInterval = () => 0;
  window.EventSource = class { addEventListener() {} close() {} };
  window.fetch = async (url, options = {}) => {
    if (options.method === 'POST') posts.push([url, options.body && JSON.parse(options.body)]);
    if (url === '/api/api-preview') {
      return { ok: true, json: async () => ({
        ...JSON.parse(options.body), token: 'offline', modules: { market: 1 }, builds: 0, description: '离线确认',
      }) };
    }
    const value = typeof fixtures[url] === 'function' ? await fixtures[url](options) : fixtures[url];
    return { ok: value !== false, json: async () => structuredClone(value ?? {}) };
  };
  const context = dom.getInternalVMContext();
  const run = script => runInContext(script, context);
  run(window.document.querySelector('script').textContent);
  await new Promise(resolve => setImmediate(resolve));
  run("switchPlatform('api'); setApiKindFilter('readonly')");
  await new Promise(resolve => setImmediate(resolve));
  return { run, posts, alerts, fixtures, element: id => window.document.getElementById(id) };
}

test('the read-only filter refreshes controls and sends only visible read-only IDs', async t => {
  const { run, posts, element } = await panel(t);
  run("setApiKindFilter('all'); toggleCase('" + swapId + "')");
  assert.equal(element('startBtn').disabled, false);
  run("setApiKindFilter('readonly')");
  assert.equal(element('startBtn').disabled, true);
  assert.match(element('cdpLabel').textContent, /测试环境.*只读/);
  assert.ok(!element('treeContainer').textContent.includes(swapId));
  await run('toggleSelectAll(); startRun()');
  assert.deepEqual(posts, expectedPosts('run'));
  run("setApiKindFilter('all')");
  assert.equal(run('apiKindFilter'), 'readonly');
});

test('mixed checklists are rejected intact. A read-only checklist can start', async t => {
  const { run, posts, alerts } = await panel(t);
  run("applyChecklist('mixed')");
  assert.match(alerts[0] || '', /只读/);
  assert.equal(run('apiKindFilter'), 'readonly');
  assert.equal(run('selected.size'), 0);
  await run("applyChecklist('safe'); startRun()");
  assert.deepEqual(posts, expectedPosts('run'));
});

test('direct start rejects unknown, ambiguous or non-query IDs even without a loaded registry', async t => {
  for (const [registry, ids] of [[[], [readId]], [groups, ['unknown']], [groups, [readId, swapId]],
    [[{ ...groups[0], file: groups[1].file }], [readId]],
    [[...groups, { platform: 'desktop', cases: [{ id: readId }] }], [readId]]]) {
    const { run, posts, alerts } = await panel(t, registry);
    await run('selected = new Set(' + JSON.stringify(ids) + '); startRun()');
    assert.deepEqual(posts, []);
    assert.match(alerts[0] || '', /只读|加载/);
  }
});

for (const [action, route] of [['resumeRun', '/api/resume'], ['restartRun', '/api/restart']]) {
  test(action + ' checks the entire history and the current server queue', async t => {
    const { run, posts, alerts, fixtures } = await panel(t);
    const safe = { id: readId, status: 'pending', file: groups[0].file };
    const swap = { id: swapId, status: 'passed', file: groups[1].file };
    const setQueue = queue => {
      fixtures['/api/run-state'] = { state: 'stopped', apiRun, running: false, currentIndex: 0, queue };
    };
    setQueue([swap, safe]);
    await run('fetchRunState()');
    await run(action + '()');
    assert.equal(posts.length, 0);
    setQueue([safe]);
    await run('fetchRunState()');
    for (const changed of [[swap], [], [{ ...safe, file: swap.file }]]) {
      setQueue(changed);
      await run(action + '()');
      assert.equal(posts.length, 0);
    }
    assert.equal(alerts.length, 4);
    setQueue([safe]);
    await run(action + '()');
    assert.deepEqual(posts, expectedPosts(route.slice(5)));
  });
}

test('a server refusal leaves the panel in its prior state with a visible explanation', async t => {
  const { run, posts, alerts, fixtures } = await panel(t);
  for (const action of ['run', 'resume', 'restart']) fixtures['/api/' + action + '?readOnly=1'] = false;
  await run("applyChecklist('safe'); startRun()");
  assert.equal(run('state'), 'idle');
  fixtures['/api/run-state'] = {
    state: 'stopped', apiRun, running: false, currentIndex: 0, queue: [{id: readId, status: 'pending', file: groups[0].file}],
  };
  await run('fetchRunState()');
  await run('resumeRun()');
  await run('restartRun()');
  assert.equal(run('state'), 'stopped');
  assert.deepEqual(posts, ['run', 'resume', 'restart'].flatMap(action => expectedPosts(action)));
  assert.equal(alerts.length, 3);
  assert.ok(alerts.every(message => /拒绝|未获准|失败/.test(message)));
});

test('a registry load failure blocks both checklist selection and replay', async t => {
  const { run, alerts, posts, fixtures } = await panel(t, []);
  fixtures['/api/run-state'] = {state: 'stopped', apiRun, queue: [{id: readId, file: groups[0].file}]};
  await run('fetchRunState()');
  run("applyChecklist('safe')");
  await run('resumeRun()');
  await run('restartRun()');
  assert.equal(alerts.length, 3);
  assert.deepEqual(posts, []);
});

test('a finished server queue cannot appear to resume after a stale pause', async t => {
  const { run, fixtures, posts, alerts } = await panel(t);
  fixtures['/api/run-state'] = { state: 'finished', apiRun, running: false, currentIndex: 1,
    queue: [{ id: readId, file: groups[0].file, status: 'passed' }] };
  await run('fetchRunState()');
  await run('resumeRun()');
  assert.equal(posts.length, 0);
  assert.equal(alerts.length, 1);
  assert.equal(run('state'), 'finished');
  await run('restartRun()');
  assert.deepEqual(posts, expectedPosts('restart'));
});

test('leaving read-only mode explicitly restores the original Swap workflow', async t => {
  const { run, posts, element } = await panel(t);
  run("setApiKindFilter('same')");
  assert.doesNotMatch(element('cdpLabel').textContent, /只读/);
  await run('toggleSelectAll(); startRun()');
  assert.deepEqual(posts, expectedPosts('run', 'standard', swapId));
});

function assertChecklistCleared({ run, element }) {
  assert.equal(run('selected.size'), 0);
  assert.equal(run('activeChecklistId'), null);
  assert.equal(element('checklistsList').querySelector('.checklist-row.active'), null);
  assert.equal(element('treeContainer').querySelector('input:checked'), null);
  assert.equal(element('selectedCount').querySelector('strong').textContent, '0');
  assert.equal(element('startBtn').disabled, true);
}

test('editing the active API checklist clears the old selection before the list reloads', async t => {
  const view = await panel(t, groups, 'http://localhost/?platform=api');
  const {run, fixtures, posts, element} = view;
  assert.equal(run('apiOnly'), true);
  run("setApiKindFilter('all');applyChecklist('safe');openChecklistEditor('safe')");
  assert.deepEqual(Array.from(run('selected')), [readId]);
  run('editorState.items[0].caseIds = ' + JSON.stringify([swapId]));
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const data = fixtures['/api/checklists'];
  fixtures['/api/checklists'] = options => options.method === 'POST' ? {ok:true} : pending;
  const saving = run('saveChecklist()');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(posts[0][1].name, 'A');
  assert.deepEqual(posts[0][1].items[0].caseIds, [swapId]);
  assertChecklistCleared(view);
  element('startBtn').click();
  assert.equal(posts.length, 1);
  data.checklists[1] = posts[0][1];
  release(data);
  await saving;
  assertChecklistCleared(view);
  await run("applyChecklist('safe');startRun()");
  assert.deepEqual(posts.slice(1), expectedPosts('run', 'standard', swapId));
});

test('deleting an API checklist clears only its own selection and only after success', async t => {
  const view = await panel(t);
  const {run, fixtures, posts} = view;
  run("applyChecklist('safe');window.confirm=()=>true");
  await run("deleteChecklist('mixed')");
  fixtures['/api/checklists?id=safe'] = false;
  await run("deleteChecklist('safe')");
  assert.equal(run('activeChecklistId'), 'safe');
  assert.deepEqual(Array.from(run('selected')), [readId]);
  fixtures['/api/checklists?id=safe'] = true;
  await run("deleteChecklist('safe')");
  assertChecklistCleared(view);
  assert.equal(posts.length, 0);
});

test('a checklist refresh preserves unchanged API scope but invalidates reordered and removed IDs', async t => {
  const view = await panel(t);
  const {run, fixtures} = view;
  run("setApiKindFilter('all');applyChecklist('mixed')");
  const lists = fixtures['/api/checklists'].checklists;
  await run('fetchChecklists()');
  assert.equal(run('activeChecklistId'), 'mixed');
  assert.deepEqual(Array.from(run('selected')), [readId, swapId]);
  lists[0].items[0].caseIds.reverse();
  await run('fetchChecklists()');
  assertChecklistCleared(view);
  run("applyChecklist('safe')");
  lists.pop();
  await run('fetchChecklists()');
  assertChecklistCleared(view);
});
