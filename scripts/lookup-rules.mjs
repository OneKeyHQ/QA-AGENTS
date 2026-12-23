#!/usr/bin/env node
// Lookup QA rules / requirements / testcases by module / topic / keyword.
//
// Usage:
//   node scripts/lookup-rules.mjs --practice --module swap
//   node scripts/lookup-rules.mjs --module wallet
//   node scripts/lookup-rules.mjs --module wallet --topic 多地址
//   node scripts/lookup-rules.mjs --topic Keyless
//   node scripts/lookup-rules.mjs --module wallet --kind rules        (只看 rules)
//   node scripts/lookup-rules.mjs --module perps --kind rules --topic API-PERPS-020
//   node scripts/lookup-rules.mjs --module transfer --topic Cosmos --keyword 金额与精度
//   node scripts/lookup-rules.mjs --module wallet --kind requirements (只看 requirements)
//   node scripts/lookup-rules.mjs --module wallet --kind testcases    (只看 testcases)
//   node scripts/lookup-rules.mjs --keyword "新鲜地址,找零"            (OR 匹配，跨所有文档)
//   node scripts/lookup-rules.mjs --module perps --kind testcases --include-history
//   node scripts/lookup-rules.mjs --module market --kind rules --topic limit=20 --include-history
//   node scripts/lookup-rules.mjs --list                              (列出所有模块清单)
//   node scripts/lookup-rules.mjs --module wallet --headings          (只输出章节标题树)
//   node scripts/lookup-rules.mjs --module wallet --topic 多地址 --excerpt 300
//
// 输出格式：Markdown，按 kind (rules/requirements/testcases) 分组，每条含 文件路径 / 命中章节 / 摘要。
// 用于：写用例 / 规则前自动加载对应模块的全部上下文；Phase 0 调用；review 检查覆盖度。

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(import.meta.dirname, '..');
const RULES_DIR = resolve(ROOT, 'docs/qa/rules');
const REQS_DIR = resolve(ROOT, 'docs/qa/requirements');
const CASES_DIR = resolve(ROOT, 'docs/qa/testcases/cases');

// --- arg parsing ---
let opts;
try {
  const text = { type: 'string' };
  const flag = { type: 'boolean' };
  const { values, tokens } = parseArgs({ tokens: true, options: {
    module: text, kind: text, topic: text, keyword: text, excerpt: text,
    list: flag, headings: flag, practice: flag, 'include-history': flag,
  } });
  if (tokens.length !== Object.keys(values).length ||
      (values.kind && !['rules', 'requirements', 'testcases'].includes(values.kind.toLowerCase())) ||
      [values.module, values.kind, values.topic, values.keyword].some(v => v?.split(',').some(t => !t.trim())) ||
      (values.excerpt !== undefined && !/^[1-9]\d*$/.test(values.excerpt)) ||
      (values.practice && Object.keys(values).some(k => !['practice','module'].includes(k))) ||
      (values.list && Object.keys(values).some(k => !['list', 'include-history'].includes(k)))) {
    throw new Error();
  }
  opts = values;
} catch {
  console.error('Invalid options. Use --practice [--module <name>], --list, or --module <name> [--kind rules|requirements|testcases] [--topic X] [--keyword Y] [--headings] [--include-history].');
  process.exit(2);
}

