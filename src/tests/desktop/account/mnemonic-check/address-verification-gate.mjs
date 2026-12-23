import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADDRESS_VERIFICATION_GATE_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../shared/results/mnemonic-check/address-verification-gate.json',
);

function addressFingerprint(plan, bundle) {
  const source = JSON.stringify({
    plan: {
      version: plan.version,
      scope: plan.scope,
      mainLabels: plan.mainLabels,
      fallbackLabel: plan.fallbackLabel,
    },
    wallets: bundle.wallets.map((wallet) => ({
      label: String(wallet.label),
      role: wallet.role,
      rows: wallet.rows.map((row) => ({
        networkId: row.networkId,
        path: row.path,
        address1: row.address1,
        address20: row.address20,
        address50: row.address50,
      })),
    })),
  });
  return createHash('sha256').update(source).digest('hex');
}

export function createAddressVerificationGate({
  plan,
  bundle,
  summaries,
  verifiedAt = new Date().toISOString(),
}) {
  if (!plan || !Array.isArray(bundle?.wallets) || !bundle.wallets.length) {
    throw new Error('address verification gate requires wallets');
  }
  if (!Array.isArray(summaries) || summaries.length !== bundle.wallets.length) {
    throw new Error('address verification gate requires one summary per wallet');
  }
  for (const [index, item] of summaries.entries()) {
    const summary = item?.summary;
    if (String(item?.label) !== String(bundle.wallets[index].label)) {
      throw new Error(`address verification gate wallet order mismatch at ${index + 1}`);
    }
    if (!summary?.rows || !summary.total || summary.match !== summary.total) {
      throw new Error(`address verification gate did not pass for ${item?.label || 'wallet'}`);
    }
  }
  const totals = summaries.reduce((result, item) => ({
    rows: result.rows + item.summary.rows,
    total: result.total + item.summary.total,
    match: result.match + item.summary.match,
  }), { rows: 0, total: 0, match: 0 });

  return {
    version: 1,
    fingerprint: addressFingerprint(plan, bundle),
    verifiedAt,
    wallets: bundle.wallets.length,
    ...totals,
  };
}

function isValidGate(gate, plan, bundle) {
  if (gate?.version !== 1 || !gate.verifiedAt) return false;
  if (gate.fingerprint !== addressFingerprint(plan, bundle)) return false;
  const expectedRows = bundle.wallets.reduce((total, wallet) => total + wallet.rows.length, 0);
  const expectedTotal = expectedRows * 3;
  return gate.wallets === bundle.wallets.length
    && gate.rows === expectedRows
    && gate.total === expectedTotal
    && gate.match === expectedTotal;
}

export function writeAddressVerificationGate({
  plan,
  bundle,
  summaries,
  file = ADDRESS_VERIFICATION_GATE_FILE,
  verifiedAt,
}) {
  const gate = createAddressVerificationGate({ plan, bundle, summaries, verifiedAt });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(gate, null, 2)}\n`);
  return gate;
}

export function clearAddressVerificationGate({ file = ADDRESS_VERIFICATION_GATE_FILE } = {}) {
  rmSync(file, { force: true });
}

export function readAddressVerificationGate({ plan, bundle, file = ADDRESS_VERIFICATION_GATE_FILE }) {
  try {
    const gate = JSON.parse(readFileSync(file, 'utf8'));
    return isValidGate(gate, plan, bundle) ? gate : null;
  } catch {
    return null;
  }
}

export function requireAddressVerificationGate({ plan, bundle, file }) {
  const gate = readAddressVerificationGate({ plan, bundle, file });
  if (!gate) {
    throw new Error('本轮地址核对未通过或已过期，请先执行并全程通过 MNEMONIC-CHECK-002');
  }
  return `复用本轮 ${gate.match}/${gate.total} 条地址核对`;
}
