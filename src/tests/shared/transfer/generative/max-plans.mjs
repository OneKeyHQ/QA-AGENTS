import fc from 'fast-check';
import { formatUnits } from './amounts.mjs';
import { maxReference } from './max.mjs';
import { requireSample } from './model.mjs';

const op = op => ({op});
const max = op('max'), preview = op('preview'), back = op('back'), cancel = op('cancel');
const see = [preview,back];
const resolve = version => ({op:'resolve',version});
const request = quote => ({op:'request',quote});
const open = snapshot => ({op:'open',snapshot});
const add = (v,delta) => String(BigInt(v)+BigInt(delta));

export function fixedMax(t) {
  return [open(t.fixed),max,preview,cancel];
}

// Mutate the raw components of a quote, not the expected net amount. A
// pending request must not change the committed quote on its own.
function quotes(t,{a,b,c}) {
  const q = t.fixed.quote;
  let initial, high, low;
  switch (t.policy) {
    case 'reserve':
      initial = {fee:add(q.fee,2*a)};
      high = {fee:add(initial.fee,b+1)};
      low = {fee:add(initial.fee,1)};
      break;
    case 'gas':
      initial = {gasPrice:add(q.gasPrice,a)};
      high = {gasPrice:add(initial.gasPrice,b)};
      low = {gasLimit:add(q.gasLimit,c)};
      break;
    case 'cap':
      initial = {gasLimit:add(q.gasLimit,c)};
      high = {base:add(q.base,a),tip:add(q.tip,b)};
      low = {base:add(q.base,a)};
      break;
    case 'split':
      initial = {l1:add(q.l1,a)};
      high = {l2:add(q.l2,b)};
      low = {l1:q.l1,l2:high.l2};
      break;
    case 'inclusive':
      initial = {total:add(q.total,a)};
      high = {total:add(initial.total,b),l1:add(q.l1,b)};
      low = {l1:add(q.l1,c)};
      break;
    case 'resource':
      initial = {bandwidth:add(q.bandwidth,c),covered:String(c)};
      high = {activated:false,activation:add(q.activation,a)};
      low = {covered:add(initial.bandwidth,b)};
      break;
    default: throw Error('缺少合成报价生成器');
  }
  const first = {...q,...initial};
  return [
    first,
    {...q,version:2},
    {...first,...high,to:'fixture-B',version:3},
    {...first,...low,version:4},
  ];
}

function funded(t,draw,quote) {
  const balance = add(t.fixed.balance,BigInt(draw.extra)*BigInt(t.step));
  return {balance,gas:t.assetId === t.feeAssetId ? balance : add(t.fixed.gas,draw.a),quote};
}

function repricing(t,peer,draw) {
  const [q1,q2,q3,q4] = quotes(t,draw);
  const s = funded(t,draw,q1);
  const enter = value => ({op:'enter',mode:draw.mode,value:formatUnits(value,t.decimals)});
  const path = [open(s),max,...see,request(q2),request(q3),preview];
  if (draw.oldFirst) path.push(resolve(2),preview);
  path.push(resolve(3));
  if (!draw.oldFirst) path.push(resolve(2));
  path.push(...see,enter(BigInt(draw.c)*BigInt(t.step)),...see,request(q4),resolve(4),...see,max);
  // Guarantee a second stale result after the winning quote in every run.
  path.push(request({...q2,version:5}),request({...q4,version:6}),resolve(6),resolve(5));
  if (t.policy === 'resource') {
    // Sufficient bandwidth with a new, unactivated recipient still costs the activation fee.
    path.push(...see,enter(BigInt(s.balance)+BigInt(t.step)),preview,max,
      request({...q3,covered:q3.bandwidth,version:7}),resolve(7),...see);
  }
  path.push(request({...q2,version:8}),op('discard'),resolve(8),...see);
  if (peer) {
    const other = funded(peer,{...draw,extra:draw.extra+1},{...peer.fixed.quote,version:10});
    const change = (target,snapshot) => ({op:'switch',target,snapshot});
    path.push(request({...q3,version:9}),change(peer,other),
      {op:'balance',networkId:t.networkId,balance:'1',gas:'1'},resolve(9),op('fiat'),...see,
      request({...other.quote,version:11}),change(t,{...s,quote:{...q1,version:12}}),resolve(11));
  }
  path.push(op('fiat'),...see,request({...q2,version:13}),cancel,
    open({...s,quote:{...q1,version:14}}),resolve(13),max,preview,cancel);
  return path;
}

function boundaries(t,draw) {
  const [first,,higher] = quotes(t,draw);
  const s = funded(t,draw,first);
  const {reserve,maximum,step,separate} = maxReference(t,s);
  requireSample(maximum > 2n*step && reserve >= step,'样本无法覆盖可转上限两侧');
  const enter = (n,mode=draw.mode) => ({op:'enter',mode,value:formatUnits(n,t.decimals)});
  const path = [open(s),max];
  const checks = [
    [enter(maximum-step),...see], [enter(maximum),...see], [enter(maximum+step),preview],
    [enter(BigInt(s.balance),draw.mode === 'type' ? 'paste' : 'type'),preview,...(separate ? [back] : [])],
  ];
  for (const i of draw.order) path.push(...checks[i]);
  // Arbitrary valid/invalid edits and re-selections before recovery.
  for (const offset of draw.edits) {
    if (!offset) path.push(max);
    else path.push(enter(maximum+BigInt(offset)*step),preview,...(offset < 0 ? [back] : []));
  }
  path.push(max,...see);
  for (const offset of draw.reverse ? [1,0,-1,0,1] : [-1,0,1]) {
    const gas = String(reserve + BigInt(offset)*(separate ? 1n : step));
    const enabled = separate ? offset >= 0 : offset > 0;
    path.push({op:'balance',balance:separate ? s.balance : gas,gas},preview);
    if (enabled) path.push(back);
  }
  // At the exact gas threshold, repricing alone disables and restores
  // a token transfer. Neither transition should modify the principal.
  if (separate) path.push({op:'balance',balance:s.balance,gas:String(reserve)},...see,
    request(higher),resolve(3),preview,request({...first,version:4}),resolve(4),...see);
  path.push({op:'balance',balance:s.balance,gas:s.gas},preview,cancel);
  return path;
}

export function maxPlans(t,peer) {
  const arbitrary = fc.record({
    a:fc.integer({min:1,max:100000}), b:fc.integer({min:1,max:100000}),
    c:fc.integer({min:1,max:500}), extra:fc.integer({min:1,max:1000000}),
    mode:fc.constantFrom('paste','type'),oldFirst:fc.boolean(),reverse:fc.boolean(),
    order:fc.shuffledSubarray([0,1,2,3],{minLength:4,maxLength:4}),
    edits:fc.array(fc.integer({min:-5,max:5}),{minLength:1,maxLength:5}),
  });
  return {arbitrary,select:(draw,index)=>index === 0 ? repricing(t,peer,draw) : boundaries(t,draw)};
}
