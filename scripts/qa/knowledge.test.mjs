import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const read = file => readFileSync(resolve(root, file), 'utf8');
function query(args, cwd = root) {
  const { status, stdout, stderr } = spawnSync(process.execPath,
    ['scripts/lookup-knowledge.mjs', ...args], { cwd, encoding: 'utf8', timeout: 5000 });
  const ids = [...stdout.matchAll(/^## (K-\d+)\b/gm)].map(m => m[1]);
  return { status, ids, stdout, stderr };
}

test('every scenario recommended by Phase 0 resolves against the current library', () => {
  const table = read('.claude/CLAUDE.md').split('**常用 scenarios 速查表**')[1].match(/(?:^\|.*\|\r?\n)+/m)[0];
  const names = [...table.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)+)`/g)].map(m => m[1]);
  assert.ok(names.length >= 10);
  const result = query(['--scenario', names.join(','), '--brief']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.ids.length > 0);
  assert.equal(result.ids.length, new Set(result.ids).size);
  const check = query(['--check']);
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /PASS/);
});

test('scenario discovery includes inline tags and only returns the matching platform', () => {
  const result = query(['--scenario', 'perps-state-restore', '--platform', 'desktop']);
  assert.equal(result.status, 0);
  assert.ok(result.ids.includes('K-271') && result.ids.includes('K-277'));
  assert.match(query(['--list']).stdout, /perps-state-restore/);
  assert.ok(query(['--keyword', 'perps-state-restore']).ids.includes('K-271'));
  assert.ok(!query(['--scenario', 'perps-state-restore', '--platform', 'web']).ids.includes('K-271'));
});

test('find applicable topics by feature and platform, or trace a retired ID back to its use', () => {
  const scoped = query(['--list','--keyword','DeBank','--platform','api']);
  assert.equal(scoped.status,0);
  assert.match(scoped.stdout,/api-defi.*K-639/);
  assert.equal(scoped.stdout.trim().split('\n').length,1);
  assert.equal(query(['--scenario','api-perps','--keyword','DeBank']).status,1);
  assert.match(query(['--list','--id','K-590']).stdout,/api-market.*K-628/);
  assert.match(query(['--list','--keyword','闪电']).stdout,/^- \*\*transfer-boundaries\*\*/);
  assert.deepEqual(query(['--id','K-590,K-628']).ids,['K-628']);
  assert.match(query(['--id','K-589']).stdout,/accountAddress/);
  assert.match(query(['--id','K-635']).stdout,/pending/);
  assert.ok(query(['--scenario','perps-orders','--platform','desktop']).ids.includes('K-261'));
  assert.deepEqual(query(['--scenario','api-perps','--keyword','Unifold']).ids,['K-632','K-633']);
  assert.equal(query(['--list','--keyword','no-such-scene-9999']).status,1);
});

test('superseded IDs lead to one current conclusion, including compound platform aliases', () => {
  for (const platform of ['web', 'desktop', 'ext', 'extension', 'chrome-extension']) {
    const result = query(['--id', 'K-159,K-572', '--platform', platform]);
    assert.deepEqual(result.ids, ['K-572']);
    assert.match(result.stdout, /K-159.*→.*K-572/);
  }
  assert.deepEqual(query(['--id', 'K-159', '--platform', 'ios']).ids, []);
  assert.deepEqual(query(['--id', 'K-573', '--platform', 'ios']).ids, ['K-573']);
  assert.ok(query(['--keyword', '经验查重']).ids.includes('K-445'));
  assert.deepEqual(query(['--search', 'RocketX Solana -> SUI 询价需走 quote/events']).ids, ['K-128']);
  assert.deepEqual(query(['--id', 'K-510,K-550']).ids, ['K-550']);
  assert.deepEqual(query(['--search', '代币 Tab 已移除']).ids, ['K-572']);
  assert.deepEqual(query(['--id', 'K-124,K-125,K-127,K-128']).ids, ['K-128']);
  assert.deepEqual(query(['--id', 'K-151,K-153,K-155,K-156,K-177']).ids, ['K-156', 'K-177']);
});

test('retained IDs and all category lookups produce the same active entries exactly once', () => {
  const kb = JSON.parse(read('shared/knowledge.json'));
  // Snapshot before consolidation. A simultaneous removal from patterns and categoryIndex must fail.
  const ids = new Set(kb.patterns.map(p => p.id));
  for (let n = 1; n <= 639; n++) {
    if (n === 70 || n === 81) continue; // Already absent in the original 607 records.
    const id = 'K-' + String(n).padStart(3, '0');
    assert.ok(ids.has(id), 'missing original ID ' + id);
  }
  const expected = kb.patterns.filter(p => !p.superseded_by).map(p => p.id);
  const result = query(['--id', kb.patterns.map(p => p.id).join(','), '--brief']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.ids, expected);
  const byCategory = query(['--category', [...new Set(kb.patterns.map(p => p.category))].join(','), '--brief']);
  assert.deepEqual(byCategory.ids, expected);
});

test('scenario, category and platform filters apply together and retain platform-neutral knowledge', () => {
  assert.deepEqual(query(['--scenario', 'test-amount-strategy', '--platform', 'api', '--category', 'assertion']).ids, ['K-620']);
  const filtered = query(['--keyword', 'K-573', '--platform', 'firmware', '--id', 'K-573']);
  assert.equal(filtered.status, 1);
  assert.deepEqual(filtered.ids, []);
  assert.equal(query(['--platform', 'desktpo', '--keyword', '金额']).status, 2);
});

test('Lista references and Phase 0 cover the current scrolling, closing and setup guidance', () => {
  const script = read('src/tests/desktop/defi/lista-usdt.test.mjs');
  const refs = [...new Set(script.match(/\bK-\d{3,}\b/g))];
  const found = query(['--id', refs.join(','), '--brief']);
  assert.equal(found.status, 0, found.stderr);
  assert.deepEqual(new Set(found.ids), new Set(refs));
  for (const [id, topic] of [['K-610', '滚动'], ['K-611', '关闭'], ['K-071', '导航']]) {
    assert.ok(refs.includes(id));
    assert.match(read('.claude/CLAUDE.md'), new RegExp(id));
    assert.match(found.stdout, new RegExp('^## ' + id + '.*' + topic, 'm'));
  }
});

test('mixed misses remain visible and empty filters never dump the knowledge base', () => {
  for (const args of [['--scenario', 'modal-flow,unknown-scenario'], ['--id', 'K-041,K-999999']]) {
    const result = query(args);
    assert.notEqual(result.status, 0);
    assert.ok(result.ids.length > 0);
    assert.match(result.stderr, /unknown-scenario|K-999999/);
  }
  assert.equal(query(['--scenario', 'unknown-scenario', '--scenario', 'qa-review']).status, 2);
  assert.equal(query(['--id', 'K-999999', '--id', 'K-071']).status, 2);
  for (const args of [['--id'], ['--keyword', ' , '], ['--scenario','constructor'], ['--unknown'], ['--keyword','ZZZ-no-hit-000000']]) {
    const result = query(args);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.ids, []);
  }
});

test('a missing or invalid index, duplicate ID or cyclic replacement cannot pass validation', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-knowledge-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ['scripts/qa', 'shared']) mkdirSync(join(cwd, dir), { recursive: true });
  for (const file of ['scripts/lookup-knowledge.mjs', 'scripts/qa/knowledge-index.mjs']) {
    copyFileSync(resolve(root, file), join(cwd, file));
  }
  for (const change of [
    k => { delete k.scenarios; },
    k => { delete k.version; },
    k => { k.lastUpdated = '2026-02-30'; },
    k => { delete k.scenarios['modal-flow'].description; },
    k => { delete k.scenarios['api-defi']; },
    k => {
      const a = k.patterns[0];
      k.patterns.find(p=>p!==a && !p.superseded_by && p.platform===a.platform && p.category===a.category).pattern=a.pattern;
    },
    k => { k.patterns.push(k.patterns[0]); },
    k => { k.patterns[0].confidence = 1.1; },
    k => { k.patterns[0].details = '不存在的编号 K-999999'; },
    k => { k.scenarios['modal-flow'].required_knowledge.push('K-159'); },
    k => { k.scenarios['modal-flow'].required_knowledge.push('K-611'); },
    k => { k.categoryIndex.locator = ''; },
    k => { k.patterns[0].superseded_by = 'K-999999'; },
    k => { k.patterns[0].superseded_by = k.patterns[1].id; k.patterns[1].superseded_by = k.patterns[0].id; },
    k => { k.scenarios['modal-flow'].required_knowledge.push('K-999999'); },
  ]) {
    const kb = JSON.parse(read('shared/knowledge.json'));
    change(kb);
    writeFileSync(join(cwd, 'shared/knowledge.json'), JSON.stringify(kb));
    const result = query(['--check'], cwd);
    assert.equal(result.status, 2);
    assert.ok(result.stderr.trim());
  }
});

test('the TypeScript reader resolves the same live IDs and never rewrites the maintained catalog', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-knowledge-reader-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'knowledge.json');
  const original = read('shared/knowledge.json');
  writeFileSync(file, original);
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { KnowledgeBase } from './src/core/knowledge-base.ts';
    const kb = new KnowledgeBase(process.argv[1]);
    assert.equal(kb.getEntry('K-159')?.id, 'K-572');
    assert.match(kb.getEntry('K-071').description, /Dashboard/);
    assert.equal(kb.getEntry('K-071').usageCount, undefined);
    assert.deepEqual(kb.search({keyword: 'perps-state-restore'}).map(p => p.id), ['K-271', 'K-277']);
    assert.deepEqual(kb.search({platform: 'extension', keyword: '代币 Tab 已移除'}).map(p => p.id), ['K-572']);
    assert.deepEqual(kb.getTopPatterns('locator'), []);
    assert.throws(() => kb.incrementUsage('K-159'), /Knowledge Builder/);
  `, file], { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(file, 'utf8'), original);
});

test('separate legacy entries still work and a corrupt file is never reset', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-knowledge-legacy-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'legacy.json');
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { writeFileSync } from 'node:fs';
    import { KnowledgeBase } from './src/core/knowledge-base.ts';
    const kb = new KnowledgeBase(process.argv[1]);
    const entry = { pattern: 'sample', category: 'locator', platform: 'all', description: 'legacy', confidence: 0.5 };
    const { id } = kb.addEntry(entry);
    assert.equal(kb.incrementUsage(id).usageCount, 1);
    assert.equal(kb.updateConfidence(id, 1).confidence, 1);
    assert.equal(kb.search({keyword: 'legacy', platform: 'desktop'})[0].id, id);
    assert.equal(kb.getTopPatterns('locator')[0].id, id);
    writeFileSync(process.argv[1], '{');
    assert.throws(() => kb.addEntry(entry), SyntaxError);
  `, file], { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(file, 'utf8'), '{');
});
