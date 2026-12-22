// node --import tsx --test scripts/android-dashboard.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { runInContext } from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { AndroidBatch, androidCases, parseDevices, plan } from '../src/dashboard/android.ts';
import { AndroidReports, newReportId } from '../src/dashboard/android-reports.ts';
import { checkMobileRun } from '../src/dashboard/mobile-scope.ts';
import { getTestRegistry } from '../src/dashboard/test-registry.ts';
import { createStepTracker, safeStep, withStepListener } from '../src/tests/mobile/helpers/components.mjs';

const devices = ['A', 'B'].map(serial => ({ serial, state: 'device', disposable: false }));
const cases = Array.from({ length: 10 }, (_, index) => ({ id: `case-${index}`, onboarding: false }));
const split = cases.map(({ id }, index) => ({ id, serial: index < 7 ? 'A' : 'B' }));
const passed = { status: 'passed' };

function harness(run, sandbox) {
  const log = [], active = new Set();
  const io = {
    devices: async () => devices,
    async start() { log.push('start'); },
    async open(serial, port) {
      log.push(`open ${serial} ${port}`);
      return {
        async execute(job, step, signal) {
          assert.ok(!active.has(serial), '同设备不能并发操作');
          active.add(serial);
          log.push(`${serial} ${job.id}`);
          try { return await run(job, step, signal); }
          finally { active.delete(serial); }
        },
        async close() { log.push(`close ${serial}`); },
      };
    },
    async stop() { log.push('stop'); },
  };
  return { batch: new AndroidBatch(io, undefined, sandbox), io, log, active };
}

test('仅受管模拟器逐条关闭会话后回收，业务失败仍清理；回收失败停止后续用例', async () => {
  const events = [];
  const sandbox = {
    serial: 'A',
    async verify() { events.push('verify'); },
    async reset() {
      assert.equal(log.at(-1), 'close A');
      events.push('reset');
      if (events.length === 4) throw Error('transport lost');
    },
  };
  const { batch, log } = harness(async () => { throw Error('assertion'); }, sandbox);
  batch.start(plan(split.slice(0, 3), [{ ...devices[0], disposable: true }],
    cases.map(c => ({ ...c, onboarding: true }))));
  await batch.completion;
  const { jobs } = batch.state();
  assert.deepEqual(events, ['verify', 'reset', 'verify', 'reset']);
  assert.deepEqual(jobs.map(j => j.status), ['failed', 'failed', 'skipped']);
  assert.equal(jobs[0].steps.at(-1).status, 'passed');
  assert.equal(jobs[1].steps.at(-1).status, 'failed');
  assert.match(jobs[2].error, /停止/);
});

test('临时模拟器身份失效时不建会话、不重置、不运行下一条', async () => {
  let resets = 0;
  const { batch, log } = harness(async () => passed, {
    serial: 'A', async verify() { throw Error('连接已变化'); }, async reset() { resets++; },
  });
  batch.start(plan(split.slice(0, 2), [{ ...devices[0], disposable: true }],
    cases.map(c => ({ ...c, onboarding: true }))));
  await batch.completion;
  assert.equal(resets, 0);
  assert.deepEqual(log, ['start', 'stop']);
  assert.deepEqual(batch.state().jobs.map(j => j.status), ['failed', 'skipped']);
});

test('ADB 状态及实际 Android 注册清单：不重复、不发现 iOS 专属用例', async () => {
  const rows = parseDevices('List of devices attached\r\nA\tdevice usb:1 model:Pixel_6\r\nB offline\nC unauthorized\n');
  assert.deepEqual(rows.map(d => d.state), ['device', 'offline', 'unauthorized']);
  assert.equal(rows[0].model, 'Pixel 6');
  const catalog = await androidCases();
  assert.ok(catalog.some(c => c.id === 'MOBILE-SMOKE-001'));
  assert.ok(catalog.some(c => c.id === 'MOBILE-ONBOARD-001' && c.onboarding));
  assert.ok(catalog.some(c => c.id === 'ANDROID-SETTINGS-001' && c.optIn === 'external'));
  assert.ok(catalog.some(c => c.id === 'ANDROID-ADDR-002' && c.optIn === 'addressBookWrite'));
  assert.ok(catalog.some(c => c.id === 'MOBILE-SEARCH-001' && c.category === '通用搜索' && !c.optIn));
  assert.deepEqual(catalog.filter(c => c.optIn === 'preferences').map(c => c.id),
    ['MOBILE-SETTINGS-004', 'MOBILE-SETTINGS-005', 'MOBILE-SETTINGS-006']);
  assert.ok(!catalog.some(c => c.id.startsWith('IOS-')));
  assert.equal(catalog.length, new Set(catalog.map(c => c.id)).size);
});

