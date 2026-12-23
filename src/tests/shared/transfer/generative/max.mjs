// The reference is built exclusively from the scenario and commanded
// snapshot. Never infer a reserve or a maximum from the form under test.
import { formatUnits, maxUnits, toUnits } from './amounts.mjs';
import { requireSample, verify } from './model.mjs';
import { verifyReceipt } from './receipt.mjs';

function units(value, positive = false) {
  requireSample(typeof value === 'string' && /^(0|[1-9]\d{0,59})$/.test(value) &&
    (!positive || value !== '0'), '缺失或无效的最小单位数据');
  return BigInt(value);
}
const positive = value => units(value,true);

function charge(t,q) {
  let fee;
  switch (t.policy) {
    case 'reserve': {
      fee = positive(q.fee);
      const n = positive(t.numerator), d = positive(t.denominator);
      requireSample(n >= d, '预留不足以支付报价');
      return {fee,reserve:(fee*n + d - 1n)/d};
    }
    case 'gas':
      fee = positive(q.gasLimit)*positive(q.gasPrice);
      break;
    case 'cap':
      fee = positive(q.gasLimit)*(positive(q.base)+units(q.tip));
      break;
    case 'split':
      fee = units(q.l1)+positive(q.l2);
      break;
    case 'inclusive':
      fee = positive(q.total);
      requireSample(fee >= units(q.l1),'包含数据费的总报价无效');
      break;
    case 'resource': {
      requireSample(typeof q.activated === 'boolean','缺少激活状态');
      const gap = maxUnits(positive(q.bandwidth),units(q.covered));
      const activation = positive(q.activation);
      fee = gap*positive(q.unitPrice) + (q.activated ? 0n : activation);
      break;
    }
    default: requireSample(false,'未配置费用规则');
  }
  return {fee,reserve:fee};
}

export function maxReference(t,snapshot) {
  const {balance,gas,quote:q} = snapshot ?? {};
  const separate = t.assetId !== t.feeAssetId;
  requireSample(t.source === 'synthetic' && t.amount === 'Max' &&
    [t.networkId,t.assetId,t.feeAssetId,t.token,t.feeToken,t.from,t.ruleVersion,q?.to]
      .every(v=>typeof v === 'string' && v.trim() && v === v.trim()) &&
    q.to !== t.from && Number.isSafeInteger(q.version) && q.version>0 &&
    [t.decimals,t.feeDecimals].every(v=>Number.isInteger(v) && v>=0 && v<=36) &&
    (separate ? t.feeMode === 'separate' :
      t.feeMode === 'native' && balance === gas && t.token === t.feeToken && t.decimals === t.feeDecimals),
  '缺少独立报价、身份、精度或付费资产配置冲突');
  const principal = units(balance), funds = units(gas), step = positive(t.step);
  const {fee,reserve} = charge(t,q);
  const available = separate ? principal : maxUnits(principal,reserve);
  const maximum = available - available % step;
  const short = separate && funds < reserve;
  return {fee,reserve,step,maximum,short,separate,balance:principal,gas:funds};
}

export function checkMaxReceipt(t,snapshot,actual,manual) {
  const ref = maxReference(t,snapshot);
  const amount = manual === undefined ? ref.maximum : toUnits(manual,t.decimals);
  verify(!ref.short && amount > 0n && amount <= ref.maximum && amount % ref.step === 0n,
    '费用不足、非正或超过可转上限时出现预览');
  return verifyReceipt(actual,{
    ...t,to:snapshot.quote.to,amount:manual ?? 'Max',expectedMax:ref.maximum,
    fee:formatUnits(ref.fee,t.feeDecimals),
    allowZeroFee:t.policy === 'resource' && ref.fee === 0n,
  });
}
