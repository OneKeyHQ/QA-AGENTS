import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('verification plan fixes one fallback sample for the whole round', async () => {
  const {
    buildVerificationWallets, createVerificationPlan, verificationPlanSummary,
  } = await import(pathToFileURL(join(MODULE_DIR, 'verification-plan.mjs')));
  const plan = createVerificationPlan({
    scope: 'random',
    mainLabel: '15',
    fallbackLabel: '24',
  });
  assert.deepEqual(plan, {
    version: 1,
    scope: 'random',
    mainLabels: ['15'],
    fallbackLabel: '24',
  });
  assert.equal(verificationPlanSummary(plan), '主样本 15 位，递补 24 位');

  const bundle = buildVerificationWallets(plan);
  assert.deepEqual(bundle.mainWallets.map((wallet) => wallet.label), ['15']);
  assert.deepEqual(bundle.fallbackWallets.map((wallet) => wallet.label), ['24']);
  assert.deepEqual(
    bundle.fallbackWallets[0].rows.map((row) => row.network).sort(),
    ['Astar', 'KUSAMA AssetHub', 'Polkadot AssetHub'].sort(),
  );
  assert.equal(
    bundle.mainWallets[0].rows.some((row) => (
      ['Astar', 'KUSAMA AssetHub', 'Polkadot AssetHub'].includes(row.network)
    )),
    false,
  );

  assert.deepEqual(
    createVerificationPlan({ scope: 'standard' }).mainLabels,
    ['12', '24'],
  );
  assert.deepEqual(
    createVerificationPlan({ scope: 'all' }).mainLabels,
    ['12', '15', '18', '21', '24'],
  );
  assert.equal(createVerificationPlan({
    scope: 'random',
    mainLabel: '12',
    fallbackLabel: '24',
  }).fallbackLabel, null);
  assert.throws(
    () => createVerificationPlan({
      scope: 'random',
      mainLabel: '15',
      fallbackLabel: '18',
    }),
    /fallback mnemonic length/,
  );
});

