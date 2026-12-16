#!/usr/bin/env node
// 只检查 §7.3 业务表格的结构。需求适用性、数据和业务断言按 §4.1 另行复核。
import { readFileSync } from 'node:fs';

const header = ['优先级', '场景', '操作步骤', '预期结果'];
const mappingHeader = ['自动化 ID', '优先级', '场景', '自动化断言'];
const priority = /^(?:❗️❗️P0❗️❗️|P1|P2)$/u;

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

function check(text, file) {
  let rows = 0;
  let mappingRows = 0;
  let declaredMapping = false;
  let assertions = 0;
  let fence;
  let table;
  let errors = 0;
  function issue(line, message) {
    // Don't print user-entered values or credentials in validation logs.
    console.error(`${file}:${line} ${message}`);
    errors++;
  }
  function finish() {
    if (table && !table.rows) issue(table.line, table.mapping ? '自动化映射缺少条目' : '业务表缺少用例行');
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
    if (!line.includes('|')) {
      finish();
      continue;
    }
    const values = cells(line);
    if (!table) {
      const isBusiness = header.filter(h => values.includes(h)).length >= 2;
      if (!isBusiness) {
        if (priority.test(values[0])) issue(n, '用例行前缺少四列表头');
        continue;
      }
      const mapping = declaredMapping && values.length === mappingHeader.length &&
        mappingHeader.every((h, i) => h === values[i]);
      if (!mapping && (values.length !== 4 || header.some((h, i) => h !== values[i]))) {
        issue(n, '业务表头须为优先级、场景、操作步骤、预期结果');
      }
      table = { line: n, rows: 0, mapping };
      continue;
    }
    if (n === table.line + 1) {
      if (values.length !== 4 || values.some(v => !/^:?-+:?$/.test(v))) issue(n, '表头后须有四列 Markdown 分隔行');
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
      if (i === 3) assertions += items.length;
    }
    rows++;
  }
  finish();
  if (!rows && !mappingRows) issue(1, '未检出有效业务表格');
  if (!errors && mappingRows) console.log(`${file} 自动化覆盖映射 ${mappingRows} 行，不计入手动用例`);
  if (!errors && rows) console.log(`${file} 结构检查通过，${rows} 行，预期分行 ${assertions} 项（不代表覆盖或执行通过）`);
  return errors;
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('用法：node scripts/check-manual-cases.mjs <文件.md> [...]，用 - 读取标准输入');
  process.exitCode = 2;
}
for (const file of files) {
  try {
    if (check(readFileSync(file === '-' ? 0 : file, 'utf8'), file)) process.exitCode ??= 1;
  } catch (error) {
    console.error(`${file} 无法读取或检查（${error.code ?? error.name}）`);
    process.exitCode = 2;
  }
}
