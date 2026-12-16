import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCatalog, inspectCollection } from '../../src/tests/api/catalog.mjs';
import { cases } from '../../src/tests/api/modules/index.mjs';

export const displayName = '接口用例离线清单';

test('cloud rows keep exact folder and step state; same-name scenarios are never auto-linked', async () => {
  const { scenarios, folders, summary, localCases, pilots, swapPanel } = await buildCatalog();
  assert.equal(swapPanel.length,summary.panelCases);
  assert.ok(swapPanel.length>0 && new Set(swapPanel.map(c=>c.id)).size===swapPanel.length);
  assert.ok(swapPanel.every(c=>c.provider && c.mode && typeof c.skipBuild==='boolean' && !c.params));
  assert.equal(summary.conditionalBuilds,swapPanel.filter(c=>!c.skipBuild).length);
  assert.equal(scenarios.length, 84);
  assert.equal(summary.empty, 11);
  assert.equal(summary.allDisabled, 1);
  assert.equal(summary.withEnabledSteps, 72);
  assert.equal(folders.reduce((n, f) => n + f.total, 0), scenarios.length);
  assert.equal(scenarios.find(s => s.id === 8020973).stepState, 'all-disabled');
  assert.equal(scenarios.find(s => s.id === 7211342).environment, 16919759);
  assert.match(scenarios.find(s => s.id === 8667360).reason, /充值/);
  assert.match(scenarios.find(s => s.id === 7879755).reason, /返佣/);
  assert.match(scenarios.find(s => s.id === 7647825).reason, /签名/);
  assert.ok(scenarios.every(s => s.reason && !('query' in s)));
  assert.equal(scenarios.find(s => s.id === 6312259).stepState, 'empty');
  assert.deepEqual(scenarios.find(s => s.id === 6312259).relatedIds, []);
  const partial = scenarios.find(s => s.id === 7588630);
  assert.equal(partial.stepState, 'has-enabled');
  assert.equal(partial.disabled, 8);
  assert.ok(partial.relatedIds.includes('API-DEFI-002'));
  assert.ok(pilots.some(p => p.sourceIds.includes(7878493)));
  assert.equal(localCases.length, cases.length);
  for (const row of localCases) {
    assert.deepEqual(Object.keys(row).sort(), ['id', 'method', 'module', 'name', 'path', 'sourceIds']);
    const post = /^\/wallet\/v1\/(?:portfolio\/positions|account\/(?:validate-address-batch|token\/(?:list|search)|history\/(?:list|detail)|nft\/detail|estimate-fee|parse-transaction))$/.test(row.path);
    assert.equal(row.method,post ? 'POST' : 'GET');
    for (const id of row.sourceIds) assert.ok(scenarios.find(s => s.id === id).relatedIds.includes(row.id));
  }
});

test('every local request has an ordinal, method and non-executable disposition, including cache resets', async () => {
  const { collections, summary } = await buildCatalog();
  const requests = collections.flatMap(c => c.requests);
  assert.equal(collections.length, 24);
  assert.equal(requests.length, 250);
  assert.equal(summary.readOnly + summary.restricted, requests.length);
  for (const [module, count] of [['prime', 17], ['host-security', 34], ['transaction-parse', 35], ['rebate', 26]]) {
    const group = collections.find(c => c.module === module);
    assert.equal(group.requests.length, count);
    assert.ok(group.requests.every(r => r.access === 'restricted'));
  }
  assert.equal(requests.filter(r => r.method === 'GET' && r.reason.includes('清理缓存')).length, 4);
  assert.ok(requests.some(r => r.access === 'read-only'));
  assert.ok(requests.every(r => r.reason && (r.method === 'GET' || r.access === 'restricted')));
  assert.ok(requests.some(r => r.method === 'GET' && r.reason.includes('脚本')));
  for (const c of collections) {
    assert.deepEqual(c.requests.map(r => r.ordinal), c.requests.map((_, i) => i + 1));
  }
});

