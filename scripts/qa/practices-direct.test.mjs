// Pure checklist validation. All observations are fixture data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { init, check, finish, reuse } from './direct.mjs';

const text = `## 输入
| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 输入框为空 | 输入 A 后清空 | 1. 显示 A<br>2. 清空后显示占位符 |`;

function sample(mode = 'input', doc = text) {
  const plan = init(doc, { module: 'utility', platform: 'desktop', mode });
  plan.history = '已核对历史记录，未找到相关缺陷';
  Object.assign(plan.cases[0], {
    need: '防止清空后残留旧值', boundary: '01.1 单字符输入', flow: '01.2 清空后恢复空态',
  });
  if (mode === 'input') {
    plan.cases[0].flow = 'S1 清空后再次输入';
    plan.extra.push({ id: 'S1', from: '01.2', effect: 'input', action: '清空后输入 B',
      expected: '仅显示 B', basis: '原稿的清空规则', need: '排除旧值拼接', restore: '再次清空' });
  }
  return plan;
}

function observed(plan) {
  const { planId } = check(text, plan);
  const items = ['01.1', '01.2', ...plan.extra.map(e => e.id)].map((id, i) => ({
    id, status: 'pass', action: ['输入 A', '清空', '输入 B'][i],
    actual: ['仅显示 A', '显示占位符', '仅显示 B'][i], evidence: 'sample-' + id, restore: '已清空并读回空态',
  }));
  return { planId, items, explore: [] };
}

test('原稿每项预期和独立扩展分别记录，受阻须说明原因', () => {
  const plan = sample(), report = observed(plan);
  assert.deepEqual(plan.cases[0].expected, ['1. 显示 A', '2. 清空后显示占位符']);
  assert.ok(report.planId && plan.cases[0].id === '01');
  assert.doesNotThrow(() => finish(text, plan, report));
  report.items[2] = { id: 'S1', status: 'blocked', reason: '缺少第二组测试数据' };
  assert.doesNotThrow(() => finish(text, plan, report));
  delete report.items[2].reason;
  assert.throws(() => finish(text, plan, report));
});

test('原行场景须完整保留以区分步骤一致的用例', () => {
  const plan = sample();
  assert.equal(plan.cases[0].scenario, '输入框为空');
  plan.cases[0].scenario = '已有内容';
  assert.throws(() => check(text, plan), /原行/);
});

test('实测扩展不得先于原项', () => {
  const plan = sample(), report = observed(plan);
  report.items.unshift(report.items.pop());
  assert.throws(() => finish(text, plan, report), /原项/);
});

test('未执行和恢复失败的说明不能充当通过证据', () => {
  const plan = sample(), report = observed(plan);
  report.items[0].actual = '页面显示「未验证」';
  assert.doesNotThrow(() => finish(text, plan, report));
  for (const msg of ['未执行（设备离线）', '未验证，设备离线', 'skipped(offline)']) {
    const invalid = observed(plan);
    invalid.items[0].evidence = msg;
    assert.throws(() => finish(text, plan, invalid), /缺证据/);
  }
  for (const msg of ['恢复失败（停留在确认页）', '未能恢复', '未能复位']) {
    const invalid = observed(plan);
    invalid.items[0].restore = msg;
    assert.throws(() => finish(text, plan, invalid), /恢复失败/);
  }
});

test('原稿、清单和执行记录必须属于同一版本', () => {
  const plan = sample(), report = observed(plan);
  assert.throws(() => check(text.replace('输入框为空', '已有内容'), plan));
  plan.cases[0].need = '新增重复输入风险';
  assert.notEqual(check(text, plan).planId, report.planId);
  assert.throws(() => finish(text, plan, report));
});

test('缺漏原项、篡改预期、空风险、重复扩展、无效来源与越权均拒绝', () => {
  for (const change of [
    p => p.cases = [], p => p.cases[0].expected.shift(), p => p.cases[0].expected[0] = '1. 显示 X',
    p => p.cases[0].need = ' ', p => p.cases[0].boundary = '', p => p.cases[0].flow = '', p => p.history = '',
    p => p.extra.push({ ...p.extra[0] }), p => p.extra[0].from = '01.3', p => p.extra[0].effect = 'preview',
  ]) {
    const plan = sample();
    change(plan);
    assert.throws(() => check(text, plan), change.toString());
  }
});

test('缺实测、重复结果、缺证据或未记录恢复不能结案', () => {
  const plan = sample(), report = observed(plan);
  for (const change of [
    rows => rows.pop(), rows => rows.shift(), rows => rows.push({ ...rows[0] }),
    ...['action', 'actual', 'evidence', 'restore'].map(key => rows => rows[1][key] = ' '),
  ]) {
    const copy = structuredClone(report);
    change(copy.items);
    assert.throws(() => finish(text, plan, copy));
  }
});

test('离线计划不能凭完整的样例记录冒充实测', () => {
  const plan = sample('offline'), report = observed(plan);
  assert.throws(() => finish(text, plan, report));
});

