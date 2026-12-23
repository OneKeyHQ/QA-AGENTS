import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { tsImport } from 'tsx/esm/api';

const root = resolve(import.meta.dirname, '../..');
const { parseBDDContent, parseBDDFile } = await tsImport('../../src/converters/bdd-to-json.ts', import.meta.url);
const outline = String.raw`@wallet
Feature: review
  description
  Background:
    Given account is ready
    And wallet opened
  @boundary
  Scenario Outline: amount <value>
    Given asset <asset>
    When input <value>
    Then show <value> <asset>
    But do not submit
  @first
  Examples: near zero
    | asset | value |
    | USD   | 0     |
    | USD   | 0.01  |
  @second
  Examples:
    | value | asset |
    | 0.25  | A\|B  |
  Scenario: next
    When return
    Then ready`;

test('the real Cosmos background belongs to each scenario, not the feature description', () => {
  const rows = parseBDDFile(join(root, 'scenarios/cosmos-transfer.feature'));
  assert.equal(rows.length, 9);
  for (const row of rows) {
    assert.equal(row.given.length, 3);
    assert.doesNotMatch(row.featureDescription, /Background|Given/);
    assert.equal(row.then.length, 2);
  }
  assert.notEqual(rows[0].given, rows[1].given);
});

test('outline expands every Examples row and tag group, without leaking into the next scenario', () => {
  const rows = parseBDDContent(outline);
  assert.deepEqual(rows.map(r => r.scenario), ['amount 0', 'amount 0.01', 'amount 0.25', 'next']);
  assert.deepEqual(rows[0].tags, ['wallet', 'boundary', 'first']);
  assert.deepEqual(rows[1].when, ['input 0.01']);
  assert.deepEqual(rows[2].tags, ['wallet', 'boundary', 'second']);
  assert.deepEqual(rows[2].given, ['account is ready', 'wallet opened', 'asset A|B']);
  assert.deepEqual(rows[2].then, ['show 0.25 A|B', 'do not submit']);
  assert.deepEqual(rows[3].given, ['account is ready', 'wallet opened']);
  assert.deepEqual(rows[3].tags, ['wallet']);
});

test('invalid BDD reports its line and never drops a condition or example', () => {
  const prefix = 'Scenario Outline: <x>\n When enter <x>\n Then result\n';
  for (const bad of [
    prefix, prefix + 'Examples:\n| x |', prefix + 'Examples:\n| y |\n| 1 |',
    prefix + 'Examples:\n| x | x |\n| 1 | 2 |', prefix + 'Examples:\n| x |\n| 1 | 2 |',
    'Background:\nWhen op\nScenario: bad\nThen x',
    'Scenario: a\nAnd missing\nThen x', 'Scenario: b\nWhen do\nThen x\nWhen y',
    'Scenario: c\nThen x\nExamples:\n| x |\n| 1 |',
  ]) assert.throws(() => parseBDDContent(bad), /line \d+/i);
});

test('CLI queues expanded scenario indexes only after the entire feature parses', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'bdd-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const path of ['package.json', 'src/cli/index.ts', 'src/utils/file-utils.ts',
    'src/core/logger.ts', 'src/core/task-board.ts', 'src/converters/bdd-to-json.ts']) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    copyFileSync(join(root, path), join(cwd, path));
  }
  symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'junction');
  const tasks = join(cwd, 'shared/tasks.json');
  const run = feature => {
    writeFileSync(join(cwd, 'temp.feature'), feature);
    return spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/index.ts', 'run', '--scenario', 'temp.feature'],
      { cwd, encoding: 'utf8', timeout: 10000 });
  };
  assert.notEqual(run(outline + '\nExamples:').status, 0);
  assert.equal(existsSync(tasks), false);
  const result = run(outline.replace('0.25', 'private-example-value'));
  assert.equal(result.status, 0, result.stderr);
  const persisted = readFileSync(tasks, 'utf8');
  assert.doesNotMatch(persisted + result.stdout, /private-example-value|wallet opened/);
  const [task] = JSON.parse(persisted).tasks;
  assert.match(task.description, /docs\/qa\/rules\/testing-practices\.md/);
  const { scenarios } = task.input;
  assert.deepEqual(scenarios.map(x => x.index), [0, 1, 2, 3]);
  assert.deepEqual(scenarios[1].stepCounts, { given: 3, when: 1, then: 2 });
});
