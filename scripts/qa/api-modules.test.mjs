import {networks} from '../../src/tests/api/modules/wallet-networks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { createReader, parseScope, runDaily } from '../../src/tests/api/daily.mjs';
import { cases as registeredCases, requestFor } from '../../src/tests/api/modules/index.mjs';

export const displayName = '分环境只读接口集成';
const scopes = ['wallet', 'market', 'browser', 'perps', 'defi', 'rebate'];
const cases=registeredCases.filter(c=>scopes.includes(c.module));
const excluded = ['xmr--0','nostr--0'];
const unlistedInTest = ['evm--100','evm--1101',...excluded];
const policySkips=cases.filter(c=>c.module==='wallet' && excluded.includes(c.query.networkId)).map(c=>c.id);
const portfolioIds=new Set(cases.filter(c=>c.module==='defi' && c.path==='/wallet/v1/portfolio/positions').map(c=>c.id));
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'modules-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}

test('registered modules require an explicit environment and reject unregistered calls or parameters', async t => {
  const dir = await directory(t);
  let sent = 0;
  const get = () => { sent++; };
  const prod = createReader(get, 'production');
  for (const scope of ['modules', ...scopes]) {
    assert.equal(parseScope(['--test', scope]), scope);
    assert.equal(parseScope(['--production', scope]), scope);
    assert.throws(() => parseScope([scope]));
    await assert.rejects(runDaily(scope, {environment: 'invalid', dir, get}));
  }
  for (const {id} of cases) {
    await assert.rejects(prod(id, {token:'private'}), { code: 'PARAMS' });
    await assert.rejects(createReader(get)(id, {token:'private'}), { code: 'PARAMS' });
  }
  // The removed Mova address case and B² portfolio slot stay reserved.
  for (const invalid of ['API-WALLET-157', 'API-DEFI-031', 'API-/proxy/network', '/wallet/v1/health']) {
    await assert.rejects(createReader(get)(invalid), {code:'PARAMS'});
    await assert.rejects(prod(invalid), {code:'PARAMS'});
  }
  for (const params of [null, [], new URLSearchParams({token:'private'}), new Map(), '']) {
    await assert.rejects(createReader(get)(cases[0].id, params), {code:'PARAMS'});
    await assert.rejects(prod('markets', params), {code:'PARAMS'});
  }
  assert.equal(sent, 0);
});

for (const environment of ['test','production']) {
test(environment+' modules run once in sequence without using environment overrides or saving payloads', async t => {
  const dir = await directory(t);
  const calls = [];
  let pending = 0, peak = 0;
  const fetchImpl = async (url, options) => {
    calls.push({url, options});
    peak = Math.max(peak, ++pending);
    await Promise.resolve();
    pending--;
    if (url.pathname.endsWith('/network/list/all')) return Response.json({code:0,
      data:networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}))});
    if (url.pathname.endsWith('/portfolio/chains')) return Response.json({code:0,data:{
      networkIds:cases.filter(c=>portfolioIds.has(c.id) && typeof c.query.networkId==='string' && !c.query.isForceRefresh)
        .map(c=>c.query.networkId),
    }});
    return Response.json({code: -1, message: 'private-response'});
  };
  const report = await runDaily('modules', {dir, environment, fetchImpl});
  assert.equal(peak, 1);
  assert.equal(report.exitCode, 1);
  const expectedSkips=policySkips.length;
  const attempted=report.rows.filter(row=>row.attempts);
  assert.deepEqual(report.rows.filter(row=>row.status==='skipped').map(row=>row.id),policySkips);
  assert.equal(report.summary.passed,2);
  assert.equal(report.summary.failed,cases.length-expectedSkips-2);
  assert.equal(report.requests.length,cases.length-expectedSkips);
  assert.equal(calls.length,cases.length-expectedSkips);
  assert.deepEqual(new Set(report.rows.map(r => r.scope)), new Set(scopes));
  assert.deepEqual(new Set(report.rows.map(r => r.id)), new Set(cases.map(c=>c.id)));
  for (const [index, {url, options}] of calls.entries()) {
    const row = attempted[index];
    const request = requestFor(row.id);
    assert.equal(report.requests[index].route, row.id);
    assert.equal(url.protocol, 'https:');
    const domain=environment==='production'?'onekeycn.com':'onekeytest.com';
    assert.equal(url.host,request.service+'.'+domain);
    assert.ok(['wallet','earn','utility','rebate'].includes(request.service));
    assert.equal(url.pathname, request.path);
    assert.equal(url.hostname.split('.')[0], url.pathname.split('/')[1]);
    assert.doesNotMatch(url.pathname, /admin|proxy|reset|build|sign|login/);
    if (url.pathname === '/wallet/v1/portfolio/positions') {
      assert.equal(row.scope,'defi');
      assert.ok(portfolioIds.has(row.id));
      assert.match(row.id, /^API-DEFI-\d{3,}$/);
      assert.notEqual(row.id,'API-DEFI-031');
      assert.equal(options.method, 'POST');
      assert.equal(url.search, '');
      assert.deepEqual(JSON.parse(options.body), request.query);
    } else if (request.method==='POST') {
      assert.equal(row.scope,'wallet');
      assert.match(url.pathname,/^\/wallet\/v1\/account\/(?:validate-address-batch|token\/(?:list|search)|history\/(?:list|detail)|nft\/detail|estimate-fee|parse-transaction)$/);
      assert.equal(options.method,'POST');
      assert.equal(url.search,url.pathname.endsWith('/token/list') ? '?flag=home-token-list' : '');
      assert.ok(options.body === JSON.stringify(request.query));
    } else {
      assert.equal(options.method, 'GET');
      assert.equal(options.body, undefined);
    }
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.doesNotMatch(JSON.stringify(options.headers), /cookie|authorization|bearer/i);
  }
  const saved = await readFile(join(dir, 'latest-'+environment+'-modules.json'), 'utf8');
  assert.deepEqual(JSON.parse(saved), report);
  assert.doesNotMatch(saved, /private-response|0x[a-f0-9]{40}|accountAddress|tokenAddress/i);
});
}