test('面板：折叠和设备刷新保留选择与指派，日常勾选不含专项', async t => {
  const responses = {
    cases: await androidCases(), devices: [devices[0]], state: { running: false, jobs: [] },
  };
  const dom = await JSDOM.fromFile(join(import.meta.dirname, '../src/dashboard/android.html'), {
    url: 'http://localhost:5050/android', runScripts: 'dangerously',
    beforeParse(win) {
      win.AbortSignal = AbortSignal;
      win.fetch = async path => ({ ok: true, json: async () => responses[path.split('/').pop()] });
    },
  });
  t.after(() => dom.window.close());
  await tick();
  const get = selector => dom.window.document.querySelector(selector);
  const first = () => get('.group button');
  assert.equal(first().getAttribute('aria-expanded'), 'false');
  first().click();
  get('#daily').click();
  assert.equal(first().getAttribute('aria-expanded'), 'true');
  assert.equal(get('.case select').value, 'A');
  for (const c of responses.cases.filter(c => c.optIn || c.onboarding)) {
    assert.equal(get(`input[value="${c.id}"]`).checked, false);
  }
  first().click();
  responses.devices = devices;
  get('#detect').click();
  await tick();
  assert.equal(first().getAttribute('aria-expanded'), 'false');
  get('#toggleGroups').click();
  assert.equal(get('.group button[aria-expanded=false]'), null);
  assert.ok(get('.case input').checked);
  assert.equal(get('.case select').value, 'A');
  get('#toggleGroups').click();
  assert.equal(get('.group button[aria-expanded=true]'), null);
});

test('保存联系人仅允许服务端指定的测试机，不能覆盖设备绑定', () => {
  const env = process.env.MOBILE_ADDRESS_BOOK_UDID;
  const writes = [{ id: 'save', optIn: 'addressBookWrite', onboarding: false }];
  try {
    process.env.MOBILE_ADDRESS_BOOK_UDID = 'B';
    assert.throws(() => plan([{ id: 'save', serial: 'A', optIn: false }], devices, writes), /专用测试机/);
    assert.equal(plan([{ id: 'save', serial: 'B' }], devices, writes)[0].serial, 'B');
    process.env.MOBILE_ADDRESS_BOOK_UDID = 'A, B';
    for (const { serial } of devices) assert.equal(plan([{ id: 'save', serial }], devices, writes)[0].serial, serial);
  } finally {
    if (env === undefined) delete process.env.MOBILE_ADDRESS_BOOK_UDID;
    else process.env.MOBILE_ADDRESS_BOOK_UDID = env;
  }
});

test('拒绝失效、重复、跨平台、设备类型不符的分配，不信任请求携带的脚本路径', () => {
  for (const invalid of [[], [split[0],split[0]], [{id:'IOS-001',serial:'A'}], [{id:'case-0',serial:'C'}]]) {
    assert.throws(() => plan(invalid, devices, cases));
  }
  for (const state of ['unauthorized','offline']) {
    assert.throws(() => plan([split[0]], [{...devices[0],state}], cases));
  }
  assert.throws(() => plan([split[0]], devices, [{...cases[0],onboarding:true}]));
  assert.throws(() => plan([split[0]], [{...devices[0],disposable:true}], cases));
  assert.equal(plan([{...split[0],file:'bad'}],devices,cases)[0].file, undefined);
});