test('collection data stays inert, even inside nested folders and GET requests', () => {
  const request = { method: 'GET', url: 'https://example.invalid/earn/v1/borrow/markets?accountAddress=private' };
  const doc = {
    info: { name: 'private' },
    item: [{ name: 'private', item: [
      { name: 'private', request },
      { request: { ...request, method: 'private' } },
      { request: { method: 'GET', url: '/wallet/v1/health' },
        event: [{ script: { exec: ['pm.sendRequest("private")'] } }] },
      { request: { method: 'GET', url: '/earn/v1/test/update-position' } },
    ] }],
  };
  const rows = inspectCollection('5.18.0-改版-Apifox-TestCases.json', doc).requests;
  assert.equal(rows.length, 4);
  assert.ok(rows.every(r => r.access === 'restricted'));
  assert.doesNotMatch(JSON.stringify(rows), /private|https?:|pm\.|example|accountAddress/);
});

test('inherited authentication, extra requests and conflicting URL fields override a read path', () => {
  const file = '5.18.0-改版-Apifox-TestCases.json';
  const read = { method: 'GET', url: '/wallet/v1/health' };
  for (const item of [
    { auth: { type: 'bearer' }, item: [{ request: read }] },
    { event: [{ script: { exec: ['pm.execution.runRequest("private")'] } }], item: [{ request: read }] },
    { request: { ...read, url: { raw: read.url, path: ['host-security', 'reset-cache'] } } },
    { request: { ...read, url: read.url + '?apiKey=private' } },
  ]) {
    const result = inspectCollection(file, { item: [item] });
    assert.equal(result.requests[0].access, 'restricted');
    assert.doesNotMatch(JSON.stringify(result), /private|bearer|pm\./);
  }
});

test('CLI produces a Chinese summary or a redacted JSON catalog and rejects other arguments', () => {
  const entry = fileURLToPath(new URL('../../src/tests/api/catalog.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
  const text = run();
  assert.equal(text.status, 0);
  assert.match(text.stdout, /离线.*清单/);
  assert.match(text.stdout, /未关联/);
  assert.match(text.stdout, /未执行/);
  const output = run('--json');
  assert.equal(output.status, 0);
  const {summary,dashboard,localCases,swapPanel,dailyMarketPerps}=JSON.parse(output.stdout);
  assert.equal(summary.requests,250);
  const wallets=localCases.filter(c=>c.module==='wallet');
  const defi=localCases.filter(c=>c.module==='defi');
  const byId=tc=>tc.id;
  const expected=['BORROW-01','BORROW-03',...localCases.filter(tc=>tc.module==='borrow').map(byId),
    ...swapPanel.map(byId),...dailyMarketPerps.map(byId),
    ...wallets.map(byId),...defi.map(byId)];
  assert.deepEqual(dashboard.dailyIds,expected);
  assert.equal(dashboard.daily,new Set(expected).size);
  assert.deepEqual(dashboard.perpsActions,['API-PERPS-020','API-PERPS-021']);
  const earn=defi.filter(tc=>tc.path.startsWith('/earn/')).length;
  const portfolio=defi.filter(tc=>tc.path.startsWith('/wallet/v1/portfolio/')).length;
  assert.ok(earn>=4 && portfolio>=54);
  assert.deepEqual(dashboard.dailyWallet,{registered:wallets.length,policySkips:10});
  assert.deepEqual(dashboard.dailyDefi,{registered:defi.length,earn,portfolio});
  assert.ok(text.stdout.includes('Wallet 登记 '+wallets.length+' 项只读检查，其中 10 项按规则跳过'));
  assert.ok(text.stdout.includes('DeFi 登记 '+defi.length+' 项只读检查，包括 Earn '+earn+' 项和钱包持仓 '+portfolio+' 项'));
  for (const result of [text, output]) {
    assert.doesNotMatch(result.stdout, /https?:\/\/|0x[0-9a-f]{40}|"(?:query|url|header|body|script|event|accountAddress)"\s*:|pm\.sendRequest/i);
  }
  assert.equal(run('--production').status, 2);
});
