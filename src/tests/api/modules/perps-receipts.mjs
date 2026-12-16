// Optional evidence for a verified Arbitrum direct receipt and a BSC LI.FI
// transfer. Never treat the HyperCore destination hash as a OneKey order ID.
import { NETWORKS } from '../swap/data/fixtures.mjs';
import { recipientAddress } from './perps-recipient.mjs';
import { decimal, empty, failed, object, passed, positive, text } from './checks.mjs';

const same = (a,b) => text(a) && text(b) && a.toLowerCase()===b.toLowerCase();
const validHash = s=>text(s) && /^0x[0-9a-f]{64}$/i.test(s) && !/^0x0+$/i.test(s);

export function receiptQuery(orders,target,{health=false}={}) {
  const direct=orders.get(true), bridge=orders.get(false);
  if (!validHash(target) || (!health && !direct) || bridge?.networkId!=='evm--56' ||
      same(bridge.txId,target) || same(direct?.txId,target)) throw new Error('用法: 需提供两条来源交易和对应的 HyperCore 目标哈希');
  return {txHash:bridge.txId,fromChain:'56',toChain:'1337'};
}

export function directReceipt(ledger,source,{health=false}={}) {
  const match=ledger.filter(row=>same(row.hash,source));
  if (health && !match.length) return empty('本轮账本无对应的直充记录');
  const validAmount=health?decimal:positive;
  if (match.length!==1 || match[0].delta.type!=='deposit' || !validAmount(match[0].delta.usdc)) {
    return failed('未唯一匹配原生 USDC 直充存款或金额异常');
  }
  if (health) return passed('已核对直充记录的来源、类型和金额格式');
  return passed('来源交易与账户历史的 deposit 匹配，已核实正向入账');
}

// Never compare rounded display amounts. Convert the ledger's decimal text
// to six-decimal base units, allowing trailing zeroes only.
function micros(amount) {
  if (!positive(amount)) return;
  const [whole,fraction='']=amount.split('.');
  if (whole.length>48 || /[1-9]/.test(fraction.slice(6))) return;
  return BigInt(whole+fraction.padEnd(6,'0').slice(0,6));
}

export function bridgeReceipt(body,query,target,ledger,{health=false}={}) {
  if (!object(body) || ('code' in body && body.code!==0) || body.error || body.success===false) {
    return failed('LI.FI 业务码或响应结构异常');
  }
  if (!health && (body.status!=='DONE' || body.substatus!=='COMPLETED')) return failed('LI.FI 尚未确认跨链充值完成');
  if (health && (!['NOT_FOUND','PENDING','DONE','FAILED'].includes(body.status) ||
      ('substatus' in body && !text(body.substatus)))) return failed('LI.FI 交易状态异常');
  const notFound=body.status==='NOT_FOUND';
  const {sending,receiving}=body;
  if (notFound) {
    if ('sending' in body || 'receiving' in body ||
        ['fromAddress','toAddress'].some(key=>key in body && !same(body[key],recipientAddress))) {
      return failed('LI.FI 无记录状态与返回的交易或账户不符');
    }
  } else {
    if (sending?.chainId!==56 || receiving?.chainId!==1337 || !same(sending.txHash,query.txHash) ||
        !same(receiving.txHash,target) || !same(body.fromAddress,recipientAddress) ||
        !same(body.toAddress,recipientAddress)) return failed('LI.FI 来源链、目标链、交易或账户不符');
    const token=receiving.token;
    if (token?.symbol!=='USDC' || token.decimals!==6 || !same(token.address,NETWORKS.arbitrum.usdc) ||
        !text(receiving.amount) || !/^\d{1,54}$/.test(receiving.amount)) return failed('LI.FI 目标 USDC 或最小单位金额异常');
  }
  if (!ledger) return {status:'blocked',reason:'缺少有效的收款账户账本'};
  const entries=ledger.filter(row=>same(row.hash,target));
  if (health && !entries.length) return empty(notFound ? 'LI.FI 和本轮账本均无对应的跨链充值记录' :
    'LI.FI 接口正常，本轮账本无对应的跨链充值记录');
  const delta=entries[0]?.delta;
  if (entries.length!==1 || delta.type!=='send' || delta.token!=='USDC' ||
      !same(delta.destination,recipientAddress) || same(delta.user,recipientAddress) || !decimal(delta.amount)) {
    return failed('跨链充值记录的收款方、方向、资产或金额格式异常');
  }
  if (notFound) return empty('LI.FI 无对应的跨链交易记录');
  if (health) return passed('已核对 LI.FI 状态、交易、收款账户和金额格式，未验证资金到账');
  if (micros(delta.amount)!==BigInt(receiving.amount)) {
    return failed('跨链回执和账户历史的收款方、方向或精确到账金额不匹配');
  }
  return passed('LI.FI 已完成，双端哈希、收款账户和 USDC 到账金额均与账本匹配');
}
