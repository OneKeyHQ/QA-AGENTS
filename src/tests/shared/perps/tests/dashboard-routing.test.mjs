import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import ts from 'typescript';
import * as searchPlatform from '../../utility/universal-search-platform.mjs';

test('Dashboard只导入正式平台入口，辅助检查即使导出testCases也不执行',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'qa-registry-discovery-')),marker=join(dir,'unexpected-import');
  try{
    const runtime=['desktop/utility/search.test.mjs','web/utility/search.test.mjs','extension/utility/search.test.mjs','mobile/modules/utility/test/search.test.mjs','api/swap/quote.test.mjs',
      ...['desktop','web','extension'].map(platform=>platform+'/perps/chart.test.mjs')];
    const auxiliary=['shared/utility/tests/helper.test.mjs','helpers/unit.test.mjs','desktop/utility/tests/helper.test.mjs','shared/perps/tests/chart-trade-settings.test.mjs'];
    const tests=join(dir,'tests');
    for(const file of [...runtime,...auxiliary]){
      mkdirSync(dirname(join(tests,file)),{recursive:true});
      writeFileSync(join(tests,file),(auxiliary.includes(file)?`import {appendFileSync} from 'node:fs';appendFileSync(${JSON.stringify(marker)},'unexpected');`:'')+`export const displayName='测试';export const testCases=[{id:${JSON.stringify(file)},name:'fixture'}];`);
    }
    // Keep the real relative import of ./api-source.js and the sibling tests directory.
    mkdirSync(join(dir,'dashboard'));
    writeFileSync(join(dir,'package.json'),'{"type":"module"}');
    for (const name of ['test-registry','api-source']) {
      const source=readFileSync(new URL('../../../../dashboard/'+name+'.ts',import.meta.url),'utf8');
      const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
      writeFileSync(join(dir,'dashboard',name+'.js'),output);
    }
    const registry=await import(pathToFileURL(join(dir,'dashboard','test-registry.js')).href);
    const groups=await registry.getTestRegistry();
    assert.equal(existsSync(marker),false,'Listing cases must not execute auxiliary modules');
    assert.deepEqual(groups.map(g=>g.file).sort(),runtime.sort(),'All supported platform entrypoints remain discoverable');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

async function executorFixture(cases, fileRun, strictPage) {
  const file = new URL('../../../../dashboard/test-executor.ts', import.meta.url);
  const nodeRequire = createRequire(import.meta.url);
  const pages = { desktop: { url: () => 'file:///perps' }, web: { url: () => 'https://app.onekeytest.com/perps' }, extension: { url: () => 'chrome-extension://' + 'a'.repeat(32) + '/x' } };
  const connected = [];
  const unlocked = [];
  const strictConnections = [];
  const source = readFileSync(file, 'utf8').replaceAll('import.meta.dirname', JSON.stringify(dirname(fileURLToPath(file))));
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const policies = await import('../../../helpers/execution-policy.mjs').catch(() => ({}));
  const platform = await import('../../../helpers/platform-session.mjs').catch(() => ({}));
  const exports = {};
  vm.runInNewContext(output, {
    module: { exports }, exports, console, setInterval, clearInterval, Date,
    require: name => {
      if (name.includes('helpers/platform-session.mjs')) return { ...platform, assertStrictTargetPage: async page => assert.equal(page, strictPage), connectPlatform: async (p, options) => {
        connected.push(p);
        if (options?.strictTarget) {
          strictConnections.push(p);
          if (strictPage) return { page: strictPage };
          throw new Error('ambiguous strict target');
        }
        return { page: pages[p] };
      } };
      if (name.includes('universal-search-platform.mjs')) return searchPlatform;
      if (name.includes('helpers/no-eval-cdp.mjs')) return { installNoEvalSafeEvaluate: async () => true };
      if (name.includes('helpers/execution-policy.mjs')) return policies;
      if (name.includes('helpers/index.mjs')) return { connectCDP: async () => { connected.push('desktop'); return { page: pages.desktop }; }, unlockWalletIfNeeded: async page => { unlocked.push(page.url()); } };
      if (name.includes('.test.mjs')) return { setup: async () => {}, testCases: cases, run: fileRun };
      return nodeRequire(name);
    },
  });
  return { executor: exports, connected, pages, strictConnections, unlocked };
}
async function run(executor, ids, file) {
  const done = new Promise(resolve => {
    const unsubscribe = executor.onEvent(event => { if (['done', 'stopped'].includes(event.event)) { unsubscribe(); resolve(event); } });
  });
  const registry = typeof file === 'string' ? [{ file, cases: ids.map(id => ({ id, name: id })) }] : file;
  await executor.startRun(ids, registry);
  await done;
  return executor.getState();
}
test('F01 Dashboard 的 Web 用例获得 Web page，绝不初始化 Desktop', async () => {
  let received;
  const fixture = await executorFixture([{ id: 'WEB-TEST', fn: async page => { received = page.url(); return { status: 'passed' }; } }]);
  await run(fixture.executor, ['WEB-TEST'], 'web/perps/fixture.test.mjs');
  assert.equal(received, fixture.pages.web.url());
  assert.deepEqual(fixture.connected, ['web']);
});

test('Dashboard 严格连接通用搜索的精确入口，目标不明确时跳过解锁', async () => {
  for (const file of ['web/utility/universal-search.test.mjs', 'extension/utility/universal-search.test.mjs']) {
    let attempted = false;
    const fixture = await executorFixture([{ id: 'SEARCH', fn: async () => { attempted = true; return { status: 'passed' }; } }]);
    const state = await run(fixture.executor, ['SEARCH'], file);
    assert.deepEqual(fixture.strictConnections, [file.split('/')[0]]);
    assert.deepEqual(fixture.unlocked, []);
    assert.equal(attempted, false);
    assert.match(state.queue[0].error, /ambiguous strict target/);
  }
});

test('Dashboard 混跑同一平台时，普通用例仍使用原连接策略', async () => {
  const executed = [];
  const cases = ['SEARCH', 'OTHER'].map(id => ({ id, fn: async () => { executed.push(id); return { status: 'passed' }; } }));
  const fixture = await executorFixture(cases);
  const state = await run(fixture.executor, ['SEARCH', 'OTHER'], [
    { file: 'web/utility/universal-search.test.mjs', cases: [{ id: 'SEARCH', name: 'SEARCH' }] },
    { file: 'web/utility/universal-search-adjacent.test.mjs', cases: [{ id: 'OTHER', name: 'OTHER' }] },
  ]);
  assert.deepEqual(fixture.strictConnections, ['web']);
  assert.deepEqual(fixture.connected, ['web', 'web']);
  assert.deepEqual(fixture.unlocked, [fixture.pages.web.url()]);
  assert.deepEqual(executed, ['OTHER']);
  assert.equal(state.queue[0].status, 'failed');
  assert.equal(state.queue[1].status, 'passed');
});

test('Dashboard 通用搜索遇到插件侧栏的待签名请求时不解锁或执行', async () => {
  const sidePanel = {
    url: () => `chrome-extension://${'a'.repeat(32)}/ui-side-panel.html#/wallet`,
    locator: selector => ({ filter: () => ({ count: async () => Number(selector.includes('sig-confirm-tx-page')) }) }),
  };
  const fixture = await executorFixture([{
    id: 'SEARCH', fn: async () => assert.fail('Search must never enter a pending signature flow'),
  }], undefined, sidePanel);
  const state = await run(fixture.executor, ['SEARCH'], 'extension/utility/universal-search.test.mjs');
  assert.deepEqual(fixture.strictConnections, ['extension']);
  assert.deepEqual(fixture.unlocked, []);
  assert.match(state.queue[0].error, /pending approval/);
});
test('F06 Dashboard 恢复失败后不调用下一用例，并标出未执行原因', async () => {
  let nextCalled = false;
  const fixture = await executorFixture([
    { id: 'FIRST', fn: async () => ({ status: 'failed', fatalRestore: true, steps: [{ name: '恢复用户输入', status: 'failed', detail: 'fixture' }] }) },
    { id: 'SECOND', fn: async () => { nextCalled = true; return { status: 'passed' }; } },
  ]);
  const state = await run(fixture.executor, ['FIRST', 'SECOND'], 'desktop/perps/fixture.test.mjs');
  assert.equal(nextCalled, false);
  assert.equal(state.queue[1].status, 'skipped');
  assert.match(state.queue[1].error, /恢复/);
});

test('F06 Dashboard 仅导出 run 的兼容入口也必须在恢复失败后停止', async () => {
  let calls = 0;
  const fixture = await executorFixture([], async () => { calls++; return { status: 'failed', fatalRestore: true }; });
  const state = await run(fixture.executor, ['FIRST', 'SECOND'], 'desktop/perps/fixture.test.mjs');
  assert.equal(calls, 1);
  assert.equal(state.queue[1].status, 'skipped');
  assert.match(state.queue[1].error, /恢复/);
});

test('Dashboard preserves incomplete row evidence without counting a complete pass', async () => {
  const rows = [{ ids: ['fixture-row'], status: 'passed', detail: 'one direction', complete: false, missing: 'other direction' }];
  const fixture = await executorFixture([{ id: 'PARTIAL', fn: async () => ({ status: 'skipped', partial: true, error: 'incomplete', rowResults: rows }) }]);
  const state = await run(fixture.executor, ['PARTIAL'], 'desktop/perps/fixture.test.mjs');
  assert.equal(state.queue[0].status, 'skipped');
  assert.equal(state.queue[0].partial, true);
  assert.equal(state.queue[0].error, 'incomplete');
  assert.deepEqual(state.queue[0].rowResults, rows);
});

test('Dashboard carries Perps build evidence in the final event and queue state', async () => {
  const context = {
    testId: 'PERPS-FIXTURE', platform: 'desktop', version: '6.7.0', build: '1',
    startedAt: '2026-11-25T00:00:00Z', endedAt: '2026-11-25T00:00:01Z',
  };
  const fixture = await executorFixture([
    { id: context.testId, fn: async () => ({ status: 'passed', context }) },
  ]);
  const events = [];
  const unsubscribe = fixture.executor.onEvent(event => events.push(event));
  try {
    const state = await run(fixture.executor, [context.testId], 'desktop/perps/fixture.test.mjs');
    assert.deepEqual(state.queue[0].context, context);
    assert.deepEqual(events.find(event => event.event === 'pass')?.context, context);
  } finally {
    unsubscribe();
  }
});