test('read-only queue validates the current IDs and files, isolates each run, and never uses CDP', {timeout: 10000}, async t => {
  const executor = await tsImport('../../src/dashboard/test-executor.ts', import.meta.url);
  const safe = ['market', 'browser', 'wallet'].map(module => ({
    file: 'api/modules/' + module + '.test.mjs', platform: 'api',
    cases: cases.filter(tc => tc.module === module).map(({id, name}) => ({id, name, readOnly:true})),
  }));
  const ids = safe.map(g => g.cases[0].id);
  const swap = {file: 'api/swap/0x.test.mjs', platform:'api', cases:[{id:'swap', name:'swap'}]};
  const groups = [...safe, swap];
  const queue = safe.map((g,i) => ({id:ids[i], file:g.file}));
  assert.equal(executor.isReadOnlySelection(ids, groups), true);
  assert.equal(executor.isReadOnlySelection(queue, groups), true);
  for (const rows of [[], ['swap'], [...ids, 'swap'], ['unknown'], [{id:ids[0], file:swap.file}]]) {
    assert.equal(executor.isReadOnlySelection(rows, groups), false);
  }
  assert.equal(executor.isReadOnlySelection(ids, [...groups, safe[0]]), false);
  const hosts = [];
  t.mock.method(globalThis, 'fetch', async url => {
    hosts.push(url.hostname);
    return url.hostname === 'wallet.onekeytest.com'
      ? Response.json({code:0, data:'ok', message:'ok'}) : new Response('private', {status:429});
  });
  for (let i = 0; i < 2; i++) {
    const done = new Promise(resolve => {
      const unsubscribe = executor.onEvent(e => {
        if (e.event === 'done') { unsubscribe(); resolve(); }
      });
    });
    await executor.startRun(ids, groups);
    await done;
    const result = executor.getState().queue;
    assert.deepEqual(result.map(row => row.status), ['skipped', 'skipped', 'passed']);
    assert.match(result[1].error, /暂停/);
  }
  assert.deepEqual(hosts, ['utility.onekeytest.com', 'wallet.onekeytest.com',
    'utility.onekeytest.com', 'wallet.onekeytest.com']);
});

test('denials stop subsequent requests across modules sharing the host, independent services can finish', async t => {
  const dir = await directory(t);
  for (const status of [401, 403, 429]) {
    const report = await runDaily('modules', {dir, get: async () => ({status, body:null})});
    assert.equal(report.exitCode, 2);
    assert.equal(report.requests.length, 4);
    assert.equal(report.summary.blocked, cases.length-policySkips.length);
    assert.deepEqual(report.rows.filter(r=>r.status==='skipped').map(r=>r.id),policySkips);
    assert.equal(report.rows.filter(row => row.attempts === 0).length, cases.length - 4);
    assert.ok(report.rows.every(row => row.status==='skipped' ? /Monero|Nostr/.test(row.reason) : row.reason.includes(status)));
  }
});

test('single module distinguishes bad response, server failure and unavailable transport', async t => {
  const dir = await directory(t);
  for (const [status, expected] of [[200, 'failed'], [503, 'failed'], [null, 'blocked']]) {
    const report = await runDaily('browser', {dir, get: async () => {
      if (status === null) throw Object.assign(new Error('private text'), {code: 'TIMEOUT'});
      return {status, body: null};
    }});
    assert.deepEqual(report.rows.map(r=>r.id),cases.filter(c=>c.module==='browser').map(c=>c.id));
    assert.ok(report.rows.every(row => row.scope === 'browser' && row.status === expected));
    assert.doesNotMatch(JSON.stringify(report), /private text/);
  }
});

test('dashboard exports the same read-only cases and maps blocked responses to explicit skips', async t => {
  const seen = new Set();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url.pathname);
    return new Response('private', {status: 403});
  });
  for (const scope of scopes) {
    const mod = await import('../../src/tests/api/modules/' + scope + '.test.mjs');
    assert.equal(mod.platform, 'api');
    assert.match(mod.displayName, /[\u4e00-\u9fff]/);
    assert.deepEqual(mod.testCases.map(c=>c.id), cases.filter(c=>c.module === scope).map(c=>c.id));
    assert.ok(mod.testCases.length);
    for (const tc of mod.testCases) {
      assert.ok(!seen.has(tc.id));
      seen.add(tc.id);
      const before=calls.length;
      const result = await tc.fn();
      const request=requestFor(tc.id);
      const unavailable=scope==='wallet' && unlistedInTest.includes(request.query.networkId);
      assert.equal(calls.length-before,unavailable?0:1,tc.id);
      if (!unavailable) assert.equal(calls.at(-1),request.path);
      assert.equal(result.status, 'skipped');
      assert.equal(result.summary.skipped, 1);
      assert.equal(result.blocked,!unavailable);
      assert.match(result.reason,unavailable?/测试环境未上架|Monero|Nostr/:/403/);
      assert.doesNotMatch(JSON.stringify(result), /private/);
    }
  }
  assert.equal(seen.size, cases.length);
  assert.equal(calls.length, cases.filter(c=>c.module!=='wallet'||!unlistedInTest.includes(c.query.networkId)).length);
});
