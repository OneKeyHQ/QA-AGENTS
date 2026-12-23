#!/usr/bin/env node
// 只检查 §7.3 业务表格的结构。需求适用性、数据和业务断言按 §4.1 另行复核。
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const header = ['优先级', '场景', '操作步骤', '预期结果'];
const mappingHeader = ['自动化 ID', '优先级', '场景', '自动化断言'];
// Alternate labels help identify malformed case tables. They are not valid headers.
const businessLabels = [/^(?:优先级|等级)$/, /^(?:场景|测试场景|测试项|用例名称)$/,
  /^(?:操作步骤|测试步骤|步骤|操作)$/, /^(?:预期结果|预期|期望|期望结果)$/];
const priority = /^(?:❗️❗️P0❗️❗️|P1|P2)$/u;
const separator = /^:?-+:?$/;

function cells(line) {
  // An odd number of backslashes escapes a pipe in a Markdown table.
  const parts = [''];
  let escaped = false;
  for (const ch of line.trim()) {
    if (ch === '|' && !escaped) parts.push('');
    else parts[parts.length - 1] += ch;
    escaped = ch === '\\' && !escaped;
  }
  if (!parts[0]) parts.shift();
  if (!parts.at(-1)) parts.pop();
  return parts.map(part => part.trim());
}

function check(text, { file, section, cases }) {
  let rows = 0;
  let mappingRows = 0;
  let declaredMapping = false;
  let assertions = 0;
  let fence;
  let table;
  let sectionDepth = 0;
  let foundSection = false;
  let errors = 0;
  function issue(line, message) {
    // Don't print user-entered values or credentials in validation logs.
    if (cases) throw new Error(`第 ${line} 行 ${message}`);
    console.error(`${file}:${line} ${message}`);
    errors++;
  }
  function finish() {
    if (table?.rows === 0) issue(table.line, table.mapping ? '自动化映射缺少条目' : '业务表缺少用例行');
    table = undefined;
  }
  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const n = index + 1;
    const line = raw.trim();
    if (fence) {
      if (line.startsWith(fence) && [...line].every(c => c === fence[0])) fence = undefined;
      continue;
    }
    const delimiter = line.match(/^(?:`{3,}|~{3,})/);
    if (delimiter) {
      finish();
      fence = delimiter[0];
      continue;
    }
    if (/^>\s*文档性质[：:].*自动化覆盖映射/.test(line)) declaredMapping = true;
    if (section) {
      const heading = raw.match(/^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/);
      if (heading) {
        finish();
        const depth = heading[1].length;
        const title = heading[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
        if (title === section) {
          if (foundSection) issue(n, '指定章节标题重复');
          foundSection = true;
          sectionDepth = depth;
        } else if (depth <= sectionDepth) sectionDepth = 0;
        continue;
      }
      if (!sectionDepth) continue;
    }
    if (!line.includes('|')) {
      finish();
      continue;
    }
    if (table?.ignore) continue;
    const values = cells(line);
    if (!table) {
      const roles = businessLabels.map(label => values.some(v => label.test(v)));
      const [hasPriority, , hasSteps, hasExpected] = roles;
      const isBusiness = header.filter(h => values.includes(h)).length >= 2 ||
        (hasPriority && (hasSteps || hasExpected)) || roles.filter(Boolean).length >= 3;
      const mapping = declaredMapping && values.length === mappingHeader.length &&
        mappingHeader.every((h, i) => h === values[i]);
      if (!isBusiness || (cases && mapping)) {
        if (priority.test(values[0])) issue(n, '用例行前缺少四列表头');
        // A separate data table can itself contain priority labels such as P1.
        if (lines[index + 1]?.includes('|') && cells(lines[index + 1]).every(v => separator.test(v))) {
          table = { ignore: true };
        }
        continue;
      }
      if (!mapping && (values.length !== 4 || header.some((h, i) => h !== values[i]))) {
        issue(n, '业务表头须为优先级、场景、操作步骤、预期结果');
      }
      table = { line: n, rows: 0, mapping };
      continue;
    }
    if (n === table.line + 1) {
      if (values.length !== 4 || values.some(v => !separator.test(v))) issue(n, '表头后须有四列 Markdown 分隔行');
      continue;
    }
    if (values.length !== 4 || values.some(v => !v)) {
      issue(n, '需要四个非空单元格，内容中的竖线须转义');
      continue;
    }
    table.rows++;
    if (table.mapping) {
      if (!/^[A-Z][A-Z0-9-]*-\d{3,}$/.test(values[0]) || !/^P[012]$/.test(values[1])) {
        issue(n, '自动化映射需要脚本 ID 和 P0、P1 或 P2 优先级');
      }
      mappingRows++;
      continue;
    }
    if (!priority.test(values[0])) issue(n, '优先级须用 ❗️❗️P0❗️❗️、P1 或 P2');
    for (let i = 1; i < values.length; i++) {
      const items = values[i].split(/<br\s*\/?>/i);
      if (items.length > 1 && items.some((v, j) => {
        const part = v.trim().match(/^(\d+)\.\s+(.+)$/);
        return !part || part[1] !== String(j + 1);
      })) issue(n, `${header[i]}多行内容须从 1 起连续编号且非空`);
      if (i === 3) {
        assertions += items.length;
        cases?.push({
          line: n, priority: values[0], scenario: values[1], steps: values[2],
          expected: items.map(item => item.trim()), source: raw,
        });
      }
    }
    rows++;
  }
  finish();
  if (section && !foundSection) issue(1, '指定章节标题不存在');
  if (!rows && !mappingRows) issue(1, '未检出有效业务表格');
  if (cases) return;
  if (!errors && mappingRows) console.log(`${file} 自动化覆盖映射 ${mappingRows} 行，不计入手动用例`);
  if (!errors && rows) console.log(`${file} 结构检查通过，${rows} 行，预期分行 ${assertions} 项（不代表覆盖或执行通过）`);
  return errors;
}

export function checkManualDocument(text, file) {
  return check(text, { file });
}

export function readManualCases(text, section = '') {
  if (typeof section !== 'string') throw new TypeError('章节标题须为字符串');
  const cases = [];
  check(text, { section, cases });
  return cases;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('用法：node scripts/check-manual-cases.mjs <文件.md> [...]，用 - 读取标准输入');
    process.exitCode = 2;
  }
  for (const file of files) {
    try {
      if (checkManualDocument(readFileSync(file === '-' ? 0 : file, 'utf8'), file)) process.exitCode ??= 1;
    } catch (error) {
      console.error(`${file} 无法读取或检查（${error.code ?? error.name}）`);
      process.exitCode = 2;
    }
  }
}
