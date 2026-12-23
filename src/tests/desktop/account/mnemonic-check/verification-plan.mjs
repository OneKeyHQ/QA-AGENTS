import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRows, loadSamples } from './rows.mjs';

export const VERIFICATION_SCOPES = ['random', 'standard', 'all'];
export const MNEMONIC_LABELS = ['12', '15', '18', '21', '24'];
export const FALLBACK_LABELS = ['12', '24'];
export const VERIFICATION_PLAN_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../shared/results/mnemonic-check/verification-plan.json',
);

function pick(items, random) {
  return items[Math.min(items.length - 1, Math.floor(random() * items.length))];
}

function validateLabel(label, allowed, name) {
  if (!allowed.includes(label)) {
    throw new Error(`unsupported ${name}: ${label}`);
  }
  return label;
}

export function createVerificationPlan({
  scope = 'random',
  mainLabel,
  fallbackLabel,
  random = Math.random,
} = {}) {
  validateLabel(scope, VERIFICATION_SCOPES, 'mnemonic check scope');
  if (scope === 'standard') {
    return {
      version: 1,
      scope,
      mainLabels: ['12', '24'],
      fallbackLabel: null,
    };
  }
  if (scope === 'all') {
    return {
      version: 1,
      scope,
      mainLabels: [...MNEMONIC_LABELS],
      fallbackLabel: null,
    };
  }

  const selectedMain = validateLabel(
    mainLabel || pick(MNEMONIC_LABELS, random),
    MNEMONIC_LABELS,
    'mnemonic length',
  );
  const needsFallback = !FALLBACK_LABELS.includes(selectedMain);
  const selectedFallback = needsFallback
    ? validateLabel(
      fallbackLabel || pick(FALLBACK_LABELS, random),
      FALLBACK_LABELS,
      'fallback mnemonic length',
    )
    : null;
  return {
    version: 1,
    scope,
    mainLabels: [selectedMain],
    fallbackLabel: selectedFallback,
  };
}

function isValidPlan(plan) {
  return plan?.version === 1
    && VERIFICATION_SCOPES.includes(plan.scope)
    && Array.isArray(plan.mainLabels)
    && plan.mainLabels.length > 0
    && plan.mainLabels.every((label) => MNEMONIC_LABELS.includes(label))
    && new Set(plan.mainLabels).size === plan.mainLabels.length
    && (plan.fallbackLabel === null
      || (FALLBACK_LABELS.includes(plan.fallbackLabel)
        && plan.scope === 'random'
        && plan.mainLabels.length === 1
        && !FALLBACK_LABELS.includes(plan.mainLabels[0])));
}

function readSavedPlan(file) {
  try {
    const plan = JSON.parse(readFileSync(file, 'utf8'));
    return isValidPlan(plan) ? plan : null;
  } catch {
    return null;
  }
}

function planMatchesEnvironment(plan, env) {
  const scope = env.MNEMONIC_CHECK_SCOPE;
  const mainLabel = env.MNEMONIC_CHECK_SAMPLE;
  const fallbackLabel = env.MNEMONIC_CHECK_FALLBACK_SAMPLE;
  if (scope && plan.scope !== scope) return false;
  if (!scope && !mainLabel && !fallbackLabel) return true;
  if (mainLabel && (plan.mainLabels.length !== 1 || plan.mainLabels[0] !== mainLabel)) return false;
  if (fallbackLabel && plan.fallbackLabel !== fallbackLabel) return false;
  return true;
}

export function loadOrCreateVerificationPlan({
  refresh = false,
  env = process.env,
  file = VERIFICATION_PLAN_FILE,
  random = Math.random,
} = {}) {
  const saved = refresh ? null : readSavedPlan(file);
  if (saved && planMatchesEnvironment(saved, env)) return saved;

  const plan = createVerificationPlan({
    scope: env.MNEMONIC_CHECK_SCOPE || 'random',
    mainLabel: env.MNEMONIC_CHECK_SAMPLE || undefined,
    fallbackLabel: env.MNEMONIC_CHECK_FALLBACK_SAMPLE || undefined,
    random,
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(plan, null, 2)}\n`);
  return plan;
}

export function buildVerificationWallets(plan) {
  if (!isValidPlan(plan)) throw new Error('invalid verification plan');
  const samples = new Map(loadSamples().map((sample) => [String(sample.wordCount), sample]));
  const walletFromSample = (label, role) => {
    const sample = samples.get(label);
    if (!sample) throw new Error(`missing mnemonic sample for ${label}`);
    return {
      id: sample.id,
      label,
      name: label,
      phrase: sample.mnemonic,
      role,
      stepLabel: role === 'fallback' ? `${label} 位（递补）` : `${label} 位`,
      rows: loadRows(label),
    };
  };

  const mainWallets = plan.mainLabels.map((label) => walletFromSample(label, 'main'));
  const fallbackWallets = [];
  if (plan.fallbackLabel) {
    const mainNetworkIds = new Set(mainWallets.flatMap((wallet) => (
      wallet.rows.map((row) => row.networkId)
    )));
    const fallbackWallet = walletFromSample(plan.fallbackLabel, 'fallback');
    fallbackWallet.rows = fallbackWallet.rows.filter((row) => !mainNetworkIds.has(row.networkId));
    if (!fallbackWallet.rows.length) {
      throw new Error(`fallback wallet ${plan.fallbackLabel} has no supplemental rows`);
    }
    fallbackWallets.push(fallbackWallet);
  }

  return {
    mainWallets,
    fallbackWallets,
    wallets: [...mainWallets, ...fallbackWallets],
  };
}

export function verificationPlanSummary(plan) {
  const main = plan.mainLabels.map((label) => `${label} 位`).join('、');
  return plan.fallbackLabel
    ? `主样本 ${main}，递补 ${plan.fallbackLabel} 位`
    : `主样本 ${main}`;
}
