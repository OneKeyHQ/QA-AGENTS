import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { readManualCases } from '../check-manual-cases.mjs';

const header = '| 优先级 | 场景 | 操作步骤 | 预期结果 |';
const divider = '|---|---|---|---|';
const row = '  | P1 | 输入 a\\|b | 1. 输入<br>2. 清空 | 1. 显示值 <BR /> 2. 空态 |  ';
const table = [header, divider, row];

test('exact ATX section includes descendants and preserves original lines and numbering', () => {
  const text = [
    '## 新版附录', ...table, '', '## 新版 ##', ...table, '', '#### 子节', ...table,
    '', '## 后记', ...table, '', '# 其余', ...table,
  ].join('\r\n');
  const cases = readManualCases(text, '新版');
  assert.deepEqual(cases.map(c => c.line), [9, 14]);
  assert.deepEqual(cases[0], {
    line: 9, priority: 'P1', scenario: '输入 a\\|b', steps: '1. 输入<br>2. 清空',
    expected: ['1. 显示值', '2. 空态'], source: row,
  });
  assert.deepEqual(readManualCases(text, '后记').map(c => c.line), [19]);
  assert.equal(readManualCases(text).length, 5);
});

test('examples, data and declared automation mappings do not supply cases', () => {
  const text = [
    '> 文档性质：自动化覆盖映射', '## 新版', '~~~md', '## 新版', ...table, '~~~',
    '', '| 优先级 | 说明 |', '|---|---|', '| P1 | 常规 |', '',
    '| 自动化 ID | 优先级 | 场景 | 自动化断言 |', divider, '| TEST-001 | P1 | 输入 | 输出 |',
  ].join('\n');
  assert.throws(() => readManualCases(text, '新版'), /未检出有效业务表格/);
  assert.equal(readManualCases([text, '', ...table].join('\n'), '新版').length, 1);
});

test('missing or ambiguous titles and invalid rows fail without repeating user data', () => {
  const text = ['## 新版', ...table].join('\n');
  assert.throws(() => readManualCases(text, '新'), /标题不存在/);
  assert.throws(() => readManualCases(text + '\n# 新版', '新版'), /标题重复/);
  for (const [valid, invalid] of [['P1', 'SECRET'], ['---', 'SECRET'], ['a\\|b', 'SECRET|b']]) {
    assert.throws(() => readManualCases(text.replace(valid, invalid), '新版'),
      err => /第 \d+ 行/.test(err.message) && !err.message.includes('SECRET'));
  }
  assert.throws(() => readManualCases(text.replace('2. 空态', '3. 空态')), /连续编号/);
});

test('import and reading have no CLI output or exit status side effects', () => {
  const url = new URL('../check-manual-cases.mjs', import.meta.url);
  const script = `import { readManualCases } from '${url}'; readManualCases(${JSON.stringify(table.join('\n'))});`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout + run.stderr, '');
});
