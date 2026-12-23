import fc from 'fast-check';
import { formatUnits, toUnits } from './amounts.mjs';
import { encodeRecipient } from './recipient.mjs';
import { back, cancel, flag, mode } from './plans.mjs';
import { requireSample } from './model.mjs';

const open = snapshot=>({op:'open',snapshot});
const preview = {op:'preview'}, see = [preview,back];
const resolve = version=>({op:'resolve',version});
const balance = gas=>({op:'balance',gas});
const order = xs=>fc.shuffledSubarray(xs,{minLength:xs.length,maxLength:xs.length});
const text = (units,t)=>formatUnits(units,t.decimals);
const money = (units,t)=>formatUnits(units,t.feeDecimals);
export const feeExample = t=>[open(t.fixed),preview,cancel];

// Each input change has a new version. The generator controls delivery order
// explicitly, with no timing assumptions and no retry of a failed editor.
function schedule(t,d) {
  let version = 1;
  const first = {...t.fixed,balance:text(toUnits(t.fixed.balance,t.decimals)+BigInt(d.n)*BigInt(t.step),t)};
  const path = [open(first)];
  function request(patch,quote=first.quote,target) {
    const mode = version%2 ? d.method : d.method==='paste' ? 'type' : 'paste';
    path.push({op:'request',mode,patch,quote:{...quote,version:++version},...(target && {target})});
    return version;
  }
  function update(...args) { path.push(resolve(request(...args))); }
  function restart(late) {
    path.push(cancel,open({...first,quote:{...first.quote,version:++version}}),resolve(late),preview,cancel);
  }
  return {path,first,request,update,restart};
}

function sponsorMatrix(t,d) {
  const {path,first,update} = schedule(t,d);
  const step = BigInt(t.step);
  const values = t.policy==='always' ?
    [text(step,t),text(d.amount*step,t),first.balance] :
    [-1n,0n,1n].map(i=>text(toUnits(t.threshold,t.decimals)+i*step,t));
  requireSample(new Set(values).size===3 && new Set(d.usage).size===3,
    '金额或当日用量重复，无法形成完整的九种组合');
  for (const used of d.usage) {
    for (const i of d.indices) {
      update({used,value:values[i],gas:t.policy==='always' ? '0' : first.gas});
      path.push(...see);
    }
  }
  update({value:'0'});
  path.push(preview);
  update({value:text(toUnits(first.balance,t.decimals)+step,t)});
  path.push(preview);
  update({value:values[1]});
  path.push(preview,cancel);
  return path;
}

// Generate raw resource demands, supplies and rates. Surplus cannot offset
// a shortage of a different resource. Exact-balance checks use integer prices.
function parts(d,mask) {
  const part = (row,short)=>({
    required:String(row.need),available:String(row.need+(short ? -row.gap : row.surplus)),
    rate:String(row.rate),
  });
  return {energy:part(d.energy,mask&1),bandwidth:part(d.bandwidth,mask&2)};
}
function resourceMatrix(t,d) {
  const {path,first,update} = schedule(t,d);
  for (const mask of d.masks) {
    const quote = parts(d,mask);
    const cost = (mask&1 ? BigInt(d.energy.gap)*BigInt(d.energy.rate) : 0n) +
      (mask&2 ? BigInt(d.bandwidth.gap)*BigInt(d.bandwidth.rate) : 0n);
    update({gas:mask ? first.gas : '0',value:text(d.amount*BigInt(t.step),t)},quote);
    if (mask) path.push(balance(money(cost-1n,t)),preview,balance(money(cost,t)),...see,
      balance(money(cost+1n,t)),...see);
    else path.push(...see);
  }
  path.push(cancel);
  return path;
}

