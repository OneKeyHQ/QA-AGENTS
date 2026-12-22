import fc from 'fast-check';
import { formatUnits, toUnits } from './amounts.mjs';
import { encodeRecipient } from './recipient.mjs';
import { adjacentAmounts, back, cancel, flag, mode } from './plans.mjs';
import { fixedLimits } from './fixed-state.mjs';
import { requireSample } from './model.mjs';

const preview = {op:'preview'}, fiat = {op:'fiat'}, see = [preview,back];
const open = snapshot=>({op:'open',snapshot});
const enter = (value,mode='type')=>({op:'enter',value,mode});
const address = (value,mode='type',normalized=value)=>({op:'address',value,mode,normalized});
const note = (value,mode='type')=>({op:'memo',value,mode});
const resolve = version=>({op:'resolve',version});
const request = (version,fee)=>({op:'request',version,fee});
const other = method=>method === 'type' ? 'paste' : 'type';
const seededMemo = t=>t.memo ? [note(t.memo)] : [];

export function fixedExample(t) {
  return [open(t.fixed),address(t.to),...seededMemo(t),enter(t.amount),preview,cancel];
}

function amounts(t,s,d) {
  const {minimum,step,maximum,balance} = fixedLimits(t,s);
  const text = n=>formatUnits(n,t.decimals);
  const middle = d.index*step;
  const zero = '0.'+'0'.repeat(d.places);
  const precision = '0.'+'0'.repeat(t.decimals)+'1';
  const cases = [
    [enter(text(minimum)),...see,enter(text(minimum+step),'paste'),...see],
    [enter(text(maximum-step)),...see,enter(text(maximum),'paste'),...see,
      enter(text(maximum+step)),preview,enter(text(balance+step),'paste'),preview],
    [enter(precision,'paste'),preview,enter(text(middle),d.method),fiat,...see,
      enter(text(middle),other(d.method)),...see],
  ];
  const path = [open(s),address(t.to),...seededMemo(t),enter('0'),preview,
    enter(text(middle)),...see,enter(zero,'paste'),preview,enter(''),preview];
  const anchor = toUnits(t.amount,t.decimals);
  if (anchor > minimum) {
    for (const n of [anchor-step,anchor,anchor+step]) {
      path.push(enter(text(n),d.method),preview);
      if (n>=minimum && n<=maximum) path.push(back);
    }
  }
  if (minimum>step) path.push(enter(text(minimum-step)),preview);
  for (const i of d.order) path.push(...cases[i]);
  for (const shift of d.shifts) {
    const n = maximum+BigInt(shift)*step;
    path.push(enter(text(n),d.method),preview);
    if (n <= maximum) path.push(back);
  }
  path.push(enter(text(middle+step)),preview,cancel);
  return path;
}

function fields(t,s,d) {
  const payload = d.payload.slice();
  payload.set([0xab,0xcd,0xef]);
  const a = encodeRecipient(t,payload);
  payload[10] ^= 1;
  const b = encodeRecipient(t,payload);
  const wrong = t.chain === 'cosmos' ?
    encodeRecipient({...t,prefix:t.prefix === 'osmo' ? 'cosmos' : 'osmo'},payload) :
    '0xg'+a.slice(3);
  const malformed = t.chain === 'cosmos' ? a.slice(0,-1)+(a.endsWith('q')?'p':'q') : a.slice(0,-1);
  const amount = formatUnits(d.index*BigInt(t.step),t.decimals);
  const path = [open(s),address(a),...seededMemo(t),enter(amount),...see];
  for (const v of d.reverse ? [wrong,malformed] : [malformed,wrong])
    path.push(address(v,'paste',null),preview,address(b),...see);
  if (t.memoLimit) {
    const {short,full} = d.notes;
    const prefix = '转账 '+d.extra+' ';
    // Known suffixes give an independent deletion oracle, including ZWJ
    // sequences and decomposed Unicode. No UI character count is assumed.
    const clusters = ['e\u0301','👍🏽','👨‍👩‍👧‍👦'];
    for (const suffix of d.reverse ? clusters.reverse() : clusters)
      path.push(note(prefix+suffix,d.method),...see,{op:'erase',suffix});
    path.push(note(short),...see,note(full,'paste'),...see,note(full+'x'),preview,
      address('',d.method,null),preview,{op:'erase',suffix:'x'},preview,
      address(a),...see,note(''),...see,address(b,'paste'),note('新'+d.extra),...see);
  } else {
    path.push(enter('0'),address('',d.method,null),preview,address(a),preview,
      enter(amount,'paste'),...see);
  }
  path.push(cancel,open(s),address(b,'paste'),enter(amount),preview,cancel);
  return path;
}

