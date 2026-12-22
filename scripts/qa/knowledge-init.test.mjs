import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');

function fixture(t) {
  // The CLI locates shared/ relative to its own module, independently of cwd.
  const cwd = mkdtempSync(join(tmpdir(), 'qa-knowledge-init-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of [
    'package.json', 'src/cli/index.ts', 'src/utils/file-utils.ts',
    'src/core/logger.ts', 'src/core/task-board.ts', 'src/converters/bdd-to-json.ts',
  ]) {
    const copy = join(cwd, file);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(root, file), copy);
  }
  symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'junction');
  const shared = join(cwd, 'shared');
  mkdirSync(shared);
  return {
    knowledge: join(shared, 'knowledge.json'),
    init(args) {
      const output = execFileSync(process.execPath, [
        '--import', 'tsx', join(cwd, 'src/cli/index.ts'), 'init', ...args,
      ], { cwd, encoding: 'utf8', timeout: 10000 });
      for (const file of ['tasks.json', 'mailbox.json', 'test_cases.json']) {
        assert.ok(existsSync(join(shared, file)), file);
      }
      return output;
    },
  };
}

for (const args of [[], ['--force']]) {
  const command = ['init', ...args].join(' ');
  test(`${command} leaves the existing knowledge file untouched`, t => {
    const { knowledge, init } = fixture(t);
    const original = '{"patterns":[{"id":"K-777","pattern":"已有经验"}],"scenarios":{}}\n';
    writeFileSync(knowledge, original);
    utimesSync(knowledge, 1, 1);
    const before = statSync(knowledge).mtimeMs;
    init(args);
    assert.equal(readFileSync(knowledge, 'utf8'), original);
    assert.equal(statSync(knowledge).mtimeMs, before);
  });

  test(`${command} reports missing knowledge without creating placeholders`, t => {
    const { knowledge, init } = fixture(t);
    const output = init(args);
    assert.equal(existsSync(knowledge), false);
    assert.match(output, /shared\/knowledge\.json.*restore.*version control/i);
  });
}

test('init creates missing state without erasing earlier designs or messages', t => {
  const { knowledge, init } = fixture(t);
  const shared = dirname(knowledge);
  const existing = {
    'tasks.json': '{"tasks":[{"id":"sample-design"}]}',
    'mailbox.json': '{"messages":[{"id":"sample-message"}]}',
    'test_cases.json': '{"cases":[{"id":"KEEP-001"}]}',
  };
  for (const [name, data] of Object.entries(existing)) writeFileSync(join(shared, name), data);
  init([]);
  for (const [name, data] of Object.entries(existing)) assert.equal(readFileSync(join(shared, name), 'utf8'), data);
  init(['--force']);
  for (const [name, key] of [['tasks.json','tasks'],['mailbox.json','messages'],['test_cases.json','cases']]) {
    assert.deepEqual(JSON.parse(readFileSync(join(shared, name), 'utf8'))[key], []);
  }
});