test('7+3：不同设备并行、同设备顺序执行，步骤隔离，所有会话释放后停止 Appium', async t => {
  t.mock.method(console, 'log', () => {});
  const { batch, log, active } = harness(async (job, step, signal) => withStepListener(step, async () => {
    const tracker = createStepTracker(job.id);
    await safeStep({}, tracker, job.id, async () => { await tick(); return job.serial; }, null);
    return tracker.result();
  }, signal));
  batch.start(plan(split, devices, cases));
  assert.throws(() => batch.start([]), /执行中/);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(active.size, 2);
  await batch.completion;
  assert.deepEqual(log.slice(0,3), ['start','open A 8300','open B 8301']);
  for (const {serial} of devices) {
    assert.deepEqual(log.filter(s=>s.startsWith(serial+' ')),split.filter(j=>j.serial===serial).map(j=>`${serial} ${j.id}`));
    assert.ok(log.includes(`close ${serial}`));
  }
  for (const job of batch.state().jobs) {
    assert.equal(job.status, 'passed');
    assert.deepEqual(job.steps.map(s=>[s.name,s.detail]), [[job.id,job.serial]]);
  }
  assert.equal(log.at(-1),'stop');
});

test('运行中 A 掉线：标记中断、跳过后续，不转派，B 继续', async () => {
  const { batch, io, log } = harness(async job => {
    if (job.serial==='A') {
      io.devices=async()=>devices.slice(1);
      await batch.detect();
    }
    return passed;
  });
  batch.start(plan(split,devices,cases));
  await batch.completion;
  assert.deepEqual(batch.state().jobs.map(j=>j.status), ['interrupted',...Array(6).fill('skipped'),...Array(3).fill('passed')]);
  assert.equal(log.filter(s=>s.startsWith('A ')).length,1);
});

test('恢复失败：停止当前设备剩余任务并提示恢复，其他设备继续', async () => {
  const { batch, log } = harness(async job => {
    if (job.id === 'case-0') return { status: 'failed', fatalRestore: true, errors: ['恢复并复核三项原值: 语言未恢复'] };
    if (job.id === 'case-7') throw Object.assign(Error('恢复：退出地址簿失败'), { fatalRestore: true });
    return passed;
  });
  batch.start(plan(split, devices, cases));
  await batch.completion;
  const { jobs } = batch.state();
  assert.deepEqual(jobs.map(j => j.status),
    ['failed', ...Array(6).fill('skipped'), 'failed', 'skipped', 'skipped']);
  assert.match(jobs[0].error, /语言未恢复/);
  assert.match(jobs[1].error, /恢复失败.*人工恢复/);
  assert.match(jobs[8].error, /恢复失败/);
  assert.equal(log.filter(s => s.startsWith('A ')).length, 1);
  assert.equal(log.filter(s => s.startsWith('B ')).length, 1);
});

test('服务端：拒绝另一平台专属用例，写入类用例需匹配平台和用例的确认', async () => {
  const groups = await getTestRegistry('mobile');
  assert.throws(() => checkMobileRun(['IOS-ONBOARD-001'], groups, 'android', undefined), /仅适用于 iOS/);
  assert.throws(() => checkMobileRun(['ANDROID-ADDR-002'], groups, 'ios', undefined), /仅适用于 Android/);
  assert.doesNotThrow(() => checkMobileRun(['MOBILE-SMOKE-001'], groups, 'ios', undefined));
  const writes = ['MOBILE-SETTINGS-004', 'MOBILE-ONBOARD-001'];
  assert.throws(() => checkMobileRun(writes, groups, 'android', undefined), /确认/);
  assert.throws(() => checkMobileRun(writes, groups, 'android', { platform: 'ios', cases: writes }), /确认/);
  assert.throws(() => checkMobileRun(writes, groups, 'android', { platform: 'android', cases: writes.slice(1) }), /确认/);
  assert.doesNotThrow(() => checkMobileRun(writes, groups, 'android', { platform: 'android', cases: writes }));
});

