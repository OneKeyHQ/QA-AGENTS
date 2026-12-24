import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import YAML from 'yaml';

const root = resolve(import.meta.dirname, '../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const lookup = (...args) => execFileSync(process.execPath, ['scripts/lookup-rules.mjs', ...args], {
  cwd: root, encoding: 'utf8', stdio: 'pipe',
});

test('module search can retrieve the specialist rules used for case design', () => {
  for (const [key, file] of [
    ['transfer', 'privacy-transfer-rules.md'],
    ['hardware', 'hardware-third-party-rules.md'],
    ['hw', 'hardware-third-party-rules.md'],
    ['perps', 'perps-native-chart-performance.md'],
    ['rebate', 'referral-rules.md'],
  ]) {
    const output = lookup('--module', key, '--kind', 'rules', '--headings');
    assert.ok(output.includes('docs/qa/rules/' + file), key + ' missing ' + file);
  }
});

test('Wallet and DeFi share the portfolio checks without importing unrelated protocols', () => {
  const inventory = lookup('--list');
  assert.match(inventory, /\*\*wallet\*\*.*defi-rules\.md.*Wallet DeFi 持仓接口/);
  for (const key of ['wallet', 'defi']) {
    const args = ['--module', key, '--headings'];
    const rules = lookup(...args, '--kind', 'rules', '--topic', 'DeBank');
    assert.match(rules, /defi-rules\.md.*Wallet DeFi 持仓接口/);
    assert.doesNotMatch(rules, /docs\/qa\/requirements\//);
    const docs = lookup(...args, '--kind', 'requirements', '--topic', 'API-DEFI-005');
    assert.match(docs, /Wallet-DeFi持仓查询\.md/);
    assert.doesNotMatch(docs, /docs\/qa\/rules\//);
  }
  const other = lookup('--module', 'wallet', '--kind', 'rules', '--topic', 'Kamino', '--headings');
  assert.doesNotMatch(other, /defi-rules\.md/);
});

test('the combined API guide exposes only the requested module and is searched once globally', () => {
  const guide = 'docs/qa/automation/Market-Perps-接口自动化.md';
  const inventory = lookup('--list');
  for (const [module, heading, own, other] of [
    ['market', 'Market', '主分支 Market API 增量', 'API-PERPS-020'],
    ['perps', 'Perps', 'API-PERPS-020', '主分支 Market API 增量'],
  ]) {
    const args = ['--module', module, '--kind', 'rules'];
    const entry = inventory.split('\n').find(line => line.startsWith('- **' + module + '**'));
    assert.ok(entry.includes('Market-Perps-接口自动化.md') && entry.includes(heading));
    const tree = lookup(...args, '--headings').split(guide)[1];
    assert.ok(tree.includes('- ' + heading + ' (L'));
    assert.ok(!tree.includes('- ' + (module === 'market' ? 'Perps' : 'Market') + ' (L'));
    const result = lookup(...args, '--topic', own, '--excerpt', '96');
    assert.ok(result.includes(guide) && result.includes(own));
    if (module === 'perps') assert.match(result, /\/wallet\/v1\/perp\/unifold\/deposit-address/);
    assert.ok(!lookup(...args, '--topic', other, '--headings').includes(guide));
    assert.ok(!lookup('--module', module, '--kind', 'requirements', '--headings').includes(guide));
  }
  const config = lookup('--module', 'perps', '--kind', 'rules', '--topic', 'configVersion');
  assert.ok(config.includes(guide) && config.includes('/utility/v1/perp-config'));
  assert.ok(!config.includes('/utility/v2/market/basic-config'));
  const global = lookup('--kind', 'rules', '--keyword', 'API-PERPS-020', '--headings');
  assert.equal(global.split(guide).length - 1, 1);
});

test('nested matches identify the business parent and fenced examples never become headings', () => {
  const found = lookup('--module', 'transfer', '--kind', 'rules', '--topic', '金额与精度', '--headings');
  assert.match(found, /Polkadot \/ Kusama 系.*金额与精度/);
  assert.match(found, /Cosmos 系.*金额与精度/);
  const scoped = lookup('--module', 'transfer', '--kind', 'rules', '--topic', 'Polkadot',
    '--keyword', '金额与精度', '--headings');
  assert.match(scoped, /Polkadot \/ Kusama 系.*金额与精度/);
  assert.doesNotMatch(scoped, /Cosmos 系.*金额与精度/);
  const example = lookup('--kind', 'rules', '--keyword', '本次 diff 与必要调用链', '--headings');
  assert.match(example, /pr-regression-rules\.md.*回复末尾格式/);
  assert.doesNotMatch(example, /代码审查发现 \(L/);
});

test('default rule matches exclude changes but keep active guidance about transaction history and document updates', () => {
  for (const filter of ['--topic', '--keyword']) {
    const args = ['--module', 'market', '--kind', 'rules', filter, 'limit=20', '--headings'];
    const current = lookup(...args);
    assert.match(current, /market-rules\.md.*列表功能/);
    assert.doesNotMatch(current, /变更记录/);
    assert.match(lookup(...args, '--include-history'), /market-rules\.md.*【历史，仅供追溯】.*变更记录/);
  }
  const swap = lookup('--module', 'swap', '--kind', 'rules', '--headings');
  assert.doesNotMatch(swap, /📅 变更记录|🔄 更新记录/);
  assert.match(swap, /📌 注意事项/);
  assert.match(swap, /历史记录查询/);
  assert.match(lookup('--module', 'swap', '--kind', 'rules', '--topic', '涉及上述约定调整'), /swap-rules\.md/);
});

test('dated changelog entries are historical while following requirement sections stay current', () => {
  const args = ['--module', 'perps', '--kind', 'requirements', '--headings'];
  const topic = ['--topic', 'TV 图表功能需求,常规快捷工具栏最多'];
  const current = lookup(...args, ...topic);
  assert.match(current, /Perps-TV图表功能与设置\.md.*维护对齐/);
  assert.doesNotMatch(current, /变更记录|【历史，仅供追溯】/);
  const both = lookup(...args, ...topic, '--include-history');
  assert.match(both, /Perps-TV图表功能与设置\.md.*【历史，仅供追溯】.*变更记录.*2026-01-21/);
  assert.doesNotMatch(both, /【历史，仅供追溯】.*维护对齐/);
  const tree = lookup(...args, '--include-history');
  assert.match(tree, /【历史，仅供追溯】.*2026-01-21/);
  assert.equal(tree.match(/^### /gm).length, lookup(...args).match(/^### /gm).length);
});

test('the inventory counts the same nested hardware cases that a designer can open', () => {
  const files = lookup('--module', 'hardware', '--kind', 'testcases', '--headings');
  const count = files.match(/^### `docs\/qa\/testcases\/cases\/hardware\//gm)?.length;
  assert.ok(count > 0);
  const listed = lookup('--list').match(/\*\*hardware\*\*.*testcases: (\d+)/);
  assert.equal(Number(listed?.[1]), count);
});

test('business table examples in the guide conform to the four-column handoff', () => {
  const rows = read('docs/qa/qa-rules.md').split('\n');
  const cells = row => row.trim().slice(1, -1).split(/(?<!\\)\|/).map(s => s.trim());
  const columns = ['优先级', '场景', '操作步骤', '预期结果'];
  const examples = rows.flatMap((row, i) => /^\|\s*优先级\s*\|/.test(row) ? [i] : []);
  assert.ok(examples.length);
  for (const i of examples) {
    assert.deepEqual(cells(rows[i]), columns, 'header line ' + (i + 1));
    for (let j = i + 1; rows[j]?.startsWith('|'); j++) {
      assert.equal(cells(rows[j]).length, columns.length, 'row line ' + (j + 1));
    }
  }
});

test('the configured Apifox destination matches the shared output directory', () => {
  const { defaults } = JSON.parse(read('docs/skills/apifox-testcase-generator/config.json'));
  const destination = resolve(root, defaults.outputDir);
  assert.equal(destination, resolve(root, 'docs/skills/apifox-testcase-generator/output'));
});

test('the documented topic-only search can find a specialist rule without a module', () => {
  const output = lookup('--kind', 'rules', '--topic', '双重上限', '--headings');
  assert.match(output, /privacy-transfer-rules\.md/);
});

test('unknown modules cannot silently widen a scoped lookup to the entire repository', () => {
  for (const name of ['not-a-module', 'constructor']) {
    assert.throws(() => lookup('--module', name, '--keyword', '双重上限'),
      error => error.status === 2 && !error.stdout && /Unknown module/.test(error.stderr));
  }
});

test('all three clients load the same designer and review instructions', () => {
  for (const path of ['AGENTS.md', '.cursorrules']) {
    assert.equal(realpathSync(resolve(root, path)), resolve(root, '.claude/CLAUDE.md'));
  }
  for (const name of ['onekey-test-designer', 'onekey-qa-review']) {
    const paths = [`.agents/skills/${name}/SKILL.md`, `.claude/skills/${name}/SKILL.md`, `.cursor/rules/${name}.mdc`];
    const versions = paths.map(path => {
      const entry = read(path);
      const frontmatter = entry.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
      assert.ok(frontmatter, path);
      const meta = YAML.parse(frontmatter[1]);
      assert.ok(meta.description?.includes('/' + name), path);
      if (path.endsWith('.mdc')) assert.equal(meta.alwaysApply, false);
      else assert.equal(meta.name, name);
      const start = entry.search(/^## Phase /m);
      assert.ok(start > 0, path);
      return entry.slice(start).replaceAll('\r\n', '\n');
    });
    assert.equal(new Set(versions).size, 1, name);
  }
});

test('every requirement is discoverable by module, even without a filename prefix', () => {
  const inventory = lookup('--list');
  const seen = new Set();
  for (const [, name, count] of inventory.matchAll(/^- \*\*(\w+)\*\*.*requirements: (\d+)/gm)) {
    if (name === 'hw') continue;
    const output = lookup('--module', name, '--kind', 'requirements', '--headings');
    const paths = [...output.matchAll(/^### `docs\/qa\/requirements\/(.+\.md)`/gm)].map(m => m[1]);
    assert.equal(paths.length, Number(count), name);
    assert.equal(paths.length, new Set(paths).size, name);
    for (const path of paths) seen.add(path);
  }
  assert.deepEqual(seen, new Set(readdirSync(resolve(root, 'docs/qa/requirements')).filter(f => f.endsWith('.md'))));
  for (const [module, topic, file] of [
    ['transfer', 'Stellar', 'Stellar (XLM) 新链文档.md'],
    ['hardware', '设备管理', '设备管理需求.md'],
  ]) {
    assert.ok(lookup('--module', module, '--kind', 'requirements', '--topic', topic).includes(file));
  }
});

test('retired cases are excluded from counts and searches unless history is explicitly requested', () => {
  const { mappings, excluded_files } = JSON.parse(read('docs/qa/jira-test-mapping.json'));
  assert.ok(excluded_files.length);
  for (const { file, replacement_file } of excluded_files) {
    const activeRows = mappings.filter(row => row.file === replacement_file);
    assert.equal(activeRows.length, 1, replacement_file);
    assert.equal(mappings.filter(row => row.issue_key === activeRows[0].issue_key).length, 1);
    assert.ok(!mappings.some(row => row.file === file), file);
    const module = file.split('/')[4];
    const args = ['--kind', 'testcases', '--module', module, '--headings'];
    const active = lookup(...args);
    assert.ok(!active.includes(file));
    assert.ok(active.includes(replacement_file));
    const row = lookup('--list').split('\n').find(s => s.startsWith('- **' + module + '**'));
    assert.equal(Number(row.match(/testcases: (\d+)/)[1]), active.match(/^### /gm).length);
    const history = lookup(...args, '--include-history');
    assert.ok(history.split('\n').some(s => s.includes(file) && s.includes('历史') && s.includes(replacement_file)));
  }
  for (const filter of ['--keyword', '--topic']) {
    const result = lookup('--kind', 'testcases', filter, '条件单', '--headings');
    assert.doesNotMatch(result, /03-12_Perps-条件单\.md/);
    assert.match(result, /03-20_Perps-条件单模式合并测试\.md/);
    assert.match(lookup('--kind', 'testcases', filter, '条件单', '--include-history', '--headings'), /03-12_Perps-条件单\.md.*历史.*03-20_Perps/);
  }
});

test('mistyped or repeated filters never broaden a search or override its original scope', () => {
  for (const args of [
    ['--module', 'transfer', '--kind', 'incorrect'], ['--module', 'perps', '--topic', ','],
    ['--module', 'transfer', '--module', 'swap'], ['--module', 'swap', '--include-history', 'false'],
    ['--module', 'transfer', '--topics', 'Stellar'],
  ]) {
    assert.throws(() => lookup(...args), err => err.status === 2 && !err.stdout);
  }
});

test('empty tracked placeholders cannot be counted as reusable cases', () => {
  const files = lookup('--module', 'prime', '--kind', 'testcases', '--headings');
  for (const file of readdirSync(resolve(root, 'docs/qa/testcases/cases/prime'))) {
    if (file.endsWith('.md') && !read('docs/qa/testcases/cases/prime/' + file).trim()) {
      assert.ok(!files.includes(file), file);
    }
  }
});

test('business rule sections share one maintenance process and one current channel verdict', () => {
  const workflow=read('docs/qa/rules/qa-workflow-rules.md');
  const index=read('docs/qa/qa-rules.md').split('### 模块规则文件索引')[1].split('### 能力规范文件索引')[0];
  assert.ok(workflow.includes('业务模块 → 功能 → 适用条件 → 处理规则 → 例外情况'));
  const modules=['wallet','account','browser','defi','hardware','market','perps','prime','referral','swap','transfer','utility'];
  for (const name of modules) {
    const file=name==='transfer'?'transfer-chain-rules.md':name+'-rules.md';
    const doc=read('docs/qa/rules/'+file);
    assert.ok(index.includes('(rules/'+file),name);
    if (/^## .*规则维护指南/m.test(doc)) assert.ok(doc.includes('qa-workflow-rules.md#用户纠正自动沉淀机制强制'),name);
  }
  const swap=read('docs/qa/rules/swap-rules.md').split('## 📅 变更记录')[0];
  for (const channel of ['HiFi','Private Send']) {
    assert.equal(swap.split('\n').filter(line=>line.startsWith('### '+channel+' 用例生成')).length,1);
  }
  assert.doesNotMatch(swap,/未命中.*判定 failed|errorMessage.*判定 failed/);
});