function pricing(t,peer,s,d) {
  const {step,fee,separate} = fixedLimits(t,s);
  const money = n=>formatUnits(n,t.feeDecimals);
  const principal = d.index*step, amount = formatUnits(principal,t.decimals);
  const change = n=>({op:'balance',balance:separate ? s.balance : money(n),gas:money(n)});
  const threshold = separate ? fee : principal+fee;
  const high = money(fee+BigInt(d.extra));
  const path = [open(s),address(t.to),enter(amount,d.method),...see,
    change(threshold-1n),preview];
  if (separate) {
    // Two simultaneous errors, repaired in both orders. Neither partial
    // repair is enough to permit a preview.
    path.push(enter('0'),preview,change(threshold),preview,enter(amount),...see,
      enter('0.0'),change(threshold-1n),enter(amount,'paste'),preview);
  }
  path.push(change(threshold),...see,change(threshold+1n),...see,change(threshold),
    request(2,money(fee+1n)),request(3,high),preview,resolve(3),resolve(2),preview,
    request(4,s.fee),resolve(4),fiat,...see);
  if (peer) {
    const swap = (target,snapshot)=>({op:'switch',target,snapshot});
    path.push(request(5,high),swap(peer,{...peer.fixed,version:6}),resolve(5),
      address(peer.to),enter('0.001','paste'),...see,
      request(7,peer.fixed.fee),swap(t,{...s,version:8}),resolve(7),
      address(t.to),enter(amount),...see);
  }
  path.push(request(9,high),cancel,open({...s,version:10}),resolve(9),
    address(t.to),enter(amount,other(d.method)),preview,cancel);
  return path;
}

// Three required operation families, with generated data and edit order.
// Every command is executed, including attempts on a disabled preview.
export function fixedPlans(t,peer,notes) {
  const {maximum,minimum,step,fee,balance,separate} = fixedLimits(t,t.fixed);
  requireSample((!t.peer || t.peer === peer?.id) && maximum>minimum+8n*step &&
    (!t.memoLimit || notes),'定额样本缺少有效区间、配对网络或备注生成器');
  const arbitrary = fc.record({
    index:adjacentAmounts(maximum,{step,min:minimum/step+1n,cap:maximum/step}),
    payload:fc.uint8Array({minLength:20,maxLength:20}),
    method:mode,reverse:flag,places:fc.integer({min:1,max:Math.min(8,t.decimals)}),
    extra:fc.integer({min:2,max:5000}),funds:fc.integer({min:1,max:1000000}),
    order:fc.shuffledSubarray([0,1,2],{minLength:3,maxLength:3}),
    shifts:fc.array(fc.integer({min:-4,max:4}),{minLength:1,maxLength:5}),
    notes:notes ?? fc.constant(null),
  });
  function select(d,i) {
    const delta = BigInt(d.extra);
    const principal = formatUnits(balance+(delta+BigInt(d.funds))*step,t.decimals);
    const s = {...t.fixed,balance:principal,gas:separate ? t.fixed.gas : principal,
      fee:formatUnits(fee+delta,t.feeDecimals)};
    if (i === 0) return amounts(t,s,d);
    if (i === 1) return fields(t,s,d);
    return pricing(t,peer,s,d);
  }
  return {arbitrary,select};
}