test('单机面板：全选只含当前平台日常用例，切换平台清理勾选，写入前确认设备及动作', async t => {
  const groups = await getTestRegistry('mobile');
  const html = await readFile(join(import.meta.dirname, '../src/dashboard/index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost:5050/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const run = script => runInContext(script, dom.getInternalVMContext());
  const posts = [], confirms = [];
  window.alert = () => {};
  window.confirm = message => { confirms.push(message); return true; };
  window.setInterval = () => 0;
  window.EventSource = class { addEventListener() {} close() {} };
  window.fetch = async (url, options = {}) => {
    if (options.method === 'POST') posts.push([url, JSON.parse(options.body || '{}')]);
    const value = {
      '/api/tests': groups, '/api/run-state': { state: 'idle' }, '/api/cdp-status': {},
      '/api/checklists': { checklists: [] }, '/api/mobile-target': { platform: 'android' },
    }[url] ?? { ok: true };
    return { ok: true, json: async () => structuredClone(value) };
  };
  run(window.document.querySelector('script').textContent);
  await tick();
  run("switchPlatform('mobile')");
  await tick();
  const selected = () => Array.from(run('selected'));

  run('toggleSelectAll()');
  const android = selected();
  assert.ok(android.includes('MOBILE-SMOKE-001'));
  assert.ok(!android.some(id => id.startsWith('IOS-')));
  for (const id of ['MOBILE-SETTINGS-004', 'MOBILE-ONBOARD-001', 'ANDROID-ADDR-002', 'ANDROID-SETTINGS-001']) {
    assert.ok(!android.includes(id), `${id} 不应被全选`);
  }
  run("toggleCase('IOS-ONBOARD-001')");
  assert.ok(!selected().includes('IOS-ONBOARD-001'));

  await run("setMobileTarget('ios')");
  assert.ok(!selected().some(id => id.startsWith('ANDROID-')));
  run("selected.clear(); toggleCase('MOBILE-SMOKE-001'); toggleCase('MOBILE-SETTINGS-004')");
  await run("startRun()");
  assert.equal(confirms.length, 1);
  assert.match(confirms[0], /iOS[\s\S]*MOBILE-SETTINGS-004：临时修改并恢复偏好设置/);
  const [, body] = posts.find(([url]) => url === '/api/run');
  assert.deepEqual(body.mobileWrites, { platform: 'ios', cases: ['MOBILE-SETTINGS-004'] });
});

test('临时模拟器只在本批次检测结果中标为一次性，不写入进程环境', async t => {
  t.mock.property(process, 'env', {});
  const { batch } = harness(async () => passed, { serial: 'B', async verify() {}, async reset() {} });
  const listed = await batch.detect();
  assert.deepEqual(listed.map(d => [d.serial, Boolean(d.disposable), Boolean(d.managed)]),
    [['A', false, false], ['B', true, true]]);
  assert.equal(process.env.MOBILE_ONBOARD_DISPOSABLE, undefined);
  assert.equal(devices[1].disposable, false);
});

test('恢复失败不影响其他设备', async () => {
  const { batch } = harness(async job => (job.id === 'case-0'
    ? { status: 'passed', fatalRestore: true, steps: [] } : passed));
  batch.start(plan(split, devices, cases));
  await batch.completion;
  const { jobs } = batch.state();
  assert.equal(jobs[0].status, 'failed');
  assert.deepEqual(jobs.slice(7).map(j => j.status), ['passed', 'passed', 'passed']);
});

test('多条写入任务每次重新连接，必须明确恢复，等待期间可终止', async () => {
  const { batch, log } = harness(async()=>passed);
  batch.start(plan(split.slice(0,3), [{...devices[0],disposable:true}], cases.map(c=>({...c,onboarding:true}))));
  await tick();
  assert.equal(batch.state().jobs[1].status,'waiting');
  assert.throws(()=>batch.resume('B'));
  batch.resume('A');
  await tick();
  assert.equal(batch.state().jobs[2].status,'waiting');
  batch.stop();
  await batch.completion;
  assert.equal(log.filter(s=>s==='close A').length,2);
  assert.equal(batch.state().jobs[2].status,'skipped');
});

function reportDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'android-report-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('批次落盘后可重新读取，保留多设备、步骤和不同终态，重复执行不覆盖', async t => {
  const dir = reportDir(t);
  const { io } = harness(async (job, step) => {
    step({ name: '首页', status: 'passed', time: new Date().toISOString(), detail: '控件可见' });
    if (job.id === 'case-1') throw Error('无响应');
    return job.id === 'case-7' ? { status:'skipped', reason:'环境阻塞' } : passed;
  });
  const batch = new AndroidBatch(io, new AndroidReports(dir));
  batch.start(plan(split, devices, cases));
  assert.equal(batch.state().archived,false);
  assert.deepEqual(readdirSync(dir),[]);
  await batch.completion;
  const first = batch.state().id;
  assert.equal(batch.state().archived,true);
  batch.start(plan(split.slice(0,1), devices, cases));
  await batch.completion;
  const restarted = new AndroidReports(dir);
  const report = restarted.read(first);
  assert.equal(report.jobs.length,10);
  assert.equal(report.jobs[1].error,'无响应');
  assert.equal(report.jobs[7].status,'skipped');
  assert.notEqual(report.jobs[0].device,report.jobs[7].device);
  assert.equal(report.jobs[0].steps[0].detail,'控件可见');
  assert.equal(restarted.list().items.length,2);
  assert.equal(restarted.read(batch.state().id).jobs.length,1);
  assert.ok(readdirSync(dir).every(file=>file.endsWith('.json')));
});

