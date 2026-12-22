import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { CHANNELS, SMOKE_CHANNELS } from '../../src/tests/api/swap/data/channels.mjs';
import { loadDashboardCatalog } from '../../src/tests/api/dashboard-catalog.mjs';

export const displayName = '接口面板选择、预览及结果';
const swapDir = new URL('../../src/tests/api/swap/', import.meta.url);
const [html, files, catalog] = await Promise.all([
  readFile(new URL('../../src/dashboard/index.html', import.meta.url), 'utf8'), readdir(swapDir),
  loadDashboardCatalog(),
]);
const swap = await Promise.all(files.filter(file => file.endsWith('.test.mjs')).map(async file => {
  const {displayName, categoryTitle, testCases} = await import(new URL(file, swapDir));
  return {
    platform: 'api', category: categoryTitle, group: displayName, file: 'api/swap/' + file,
    cases: testCases.map(({fn, ...c}) => ({...c, apiModule: 'swap', skipBuild: !!CHANNELS[c.channel].skipBuild})),
  };
}));
const cases = swap.flatMap(g => g.cases);
const marketId = 'API-MARKET-001', historyId = 'API-PERPS-024';
const actions = [
  {id: 'API-PERPS-020', name: '申请充值地址'},
  {id: 'API-PERPS-021', name: '充值询价与构建'},
];
const quoteIds = SMOKE_CHANNELS.map(channel => channel + '-ethereum-native-usdc');
const {dailyIds} = catalog.options;
const byId = new Map(catalog.regular.map(c => [c.id,c.module]));
const dailyModules = {};
const dailyBuilds = cases.filter(c=>!c.skipBuild).length + 1;
for (const id of dailyIds) {
  const key = byId.get(id);
  dailyModules[key] = (dailyModules[key] ?? 0) + 1;
}
const registry = [
  {platform: 'desktop', file: 'desktop/test', group: '本地', cases: [{id: 'LOCAL-001', name: '桌面'}]},
  ...swap,
  ...[['market', marketId, '行情'], ['perps', historyId, '充值记录']].map(([apiModule, id, name]) => ({
    platform: 'api', file: 'api/modules/' + apiModule + '.test.mjs', category: '只读查询', group: name,
    cases: [{id, name, apiModule, readOnly: true, productionOnly: id === historyId}],
  })),
  {platform:'api',file:'api/modules/perps-history.test.mjs',category:'Perps',group:'充值',
    cases:actions.map(c=>({...c,apiModule:'perps',productionOnly:true,perpsAction:true,readOnly:false}))},
];
const apiGroups = registry.filter(g=>g.platform==='api');
const snapshot = (version,groups=apiGroups,options={dailyIds,quoteIds}) => ({version,groups,options});
const tick = () => new Promise(resolve => setImmediate(resolve));

async function panel(t,url) {
  const dom=new JSDOM(html,{runScripts:'outside-only',url});
  t.after(() => dom.window.close());
  const {window} = dom;
  const run = script => runInContext(script, dom.getInternalVMContext());
  const el = id => window.document.getElementById(id);
  const all = selector => Array.from(window.document.querySelectorAll(selector));
  const posts = [], alerts = [], gets = [], events = {};
  const fixtures = {
    '/api/cdp-status': { desktop: {} }, '/api/tests': registry,
    '/api/api-sync?version=': snapshot('v1'),
    '/api/api-sync?version=v1': {version:'v1'},
    '/api/checklists': {checklists: [[marketId, quoteIds[0]], [actions[0].id], [historyId], [marketId], ['bad'], [marketId,marketId]]
      .map((caseIds, i) => ({platform: 'api', id: String(i), name: '清单 '+i, items: [{caseIds}]}))},
    '/api/run-state': {state: 'idle'},
    '/api/api-preview': ({mode, environment, cases: ids}) => ({
      mode, environment, cases: ids.length ? ids : mode === 'daily' ? dailyIds : quoteIds,
      token: 'once', builds: mode === 'daily' ? dailyBuilds : 0, modules: mode === 'daily' ? dailyModules : {market: 1},
      description: '测试提示 <img src=x> 脱敏账户 **89',
    }),
  };
  window.alert = message => alerts.push(message);
  const intervals = [];
  window.setInterval = (fn,delay) => intervals.push({fn,delay});
  window.EventSource = class {
    addEventListener(type, fn) { events[type] = data => fn({data: JSON.stringify(data)}); }
    close() {}
  };
  window.fetch = async (url, options = {}) => {
    assert.ok(url.startsWith('/api/'));
    const body = options.body && JSON.parse(options.body);
    if (options.method === 'POST') posts.push([url, body]);
    else gets.push(url);
    const value = typeof fixtures[url] === 'function' ? await fixtures[url](body) : fixtures[url];
    return {ok: !value?.error, json: async () => structuredClone(value ?? {})};
  };
  run(window.document.querySelector('script').textContent);
  await tick();
  if (!url) {
    run("switchPlatform('api')");
    await tick();
  }
  return {run, el, all, posts, alerts, gets, fixtures, events, intervals, window};
}