test('verification plan is persisted without mnemonic material', async () => {
  const {
    loadOrCreateVerificationPlan,
  } = await import(pathToFileURL(join(MODULE_DIR, 'verification-plan.mjs')));
  const directory = mkdtempSync(join(tmpdir(), 'mnemonic-plan-'));
  const file = join(directory, 'plan.json');
  try {
    const rolls = [0.3, 0.9];
    const first = loadOrCreateVerificationPlan({
      refresh: true,
      env: {},
      file,
      random: () => rolls.shift(),
    });
    assert.deepEqual(first.mainLabels, ['15']);
    assert.equal(first.fallbackLabel, '24');

    const reused = loadOrCreateVerificationPlan({
      env: {},
      file,
      random: () => {
        throw new Error('saved plan must not reroll');
      },
    });
    assert.deepEqual(reused, first);
    const saved = readFileSync(file, 'utf8');
    assert.equal(saved.includes('mnemonic'), false);
    assert.equal(saved.includes('phrase'), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('address verification gate is tied to the current plan and expected addresses', async () => {
  const [{ buildVerificationWallets, createVerificationPlan }, gateModule] = await Promise.all([
    import(pathToFileURL(join(MODULE_DIR, 'verification-plan.mjs'))),
    import(pathToFileURL(join(MODULE_DIR, 'address-verification-gate.mjs'))),
  ]);
  const directory = mkdtempSync(join(tmpdir(), 'mnemonic-address-gate-'));
  const file = join(directory, 'gate.json');
  const plan = createVerificationPlan({
    scope: 'random',
    mainLabel: '15',
    fallbackLabel: '12',
  });
  const bundle = buildVerificationWallets(plan);
  const summaries = bundle.wallets.map((wallet) => ({
    label: wallet.label,
    summary: {
      rows: wallet.rows.length,
      total: wallet.rows.length * 3,
      match: wallet.rows.length * 3,
    },
  }));
  try {
    gateModule.writeAddressVerificationGate({
      plan,
      bundle,
      summaries,
      file,
      verifiedAt: '2026-12-22T00:00:00.000Z',
    });
    const expectedCopies = bundle.wallets
      .reduce((total, wallet) => total + wallet.rows.length * 3, 0);
    assert.equal(
      gateModule.requireAddressVerificationGate({ plan, bundle, file }),
      `复用本轮 ${expectedCopies}/${expectedCopies} 条地址核对`,
    );
    const saved = readFileSync(file, 'utf8');
    for (const wallet of bundle.wallets) {
      assert.equal(saved.includes(wallet.phrase), false);
    }

    const otherPlan = createVerificationPlan({
      scope: 'random',
      mainLabel: '24',
      fallbackLabel: null,
    });
    const otherBundle = buildVerificationWallets(otherPlan);
    assert.throws(
      () => gateModule.requireAddressVerificationGate({
        plan: otherPlan,
        bundle: otherBundle,
        file,
      }),
      /本轮地址核对未通过或已过期/,
    );

    gateModule.clearAddressVerificationGate({ file });
    assert.throws(
      () => gateModule.requireAddressVerificationGate({ plan, bundle, file }),
      /本轮地址核对未通过或已过期/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('private-key import plan uses one 12/24 fallback for supplemental networks', async () => {
  const { buildImportPlan } = await import(
    pathToFileURL(join(MODULE_DIR, '07-replay-priv-import.mjs'))
  );
  const expectedNetworks = ['Astar', 'KUSAMA AssetHub', 'Polkadot AssetHub'].sort();
  for (const mainLabel of ['15', '18', '21']) {
    for (const fallbackLabel of ['12', '24']) {
      const plan = buildImportPlan(mainLabel, fallbackLabel);
      assert.equal(plan.fallbackLabel, fallbackLabel);
      const supplemental = plan.rows.filter((row) => row.sourceLabel === fallbackLabel);
      assert.deepEqual(
        [...new Set(supplemental.map((row) => row.network))].sort(),
        expectedNetworks,
      );
      assert.equal(supplemental.length, 3);
    }
  }
  const direct = buildImportPlan('12');
  assert.equal(direct.fallbackLabel, null);
  assert.equal(
    direct.rows.some((row) => row.sourceLabel === '12' && row.network === 'Astar'),
    true,
  );
});

test('only Polkadot-family networks use ETH fallback for batch account initialization', async () => {
  const { isPolkadotFamilyNetwork } = await import(
    pathToFileURL(join(MODULE_DIR, '02-default-addresses.mjs'))
  );
  for (const network of ['Astar', 'Kusama AssetHub', 'KUSAMA AssetHub', 'Polkadot AssetHub']) {
    assert.equal(isPolkadotFamilyNetwork(network), true, network);
  }
  for (const network of ['Ethereum', 'Bitcoin', 'Akash', '']) {
    assert.equal(isPolkadotFamilyNetwork(network), false, network);
  }
});

test('non-12/24 mnemonic wallets switch to ETH before key export', async () => {
  const { shouldSwitchToEthBeforeKeyExport } = await import(
    pathToFileURL(join(MODULE_DIR, 'common.mjs'))
  );
  for (const label of ['15', '18', '21']) {
    assert.equal(shouldSwitchToEthBeforeKeyExport({ label }), true, label);
  }
  for (const label of ['12', '24']) {
    assert.equal(shouldSwitchToEthBeforeKeyExport({ label }), false, label);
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

test('wallet identity only accepts the selected wallet header', async () => {
  const [{ JSDOM }, { walletTitle }] = await Promise.all([
    import('jsdom'),
    import(pathToFileURL(join(MODULE_DIR, 'common.mjs'))),
  ]);
  const dom = new JSDOM(`
    <div data-testid="wallet-hd-1">15</div>
    <div data-testid="account-manager-wallet-rename-button">12</div>
  `);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 100, height: 20, x: 0, y: 0, top: 0, right: 100, bottom: 20, left: 0,
  });
  try {
    const page = { evaluate: async (fn, arg) => fn(arg) };
    assert.equal(await walletTitle(page, '15'), false);
    assert.equal(await walletTitle(page, '12'), true);
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    dom.window.close();
  }
});

test('address gate blocks key exports and each key case runs only its own check', async () => {
  const { runIdentityGatedKeyChecks } = await import(
    pathToFileURL(join(MODULE_DIR, 'mnemonic-verify.test.mjs'))
  );

  const gateFailureCalls = [];
  const gateFailure = await runIdentityGatedKeyChecks({
    checkAddressGate: async () => {
      gateFailureCalls.push('address-gate');
      return false;
    },
    checkPrivateKeys: async () => {
      gateFailureCalls.push('private');
      return true;
    },
    checkPublicKeys: async () => {
      gateFailureCalls.push('public');
      return true;
    },
  });
  assert.equal(gateFailure, false);
  assert.deepEqual(gateFailureCalls, ['address-gate']);

  const privateOnlyCalls = [];
  assert.equal(await runIdentityGatedKeyChecks({
    checkAddressGate: async () => {
      privateOnlyCalls.push('address-gate');
      return true;
    },
    checkPrivateKeys: async () => {
      privateOnlyCalls.push('private');
      return true;
    },
  }), true);
  assert.deepEqual(privateOnlyCalls, ['address-gate', 'private']);

  const publicOnlyCalls = [];
  assert.equal(await runIdentityGatedKeyChecks({
    checkAddressGate: async () => {
      publicOnlyCalls.push('address-gate');
      return true;
    },
    checkPublicKeys: async () => {
      publicOnlyCalls.push('public');
      return true;
    },
  }), true);
  assert.deepEqual(publicOnlyCalls, ['address-gate', 'public']);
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
