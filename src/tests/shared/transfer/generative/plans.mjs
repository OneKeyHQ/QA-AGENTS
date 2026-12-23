import fc from 'fast-check';
import {requireSample} from './model.mjs';

// Compose valid subpaths instead of filtering arbitrary events after generation.
// All amounts below are integers in the principal's smallest unit. Gas offsets
// are integers in the fee token's smallest unit, never principal amounts.
export const open=offset=>({op:'open',offset});
export const show=(value,mode='type')=>[{op:'enter',value,mode},{op:'preview'}];
export const back={op:'back'}, fee={op:'fee'}, cancel={op:'cancel'};
export const editOrRestart=restart=>restart?[cancel,open()]:[back];
export const toggles=n=>Array.from({length:n},()=>fee);
export const flag=fc.boolean();
export const mode=fc.constantFrom('type','paste');
export const delta=fc.integer({min:2,max:16});

// Sample adjacent input steps strictly below a spendable ceiling.
export function adjacentAmounts(ceiling,{step=1n,min=3n,cap=10000n}={}) {
  requireSample(typeof step==='bigint' && step>0n && min>0n,'缺少合法输入步长');
  const top=(ceiling-1n)/step;
  const upper=top>cap?cap:top;
  requireSample(upper>=min+1n,'没有足够的可转余额生成相邻的有效小额');
  return fc.bigInt({min,max:upper-1n});
}

export function inputPair(amount,text,repeatValue) {
  return fc.tuple(amount,flag,flag).map(([n,reverse,restart])=>{
    const inputs=repeatValue?[show(text(n)),show(text(n),'paste')]:[show(text(n)),show(text(n+1n))];
    if(reverse) inputs.reverse();
    return [open(),...inputs[0],...editOrRestart(restart),...inputs[1],cancel];
  });
}

// Generate a bounded sequence with a mandatory error-to-error transition.
// The final valid entry must clear *all* earlier errors, even after a repeat.
export function recoveryPlans(negative,amount,text) {
  const invalid=kind=>({op:'invalid',kind});
  const zero=invalid('zero'), minus=invalid('minus');
  return fc.tuple(amount,delta,flag,flag,mode,flag).map(([n,extra,prefix,again,input,revisit])=>{
    const excess={...invalid('excess'),extra};
    const target=negative?minus:excess;
    const other=negative?excess:minus;
    return [open(),...(prefix?[other]:[]),zero,target,...(again?[zero,other]:[]),
      ...show(text(n),input),...(revisit?[back,target,zero,...show(text(n+1n))]:[]),cancel];
  });
}