// --- module name aliases ---
// 用户输入的 module 关键词 → 实际目录/文件名映射
const marketPerpsGuide = '../automation/Market-Perps-接口自动化.md';
const MODULE_ALIASES = {
  wallet: { dir: 'wallet', rules: ['wallet-rules.md', 'transfer-chain-rules.md',
    { file: 'defi-rules.md', section: '10. Wallet DeFi 持仓接口' }], reqPrefix: ['Wallet-', 'Transfer-'] },
  transfer: { dir: 'transfer', rules: ['transfer-chain-rules.md', 'privacy-transfer-rules.md', 'wallet-rules.md'], reqPrefix: ['Transfer-', 'Wallet-'], extra: ['Stellar (XLM) 新链文档.md'] },
  account: { dir: 'account', rules: ['account-rules.md'], reqPrefix: ['Account-'] },
  swap: { dir: 'swap', rules: ['swap-rules.md', 'swap-network-features.md'], reqPrefix: ['Swap-'] },
  market: { dir: 'market', rules: ['market-rules.md', { file: marketPerpsGuide, section: 'Market' }], reqPrefix: ['Market-'] },
  perps: { dir: 'perps', rules: ['perps-rules.md', 'perps-native-chart-performance.md',
    { file: marketPerpsGuide, section: 'Perps' }], reqPrefix: ['Perps-'] },
  defi: { dir: 'defi', rules: ['defi-rules.md'], reqPrefix: ['DeFi-'], extra: ['Wallet-DeFi持仓查询.md'] },
  hardware: { dir: 'hardware', rules: ['hardware-rules.md', 'hardware-third-party-rules.md'], reqPrefix: ['Hardware-'], extra: ['设备管理需求.md'] },
  prime: { dir: 'prime', rules: ['prime-rules.md'], reqPrefix: ['Prime-'] },
  referral: { dir: 'referral', rules: ['referral-rules.md'], reqPrefix: ['Referral-'] },
  browser: { dir: 'browser', rules: ['browser-rules.md'], reqPrefix: ['Browser-'] },
  utility: { dir: 'utility', rules: ['utility-rules.md'], reqPrefix: ['Utility-'] },
};
MODULE_ALIASES.hw = MODULE_ALIASES.hardware;
MODULE_ALIASES.rebate = MODULE_ALIASES.referral;

function resolveModule(name) {
  if (!name) return null;
  const lower = String(name).toLowerCase();
  return Object.hasOwn(MODULE_ALIASES, lower) ? MODULE_ALIASES[lower] : null;
}

// The Markdown table is the only module checklist, including settings and API.
if (opts.practice) {
  const input = opts.module?.trim().toLowerCase();
  const topics = new Map([['borrow','defi'], ['earn','defi'], ['address-book','utility'], ['onboarding','account']]);
  const key = resolveModule(input)?.dir ?? topics.get(input) ?? input;
  const guide = readFileSync(join(RULES_DIR, 'testing-practices.md'), 'utf8');
  const lines = guide.split(/\r?\n/);
  const row = /^\| ([a-z][a-z0-9_-]*) \|/;
  if (key && !lines.some(line => row.exec(line)?.[1] === key)) {
    console.error('Unknown module. Use --practice to list all practices.');
    process.exit(2);
  }
  console.log(lines.filter(line => !key || !row.test(line) || row.exec(line)[1] === key).join('\n').trim());
  process.exit(0);
}

// --- file walking ---
function* walkMarkdown(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) yield* walkMarkdown(full);
    else if (st.isFile() && entry.endsWith('.md')) yield full;
  }
}

function requirements(conf) {
  if (!existsSync(REQS_DIR)) return [];
  return readdirSync(REQS_DIR).filter(file => file.endsWith('.md') &&
    (!conf || conf.reqPrefix.some(prefix => file.startsWith(prefix)) || conf.extra?.includes(file)));
}

// A shared guide is scoped to its exact H2 branch for module lookups. A global
// search visits the whole document once, including common sections.
function ruleSources(conf) {
  const rules = conf ? conf.rules : [...readdirSync(RULES_DIR).filter(f => f.endsWith('.md')), marketPerpsGuide];
  return rules.map(r => typeof r === 'string' ? { file: r } : r)
    .filter(r => existsSync(resolve(RULES_DIR, r.file)));
}

// Use the same exclusions for module counts, topic lookup and global searches.
const history = new Map();
if (opts.list || !opts.kind || opts.kind.toLowerCase() === 'testcases') {
  try {
    const mapping = JSON.parse(readFileSync(resolve(ROOT, 'docs/qa/jira-test-mapping.json'), 'utf8'));
    if (!Array.isArray(mapping.excluded_files)) throw new Error();
    for (const { file, replacement_file } of mapping.excluded_files) {
      if (!file) throw new Error();
      history.set(resolve(ROOT, file), replacement_file || '无指定替代文件');
    }
  } catch {
    console.error('Cannot read excluded_files from docs/qa/jira-test-mapping.json. Check the history mapping.');
    process.exit(2);
  }
}

