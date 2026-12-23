import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MODULE_DIR = join(ROOT, 'src/tests/desktop/account/mnemonic-check');
const VECTOR_FILE = join(ROOT, 'docs/qa/test-data/account/mnemonic-check/vectors.json');

function fakeClipboard(initial = '') {
  let value = initial;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
    clear: () => {
      value = '';
    },
    peek: () => value,
  };
}

test('shared QA vectors remain complete and approved for public use', () => {
  const data = JSON.parse(readFileSync(VECTOR_FILE, 'utf8'));
  assert.equal(data.status, 'permanently-public-qa-vector');
  assert.equal(data.samples.length, 5);
  assert.equal(data.vectors.length, 221);
  assert.equal(new Set(data.vectors.map((row) => row.networkId)).size, 35);

  const sampleIds = new Set();
  for (const sample of data.samples) {
    assert.ok(!sampleIds.has(sample.id));
    sampleIds.add(sample.id);
    assert.equal(sample.mnemonic.split(' ').length, sample.wordCount);
  }

  for (const row of data.vectors) {
    assert.ok(sampleIds.has(row.sampleId));
    assert.ok(row.networkId);
    assert.ok(row.network);
    assert.ok(row.path);
    for (const field of ['address1', 'address20', 'address50']) {
      assert.ok(typeof row[field] === 'string' && row[field].length > 0, `${row.networkId} ${field}`);
    }
    for (const field of ['privateKey1', 'publicKey1']) {
      assert.ok(row[field] === null || typeof row[field] === 'string', `${row.networkId} ${field}`);
    }
  }
});

test('clipboard matching requires this copy action to change the sentinel', async () => {
  const { copyWithSentinel, evaluateCopiedValue } = await import(
    pathToFileURL(join(MODULE_DIR, 'common.mjs'))
  );
  const stale = 'old-value-equal-to-expected';
  const options = (clipboard) => ({
    clipboard,
    timeout: 0,
    wait: async () => {},
  });

  const unchangedClipboard = fakeClipboard(stale);
  const unchanged = await copyWithSentinel(
    null,
    async () => true,
    options(unchangedClipboard),
  );
  assert.deepEqual(unchanged, { ok: false, status: 'clipboard-unchanged', value: '' });
  assert.equal(unchangedClipboard.peek(), '');
  assert.deepEqual(evaluateCopiedValue(unchanged, stale), {
    ok: false,
    status: 'clipboard-unchanged',
  });

  const copiedClipboard = fakeClipboard(stale);
  const copied = await copyWithSentinel(
    null,
    async () => {
      copiedClipboard.write(stale);
      return true;
    },
    options(copiedClipboard),
  );
  assert.deepEqual(copied, { ok: true, status: 'copied', value: stale });
  assert.equal(copiedClipboard.peek(), '');
  const match = evaluateCopiedValue(copied, stale);
  assert.deepEqual(match, { ok: true, status: 'match' });
  assert.equal(JSON.stringify(match).includes(stale), false);

  const rejectedClipboard = fakeClipboard(stale);
  const rejected = await copyWithSentinel(
    null,
    async () => {
      rejectedClipboard.write(stale);
      return false;
    },
    options(rejectedClipboard),
  );
  assert.deepEqual(rejected, { ok: false, status: 'copy-action-failed', value: '' });
  assert.equal(rejectedClipboard.peek(), '');

  const unavailable = await copyWithSentinel(
    null,
    async () => true,
    {
      clipboard: {
        write() {
          throw new Error('clipboard unavailable');
        },
      },
      timeout: 0,
      wait: async () => {},
    },
  );
  assert.deepEqual(unavailable, { ok: false, status: 'clipboard-unavailable', value: '' });
});

test('identity and prerequisite failures prevent key export calls', async () => {
  const { runIdentityGatedKeyChecks } = await import(
    pathToFileURL(join(MODULE_DIR, 'mnemonic-verify.test.mjs'))
  );

  const addressFailureCalls = [];
  const addressFailure = await runIdentityGatedKeyChecks({
    checkAddresses: async () => {
      addressFailureCalls.push('address');
      return false;
    },
    checkPrivateKeys: async () => {
      addressFailureCalls.push('private');
      return true;
    },
    checkPublicKeys: async () => {
      addressFailureCalls.push('public');
      return true;
    },
  });
  assert.equal(addressFailure, false);
  assert.deepEqual(addressFailureCalls, ['address']);

  const privateFailureCalls = [];
  const privateFailure = await runIdentityGatedKeyChecks({
    checkAddresses: async () => {
      privateFailureCalls.push('address');
      return true;
    },
    checkPrivateKeys: async () => {
      privateFailureCalls.push('private');
      return false;
    },
    checkPublicKeys: async () => {
      privateFailureCalls.push('public');
      return true;
    },
  });
  assert.equal(privateFailure, false);
  assert.deepEqual(privateFailureCalls, ['address', 'private']);

  const allPassedCalls = [];
  assert.equal(await runIdentityGatedKeyChecks({
    checkAddresses: async () => {
      allPassedCalls.push('address');
      return true;
    },
    checkPrivateKeys: async () => {
      allPassedCalls.push('private');
      return true;
    },
    checkPublicKeys: async () => {
      allPassedCalls.push('public');
      return true;
    },
  }), true);
  assert.deepEqual(allPassedCalls, ['address', 'private', 'public']);
});