test('停止与启动失败也有报告；首次引导不落原始错误、测试输入或完整设备号', async t => {
  const store = new AndroidReports(reportDir(t));
  const serial = 'test-device-0912';
  const {io} = harness(async (job, step) => {
    step({ name:'提交',status:'failed',detail:'private-input' });
    throw Error('private-input');
  });
  const batch = new AndroidBatch(io,store);
  const jobs = () => plan(split.slice(0,2).map(j=>({...j,serial})),[{serial,state:'device',disposable:true}],
    cases.map(c=>({...c,onboarding:true})));
  batch.start(jobs());
  await tick();
  batch.stop();
  await batch.completion;
  const first = store.read(batch.state().id);
  assert.deepEqual(first.jobs.map(j=>j.status),['failed','skipped']);
  assert.doesNotMatch(JSON.stringify(first),/private-input|test-device-0912/);
  io.start=async()=>{ throw Error('无法启动 Appium'); };
  batch.start(jobs());
  await batch.completion;
  assert.equal(store.read(batch.state().id).error,'无法启动 Appium');
});

test('保存失败保留内存结果，按同一编号重试，不允许覆盖未保存批次', async t => {
  const store = new AndroidReports(reportDir(t));
  const fail = t.mock.method(store,'save',()=>{ throw Error('disk full'); });
  const batch = new AndroidBatch(harness(async()=>passed).io,store);
  batch.start(plan(split,devices,cases));
  await batch.completion;
  const {id, archived, archiveError} = batch.state();
  assert.equal(archived,false);
  assert.match(archiveError,/报告未保存/);
  assert.throws(()=>batch.start(plan(split,devices,cases)),/报告未保存/);
  fail.mock.restore();
  batch.archive('wrong-id');
  assert.equal(store.list().items.length,0);
  batch.archive(id);
  assert.equal(batch.state().archived,true);
  assert.equal(store.read(id).jobs.length,10);
});

test('历史批次按开始时间倒序翻页，跳过损坏报告，拒绝目录外路径', t => {
  const dir = reportDir(t), store = new AndroidReports(dir);
  const jobs = [{...plan([split[0]],devices,cases)[0], status:'passed'}];
  for (let i=0; i<21; i++) {
    const started=1700000000000+i;
    store.save({id:newReportId(started),jobs,started,ended:started+10,running:false});
  }
  writeFileSync(join(dir,newReportId(1800000000000)+'.json'),'{');
  const first=store.list(), second=store.list(first.next);
  assert.equal(first.items.length,20);
  assert.equal(first.items[0].started,1700000000020);
  assert.equal(second.items.length,1);
  assert.equal(second.items[0].started,1700000000000);
  assert.equal(second.next,null);
  assert.equal(store.read('../outside'),null);
});
