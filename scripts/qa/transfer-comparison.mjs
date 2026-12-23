// Diagnostic comparisons only. The ordinary runner must never import these
// probes. Keep old checks, synthetic mutations and normal runs separate.
import fc from 'fast-check';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { verifyReceipt } from '../../src/tests/shared/transfer/generative/receipt.mjs';
import { createForm } from './transfer-offline-form.mjs';
import { checkRejection } from '../../src/tests/shared/transfer/generative/model.mjs';
import { exercise } from './transfer-controlled.mjs';
import { profiles } from './transfer-profiles.mjs';
import { probeLegacy } from './transfer-legacy-probe.mjs';

const profile = id => profiles.find(t => t.id === id);

function compare(snapshot, check) {
  const {valid, ...input} = snapshot;
  try {
    check();
    return {...input, oldAccepted:valid, accepted:true};
  } catch (error) {
    if (error.blocked || !['Error','AssertionError'].includes(error.name)) throw error;
    return {...input, oldAccepted:valid, accepted:false, detail:error.message};
  }
}

export async function compareChecks() {
  const old = await probeLegacy();
  const amounts = old.amounts.map(a => compare(a, () => {
    // EVM-002 uses a known synthetic upper limit of 1 BNB solely as a
    // positive control for the amount assertion, never as a fee policy.
    const t = profile(a.id === 'EVM-002' ? 'EVM-001' : a.id);
    const quote = a.id === 'TRON-002' ? '0.001' : a.probe === 'feeOnly' ? '0.000001' : '0.003';
    const {networkId, assetId, token, feeAssetId, feeToken, from, to} = t;
    verifyReceipt({networkId, assetId, token, feeAssetId, feeToken, from, to, amount:a.actual, fee:a.fee},
      {...t, amount:a.expected, expectedMax:10n ** 18n, fee:quote});
  }));
  const invalid = old.invalid.map(a => compare(a, () =>
    checkRejection({value:'0', zero:a.textMatched, insufficient:false, disabled:a.disabled}, 'zero', '0')));
  const excess = old.excess.map(a => compare(a, () =>
    checkRejection({value:'999999', zero:false, insufficient:true, disabled:a.disabled}, 'excess', '999999')));
  return {scope:old.scope, amounts, invalid, excess};
}

// Each mutation must fire once and fail at its own observation, before
// the final evidence audit. New fixed-only coverage is not the old runner.
export const mutants = [
  ['EVM-001','feeOnly','fixed'], ['EVM-007','zero','fixed'],
  ['EVM-003','enabled','fixed'], ['EVM-004','zeroHint','fixed'],
  ['TRON-002','fiatDrift','fixed'], ['EVM-001','lateQuote','fixed'],
  ['EVM-001','stale','generated'], ['EVM-007','pasteLoss','generated'],
  ['EVM-003','offByOne','generated'], ['EVM-004','staleHint','generated'],
  ['EVM-004','wrongNetwork','generated'], ['EVM-004','wrongAsset','generated'],
  ['TRON-002','residue','generated'], ['TRON-002','clearResidue','generated'],
  ['TRON-003','zeroAgain','generated'], ['TRON-003','restore','cleanup'],
];

export async function compareFaults(dom) {
  const rows = [];
  for (const [id, fault, expected] of mutants) {
    const r = await exercise(profile(id), {dom, fault});
    const {fixed, generation} = r.context;
    rows.push({id, fault, expected, layer:r.layer, status:r.status, firstFailure:r.firstFailure,
      cleanup:r.cleanup, stats:r.stats, seed:generation.randomSeed, rowSeed:generation.rowSeed,
      path:generation.counterexamplePath, trace:(fixed.completed ? generation : fixed).samples.at(-1)});
  }
  return rows;
}

// Minimize only a standalone synthetic paste example. Each trial starts
// with an empty in-memory form. Never shrink a command on a live session.
export function minimizePaste(seed = 20261221) {
  const t = profile('EVM-007');
  const draw = fc.bigInt({min:1n, max:toUnits(t.ceiling, t.decimals)-1n});
  const text = n => formatUnits(n, t.decimals);
  function trial(n) {
    const d = createForm(t, {fault:'pasteLoss'});
    try {
      d.open();
      return d.enter(text(n), 'paste').value;
    } finally {
      d.close();
    }
  }
  class PasteLoss extends Error {}
  let original;
  const prop = fc.property(draw, n => {
    if (trial(n) !== text(n)) {
      original ??= text(n);
      throw new PasteLoss();
    }
  });
  const result = fc.check(prop, {seed, numRuns:32});
  if (!(result.errorInstance instanceof PasteLoss)) throw result.errorInstance ?? Error('未复现粘贴丢失一个单位');
  const path = result.counterexamplePath;
  const replay = fc.check(prop, {seed, path, endOnFailure:true});
  const [n] = result.counterexample;
  if (!(replay.errorInstance instanceof PasteLoss) || replay.counterexample?.[0] !== n)
    throw Error('反例重放不一致');
  return {id:t.id, version:fc.__version, seed, path, shrinks:result.numShrinks,
    original, minimal:text(n), observed:trial(n)};
}
