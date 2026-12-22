import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const back = { type: 'click', testid: 'nav-header-back' };
const close = { type: 'click', testid: 'nav-header-close' };
const original = {
  id: 'TMP-001', scenarioId: 'return-home', platform: 'desktop',
  preconditions: ['logged in'], expected: ['home visible'],
  steps: [
    { order: 1, action: 'nav_back', raw_testid: back.testid, assertion: 'list visible', timeout: 5000 },
    { order: 2, action: 'nav_close', ui_element: 'navClose', assertions: ['closed', 'home visible'],
      description: 'dismiss the panel', dependsOn: [1] },
  ],
};

// Copy the generator and synthetic maps so no failure can touch the workspace case library.
function fixture(t, cases = [original]) {
  const root = mkdtempSync(join(tmpdir(), 'recording-apply-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const recorder = join(root, 'src/recorder');
  const shared = join(root, 'shared');
  const recording = join(root, 'sample');
  for (const dir of [recorder, join(shared, 'generated'), recording]) mkdirSync(dir, { recursive: true });
  const script = join(recorder, 'generate.mjs');
  copyFileSync(new URL('../../src/recorder/generate.mjs', import.meta.url), script);
  const file = join(shared, 'test_cases.json');
  writeFileSync(file, JSON.stringify({ cases, version: 'test' }));
  writeFileSync(join(shared, 'ui-map.json'), '{}');
  writeFileSync(join(shared, 'generated/app-monorepo-testid-index.json'), '{}');
  writeFileSync(join(shared, 'ui-semantic-map.json'), JSON.stringify({
    elements: { 'global.nav.back': { primary: 'back' }, 'global.nav.close': { primary: 'close' } },
  }));
  return {
    file, recording,
    read: () => readFileSync(file, 'utf8'),
    output: () => JSON.parse(readFileSync(join(recording, 'generated.json'), 'utf8')),
    run(steps, ...args) {
      writeFileSync(join(recording, 'steps.json'), JSON.stringify(steps));
      return spawnSync(process.execPath, [script, recording, ...args], { cwd: root, encoding: 'utf8', timeout: 5000 });
    },
  };
}

test('safe updates keep step assertions, dependency metadata, descriptions and expectations', t => {
  const f = fixture(t);
  const result = f.run([back, close], '--apply', '--case-id', original.id, '--scenario-id', original.scenarioId,
    '--test-cases-file', f.file);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /lookup-rules\.mjs --practice --module/);
  const [updated] = JSON.parse(f.read()).cases;
  for (const [i, step] of original.steps.entries()) {
    for (const [key, value] of Object.entries(step)) assert.deepEqual(updated.steps[i][key], value);
  }
  assert.equal(updated.steps[0].compiled_locator.primary, 'back');
  assert.deepEqual(updated.expected, original.expected);
  assert.deepEqual(updated.preconditions, original.preconditions);
});

test('unsafe recordings leave the library byte-for-byte intact and point to reviewable differences', t => {
  const f = fixture(t);
  const before = f.read();
  for (const steps of [[], [back], [close, back], [back, close, back],
    [{ ...back, step: 2 }, { ...close, step: 1 }],
    [{ ...back, order: 1 }, { ...close, order: 3 }], [back, { ...close, target: 'another dialog' }],
    [back, { ...close, dependsOn: [] }], [back, { ...close, assertions: ['unrelated'] }],
    [back, { ...close, type: 'input', value: 'other' }],
  ]) {
    const result = f.run(steps, '--apply', '--case-id', original.id);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(f.read(), before);
    assert.match(result.stderr, /generated\.json/);
    assert.ok(f.output().applyConflicts.length);
  }
});

test('identical actions with different targets or values cannot exchange assertions', t => {
  const steps = ['first', 'second'].map((raw_testid, i) => ({
    order: i + 1, action: 'input_text', raw_testid, value: String(i), assertion: raw_testid,
  }));
  const f = fixture(t, [{ ...original, steps }]);
  const before = f.read();
  const input = steps.map(s => ({ type: 'input', testid: s.raw_testid, value: s.value }));
  for (const changed of [input.toReversed(), [input[0], { ...input[1], value: 'new' }]]) {
    assert.equal(f.run(changed, '--apply', '--scenario-id', original.scenarioId).status, 1);
    assert.equal(f.read(), before);
  }
});

test('missing checks, reordered original steps and lost locator identity block updates', t => {
  for (const change of [
    { expected: [], steps: [{ action: 'nav_back', order: 1 }] },
    { steps: [{ action: 'nav_back', order: 1, assertion: 'original page' }] },
    { steps: [{ ...original.steps[0], order: 2 }] },
    { steps: [{ ...original.steps[0], raw_testid: 'other' }] },
    { steps: [{ ...original.steps[0], target: 'other' }] },
  ]) {
    const f = fixture(t, [{ ...original, ...change }]);
    const before = f.read();
    assert.equal(f.run([back], '--apply', '--case-id', original.id).status, 1);
    assert.equal(f.read(), before);
  }
});

test('a shared footer testid cannot identify a preview without an explicit label', t => {
  const footer = {type: 'click', testid: 'page-footer-confirm'};
  for (const text of [undefined, '  ', '确认', '预览', 'Preview']) {
    const step = {order: 1, action: 'click_preview', raw_testid: footer.testid, raw_text: text, assertion: 'preview'};
    const f = fixture(t, [{...original, steps: [step]}]);
    const before = f.read();
    const result = f.run([{...footer, text}], '--apply', '--case-id', original.id);
    if (text === '预览' || text === 'Preview') {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(f.read()).cases[0].steps[0].assertion, 'preview');
    } else {
      assert.equal(result.status, 1);
      assert.equal(f.read(), before);
      assert.ok(f.output().applyConflicts.length);
    }
  }
});

