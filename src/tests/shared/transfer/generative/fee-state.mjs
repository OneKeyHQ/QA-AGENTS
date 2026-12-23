import { isDeepStrictEqual } from 'node:util';
import { requireSample, verify } from './model.mjs';
import { verifyReceipt } from './receipt.mjs';
import { verifyRecipient } from './recipient.mjs';
import { feeReference } from './fee-policy.mjs';

export const initial = ()=>({screen:'home',pending:false});
export function canApply(m,cmd) {
  const ok = cmd.op==='open' ? m.screen==='home' :
    cmd.op==='back' ? m.screen==='preview' :
    cmd.op==='cancel' ? ['preview','edit'].includes(m.screen) :
    m.screen==='edit' && ['request','resolve','balance','preview'].includes(cmd.op);
  verify(ok,'非法费用操作 '+m.screen+' → '+cmd.op);
  return true;
}

export function advance(m,cmd,origin) {
  canApply(m,cmd);
  switch (cmd.op) {
    case 'open':
      Object.assign(m,{screen:'edit',t:origin,s:cmd.snapshot,pending:false});
      break;
    case 'request': {
      const {patch,quote,target} = cmd;
      verify(quote.version>m.s.quote.version,'报价版本未递增');
      if (target) {
        verify(target.id===m.t.peer && target.networkId===m.t.networkId &&
          target.assetId!==m.t.assetId && target.feeAssetId===m.t.feeAssetId,'资产切换不符合配对关系');
        m.t = target;
      }
      if (patch.from!==undefined || patch.day!==undefined)
        requireSample(Object.hasOwn(patch,'used'),'切换账户或日期缺少独立用量');
      m.s = {...m.s,...patch,quote};
      m.pending = true;
      break;
    }
    case 'resolve':
      if (m.pending && cmd.version===m.s.quote.version) m.pending = false;
      break;
    case 'balance': m.s = {...m.s,gas:cmd.gas}; break;
    case 'preview':
      if (!m.expected.issues.length) m.screen = 'preview';
      break;
    case 'back': m.screen = 'edit'; break;
    case 'cancel': m.screen = 'home'; m.pending = false; return;
  }
  const resolved = feeReference(m.t,m.s);
  m.expected = m.pending ? {fee:null,sponsored:null,resources:null,issues:['pending']} : resolved;
}

function match(observed,expected) {
  for (const [key,value] of Object.entries(expected)) {
    requireSample(observed && Object.hasOwn(observed,key) && observed[key]!==undefined &&
      (value===null || observed[key]!==null),'缺少费用证据 '+key);
    verify(isDeepStrictEqual(observed[key],value),
      key+' 预期 '+JSON.stringify(value)+'，实际 '+JSON.stringify(observed[key]));
  }
}

function breakdown(actual,expected) {
  if (!expected) {
    match(actual,{resources:null});
    return;
  }
  for (const field of ['energy','bandwidth']) match(actual?.resources?.[field],expected[field]);
}

export function checkFeeReceipt(t,s,receipt) {
  const {fee,sponsored,resources,issues} = feeReference(t,s);
  verify(!issues.length,'不满足费用或本金条件时出现预览');
  verifyRecipient(receipt,{from:s.from,to:s.to,memo:''});
  verifyReceipt(receipt,{...t,from:s.from,to:s.to,amount:s.value,fee,
    feeMode:t.policy,allowZeroFee:fee==='0' && (sponsored || resources!==null)});
  match(receipt,{version:s.quote.version,sponsored});
  breakdown(receipt,resources);
}

export function observe(m,cmd,actual) {
  const {screen,t,s,pending,expected} = m;
  const {day,used,from,to,value,balance,gas,quote} = s;
  match(actual,{screen,day,used,from,balance,gas});
  if (screen!=='preview') verify(!Object.hasOwn(actual,'receipt'),'非预览状态残留收据');
  if (screen==='home') {
    match(actual,{history:0,submitted:false,previewOpen:false});
    return;
  }
  const {fee,issues,sponsored,resources} = expected;
  match(actual,{networkId:t.networkId,assetId:t.assetId,token:t.token,to,value,
    pending,version:quote.version,fee,sponsored,issues,disabled:issues.length>0});
  breakdown(actual,resources);
  if (cmd.op==='preview' && screen==='preview') checkFeeReceipt(t,s,actual.receipt);
}