function* caseFiles(conf) {
  const dir = conf ? resolve(CASES_DIR, conf.dir) : CASES_DIR;
  for (const path of walkMarkdown(dir)) {
    if (path === join(CASES_DIR, 'README.md') || statSync(path).size === 0) continue;
    if (!history.has(path) || opts['include-history']) yield path;
  }
}

const historical = '【历史，仅供追溯】';
function label(path) {
  const name = '`' + relative(ROOT, path) + '`';
  return history.has(path) ? name + ' ' + historical + '→ ' + history.get(path) : name;
}

// --- markdown section parsing ---
// Rule and requirement documents put their changelog at H2, with optional
// numbering or icons. Product history and guidelines about writing logs stay live.
const changeLogTitle = /^[^\p{L}]*(?:变更记录|更新记录|change\s*log)$/iu;
function parseSections(text, scope, kind) {
  const lines = text.split(/\r?\n/);
  const sections = [];
  const path = [];
  let fence;
  let current = { heading: '(file-top)', headingPath: '(file-top)', level: 0, body: [], lineStart: 1 };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Keep code searchable as content without interpreting example headings.
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (marker) {
      if (fence) {
        if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      } else if (marker[1][0] === '~' || !marker[2].includes('`')) {
        fence = marker[1];
      }
    }
    const m = !fence && line.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/);
    if (!m) {
      current.body.push(line);
      continue;
    }
    if (!current.level && current.body.length && !scope) sections.push(current);
    const level = m[1].length;
    const heading = m[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
    path.length = level - 1;
    path.push(heading);
    const headingPath = path.slice(scope ? 1 : 0).filter(Boolean).join(' › ');
    const changeLog = kind !== 'testcases' && changeLogTitle.test(path[1] ?? '');
    current = { heading, headingPath, level, body: [], lineStart: i + 1, changeLog };
    if (changeLog && !opts['include-history']) continue;
    if (!scope || path[1] === scope) sections.push(current);
  }
  if (!current.level && !scope) sections.push(current);
  return sections;
}

// --- match helpers ---
function matchKeywordAny(text, keywords) {
  if (!keywords.length) return true;
  const hay = text.toLowerCase();
  return keywords.some((w) => hay.includes(w.toLowerCase()));
}

// --- output helpers ---
function shortExcerpt(body, maxChars, words) {
  const text = body.join('\n').trim();
  if (text.length <= maxChars) return text;
  // Long business tables should show the matching row, not just the first page.
  const hay = text.toLowerCase();
  let start = 0;
  let hit = Infinity;
  for (const word of words) {
    const offset = hay.indexOf(word.toLowerCase());
    if (offset < 0 || offset >= hit) continue;
    hit = offset;
    const context = Math.max(0, Math.floor((maxChars - word.length) / 3));
    start = Math.max(text.lastIndexOf('\n', hit) + 1, hit - context);
  }
  return (start ? '… ' : '') + text.slice(start, start + maxChars).trimEnd() +
    (start + maxChars < text.length ? ' …' : '');
}

function printSection(filePath, section, opts) {
  const headingPath = (section.changeLog ? historical : '') + section.headingPath;
  console.log(`### ${label(filePath)} — ${headingPath} (L${section.lineStart}, h${section.level})\n`);
  if (opts.headings) return;
  const excerptLen = opts.excerpt ? parseInt(opts.excerpt) : 600;
  const excerpt = shortExcerpt(section.body, excerptLen, keywords.length ? keywords : topicWords);
  console.log(excerpt);
  console.log('\n---\n');
}

// --- list mode ---
function printModuleList() {
  console.log('# 可用模块（按模块查 rules + requirements + testcases）\n');
  for (const [key, conf] of Object.entries(MODULE_ALIASES)) {
    const rulesExist = ruleSources(conf).map(({ file, section }) => {
      const name = file.startsWith('../') ? relative(ROOT, resolve(RULES_DIR, file)) : file;
      return section ? name + ' §' + section : name;
    });
    const casesCount = [...caseFiles(conf)].length;
    const reqsCount = requirements(conf).length;
    console.log(`- **${key}** → rules: ${rulesExist.join(', ') || '(none)'} · requirements: ${reqsCount} · testcases: ${casesCount}`);
  }
  console.log('\n用法：');
  console.log('  node scripts/lookup-rules.mjs --module <key> [--topic <关键词>] [--kind rules|requirements|testcases] [--include-history]');
  console.log('  node scripts/lookup-rules.mjs --practice [--module <key>]  生成与复核要点，另支持 settings、api');
  console.log('  --include-history 同时显示规则和需求的变更记录，以及已被替代的用例。');
}

