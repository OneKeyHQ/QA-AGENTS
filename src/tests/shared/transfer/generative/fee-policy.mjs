// Reference calculations use only configured rules and independent snapshots.
// Units for resources and prices are integers. Only the final fee is formatted.
import { blocked, formatUnits, maxUnits, toUnits } from './amounts.mjs';
import { requireSample } from './model.mjs';

function units(text,positive=false) {
  requireSample(typeof text === 'string' && /^(0|[1-9]\d{0,39})$/.test(text) &&
    (!positive || text !== '0'),'资源用量、可用量或单价缺失');
  return BigInt(text);
}

function amount(text,d) {
  try { return toUnits(text,d); }
  catch { throw blocked('缺少可核实的金额、精度、余额或独立报价'); }
}

export function sponsorship(t,value,used) {
  requireSample(typeof value === 'bigint' && value >= 0n,'金额应按最小单位提供');
  if (t.policy === 'always') return value > 0n;
  requireSample(t.policy === 'quota' && Number.isSafeInteger(t.limit) && t.limit > 0 &&
    Number.isSafeInteger(used) && used >= 0,'缺少有效的赞助额度配置或账户用量');
  const threshold = amount(t.threshold,t.decimals);
  requireSample(threshold>0n && threshold%units(t.step,true)===0n,'免 Gas 门槛与输入步长不符');
  return value > threshold && used < t.limit;
}

export function resourceCharge(quote) {
  let cost = 0n;
  const resources = {};
  for (const key of ['energy','bandwidth']) {
    const row = quote?.[key];
    const demand = units(row?.required,true), available = units(row?.available);
    const deficit = maxUnits(demand,available);
    cost += deficit*units(row?.rate,true);
    resources[key] = {required:row.required,covered:String(demand-deficit),
      deficit:String(deficit),rate:row.rate};
  }
  return {cost,resources};
}

export function feeReference(t,s) {
  const q = s?.quote;
  requireSample(t.source === 'synthetic' && t.assetId !== t.feeAssetId &&
    [t.networkId,t.assetId,t.token,t.feeAssetId,t.feeToken,t.ruleVersion,s?.day,s?.from,s?.to]
      .every(v=>typeof v === 'string' && v.trim() && v === v.trim()) &&
    s.from !== s.to && Number.isSafeInteger(s.used) && s.used>=0 &&
    Number.isSafeInteger(q?.version) && q.version>0,'缺少独立身份、用量、日期或版本');
  const principal = amount(s.value,t.decimals);
  const balance = amount(s.balance,t.decimals), gas = amount(s.gas,t.feeDecimals);
  requireSample(principal%units(t.step,true)===0n,'金额与输入步长冲突');
  const issues = principal === 0n ? ['zero'] : principal>balance ? ['excess'] : [];
  let cost, resources = null, sponsored = false;
  if (t.policy === 'resources') {
    requireSample(!Object.hasOwn(q,'baseFee'),'资源报价不可叠加第二份基础费用');
    ({cost,resources} = resourceCharge(q));
  } else {
    const full = amount(q.baseFee,t.feeDecimals);
    requireSample(full>0n && !('energy' in q) && !('bandwidth' in q),'缺少正常费用或报价类型冲突');
    sponsored = sponsorship(t,principal,s.used) && issues.length===0;
    cost = sponsored ? 0n : full;
  }
  if (!issues.length && gas<cost) issues.push('fee');
  return {fee:formatUnits(cost,t.feeDecimals),sponsored,resources,issues};
}