test('navigation to the same explicit URL is verifiable without a UI locator', t => {
  const step = { order: 1, action: 'navigation', target: 'about:blank', assertion: 'blank page' };
  const f = fixture(t, [{ ...original, steps: [step] }]);
  const before = f.read();
  assert.equal(f.run([{ type: 'navigation', url: 'about:other' }], '--apply', '--case-id', original.id).status, 1);
  assert.equal(f.read(), before);
  assert.equal(f.run([{ type: 'navigation', url: step.target }], '--apply', '--case-id', original.id).status, 0);
  assert.equal(JSON.parse(f.read()).cases[0].steps[0].assertion, step.assertion);
});

test('sensitive edits are rejected before preview, conflict output or draft creation', t => {
  const f = fixture(t);
  const before = f.read();
  const value = 'synthetic-field-marker';
  for (const [metadata, flags] of [
    [{ testid: 'password-input' }, []],
    [{ testid: 'onboardingv2-handle-import-custom-mnemonic-input' }, ['--apply']],
    [{ placeholder: '请输入私钥' }, ['--apply', '--case-id', original.id]],
    [{ inputType: 'password' }, ['--apply']],
    [{ autoComplete: 'one-time-code' }, []],
    [{ sensitive: true }, ['--apply']],
    [{ testid: 'otp-input-hidden' }, ['--apply']],
    [{ testid: 'hardware-ui-passphrase-input' }, ['--apply']],
  ]) {
    const result = f.run([{ type: 'input', ...metadata, value, text: value }], ...flags);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /sensitive/i);
    assert.ok(!(result.stderr + result.stdout).includes(value));
    assert.equal(existsSync(join(f.recording, 'generated.json')), false);
    assert.equal(f.read(), before);
  }
});

test('clearing a sensitive field cannot hide the earlier edit or replace a prior proposal', t => {
  const f = fixture(t);
  const before = f.read();
  assert.equal(f.run([back]).status, 0);
  const proposal = f.output();
  const value = 'private-marker-not-for-output';
  const result = f.run([{ type: 'input', testid: 'password-input', value },
    { type: 'input', testid: 'password-input', value: '' }], '--apply');
  assert.notEqual(result.status, 0);
  assert.ok(!(result.stdout + result.stderr).includes(value));
  assert.deepEqual(f.output(), proposal);
  assert.equal(f.read(), before);
});

test('physical aliases of the output, source and library are rejected before writing even on conflicts', t => {
  const f = fixture(t);
  const output = join(f.recording, 'generated.json');
  const alias = join(f.recording, '..', 'alias');
  symlinkSync(f.recording, alias, 'junction');
  const baseline = f.read();
  writeFileSync(output, baseline);
  const args = ['--test-cases-file', join(alias, 'generated.json')];
  for (const flags of [args, [...args, '--apply', '--case-id', 'missing']]) {
    const result = f.run([back], ...flags);
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(output, 'utf8'), baseline);
  }
  rmSync(output);
  linkSync(f.file, output);
  assert.notEqual(f.run([back], '--apply').status, 0);
  assert.equal(readFileSync(output, 'utf8'), baseline);
  assert.equal(f.read(), baseline);
  rmSync(output);
  assert.notEqual(f.run([back], '--test-cases-file', join(alias, 'steps.json')).status, 0);
  assert.equal(existsSync(output), false);
});

test('draft preserves edits, anonymous fields, navigation and scroll as distinct actions', t => {
  const f = fixture(t, []);
  const input = { type: 'input', tag: 'INPUT', testid: 'send-recipient-amount-form' };
  const result = f.run([
    { ...input, value: '1' }, { ...input, value: '12.50' },
    { type: 'input', value: 'first-field' }, { type: 'input', value: 'second-field' },
    { type: 'scroll', deltaX: 0, deltaY: 80 }, { type: 'navigation', url: 'about:blank' },
  ], '--apply', '--scenario-id', 'test-edits');
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /first-field|second-field/);
  const { steps } = JSON.parse(f.read()).cases[0];
  assert.deepEqual(steps.map(x => x.action), ['input_text', 'input_text', 'input_text', 'scroll', 'navigation']);
  assert.deepEqual(steps.slice(0, 3).map(x => x.value), ['12.50', 'first-field', 'second-field']);
  assert.equal(steps[3].deltaY, 80);
  assert.equal(steps[4].target, 'about:blank');
});

test('a draft can be generated without business assertions, but empty or ambiguous writes are rejected', t => {
  const f = fixture(t, []);
  const before = f.read();
  assert.equal(f.run([]).status, 0);
  assert.equal(f.run([], '--apply').status, 1);
  assert.equal(f.read(), before);
  const draft = f.run([back], '--apply', '--scenario-id', 'new', '--title', 'Draft');
  assert.equal(draft.status, 0, draft.stderr);
  const saved = JSON.parse(f.read());
  assert.deepEqual(saved.cases[0].tags, ['draft', 'recorded']);
  assert.equal(f.run([back], '--apply', '--scenario-id', 'new').status, 0);
  const ambiguous = fixture(t, [original, { ...original, id: 'TMP-002' }]);
  const previous = ambiguous.read();
  for (const args of [['--scenario-id', original.scenarioId], ['--case-id', 'missing'], ['--test-cases-file']]) {
    assert.notEqual(ambiguous.run([back, close], '--apply', ...args).status, 0);
    assert.equal(ambiguous.read(), previous);
  }
});
