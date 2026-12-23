import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { readManualCases } from '../check-manual-cases.mjs';

const root = resolve(import.meta.dirname, '../..');
const manual = 'docs/qa/testcases/cases/referral/2026-12-23_Referral-样本 A.md';
const rules = 'docs/qa/rules/referral-rules.md';
const ruleText = '# 返佣规则\n\n## 变更记录\n\n- 记录本次修订。\n';
const row = '| P1 | 未填 | 点击提交 | 留在原页 |';
const table = '| 优先级 | 场景 | 操作步骤 | 预期结果 |\n|---|---|---|---|\n' + row;
const md = '# 返佣\n\n> 规则文档：' + rules + '\n> 测试端：Web\n\n## 前置条件\n\n使用测试码。\n\n## 1. 测试\n\n' + table;
const cli = (name, args, options) => spawnSync(process.execPath, [join(root, 'scripts', name), ...args],
  { encoding: 'utf8', timeout: 10000, ...options });

test('辅助表首列可为 P1，错误业务表头不能被已通过的表掩盖', () => {
  const data = '\n\n| 组名 | 长度 |\n| --- | --- |\n| P1 | 199 |';
  const extra = '\n\n| ID | 等级 | 场景 | 步骤 | 期望 |\n|---|---|---|---|---|\n| T1 | P1 | 输入 | 提交 | 提示 |';
  const aliases = ['优先级 | 测试项 | 测试步骤 | 期望结果', '优先级 | 名称 | 过程 | 期望',
    '等级 | 名称 | 操作 | 判定'].map(labels =>
    '\n\n' + table.replace('优先级 | 场景 | 操作步骤 | 预期结果', labels));
  assert.equal(readManualCases(md + data).length, 1);
  for (const suffix of [extra, ...aliases]) assert.throws(() => readManualCases(md + suffix), /表头/);
  for (const [suffix, status] of [[data, 0], [extra, 1], ...aliases.map(s => [s, 1])]) {
    const run = cli('check-manual-cases.mjs', ['-'], {input: md + suffix});
    assert.equal(run.status, status, run.stderr);
  }
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-review-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgSign=false', '-c', 'user.name=QA',
    '-c', 'user.email=qa@example.com', ...args], {cwd, encoding: 'utf8'}).trim();
  const put = (file, value) => {
    mkdirSync(join(cwd, dirname(file)), {recursive:true});
    writeFileSync(join(cwd,file), value + '\n');
    git('add', '--', file);
  };
  const run = (...args) => cli('check-qa-review.mjs', args, {cwd});
  git('init', '-q');
  put(rules,ruleText);
  put('docs/qa/testcases/cases/README.md','目录');
  put('docs/qa/testcases/cases/legacy/old.md','旧文件');
  git('commit','-qm','baseline');
  return {cwd,git,put,run};
}

test('暂存审查读取索引，检查头部、规则路径、变更记录，排除代码围栏示例', t => {
  const {cwd,put,run} = fixture(t);
  for (const [file,value] of [[manual,md.replace('> 测试端：Web','')], [manual,md.replace(rules,'docs/qa/rules/absent.md')],
      [manual,md.replace('## 前置条件','## 场景')], [manual,md.replace(row,'| P0 | 未填 | 点击提交 | 返回 |')]]) {
    put(file,value);
    writeFileSync(join(cwd,file),md);
    assert.equal(run('--staged').status,1);
  }
  put(manual,md);
  put(rules,'# 规则\n\n~~~md\n## 变更记录\n~~~');
  assert.equal(run('--staged').status,1);
  put(rules,ruleText + '\n~~~md\n# 示例\n~~~');
  const ok = run('--staged');
  assert.equal(ok.status,0,ok.stderr);
});

test('空标题和分行列出的失效规则都须报错，允许多条有效引用', t => {
  const {put,run} = fixture(t);
  const second = 'docs/qa/rules/shared.md';
  const multi = md.replace(rules, rules + '\n> 规则文档：' + second);
  put(manual,md.replace('# 返佣','#'));
  assert.match(run('--staged').stderr, /一级标题/);
  put(manual,multi);
  assert.match(run('--staged').stderr, /规则引用无效/);
  put(second,ruleText);
  assert.equal(run('--staged').status,0);
  for (const target of ['missing/' + rules, rules + '.bak', '../../../rules/no-such-rule.md']) {
    put(manual,md.replace(rules, rules + '、[补充规则](' + target + ')'));
    assert.match(run('--staged').stderr, /规则引用无效/);
  }
  put(manual,md.replace(rules, '[返佣](../../../rules/referral-rules.md#入口)'));
  assert.equal(run('--staged').status,0);
});

test('从子目录运行时仍检查仓库根目录下的变更', t => {
  const {cwd,put,run} = fixture(t);
  put(manual,md.replace('> 测试端：Web',''));
  const nested = cli('check-qa-review.mjs', ['--staged'], {cwd: join(cwd,'docs')});
  assert.equal(nested.status,1);
  assert.equal(nested.stderr,run('--staged').stderr);
  assert.match(nested.stderr,/缺少测试端/);
});

test('PR 只查共同祖先之后的稿件，重命名按新路径检查，目录说明和删除单列', t => {
  const {git,put,run} = fixture(t);
  const base = git('rev-parse','HEAD');
  git('checkout','-qb','base-update');
  put('docs/qa/testcases/cases/legacy/other.md','其他分支的旧稿');
  git('commit','-qm','base update');
  const updated = git('rev-parse','HEAD');
  git('checkout','-qb','feature',base);
  put('docs/qa/testcases/cases/README.md','新目录');
  put(manual,md);
  git('rm','-q','docs/qa/testcases/cases/legacy/old.md');
  git('commit','-qm','cases');
  const head = git('rev-parse','HEAD');
  put(manual,'工作区未提交的破损内容');
  const ok = run(updated,head);
  assert.equal(ok.status,0,ok.stderr);
  assert.match(ok.stdout,/手工用例.*1/);
  assert.match(ok.stdout,/删除.*1/);
  git('commit','-qm','broken');
  assert.equal(run(updated,git('rev-parse','HEAD')).status,1);
  git('mv',manual,manual.replace(' A',' B'));
  assert.equal(run('--staged').status,1);
});
