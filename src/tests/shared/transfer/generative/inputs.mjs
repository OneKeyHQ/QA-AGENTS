// No page, environment or wallet imports. The schedule guarantees the
// important transitions even in a two-draw run. Data and extra edits vary.
import fc from 'fast-check';
import { blocked, decimal, formatUnits, toUnits } from './amounts.mjs';
import { requireSample } from './model.mjs';
import { adjacentAmounts, back, cancel, delta, flag, mode, open, show } from './plans.mjs';

export function scenarioSeed(seed, {id, scenarioVersion, ruleVersion}) {
  requireSample(Number.isInteger(seed) && (seed | 0) === seed, '随机种子须是 32 位有符号整数');
  let hash = seed;
  for (const ch of [id, scenarioVersion, ruleVersion].join('/'))
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return hash;
}

export function limits(t) {
  try {
    const units = value => toUnits(value, t.decimals);
    const available = units(t.available);
    const ceiling = units(t.ceiling);
    const step = BigInt(t.step);
    const gas = toUnits(t.feeBalance, t.feeDecimals);
    const fee = toUnits(t.fee, t.feeDecimals);
    const shared = t.assetId === t.feeAssetId;
    const anchor = t.verifyFiat ? units(t.amount) : undefined;
    const validFee = shared
      ? t.feeMode === 'native' && t.decimals === t.feeDecimals && t.token === t.feeToken &&
        gas === available && ceiling + fee <= available
      : t.feeMode === 'separate' && ceiling <= available;
    if (t.verifyFiat) decimal(t.price);
    requireSample(t.source === 'synthetic' && t.from !== t.to &&
      ['networkId','assetId','feeAssetId','token','feeToken','from','to','ruleVersion','id']
        .every(key => typeof t[key] === 'string' && t[key].trim()) &&
      ['pair','unit','zero','repair'].includes(t.scenario) &&
      t.verifyFiat === ['pair','unit'].includes(t.scenario) &&
      typeof t.step === 'string' && /^[1-9]\d*$/.test(t.step) && available % step === 0n &&
      ceiling > 4n * step && Number.isInteger(t.scenarioVersion) && t.scenarioVersion > 0 &&
      (t.scenario !== 'zero' || t.amount === '0') &&
      validFee && fee > 0n && gas >= fee &&
      (!t.verifyFiat || (anchor > 0n && anchor % step === 0n && anchor + step < ceiling)) &&
      (t.scenario !== 'unit' || anchor === step), '输入范围、资产、步长或费用规则不完整');
    return { available, ceiling, step, anchor };
  } catch (error) {
    if (error.blocked) throw error;
    throw blocked('缺少可核实的完整余额、报价、精度、步长或固定金额');
  }
}

const invalid = (kind, literal) => ({op:'invalid', kind, literal});
const empty = invalid('empty');
const zero = invalid('zero');
const excess = extra => ({op:'invalid', kind:'excess', extra});
const other = method => method === 'paste' ? 'type' : 'paste';
const roundTrip = (value, method, fiat) => fiat
  ? [{op:'enter', value, mode:method}, {op:'fiat'}, {op:'preview'}]
  : show(value,method);

export function fixedInputs(t) {
  if (t.scenario === 'repair') return [
    open(), invalid('minus','-5'), zero, invalid('excess','999999'), cancel,
  ];
  if (t.scenario === 'zero') return [open(), zero, cancel];
  return [open(), ...roundTrip(t.amount,'type',t.verifyFiat), cancel];
}

export function inputPlans(t) {
  return amountPaths(t, limits(t));
}

// Both callers validate their own source of limits before generating commands.
export function amountPaths(t, {ceiling, step, anchor, min=3n}) {
  const visit = (value,method) => roundTrip(value,method,t.verifyFiat);
  // Mix dust with amounts drawn from the full permitted interval. In
  // particular, 18-decimal assets should not get only near-zero values.
  const amount = fc.oneof(adjacentAmounts(ceiling, {step,min,cap:min>=10000n?min+9999n:10000n}),
    adjacentAmounts(ceiling, {step,min, cap:ceiling / step}));
  const text = n => formatUnits(n, t.decimals);
  const arbitrary = fc.record({index:amount, extra:delta, method:mode, repeat:flag, places:fc.integer({
    min:1, max:Math.max(1, Math.min(8, t.decimals)),
  })});
  function select({index, extra, method, repeat, places}, round) {
    const a = index * step;
    const b = a + step;
    const retry = repeat ? [back, empty, ...show(text(a), other(method))] : [];
    const decimalZero = invalid('zero', '0.' + '0'.repeat(places));
    switch (t.scenario) {
      case 'pair':
      case 'unit': {
        // The original and its neighbour are mandatory. Also return to A
        // via paste, then try a random amount independent of that anchor.
        if (!round) return [
          open(), ...visit(text(anchor),'type'), back, empty,
          ...visit(text(anchor + step),'paste'), back,
          ...visit(text(anchor),'paste'), back, ...(repeat ? [empty] : []),
          ...visit(text(a),method), cancel,
        ];
        return [open(), ...visit(text(b),method), cancel, open(),
          ...visit(text(a),other(method)), cancel];
      }
      case 'repair':
        return [open(), zero, round ? invalid('minus') : excess(1),
          ...show(text(a), method), back, empty, excess(extra),
          ...(repeat ? [decimalZero] : []), ...show(text(b), other(method)), cancel];
      case 'zero':
        return [open(), zero, ...show(text(a), method), back, decimalZero,
          empty, ...show(text(b), other(method)), ...retry, cancel, open(),
          ...show(text(a), other(method)), cancel];
      default: throw blocked('没有此场景的输入模型');
    }
  }
  return {arbitrary, select};
}