test('key replay helpers reject unverified identity before touching the page', async () => {
  const [{ replayPrivateKeys }, { replayPublicKeys }] = await Promise.all([
    import(pathToFileURL(join(MODULE_DIR, '05-replay-privkey.mjs'))),
    import(pathToFileURL(join(MODULE_DIR, '06-replay-pubkey.mjs'))),
  ]);
  const page = new Proxy({}, {
    get() {
      throw new Error('page must not be touched');
    },
  });
  const wallets = [{ label: '12', name: '12' }];
  await assert.rejects(
    () => replayPrivateKeys(page, wallets),
    /identity must be verified/,
  );
  await assert.rejects(
    () => replayPublicKeys(page, wallets),
    /identity must be verified/,
  );
});

test('manual headings map one-to-one to the three desktop entry modules', async () => {
  const suites = await Promise.all([
    import(pathToFileURL(join(MODULE_DIR, 'mnemonic-verify.test.mjs'))),
    import(pathToFileURL(join(MODULE_DIR, 'priv-import.test.mjs'))),
    import(pathToFileURL(join(MODULE_DIR, 'pub-import.test.mjs'))),
  ]);
  const actualIds = suites.flatMap((suite) => suite.testCases.map((item) => item.id));
  for (const suite of suites) {
    assert.equal(typeof suite.setup, 'function');
    assert.equal(typeof suite.run, 'function');
    assert.ok(suite.testCases.every((item) => item.fn.length === 1));
  }

  const accountDir = join(ROOT, 'docs/qa/testcases/cases/account');
  const manual = readdirSync(accountDir)
    .find((name) => name.startsWith('2026-12-16_Account-') && name.endsWith('.md'));
  assert.ok(manual);
  const markdown = readFileSync(join(accountDir, manual), 'utf8');
  const expectedIds = markdown.split('\n')
    .filter((line) => /^## \d+\./.test(line))
    .map((line) => line.match(/MNEMONIC-CHECK-\d{3}/)?.[0])
    .filter(Boolean);
  assert.deepEqual(actualIds, expectedIds);

  const vectors = JSON.parse(readFileSync(VECTOR_FILE, 'utf8'));
  for (const sample of vectors.samples) {
    assert.equal(markdown.includes(sample.mnemonic), false);
  }
});

test('copy results and logs never serialize clipboard or key material', async () => {
  const files = [
    '04-replay-copy.mjs',
    '05-replay-privkey.mjs',
    '06-replay-pubkey.mjs',
    '07-replay-priv-import.mjs',
    '08-replay-pub-import.mjs',
  ];
  for (const file of files) {
    const source = readFileSync(join(MODULE_DIR, file), 'utf8');
    assert.doesNotMatch(source, /console\.(?:log|error)\([^\n]*\bcopy\.value\b/);
    assert.doesNotMatch(source, /JSON\.stringify\([^\n]*\bcopy\.value\b/);
  }
});

test('every literal testid used by mnemonic-check is registered', () => {
  const exact = new Set();
  const templates = [];
  const locatorDir = join(ROOT, 'shared/locators');
  for (const file of readdirSync(locatorDir).filter((name) => name.endsWith('.json'))) {
    const data = JSON.parse(readFileSync(join(locatorDir, file), 'utf8'));
    for (const entry of Object.values(data.elements || {})) {
      const source = entry.source_testid;
      if (typeof source !== 'string' || !source) continue;
      if (!/[{]/.test(source)) {
        exact.add(source);
        continue;
      }
      const pattern = source.replace(/\$\{[^}]+\}|\{[^}]+\}/g, '*');
      const [prefix, suffix = ''] = pattern.split('*');
      templates.push({ prefix, suffix });
    }
  }

  const used = new Map();
  for (const file of readdirSync(MODULE_DIR).filter((name) => name.endsWith('.mjs'))) {
    const source = readFileSync(join(MODULE_DIR, file), 'utf8');
    const patterns = [
      /(?:clickVisible|isVisible|mouseClickTestId)\([^,\n]+,\s*['"]([^'"`$]+)['"]/g,
      /\[data-testid=(?:"([^"]+)"|\\"([^\\"]+)\\")/g,
    ];
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) {
        const id = match[1] || match[2];
        if (!id || id.includes('${')) continue;
        if (!used.has(id)) used.set(id, new Set());
        used.get(id).add(file);
      }
    }
  }

  const missing = [...used]
    .filter(([id]) => !exact.has(id) && !templates.some(({ prefix, suffix }) => (
      id.startsWith(prefix) && id.endsWith(suffix)
    )))
    .map(([id, files]) => `${id} (${[...files].join(', ')})`);
  assert.deepEqual(missing, []);
});
