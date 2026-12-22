import { isDeepStrictEqual } from 'node:util';
import { fiatExpectation, formatUnits, toUnits } from './amounts.mjs';
import { checkMaxReceipt, maxReference } from './max.mjs';
import { requireSample, verify } from './model.mjs';

export const initialMax = () => ({screen:'home'});
const screens = {open:['home'],back:['preview'],cancel:['edit','preview']};
const actions = ['switch','max','enter','fiat','balance','request','discard','resolve','preview'];

export function canApply(m,cmd) {
  verify(Object.hasOwn(screens,cmd.op) ? screens[cmd.op].includes(m.screen) :
    actions.includes(cmd.op) && m.screen === 'edit','非法 Max 操作 ' + m.screen + ' → ' + cmd.op);
  return true;
}

function reason(m,ref) {
  if (m.pending) return 'pending';
  if (!m.value) return 'empty';
  if (ref.short) return 'fee';
  const amount = toUnits(m.value,m.t.decimals);
  if (!amount || !ref.maximum) return 'zero';
  return amount > ref.maximum || amount % ref.step ? 'excess' : '';
}

// Only commanded inputs affect the reference. A stale result has no effect,
// even after a discard, network switch, cancellation or a new draft.
export function advanceMax(m,cmd,initial) {
  canApply(m,cmd);
  switch (cmd.op) {
    case 'open':
      Object.assign(m,{screen:'edit',t:initial,s:cmd.snapshot,selected:false,value:'',pending:null});
      break;
    case 'switch':
      verify(m.t.peer === cmd.target.id && m.t.networkId !== cmd.target.networkId &&
        m.t.token === cmd.target.token && m.selected,'切换网络或资产的前提不符');
      Object.assign(m,{t:cmd.target,s:cmd.snapshot,pending:null});
      break;
    case 'request':
      verify(cmd.quote.version > (m.pending ?? m.s.quote).version,'报价版本未递增');
      maxReference(m.t,{...m.s,quote:cmd.quote});
      m.pending = cmd.quote;
      break;
    case 'resolve':
      if (m.pending?.version === cmd.version) {
        m.s = {...m.s,quote:m.pending};
        m.pending = null;
      }
      break;
    case 'discard':
      verify(m.pending,'没有待放弃的修改');
      m.pending = null;
      break;
    case 'balance':
      if (!cmd.networkId || cmd.networkId === m.t.networkId) m.s = {...m.s,balance:cmd.balance,gas:cmd.gas};
      break;
    case 'max':
      m.selected = true;
      break;
    case 'enter':
      m.selected = false;
      m.value = cmd.value;
      break;
    case 'fiat':
      verify(!m.reason && m.selected,'法币往返缺少有效 Max');
      break;
    case 'preview':
      if (!m.reason) m.screen = 'preview';
      break;
    case 'back':
      m.screen = 'edit';
      break;
    case 'cancel':
      m.screen = 'home';
      m.pending = null;
      return;
  }
  const ref = maxReference(m.t,m.s);
  if (m.selected) m.value = formatUnits(ref.maximum,m.t.decimals);
  m.reason = reason(m,ref);
}

function matches(actual,fields) {
  for (const [key,value] of Object.entries(fields)) {
    requireSample(actual?.[key] != null,'缺少 Max 读数 ' + key);
    verify(isDeepStrictEqual(actual[key],value),
      key + ' 预期 ' + JSON.stringify(value) + '，实际 ' + JSON.stringify(actual[key]));
  }
}

export function observeMax(m,cmd,actual) {
  const {t,s,screen,value,selected,reason} = m;
  matches(actual,{screen,balance:s.balance,gas:s.gas});
  if (screen !== 'preview') verify(!Object.hasOwn(actual,'receipt'),'非预览状态残留预览');
  if (screen === 'home') {
    matches(actual,{submitted:false,history:0,previewOpen:false});
    return;
  }
  matches(actual,{networkId:t.networkId,assetId:t.assetId,quote:s.quote,selected,value,
    pending:Boolean(m.pending),reason,disabled:Boolean(reason)});
  if (cmd.op === 'fiat') {
    const {exact,small,display} = fiatExpectation(value,{price:t.price,currency:'USD',decimals:2});
    const estimate = (small ? '<' : '') + '$' + display/100n + '.' + String(display%100n).padStart(2,'0');
    matches(actual.fiat,{value,converted:exact,estimate});
  }
  if (screen === 'preview') checkMaxReceipt(t,s,actual.receipt,selected ? undefined : value);
}
