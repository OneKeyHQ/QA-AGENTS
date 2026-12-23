// Passive reader for normalized offline DOM snapshots. Network/asset IDs
// must be supplied by the observed fields, never inferred from a ticker.
import { assertAmount, blocked, formatUnits, toUnits } from './amounts.mjs';

const fields = { networkId:'网络', assetId:'资产', token:'币种',
  feeAssetId:'费用资产', feeToken:'费用币种', from:'付款人', to:'收款人' };

function identity(value, label) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || /…|\.\.\.|\*/.test(value))
    throw blocked(label+'标识缺失或显示不完整');
  return value;
}

// jsdom has no layout. Inspect computed styles on the field and its ancestors
// and cache only for this one read, since cancellation may replace the form.
function fieldReader(root) {
  if (!root?.querySelectorAll || !root.isConnected) throw blocked('缺少有效的预览容器');
  const cache = new Map();
  function visible(node) {
    if (!node) return true;
    if (cache.has(node)) return cache.get(node);
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    const shown = style && !node.matches('[hidden],[inert],[aria-hidden="true"]') &&
      style.display !== 'none' && !['hidden','collapse'].includes(style.visibility) &&
      style.opacity !== '0' && visible(node.parentElement);
    cache.set(node,shown);
    return shown;
  }
  function text(node) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || !visible(node)) return '';
    return [...node.childNodes].map(text).join('');
  }
  return key=>{
    const rows = [...root.querySelectorAll('[data-preview="'+key+'"]')].filter(visible);
    if (rows.length !== 1 || rows[0].querySelector('[data-preview]'))
      throw blocked('预览字段缺失、重复或嵌套 '+key);
    const value = text(rows[0]).trim();
    if (!value) throw blocked('预览字段为空 '+key);
    return {value, data:rows[0].dataset};
  };
}

function parseRow({value,data}, outgoing) {
  const match = /^([+−-]?)(\d+(?:\.\d+)?)\s+([^\s]+)$/u.exec(value);
  if (!match) throw blocked('预览行缺少完整的十进制金额或币种');
  const [,sign,amount,symbol] = match;
  if (outgoing && sign !== '-' && sign !== '−') throw Error('预览转出方向错误');
  if (!outgoing && sign) throw Error('网络费用方向错误');
  return {assetId:identity(data.assetId,'资产'),token:identity(symbol,'币种'),amount};
}

export function readPreview(root) {
  const read = fieldReader(root);
  const network = read('network');
  const principal = parseRow(read('amount'),true);
  const charge = parseRow(read('fee'),false);
  return {
    networkId:identity(network.data.networkId,'网络'),
    from:identity(read('from').value,'付款人'), to:identity(read('to').value,'收款人'),
    ...principal, feeAssetId:charge.assetId, feeToken:charge.token, fee:charge.amount,
  };
}

function referenceUnits(text, decimals) {
  try { return toUnits(text,decimals); }
  catch { throw blocked('缺少可核实的独立金额或报价'); }
}

function observedUnits(text, decimals, label) {
  if (typeof text !== 'string' || text.length > 120) throw blocked(label+'金额不可核实');
  if (/^[+−-]/.test(text)) throw Error(label+'方向错误');
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw blocked(label+'金额不完整');
  // A fully readable value with a non-zero subunit is a precision mismatch.
  return toUnits(text,decimals);
}

export function verifyReceipt(actual, expected) {
  for (const [key,label] of Object.entries(fields)) {
    if (identity(actual?.[key],label) !== identity(expected?.[key],label))
      throw Error('预览'+label+'与独立预期不一致');
  }
  if (actual.from === actual.to) throw Error('收付账户相同');
  const {decimals,feeDecimals,expectedMax,allowZeroFee,feeMode} = expected;
  if (![decimals,feeDecimals].every(d=>Number.isInteger(d) && d>=0 && d<=36))
    throw blocked('缺少原币或费用精度');
  if (expected.assetId === expected.feeAssetId && decimals !== feeDecimals)
    throw blocked('同一资产的转出精度与费用精度冲突');
  const target = expected.amount === 'Max' ? expectedMax : referenceUnits(expected.amount,decimals);
  if (typeof target !== 'bigint' || target<=0n) throw blocked('缺少独立核实的正数转出量');
  const amount = observedUnits(actual.amount,decimals,'转出');
  if (amount !== target) assertAmount(formatUnits(target,decimals),actual.amount,decimals);

  const fee = observedUnits(actual.fee,feeDecimals,'网络费用');
  const quote = expected.fee === undefined ? undefined : referenceUnits(expected.fee,feeDecimals);
  if (quote !== undefined && quote !== fee) throw Error('预览网络费用与独立报价不一致');
  if (fee === 0n && !(allowZeroFee === true && typeof feeMode === 'string' && feeMode.trim()))
    throw blocked('零费用缺少已核实的付费规则');
  return actual;
}