if (opts.list) {
  printModuleList();
  process.exit(0);
}

// --- main lookup ---
const moduleConf = resolveModule(opts.module);
const topicWords = opts.topic ? String(opts.topic).split(',').map((s) => s.trim()).filter(Boolean) : [];
const keywords = opts.keyword ? String(opts.keyword).split(',').map((s) => s.trim()).filter(Boolean) : [];
const kindFilter = opts.kind ? String(opts.kind).toLowerCase() : null;

if (opts.module && !moduleConf) {
  console.error('Unknown module. Use --list to check the module or omit --module for a global search.');
  process.exit(2);
}

if (!moduleConf && !keywords.length && !topicWords.length) {
  console.error('Usage: lookup-rules.mjs --module <name> [--topic X] [--keyword "A,B"] [--kind rules|requirements|testcases] [--headings] [--excerpt 300]');
  console.error('       lookup-rules.mjs --list  (列出所有模块)');
  process.exit(1);
}

// Collect target files
const targets = []; // { kind, path }

function tryAddRules() {
  if (kindFilter && kindFilter !== 'rules') return;
  for (const { file, section } of ruleSources(moduleConf)) {
    targets.push({ kind: 'rules', path: resolve(RULES_DIR, file), section });
  }
}

function tryAddRequirements() {
  if (kindFilter && kindFilter !== 'requirements') return;
  for (const file of requirements(moduleConf)) targets.push({ kind: 'requirements', path: resolve(REQS_DIR, file) });
}

function tryAddTestcases() {
  if (kindFilter && kindFilter !== 'testcases') return;
  for (const path of caseFiles(moduleConf)) targets.push({ kind: 'testcases', path });
}

tryAddRules();
tryAddRequirements();
tryAddTestcases();

if (!targets.length) {
  console.error('No matching files found. Use --list to see available modules.');
  process.exit(2);
}

// Process and print
const groups = { rules: [], requirements: [], testcases: [] };
for (const t of targets) groups[t.kind].push(t);

const kindLabel = { rules: '📘 规则文档 (docs/qa/rules/ 及关联专项)', requirements: '📋 需求文档 (docs/qa/requirements/)', testcases: '✅ 测试用例 (docs/qa/testcases/cases/)' };

let totalHits = 0;
for (const kind of ['rules', 'requirements', 'testcases']) {
  const items = groups[kind];
  if (!items.length) continue;
  console.log(`\n## ${kindLabel[kind]}\n`);

  for (const t of items) {
    const text = readFileSync(t.path, 'utf8');
    const sections = parseSections(text, t.section, kind);
    if (t.section && !sections.length) {
      console.error('Missing section: ' + label(t.path) + ' §' + t.section);
      process.exitCode = 2;
      continue;
    }
    if (keywords.length || topicWords.length) {
      for (const section of sections) {
        const content = section.heading + '\n' + section.body.join('\n');
        if (!matchKeywordAny(content, keywords) ||
            (!matchKeywordAny(content, topicWords) && !matchKeywordAny(section.headingPath, topicWords))) continue;
        printSection(t.path, section, opts);
        totalHits++;
      }
      continue;
    }
    console.log(`### ${label(t.path)}\n`);
    if (opts.headings) {
      for (const sec of sections) {
        if (sec.level >= 1) {
          console.log(`${'  '.repeat(sec.level - 1)}- ${sec.changeLog ? historical : ''}${sec.heading} (L${sec.lineStart})`);
        }
      }
      console.log('');
    } else {
      const firstSection = sections.find((s) => s.level > 0) ?? sections[0];
      if (firstSection) printSection(t.path, firstSection, opts);
    }
    totalHits++;
  }
}

console.log(`\n---\n命中 ${totalHits} 条。`);
if (moduleConf) {
  console.log(`提示：完整列出该模块章节树用 \`--headings\` 选项。`);
}
