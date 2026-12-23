#!/usr/bin/env node
// Read the exact index or PR tree. Unstaged files and the runner's merge checkout
// must not change the verdict for a particular commit.
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { checkManualDocument } from './check-manual-cases.mjs';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd();
const git = (...args) => execFileSync('git', args, {
  cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
});
const isRule = file => /^docs\/qa\/(?:qa-rules|rules\/[^/]+)\.md$/.test(file);
const isCase = file => file.startsWith('docs/qa/testcases/cases/') &&
  file.endsWith('.md') && !/(^|\/)README\.md$/i.test(file);

function prose(text) {
  let fence;
  return text.split(/\r?\n/).map(line => {
    const marker = line.trim().match(/^(~{3,}|\x60{3,})/)?.[0];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) fence = undefined;
      return '';
    }
    if (marker) { fence = marker; return ''; }
    return line;
  }).join('\n');
}

function inspect(file, raw, tree) {
  const text = prose(raw);
  const errors = [];
  if (!/^#[ \t]+\S/.test(text) || (text.match(/^#(?:[ \t]|$)/gm) ?? []).length !== 1)
    errors.push('首行须为唯一的一级标题');
  if (isRule(file)) {
    if (!/^##[ \t]+.*(?:变更记录|Changelog)/im.test(text)) errors.push('缺少变更记录');
  } else {
    if (!/^>[ \t]*测试端[：:][ \t]*\S/m.test(text)) errors.push('缺少测试端');
    if (!/^##[ \t]+.*前置条件/m.test(text)) errors.push('缺少前置条件');
    const sources = [...text.matchAll(/^>[ \t]*规则文档[：:](.*)$/gm)];
    if (!sources.length) errors.push('缺少规则文档路径');
    for (const [, source] of sources) {
      // Validate whole Markdown targets, so a valid suffix cannot hide a broken path.
      const paths = [];
      const plain = source.replace(/\[[^\]]*\]\(([^)\s]+)\)/gu, (_, link) => {
        if (!/^https?:\/\//i.test(link)) paths.push(link.split('#')[0]);
        return ' ';
      });
      const bare = /(?<![\w./-])(?:docs\/qa\/|(?:\.\.\/)+)[\w./\p{L}-]+\.md(?![\w./-])/gu;
      paths.push(...plain.match(bare) ?? []);
      if (!paths.length) errors.push('缺少规则文档路径');
      for (const path of paths) {
        const target = path.startsWith('.') ? posix.join(posix.dirname(file), path) : path;
        if (!isRule(target) || !tree.has(target)) errors.push('规则引用无效，请核对目标路径');
      }
    }
    if (checkManualDocument(raw, file)) errors.push('业务表结构不合规');
  }
  for (const message of errors) console.error(file + ' — ' + message);
  return errors.length;
}

function main(args) {
  const staged = args.length === 1 && args[0] === '--staged';
  if (!staged && (args.length !== 2 || !args.every(s => /^[a-f0-9]{40,64}$/i.test(s)))) {
    throw Error('用法：node scripts/check-qa-review.mjs --staged 或 <base SHA> <head SHA>');
  }
  const [base, head] = args;
  const range = staged ? ['--cached'] : [base + '...' + head];
  const files = git('diff', '--no-renames', '--name-only', '-z', ...range, '--', 'docs/qa')
    .split('\0').filter(file => isRule(file) || isCase(file));
  const tree = new Set((staged ? git('ls-files', '-z', '--', 'docs/qa') :
    git('ls-tree', '-r', '--name-only', '-z', head, '--', 'docs/qa')).split('\0'));
  let rules = 0, cases = 0, removed = 0, errors = 0;
  for (const file of files) {
    const label = JSON.stringify(file);
    if (!tree.has(file)) {
      removed++;
      console.log('删除或改名，请核对替代用例与引用', label);
      continue;
    }
    if (isRule(file)) rules++;
    else cases++;
    const raw = git('show', (staged ? ':' : head + ':') + file);
    errors += inspect(file, raw, tree);
  }
  console.log('手工用例及映射文件 ' + cases + '，规则 ' + rules +
    '，删除或改名 ' + removed + '，结构问题 ' + errors);
  if (files.length) console.log('仍须按 QA Review 复核业务依据、边界、等价参数、恢复和副作用。');
  if (errors) process.exitCode = 1;
}
main(process.argv.slice(2));