test('同清单跨批不能复用记录，待验或跳过不得算实测', () => {
  const plan = sample(), report = observed(plan);
  assert.throws(() => finish(text, sample(), report), /批次/);
  for (const [key, value] of Object.entries({
    action: '未执行', actual: '未验证', evidence: 'SKIP: 缺样本', restore: '待验证，缺设备',
  })) {
    const copy = structuredClone(report);
    copy.items[0][key] = value;
    assert.throws(() => finish(text, plan, copy), /缺证据/, key);
  }
  report.items[0].actual = '页面显示「未验证」';
  assert.doesNotThrow(() => finish(text, plan, report));
});

test('恢复失败漏标时拒绝结案，不能绕过停队列', () => {
  const plan = sample(), report = observed(plan);
  report.items[0].restore = '恢复失败';
  for (const status of ['pass', 'fail']) {
    report.items[0].status = status;
    assert.throws(() => finish(text, plan, report), /恢复失败/);
  }
});

test('格式变化不算新增覆盖，输入精度和字面空格仍有区别', () => {
  const doc = text.replace('输入 A 后清空', '1. 输入 **1.50**<br>2. 失焦');
  const plan = sample('input', doc);
  const x = plan.extra[0];
  Object.assign(x, { need: plan.cases[0].need, action: '输入 1.50\n失焦', expected: '**显示 A**' });
  assert.throws(() => check(doc, plan), /S1.*01\.1.*重复/);
  x.action = '输入 1.5\n失焦';
  assert.equal(check(doc, plan).L2, 1);
  x.action = '输入 `A B`';
  plan.extra.push({ ...x, id: 'H1', action: '输入 `A  B`' });
  assert.equal(check(doc, plan).L2, 2);
});

test('多项引用与去重保留不同前置，未知判据不生成检查', () => {
  const plan = sample();
  plan.cases[0].flow = 'S1,S2 比较不同初态';
  plan.cases[0].boundary = '待确认 字符上限未定义';
  plan.extra.push({ ...plan.extra[0], id: 'S2' });
  assert.throws(() => check(text, plan), /重复/);
  plan.extra[1].need = '来自上次搜索的历史记录';
  const stats = check(text, plan);
  assert.equal(stats.L2, 2);
  assert.equal(stats.decisions.pending, 1);
  plan.extra.pop();
  assert.throws(() => check(text, plan), /未知引用/);
});

test('L3 必须由前序实测触发，同批分层计数，恢复失败后停队列', () => {
  const p = sample(), report = observed(p);
  report.explore.push({ ...p.extra[0], id: 'E1', trigger: 'S1', action: '出现历史项后再次清空',
    expected: '搜索框为空', basis: '实测出现历史项，原文 01.2 清空规则' });
  report.items.push({ ...report.items[1], id: 'E1', action: '有历史项时清空', evidence: 'sample-E1' });
  assert.deepEqual(finish(text, p, report), { L1: { pass: 2 }, L2: { pass: 1 }, L3: { pass: 1 } });
  assert.throws(() => finish(text, p, { ...report, explore: [
    { ...p.extra[0], id: 'E1', trigger: 'S1', expected: '仅显示 **B**' },
  ] }), /E1.*S1.*重复/);
  for (const change of [
    r => r.items.reverse(), r => r.explore[0].trigger = 'E1',
    r => r.items[2] = { id: 'S1', status: 'blocked', reason: '缺数据' },
    r => r.items[2].restoreFailed = true, r => r.explore[0].effect = 'preview',
    r => Object.assign(r.items[2], { status: 'fail', restoreFailed: true }),
  ]) {
    const copy = structuredClone(report);
    change(copy);
    assert.throws(() => finish(text, p, copy));
  }
  report.explore = [];
  report.items.pop();
  Object.assign(report.items[1], { status: 'fail', restoreFailed: true, restore: '未能复位' });
  assert.throws(() => finish(text, p, report), /仍在执行/);
  report.items[2] = { id: 'S1', status: 'unexecuted', reason: '上一项恢复失败，需人工复位' };
  assert.deepEqual(finish(text, p, report), { L1: { pass: 1, fail: 1 }, L2: { unexecuted: 1 }, L3: {} });
});

test('指定上轮清单时沿用选点，清掉旧证据和权限，稿件变更必须重审', () => {
  const p = sample();
  p.results = observed(p);
  const next = reuse(text, p);
  assert.equal(next.mode, 'offline');
  assert.notEqual(next.batchId, p.batchId);
  assert.deepEqual(next.extra, p.extra);
  assert.equal(next.results, undefined);
  assert.throws(() => check(text, next), /经验/);
  next.history = '已重新核对，未发现新风险';
  assert.equal(check(text, next).L2, 1);
  assert.throws(() => reuse(text + '\n变更', p), /变化/);
  const lower = reuse(text, p, 'read');
  lower.history = next.history;
  assert.throws(() => check(text, lower), /超出扩展范围/);
});