test('新队列回到测试环境并清空生产勾选，重置失败则保留原状态',async t=>{
  const {run,fixtures}=await panel(t,'http://localhost:5050/?platform=api&module=perps');
  run("setApiEnvironment('production');toggleCase('API-PERPS-020');state='done'");
  fixtures['/api/reset']={error:'busy'};
  await run('resetAndNewRun()');
  assert.equal(run('apiEnvironment'),'production');
  assert.deepEqual(Array.from(run('selected')),['API-PERPS-020']);
  fixtures['/api/reset']={ok:true};
  await run('resetAndNewRun()');
  assert.equal(run('apiEnvironment'),'test');
  assert.equal(run('selected.size'),0);
});

test('Wallet 可按查询类型和单一网络组合筛选，切换时清空勾选，不改变其他模块',async t=>{
  const {testCases}=await import('../../src/tests/api/modules/wallet.test.mjs');
  const {run,el,all,posts}=await panel(t,'http://localhost:5050/?platform=api&module=wallet');
  const entries=testCases.map(({fn,...entry})=>entry);
  const wallet={platform:'api',group:'钱包账户',file:'api/modules/wallet.test.mjs',cases:entries};
  run('registryAll.push('+JSON.stringify(wallet)+');refreshApiSelection()');
  assert.equal(el('walletNetwork').options.length,1+new Set(entries.map(c=>c.walletNetwork).filter(Boolean)).size);
  assert.ok(!Array.from(el('walletNetwork').options).some(o=>/(?:evm--223|dynex--0|dot--bifrost-ksm|evm--61900)\b/.test(o.text)));
  assert.equal(el('walletGroup').options.length,1+new Set(entries.map(c=>c.walletGroup).filter(Boolean)).size);
  run("byId('walletGroup').value='地址校验';refreshApiSelection();toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),entries.filter(c=>c.walletGroup==='地址校验').map(c=>c.id));
  const network=Array.from(el('walletNetwork').options).find(o=>o.text.includes('evm--137'));
  el('walletNetwork').value=network.value;
  run('refreshApiSelection()');
  assert.equal(run('selected.size'),0);
  assert.equal(all('.case-item').length,1);
  assert.match(all('.case-item')[0].textContent,/Polygon/);
  run("byId('walletGroup').value='';refreshApiSelection()");
  assert.equal(all('.case-item').length,6);
  run("setApiModule('market')");
  assert.ok(el('walletGroup').hidden && el('walletNetwork').hidden);
  assert.equal(all('.case-item').length,1);
  run("setApiModule('wallet')");
  assert.equal(all('.case-item').length,entries.length);
  assert.equal(posts.length,0);
});

test('API deep link loads Swap without CDP, wallet settings, other platforms or execution requests',async t=>{
  const {gets,posts,run,all}=await panel(t,'http://localhost:5050/?platform=api&module=swap');
  assert.equal(run('currentPlatform'),'api');
  assert.equal(run('apiModule'),'swap');
  assert.equal(all('.group-header').length,swap.length);
  assert.deepEqual(gets.sort(),['/api/api-sync?version=','/api/checklists','/api/run-state']);
  assert.deepEqual(posts,[]);
});

function family(c) {
  return c.pair.replace(/^x-/, '').replace(/usdt|usdc/g, 'token');
}
test('Swap hierarchy preserves all 218 combinations and clears empty intersections', async t => {
  const {run, all, el} = await panel(t);
  run("setApiModule('swap')");
  assert.equal(all('[data-api-module="swap"]').length, 1);
  assert.equal(all('.group-header').length, swap.length);
  assert.deepEqual(all('[data-api-kind]').map(b => b.textContent), ['全部', '同链', '跨链']);
  let combinations = 0;
  for (const [kind, count] of [['all',343], ['same',271], ['cross',72]]) {
    run("setApiKindFilter('" + kind + "')");
    const subset = cases.filter(c => kind === 'all' || !!c.toNetwork === (kind === 'cross'));
    assert.equal(subset.length, count);
    const pairs = all('[data-api-pair]').map(b => b.dataset.apiPair);
    const networks = all('[data-api-network]').map(b => b.dataset.apiNetwork);
    assert.deepEqual(pairs, ['', ...['native-native','native-token','token-native','token-token'].filter(p => subset.some(c => family(c) === p))]);
    assert.deepEqual(networks, ['', ...new Set(subset.map(c => c.network).sort())]);
    for (const pair of pairs) {
      run("setApiPairFilter('" + pair + "')");
      for (const network of networks) {
        const ids = subset.filter(c => (!pair || family(c) === pair) && (!network || c.network === network)).map(c => c.id);
        run("setApiNetworkFilter('" + network + "')");
        assert.equal(run('selected.size'), 0);
        assert.equal(el('toggleAllBtn').textContent, '全选');
        run('toggleSelectAll()');
        assert.deepEqual(Array.from(run('selected')), ids, [kind, pair, network].join('/'));
        assert.equal(el('startBtn').disabled, !ids.length);
        if (!ids.length) assert.match(el('caseCount').textContent, /0/);
        combinations++;
      }
    }
  }
  assert.equal(combinations, 218);
  run("setApiKindFilter('same');setApiPairFilter('native-token');setApiNetworkFilter('ethereum');toggleSelectAll()");
  assert.equal(run('selected.size'), 10);
  run("setApiKindFilter('cross');setApiNetworkFilter('ethereum->solana');setApiPairFilter('native-native');toggleSelectAll()");
  assert.equal(run('selected.size'), 3);
  assert.match(el('treeContainer').textContent, /Houdini/);
  run("setApiKindFilter('same');setApiPairFilter('token-token');setApiNetworkFilter('ton')");
  assert.equal(run('selected.size'), 0);
  assert.equal(el('toggleAllBtn').disabled, true);
});

test('channel and category selection, amount and freeze while running', async t => {
  const {run, all, el} = await panel(t);
  run("setApiModule('swap'); toggleGroup('" + swap[0].file + "'); toggleCase('" + cases[0].id + "')");
  assert.equal(all('.category-checkbox')[0].indeterminate, true);
  assert.equal(all('.group-checkbox')[0].indeterminate, true);
  assert.ok(el('treeContainer').textContent.includes(cases[0].amount));
  run("toggleGroupSelect('" + swap[0].file + "', true)");
  assert.equal(run('selected.size'), swap[0].cases.length);
  run('toggleCategorySelect(document.querySelector(".category-checkbox").dataset.cat, true)');
  assert.equal(run('selected.size'), cases.length);
  run("state='running';renderControls();setApiModule('market');toggleSelectAll();toggleCase('" + cases[0].id + "');setApiEnvironment('production')");
  assert.equal(run('selected.size'), cases.length);
  assert.equal(run('apiEnvironment'), 'test');
  assert.equal(run('apiModule'), 'swap');
  assert.equal(all('[data-api-network]')[0].disabled, true);
});

test('Perps actions share the production list but remain excluded from test and read-only selections', async t => {
  const {run, all, el, alerts, posts} = await panel(t);
  run("setApiModule('all');toggleSelectAll()");
  const entries = apiGroups.flatMap(g=>g.cases);
  assert.deepEqual(Array.from(run('selected')),entries.filter(c=>!c.productionOnly).map(c=>c.id));
  assert.match(el('treeContainer').textContent, /仅生产/);
  run("setApiEnvironment('production');toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),entries.map(c=>c.id));
  run("setApiEnvironment('test');setApiKindFilter('readonly');applyChecklist('0');applyChecklist('1');applyChecklist('2');applyChecklist('4');applyChecklist('5')");
  assert.equal(alerts.length, 5);
  assert.equal(run('selected.size'), 0);
  run("applyChecklist('3')");
  assert.equal(run('selected.size'), 1);
  run("setApiModule('perps');applyChecklist('0')");
  assert.equal(run('selected.size'), 0);
  assert.equal(run('activeChecklistId'), null);
  run("setApiModule('all');setApiKindFilter('quote');toggleSelectAll()");
  assert.equal(run('selected.size'), cases.filter(c=>c.skipBuild).length);
  run("setApiKindFilter('build');toggleSelectAll()");
  assert.equal(run('selected.size'), cases.filter(c=>!c.skipBuild).length);
  run("setApiModule('market');document.getElementById('apiSearch').value='行情';refreshApiSelection();toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')), [marketId]);
  run("document.getElementById('apiSearch').value='024';refreshApiSelection()");
  assert.equal(run('selected.size'), 0);
  await run("selected.add('" + marketId + "');startRun()");
  assert.equal(posts.length, 0);
  run("setApiModule('perps');toggleSelectAll()");
  assert.equal(all('[data-api-module=manual]').length,0);
  assert.equal(all('#treeContainer .case-item.unavailable').length, 1 + actions.length);
  assert.equal(run('selected.size'), 0);
  assert.equal(el('apiEnvironment').hidden, false);
  assert.match(el('treeContainer').textContent, /申请充值地址/);
  assert.match(el('treeContainer').textContent, /可能创建订单/);
  run("setApiEnvironment('production');toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')), [historyId,...actions.map(c=>c.id)]);
  assert.match(el('apiScope').textContent,/真实充值地址.*待支付订单/);
  run("setApiKindFilter('readonly');applyChecklist('1')");
  assert.equal(run('selected.size'), 0);
  assert.match(alerts.at(-1),/只读/);
  run("toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')), [historyId]);
  run("switchPlatform('desktop');toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')), ['LOCAL-001']);
  assert.equal(el('apiModules').closest('nav').hidden, true);
});

test('daily preview ignores selection, cancellation and duplicate confirmation never submit extra requests', async t => {
  const {run, el, posts} = await panel(t);
  run("setApiModule('market');toggleSelectAll()");
  const action = run("startRun('daily')");
  await tick();
  assert.deepEqual(posts, [['/api/api-preview', {mode:'daily',action:'run',environment:'production',cases:[],version:'v1'}]]);
  assert.match(el('apiPreview').textContent, /生产环境/);
  assert.ok(el('apiPlanSummary').textContent.includes(`Wallet ${dailyModules.wallet} · DeFi ${dailyModules.defi}`));
  assert.ok(el('apiPlanSummary').textContent.includes(`本轮 ${dailyIds.length} 项 · 条件构建 ${dailyBuilds} 项`));
  assert.ok(actions.every(c=>dailyIds.includes(c.id)));
  assert.deepEqual(el('apiPlanCases').textContent.split('\n'),dailyIds);
  assert.equal(el('apiPreview').querySelector('img'), null);
  el('apiCancel').click();
  await action;
  assert.equal(posts.length, 1);
  assert.equal(run('apiEnvironment'), 'test');
  const next = run("startRun('daily')");
  await tick();
  run("startRun('daily');setApiEnvironment('production')");
  el('apiConfirm').click();
  el('apiConfirm').click();
  await next;
  assert.equal(posts.length, 3);
  assert.deepEqual(posts[2], ['/api/run',{action:'run',mode:'daily',environment:'production',cases:dailyIds,token:'once'}]);
});

test('strict queries, three-channel quotes and production Perps actions use matching previews', async t => {
  for (const [module, command, mode, ids] of [
    ['market', "setApiKindFilter('readonly');toggleSelectAll();startRun()", 'readonly', [marketId]],
    ['swap', "startRun('quotes')", 'quotes', quoteIds],
    ...actions.map(({id}) => ['perps', "setApiEnvironment('production');toggleCase('" + id + "');startRun()", 'standard', [id]]),
  ]) {
    const {run, el, posts} = await panel(t);
    run("setApiModule('" + module + "')");
    const next = run(command);
    await tick();
    assert.equal(posts.length, 1);
    assert.equal(posts[0][1].environment, module === 'perps' ? 'production' : 'test');
    assert.equal(posts[0][1].mode, mode);
    assert.match(el('apiPreview').textContent, /脱敏账户/);
    el('apiConfirm').click();
    await next;
    assert.equal(posts[1][0], mode === 'readonly' ? '/api/run?readOnly=1' : '/api/run');
    assert.deepEqual(posts[1][1].cases, ids);
    assert.equal(posts[1][1].token, 'once');
    assert.equal(run('state'), 'running');
    if (module==='perps') {
      assert.equal(run('apiRun.environment'),'production');
      assert.equal(run('apiEnvironment'),'test');
      assert.equal(run('selected.size'),0);
    }
  }
});

test('restore, stop and replay preserve queue context and never replay manual actions', async t => {
  const {run, fixtures, el, posts} = await panel(t);
  const data = fixtures['/api/run-state'] = {
    state:'stopped', running:false, currentIndex:0,
    queue:[{id:actions[0].id,status:'pending'}], apiRun:{runId:'abc', mode:'manual',environment:'production'},
  };
  await run('fetchRunState();');
  assert.equal(el('resumeBtn'), null);
  assert.equal(el('restartBtn'), null);
  await run('restartRun()');
  await run('resumeRun()');
  assert.equal(posts.length, 0);
  data.apiRun.mode = 'standard';
  data.queue = [{id:historyId,status:'pending',file:'api/modules/perps.test.mjs'}];
  await run('fetchRunState()');
  data.apiRun.runId = 'another';
  await run('restartRun()');
  assert.equal(posts.length, 0);
  data.apiRun.runId = 'abc';
  const action = run('resumeRun()');
  await tick();
  assert.equal(posts[0][1].environment, 'production');
  assert.deepEqual(posts[0][1].cases, [historyId]);
  el('apiConfirm').click();
  await action;
  assert.equal(posts[1][0], '/api/resume');
});

test('blocked, skipped, unknown order and pending remain distinct. Evidence is requested only on demand', async t => {
  const {run, el, fixtures, gets} = await panel(t);
  const path = '/api/api-evidence?runId=abc&id=' + historyId;
  fixtures[path] = {traces:[{status:429,method:'GET',path:'/check',body:'<img src=x>'},
    {status:'TIMEOUT',method:'POST',path:'/wallet/v1/portfolio/positions',note:'未收到完整响应'}]};
  fixtures['/api/run-state'] = {
    state:'stopped', running:false, currentIndex:3, apiRun:{runId:'abc', mode:'daily',environment:'production'},
    queue:[{id:historyId,status:'skipped',blocked:true,reason:'限流',evidence:true,steps:[{name:'检查状态',status:'skipped',detail:'429'}]},
      {id:marketId,status:'skipped',reason:'无记录'}, {id:cases[0].id,status:'failed',reason:'未知',orderUnknown:true},
      {id:cases[1].id,status:'pending'}],
  };
  await run('fetchRunState()');
  assert.equal(gets.includes(path), false);
  assert.match(el('statusContainer').textContent, /阻塞/);
  assert.match(el('statusContainer').textContent, /未执行/);
  assert.match(el('statusContainer').textContent, /订单结果未知/);
  assert.equal(el('progressText').textContent, '3/4');
  run("setApiStatusFilter('blocked')");
  assert.match(el('statusContainer').textContent, /限流/);
  assert.doesNotMatch(el('statusContainer').textContent, /无记录/);
  await run("showFailDetail('" + historyId + "')");
  assert.equal(gets.filter(url => url === path).length, 1);
  assert.match(el('modalBody').textContent, /HTTP 429/);
  assert.match(el('modalBody').textContent, /未收到完整 HTTP 响应 · TIMEOUT/);
  assert.doesNotMatch(el('modalBody').textContent, /HTTP TIMEOUT/);
  assert.match(el('modalBody').textContent, /<img src=x>/);
  assert.equal(el('modalBody').querySelector('img'), null);
});

test('Swap 历史订单未决单列，明细保留本轮询价结果且不计为新构建', async t => {
  const {run, el, all, fixtures, posts} = await panel(t, 'http://localhost:5050/?platform=api&module=swap');
  const [first, second, third] = cases.filter(c => !c.skipBuild);
  const held = {build:'history-held', orderUnknown:true};
  const queue = [
    {...held, id:first.id, status:'passed', quote:'passed'},
    {...held, id:second.id, status:'failed', quote:'failed', sent:false},
  ];
  fixtures['/api/run-state'] = {
    state:'finished', running:false, currentIndex:2, queue,
    apiRun:{runId:'swap-history', mode:'daily', environment:'production'},
  };
  const warnings = () => all('#statusContainer .api-warning').map(p => p.textContent);
  const heldNotice = '历史订单状态未知，本轮未构建，禁止补发';
  await run('fetchRunState()');
  assert.deepEqual(warnings(), ['2 项' + heldNotice]);
  queue.push({id:third.id, status:'failed', quote:'passed', build:'unknown', sent:true, orderUnknown:true});
  fixtures['/api/run-state'].currentIndex = 3;
  await run('fetchRunState()');
  assert.deepEqual(warnings(), ['1 项订单结果未知，禁止补发', '2 项' + heldNotice]);
  run("setApiStatusFilter('details')");
  assert.deepEqual(all('#statusContainer p.status-summary').map(p => p.textContent), [
    '询价 通过 · ' + heldNotice,
    '询价 失败 · ' + heldNotice,
    '询价 通过 · 构建 结果未知 · 已发送 · 订单结果未知，禁止补发',
  ]);
  await run("showFailDetail('" + second.id + "')");
  assert.ok(el('modalBody').textContent.includes('询价 失败 · ' + heldNotice));
  assert.deepEqual(posts, []);
});

test('SSE completion before POST resolution wins, and reconnect only restores the server snapshot', async t => {
  const {run, el, fixtures, posts, events, gets} = await panel(t);
  const apiRun = {runId:'daily-1', mode:'daily', environment:'production'};
  const row = {id:historyId, file:'api/modules/perps.test.mjs', status:'skipped',
    blocked:true, reason:'访问限制', requestCount:1, steps:[{name:'目录',status:'blocked'}]};
  fixtures['/api/run'] = () => {
    events.queue({id:row.id, apiRun});
    events.start({id:row.id, apiRun});
    events.skip({...row,apiRun});
    fixtures['/api/run-state'] = {state:'finished',running:false,currentIndex:1,apiRun,queue:[row]};
    events.done({apiRun});
    return {ok:true,runId:apiRun.runId};
  };
  const next = run("startRun('daily')");
  await tick();
  el('apiConfirm').click();
  await next;
  await tick();
  assert.equal(run('state'),'finished');
  assert.match(el('statusContainer').textContent,/访问限制/);
  assert.match(el('statusContainer').textContent,/1 次请求/);
  const previousGets = gets.length;
  run('evtSource.onerror();evtSource.onopen()');
  await tick();
  assert.deepEqual(gets.slice(previousGets), ['/api/run-state']);
  assert.equal(posts.length, 2);
  run("setApiModule('perps')");
  assert.equal(el('startBtn').disabled,true);
  assert.ok(el('restartBtn'));
  assert.equal(el('resumeBtn'), null);
});

test('a production run shows its actual environment, accepts one stop and awaits the server result', async t => {
  const {run, el, fixtures, posts, all, events} = await panel(t);
  const apiRun = {runId:'daily-2', mode:'daily', environment:'production'};
  const row = {id:historyId, file:'api/modules/perps.test.mjs',status:'pending'};
  events.queue({id:row.id, apiRun});
  assert.match(el('cdpLabel').textContent,/生产环境/);
  assert.equal(all('[data-env=production]')[0].getAttribute('aria-pressed'),'true');
  await run('Promise.all([stopRun(),stopRun()])');
  assert.equal(posts.length,1);
  assert.equal(posts[0][0],'/api/stop');
  assert.equal(el('stopBtn').disabled,true);
  assert.equal(run('state'),'running');
  fixtures['/api/run-state'] = {state:'stopped',running:false,currentIndex:0,queue:[row],apiRun};
  events.stopped({apiRun});
  await tick();
  assert.equal(run('state'),'stopped');
  assert.equal(run('apiEnvironment'),'test');
  assert.equal(all('[data-env=test]')[0].getAttribute('aria-pressed'),'true');
  assert.match(el('statusContainer').textContent,/未执行/);
});

test('a changed preview or missing module registration cannot reach the execution endpoint', async t => {
  const {run, fixtures, posts, alerts} = await panel(t);
  fixtures['/api/api-preview'] = input => ({...input,cases:[actions[0].id],token:'changed'});
  await run("setApiModule('market');toggleSelectAll();startRun()");
  assert.equal(posts.length,1);
  assert.match(alerts[0],/范围/);
  run("editorState={items:[{label:'失效',caseIds:['API-PERPS-999']}]};document.getElementById('checklistPlatform').value='api';document.getElementById('checklistName').value='失效'");
  await run('saveChecklist()');
  assert.equal(posts.length,1);
});

test('detaching from an applied checklist updates the sidebar and switching back to desktop uses the device route', async t => {
  const {run, posts, all} = await panel(t);
  run("applyChecklist('3')");
  assert.equal(all('.checklist-row.active').length,1);
  run("toggleCase('" + marketId + "')");
  assert.equal(all('.checklist-row.active').length,0);
  await run("switchPlatform('desktop');toggleSelectAll();startRun()");
  assert.deepEqual(posts,[['/api/run',{cases:['LOCAL-001']}]]);
});

test('a stale API registry cannot expand a duplicate identifier into an ambiguous standard run', async t => {
  const {run, fixtures, posts, alerts} = await panel(t);
  fixtures['/api/tests'] = [...registry, {platform:'desktop', group:'desktop', cases:[{id:marketId}]}];
  await run('fetchRegistry()');
  await run("setApiModule('market');toggleSelectAll();startRun()");
  assert.equal(posts.length,0);
  assert.equal(alerts.length,1);
});

test('daily and quote previews do not carry a stale checklist into a confirmed independent run', async t => {
  const {run, el} = await panel(t);
  run("applyChecklist('3')");
  const runDaily = run("startRun('daily')");
  await tick();
  el('apiConfirm').click();
  await runDaily;
  assert.equal(run('selected.size'),0);
  assert.equal(run('activeChecklistId'),null);
  assert.match(el('selectedCount').textContent, new RegExp(String(dailyIds.length)));
});

test('空闲同步按版本同时替换模块和每日清单，保留筛选并清除过期勾选',async t=>{
  const {run,el,all,fixtures,gets,posts,intervals,window}=await panel(t);
  const poll=intervals.find(timer=>timer.fn.name==='syncApiCatalog');
  assert.ok(poll.delay>=5000);
  run("setApiModule('market');setApiEnvironment('production');setApiKindFilter('readonly');applyChecklist('3')");
  el('apiSearch').value='行情';
  const marker=all('.case-item')[0];
  await poll.fn();
  assert.equal(all('.case-item')[0],marker);
  assert.equal(run('activeChecklistId'),'3');
  assert.deepEqual(Array.from(run('selected')),[marketId]);
  const id='API-MARKET-TEMP';
  const market=apiGroups.find(g=>g.cases[0].id===marketId);
  const candidate={...market.cases[0],name:'行情 · 新增',id};
  const more=apiGroups.map(g=>g===market?{...g,cases:[...g.cases,candidate]}:g);
  fixtures['/api/api-sync?version=v1']=snapshot('v2',more,{dailyIds:[...dailyIds,id],quoteIds});
  window.dispatchEvent(new window.Event('focus'));
  await tick();
  assert.equal(run('apiVersion'),'v2');
  assert.equal(run('apiModule'),'market');
  assert.equal(run('apiEnvironment'),'production');
  assert.equal(run('apiKindFilter'),'readonly');
  assert.equal(el('apiSearch').value,'行情');
  assert.equal(run('selected.size'),0);
  assert.equal(run('activeChecklistId'),null);
  assert.equal(all('.checklist-row.active').length,0);
  assert.ok(run('apiOptions.dailyIds').includes(id));
  assert.ok(el('treeContainer').textContent.includes(candidate.name));
  assert.match(el('apiSyncNotice').textContent,/已同步/);
  run("toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),[marketId,id]);
  fixtures['/api/api-sync?version=v2']=snapshot('v3');
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  await tick();
  assert.ok(!run('apiOptions.dailyIds').includes(id));
  assert.ok(!run('apiCaseIndex.has("API-MARKET-TEMP")'));
  assert.ok(!el('treeContainer').textContent.includes(candidate.name));
  assert.equal(run('selected.size'),0);
  assert.deepEqual(gets.slice(-3),['/api/api-sync?version=v1','/api/api-sync?version=v1','/api/api-sync?version=v2']);
  assert.equal(posts.length,0);
  run("switchPlatform('desktop');toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),['LOCAL-001']);
  const after=gets.length;
  await poll.fn();
  assert.equal(gets.length,after);
});

test('新增模块作为纯文本显示，移除后退回全部用例，不触发任何操作',async t=>{
  const {run,el,all,fixtures,posts}=await panel(t);
  const module='new"\'><img src=x>';
  const extra={platform:'api',group:'新模块',file:'api/modules/new.test.mjs',
    cases:[{id:'API-NEW-001',apiModule:module,name:'新增查询',readOnly:true}]};
  fixtures['/api/api-sync?version=v1']=snapshot('v2',[...apiGroups,extra]);
  await run('syncApiCatalog()');
  const button=all('[data-api-module]').find(b=>b.dataset.apiModule===module);
  assert.ok(button.textContent.includes(module));
  button.click();
  assert.equal(el('apiTitle').textContent,module);
  assert.ok(el('treeContainer').textContent.includes('新增查询'));
  assert.equal(all('#apiModules img, #treeContainer img').length,0);
  assert.ok(all('#treeContainer [onclick]').every(e=>!e.getAttribute('onclick').includes(module)));
  run("toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),['API-NEW-001']);
  fixtures['/api/api-sync?version=v2']=snapshot('v3');
  await run('syncApiCatalog()');
  assert.equal(run('apiModule'),'all');
  assert.equal(run('selected.size'),0);
  assert.equal(all('[data-api-module]').some(b=>b.dataset.apiModule===module),false);
  assert.equal(posts.length,0);
});

test('同步失败时禁止执行旧清单，恢复后继续使用有效筛选',async t=>{
  const {run,el,all,fixtures,posts}=await panel(t,'http://localhost:5050/?platform=api&module=swap');
  run("setApiKindFilter('same');setApiPairFilter('native-token');setApiNetworkFilter('ethereum');toggleSelectAll()");
  const before=Array.from(run('selected'));
  for(const failure of [{error:'暂时不可用'},{version:'v2',groups:[],options:{dailyIds:[],quoteIds:[]}}]) {
    fixtures['/api/api-sync?version=v1']=failure;
    await run('syncApiCatalog()');
    assert.equal(run('apiVersion'),'v1');
    assert.equal(el('apiDaily').disabled,true);
    assert.equal(el('apiQuotes').disabled,true);
    assert.equal(el('startBtn').disabled,true);
    assert.match(el('apiSyncNotice').textContent,/同步失败/);
    await run("startRun('daily')");
    await run('startRun()');
    assert.deepEqual(posts,[]);
  }
  fixtures['/api/api-sync?version=v1']={version:'v1'};
  await run('syncApiCatalog()');
  assert.equal(el('apiSyncNotice').textContent,'');
  assert.equal(el('startBtn').disabled,false);
  assert.deepEqual(Array.from(run('selected')),before);
  fixtures['/api/api-sync?version=v1']=snapshot('v2');
  await run('syncApiCatalog()');
  assert.equal(run('selected.size'),0);
  assert.deepEqual(all('.api-chip.active').map(x=>x.textContent),['同链','native token → token','ethereum']);
  run("toggleSelectAll()");
  assert.deepEqual(Array.from(run('selected')),before);
});

test('同步不并发，不修改预览、执行中或暂停的原队列，延迟响应不能切换版本',async t=>{
  const {run,el,fixtures,gets,posts}=await panel(t);
  run("setApiModule('market');toggleSelectAll()");
  const key='/api/api-sync?version=v1';
  let release;
  fixtures[key]=()=>new Promise(resolve=>{release=resolve;});
  const pending=run('syncApiCatalog()');
  await run('syncApiCatalog()');
  assert.equal(gets.filter(x=>x===key).length,1);
  const opening=run('startRun()');
  await tick();
  assert.equal(posts[0][1].version,'v1');
  assert.equal(el('apiPreview').open,true);
  release(snapshot('v2'));
  await pending;
  assert.equal(run('apiVersion'),'v1');
  assert.deepEqual(Array.from(run('selected')),[marketId]);
  el('apiCancel').click();
  await opening;
  assert.equal(posts.length,1);
  const prior=gets.length;
  run("queueItems=[{id:'queued',status:'pending'}]");
  for(const state of ['running','paused','stopped']) {
    await run("state='"+state+"';syncApiCatalog()");
    assert.equal(run('queueItems[0].id'),'queued');
    assert.equal(gets.length,prior);
  }
  fixtures[key]={deferred:true};
  await run("state='finished';syncApiCatalog()");
  assert.equal(run('apiVersion'),'v1');
  fixtures[key]=snapshot('v2');
  await run('syncApiCatalog()');
  assert.equal(run('apiVersion'),'v2');
  assert.equal(run('queueItems[0].id'),'queued');
  assert.equal(posts.length,1);
});
