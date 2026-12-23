// Shared by Desktop preview and the controlled checks. Never convert money to Number.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import * as exact from '../generative/amounts.mjs';

export const defaultSeed = 20261221;

// Six decimal places are a legacy Cosmos default only.
export const {maxUnits, blocked} = exact;
export const toUnits = (text, decimals = 6) => exact.toUnits(text, decimals);
export const formatUnits = (units, decimals = 6) => exact.formatUnits(units, decimals);
export const assertAmount = (expected, actual, decimals = 6) => exact.assertAmount(expected, actual, decimals);

// The pilot covers same-asset fees only. Do not infer a fee policy from the tested Max.
export function reserveUnits(token, feeText, decimals = 6, terms = process.env.COSMOS_PREVIEW_TERMS) {
  let policy;
  try { policy = JSON.parse(terms || '{}')?.[token]; } catch { /* Unknown terms must block. */ }
  if (!policy || typeof policy.source !== 'string' || !policy.source.trim() ||
      policy.decimals !== decimals || typeof policy.ratio !== 'string' ||
      !/^[1-9]\d{0,2}(?:\.\d{1,12})?$/.test(policy.ratio)) {
    throw blocked('缺少当前资产已核实的精度、预留倍率和规则来源');
  }
  const digits = policy.ratio.split('.')[1]?.length ?? 0;
  const denominator = toUnits('1', digits);
  const numerator = toUnits(policy.ratio, digits) * toUnits(feeText, decimals);
  return (numerator + denominator - 1n) / denominator;
}

// Only use a separately observed balance and an independently verified reserve.
// An absent or rounded value must never be treated as a zero fee.
export function verifyPreview(row, { amount, balance, reserve, decimals = 6 }) {
  if (!row?.fee || !row.amount) throw blocked('缺少可核对的预览金额或网络费');
  toUnits(row.fee, decimals);
  if (amount === 'Max' && (balance == null || reserve == null)) {
    throw blocked('缺少本次扣费前余额或独立预留规则');
  }
  const expected = amount === 'Max' ? formatUnits(maxUnits(balance, reserve), decimals) : amount;
  assert.ok(toUnits(expected, decimals) > 0n, '零金额不能进入可确认状态');
  assertAmount(expected, row.amount, decimals);
}

// Bounded UI exploration. The caller performs mandatory boundary cases separately.
export function previewAmounts({ balance, reserve, decimals = 6, seed = defaultSeed }) {
  const max = maxUnits(balance, reserve);
  if (!max) return [];
  return [...new Set(fc.sample(fc.bigInt({ min: 1n, max }), { seed, numRuns: 5 }))]
    .map(value => formatUnits(value, decimals));
}

export function previewPaths(seed = defaultSeed) {
  // A fee choice is only valid in preview. Back must return to edit before previewing again.
  const path = fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()).map(([first, back, second]) =>
    ['preview', ...(first ? ['fee'] : []), ...(back ? ['back', 'preview'] : []),
      ...(back && second ? ['fee'] : []), 'cancel']);
  return [...new Set(fc.sample(path, { seed, numRuns: 8 }).map(p => p.join(',')))]
    .slice(0, 3).map(p => p.split(','));
}