function changes(t,peer,d) {
  const {path,first,update} = schedule(t,d);
  if (t.policy==='resources') {
    const value = text(d.amount*BigInt(t.step),t);
    // New recipient with a different energy requirement, then back to A.
    const q = parts(d,1);
    update({value},q);
    path.push(...see);
    const newer = {...q,energy:{...q.energy,required:String(d.energy.need+d.n)}};
    update({to:d.otherTo},newer);
    path.push(...see);
    update({to:first.to},q);
    path.push(...see);
    // Fully covered, then one unit short in only one dimension.
    const covered = parts(d,0);
    for (const key of ['energy','bandwidth']) {
      const field = covered[key];
      for (const delta of d.offsets) {
        const available = String(Number(field.required)+delta);
        update({gas:'0'},{...covered,[key]:{...field,available}});
        path.push(preview);
        if (delta>=0) path.push(back);
      }
    }
    update({gas:first.gas},covered);
    path.push(preview,cancel);
    return path;
  }

  // The quota snapshot belongs to a sender and a day. No preview consumes
  // the allowance. Changing the day always brings an explicit new snapshot.
  const limited = t.policy==='quota' ? t : peer;
  const boundary = toUnits(limited.threshold,limited.decimals);
  const value = text(boundary+BigInt(d.n)*BigInt(limited.step),limited);
  for (const [from,day,used] of [[first.from,'D1',limited.limit-1],[d.otherFrom,'D1',limited.limit],
    [first.from,'D1',limited.limit-1],[first.from,'D1',limited.limit],
    [first.from,'D2',0],[first.from,'D2',limited.limit]]) {
    update({from,day,used,value});
    path.push(...see);
  }
  // Check both directions with an exhausted USDT allowance. Only USD1
  // can proceed with no BNB in this context.
  for (const asset of [peer,t]) {
    update({gas:'0',value},asset.fixed.quote,asset);
    path.push(preview);
    if (asset.policy==='always') path.push(back);
    else {
      const fee = toUnits(asset.fixed.quote.baseFee,asset.feeDecimals);
      path.push(balance(money(fee-1n,asset)),preview,balance(money(fee,asset)),...see,
        balance(money(fee+1n,asset)),...see);
    }
  }
  update({day:'D3',used:0,gas:'0',value});
  path.push(preview,cancel);
  return path;
}

function race(t,d) {
  const {path,first,request,update,restart} = schedule(t,d);
  const resources = t.policy==='resources';
  const old = resources ? parts(d,3) : {baseFee:money(BigInt(d.n),t)};
  const latest = resources ? parts(d,0) : first.quote;
  const value = t.policy==='quota' ?
    text(toUnits(t.threshold,t.decimals)+BigInt(t.step),t) : text(d.amount*BigInt(t.step),t);
  const a = request({to:d.otherTo,used:t.limit ?? 0,value},old);
  const b = request({to:first.to,used:0,value,gas:'0'},latest);
  path.push(preview,resolve(b),resolve(a),...see);
  // Deliver another obsolete result while a newer quote is still pending.
  const c = request({to:d.otherTo},old);
  const next = request({to:first.to},latest);
  path.push(resolve(c),preview,resolve(next),...see);
  for (const {extra,zero,delay} of d.edits) {
    if (zero) {
      update({value:'0'},latest);
      path.push(preview);
    }
    const stale = delay && request({to:d.otherTo},old);
    update({value:text(BigInt(extra)*BigInt(t.step),t),gas:first.gas,to:first.to},latest);
    if (stale) path.push(resolve(stale));
    path.push(...see);
  }
  restart(request({to:d.otherTo},old));
  return path;
}

const part = (min,max,gap)=>fc.record({need:fc.integer({min,max}),gap:fc.integer({min:1,max:gap}),
  surplus:fc.integer({min:0,max:512}),rate:fc.integer({min:1,max:1000})});

export function feePlans(t,peer) {
  requireSample(t.policy==='resources' || (peer?.peer===t.id && peer.networkId===t.networkId),
    '缺少同网络配对资产');
  const limit = t.limit ?? peer?.limit ?? 2;
  const arbitrary = fc.record({
    // The minimum is already a mandatory cell. The generated middle must
    // exceed it and remain below the generated balance (fixed + n steps).
    method:mode,n:fc.integer({min:2,max:5000}),amount:fc.bigInt({min:2n,
      max:toUnits(t.fixed.balance,t.decimals)/BigInt(t.step)}),
    usage:order([0,limit-1,limit]),indices:order([0,1,2]),masks:order([0,1,2,3]),offsets:order([-1,0,1]),
    edits:fc.array(fc.record({extra:fc.integer({min:1,max:9000}),zero:flag,delay:flag}),
      {minLength:1,maxLength:5}),
    energy:part(15000,80000,1024),bandwidth:part(256,640,255),flip:flag,
    payload:fc.uint8Array({minLength:20,maxLength:20}),
  });
  function select(draw,i) {
    const bytes = draw.payload.slice();
    bytes[0] = draw.flip ? 0x33 : 0x77;
    const otherFrom = encodeRecipient(t,bytes);
    bytes[0] = 0x66;
    const d = {...draw,otherFrom,otherTo:encodeRecipient(t,bytes)};
    if (i===0) return t.policy==='resources' ? resourceMatrix(t,d) : sponsorMatrix(t,d);
    if (i===1) return changes(t,peer,d);
    return race(t,d);
  }
  return {arbitrary,select};
}
