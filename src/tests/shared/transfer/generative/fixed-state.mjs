// Independent reference for a manually entered transfer. The selected
// amount survives a fresh quote, even if the new quote makes it invalid.
import { isDeepStrictEqual } from 'node:util';
import { blocked, fiatExpectation, maxUnits, toUnits } from './amounts.mjs';
import { verifyRecipient } from './recipient.mjs';
import { verifyReceipt } from './receipt.mjs';
import { requireSample, verify } from './model.mjs';

export function fixedLimits(t,s) {
  try {
    const separate = t.assetId !== t.feeAssetId;
    requireSample(t.source === 'synthetic' && t.from !== t.to &&
      [t.networkId,t.assetId,t.feeAssetId,t.token,t.feeToken,t.from,t.to,t.ruleVersion]
        .every(v=>typeof v === 'string' && v.trim()) &&
      [t.step,t.minimum].every(x=>typeof x === 'string' && /^[1-9]\d{0,35}$/.test(x)) &&
      (t.chain === 'cosmos' ? /^[a-z]+$/.test(t.prefix ?? '') && t.memoLimit === 512 :
        t.chain === 'evm' && t.memoLimit === 0) &&
      Number.isSafeInteger(s?.version) && s.version > 0,'定额样本缺少身份、步长、地址或报价版本');
    const step = BigInt(t.step), minimum = BigInt(t.minimum);
    const balance = toUnits(s.balance,t.decimals), gas = toUnits(s.gas,t.feeDecimals);
    const fee = toUnits(s.fee,t.feeDecimals);
    requireSample(minimum%step === 0n && fee > 0n && (separate ? t.feeMode === 'separate' :
      t.feeMode === 'native' && balance === gas && t.decimals === t.feeDecimals && t.token === t.feeToken),
    '定额步长、付费币或预留条件不一致');
    const net = separate ? balance : maxUnits(balance,fee);
    return {balance,gas,fee,minimum,step,separate,maximum:net-net%step,short:separate && gas < fee};
  } catch (error) {
    if (error.blocked) throw error;
    throw blocked('定额样本缺少可核实的余额、费用或资产精度');
  }
}

export function fixedIssues(t,s,{value,to,memo,pending}) {
  const {maximum,minimum,step,short} = fixedLimits(t,s);
  const issues = [];
  if (!to) issues.push('address');
  if (Buffer.byteLength(memo,'utf8') > t.memoLimit) issues.push('memo');
  if (pending) issues.push('pending');
  if (!value) issues.push('empty');
  else {
    let n;
    try { n = toUnits(value,t.decimals); } catch { n = null; }
    if (n === null || n%step) issues.push('precision');
    else if (!n) issues.push('zero');
    else if (n < minimum) issues.push('minimum');
    else if (n > maximum) issues.push('excess');
  }
  if (short) issues.push('fee');
  return issues;
}

export const initial = () => ({screen:'home'});
const edit = ['switch','address','memo','erase','enter','balance','request','resolve','fiat','preview'];
export function canApply(m,cmd) {
  const ok = cmd.op === 'open' ? m.screen === 'home' :
    cmd.op === 'cancel' ? ['edit','preview'].includes(m.screen) :
    cmd.op === 'back' ? m.screen === 'preview' : m.screen === 'edit' && edit.includes(cmd.op);
  verify(ok,'非法定额操作 ' + m.screen + ' → ' + cmd.op);
  return true;
}

export function advance(m,cmd,origin) {
  canApply(m,cmd);
  switch (cmd.op) {
    case 'open':
    case 'switch': {
      const t = cmd.op === 'open' ? origin : cmd.target;
      if (cmd.op === 'switch') verify(t.networkId !== m.t.networkId &&
        (m.t.peer === t.id || t.peer === m.t.id),'非配对网络切换');
      Object.assign(m,{screen:'edit',t,s:cmd.snapshot,address:'',to:null,memo:'',value:'',pending:null});
      break;
    }
    case 'address':
      m.address = cmd.value;
      m.to = cmd.normalized;
      break;
    case 'memo':
      verify(m.t.memoLimit,'不支持备注');
      m.memo = cmd.value;
      break;
    case 'erase':
      // The generator appended one known cluster. The editor must determine
      // its own deletion boundary without seeing that annotation.
      verify(cmd.suffix && m.memo.endsWith(cmd.suffix),'缺少完整的待删除字符');
      m.memo = m.memo.slice(0,-cmd.suffix.length);
      break;
    case 'enter': m.value = cmd.value; break;
    case 'fiat': verify(!m.issues.length,'不可用金额不能换算法币'); break;
    case 'balance': m.s = {...m.s,balance:cmd.balance,gas:cmd.gas}; break;
    case 'request':
      verify(cmd.version > (m.pending ?? m.s).version,'报价版本必须递增');
      fixedLimits(m.t,{...m.s,fee:cmd.fee,version:cmd.version});
      m.pending = {fee:cmd.fee,version:cmd.version};
      break;
    case 'resolve':
      if (cmd.version === m.pending?.version) {
        m.s = {...m.s,...m.pending};
        m.pending = null;
      }
      break;
    case 'preview':
      if (!m.issues.length) m.screen = 'preview';
      break;
    case 'back': m.screen = 'edit'; break;
    case 'cancel':
      m.screen = 'home';
      m.pending = null;
      return;
  }
  m.issues = fixedIssues(m.t,m.s,m);
}

function matches(actual,expected) {
  for (const [key,value] of Object.entries(expected)) {
    requireSample(actual && Object.hasOwn(actual,key) && actual[key] !== undefined &&
      (value === null || actual[key] !== null),'缺少定额读数 ' + key);
    verify(isDeepStrictEqual(actual[key],value),key+' 预期 '+JSON.stringify(value)+'，实际 '+JSON.stringify(actual[key]));
  }
}

export function observe(m,cmd,actual) {
  const {screen,t,s,address,to,memo,value,issues} = m;
  matches(actual,{screen,balance:s.balance,gas:s.gas});
  if (screen !== 'preview') verify(!Object.hasOwn(actual,'receipt'),'未进入预览时出现残留读数');
  if (screen === 'home') {
    matches(actual,{submitted:false,history:0,previewOpen:false});
    return;
  }
  matches(actual,{networkId:t.networkId,assetId:t.assetId,from:t.from,fee:s.fee,version:s.version,
    pending:Boolean(m.pending),address,to,memo,memoVisible:t.memoLimit>0,bytes:Buffer.byteLength(memo),
    value,issues,disabled:issues.length>0});
  if (cmd.op === 'fiat') {
    const {exact,small,display} = fiatExpectation(value,{price:t.price,currency:'USD',decimals:2});
    const estimate = (small ? '<' : '') + '$' + display/100n + '.' + String(display%100n).padStart(2,'0');
    matches(actual.fiat,{value,converted:exact,estimate});
  }
  if (screen === 'preview') {
    verifyRecipient(actual.receipt,{from:t.from,to,memo});
    verifyReceipt(actual.receipt,{...t,to,amount:value,fee:s.fee});
  }
}
