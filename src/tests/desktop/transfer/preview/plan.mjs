// Explicit opt-in. Normal transfer IDs are references only, never dispatch targets.
import { blocked, fiatExpectation, formatUnits, toUnits } from '../../../shared/transfer/generative/amounts.mjs';
import { amountPaths, fixedInputs, scenarioSeed } from '../../../shared/transfer/generative/inputs.mjs';
import { encodeRecipient, normalizeRecipient } from '../../../shared/transfer/generative/recipient.mjs';
import { requireSample, runGenerated, runRecord, runSequence, verify } from '../../../shared/transfer/generative/model.mjs';
import { redactExecutionText } from '../../../helpers/execution-policy.mjs';

const bnb = ['BNB Chain','evm--56','BNB'];
const polygon = ['Polygon','evm--137','POL'];
const tron = ['Tron','tron--0x2b6653dc','TRX'];
// No import from the ordinary transfer registry, or from synthetic profiles.
function row(id, [network,networkId,feeToken], token, amount, scenario, verifyFiat=false) {
  const chain = feeToken === 'TRX' ? 'tron' : 'evm';
  return Object.freeze({id,network,networkId,chain,token,amount,scenario,verifyFiat,
    feeToken,feeDecimals:chain === 'tron' ? 6 : 18,scenarioVersion:1,ruleVersion:'desktop-input-v1'});
}

export const cases = Object.freeze([
  row('EVM-001',bnb,'BNB','0.000001','pair',true),
  row('EVM-003',bnb,'BNB',null,'repair'),
  row('EVM-004',bnb,'USDT','0','zero'),
  row('EVM-007',polygon,'POL','0.000000000000000001','unit',true),
  row('EVM-009',polygon,'USDC','0.000001','pair'),
  row('EVM-012',['Optimism','evm--10','ETH'],'OP','0','zero'),
  row('EVM-016',['Arbitrum','evm--42161','ETH'],'ARB','0.0001','pair'),
  row('TRON-002',tron,'TRX','0.001','pair',true),
  row('TRON-003',tron,'TRX','0','zero'),
]);

function named(s) {
  return typeof s==='string' && s.trim()===s && s.length>0 && !/[\r\n]/.test(s);
}

function reference(spec, input) {
  const {id,networkId,token,chain,feeToken,feeDecimals}=spec;
  requireSample(input?.id===id && input.networkId===networkId && input.token===token &&
    input.feeToken===feeToken && named(input.source) && !/fixture|synthetic/i.test(input.source) &&
    named(input.icon) && URL.canParse(input.icon) && new URL(input.icon).protocol==='https:', '缺少本批网络、资产、图标或独立参考');
  const {accounts,from,to,available,gas,fee,decimals,fiat,contract='',step,minimum}=input;
  const src=normalizeRecipient(spec,from), dst=normalizeRecipient(spec,to);
  const zero=encodeRecipient(spec,new Uint8Array(20));
  const valid = a=>named(a?.walletName) && named(a.accountName);
  requireSample(valid(accounts?.primary) && valid(accounts.secondary) &&
    (accounts.primary.walletName!==accounts.secondary.walletName ||
     accounts.primary.accountName!==accounts.secondary.accountName) &&
    src && dst && src!==dst && src!==zero && dst!==zero && (chain==='evm' ? [from,to].every(a=>/^0x/.test(a))
      : from===src && to===dst && input.recipientActive===true), '需要本批两个不同账户及核实的完整地址');
  const native=token===feeToken;
  const address=normalizeRecipient(spec,contract);
  requireSample(native ? contract==='' && decimals===feeDecimals :
    address && /^0x/.test(contract) && ![zero,src,dst].includes(address), '资产合约或原生币精度不符');
  const allowZeroFee=chain==='tron' && input.bandwidthCoversFee===true;
  const f=toUnits(fee,feeDecimals), charge=toUnits(gas,feeDecimals);
  requireSample(charge>=f && (f>0n || allowZeroFee) && input.payer==='user',
    '需要独立自付报价与费用余额，零费须有原生 TRX 带宽依据');
  requireSample(Number.isInteger(decimals) && decimals>0 && decimals<=36 &&
    [step,minimum].every(x=>typeof x==='string' && /^[1-9]\d{0,35}$/.test(x)),
    '需要精度、最小量与有效输入步长');
  if (spec.verifyFiat) {
    requireSample(fiat?.symbol===undefined || named(fiat.symbol),'法币显示符号不可核对');
    fiatExpectation(spec.amount,fiat);
    fiatExpectation(formatUnits(BigInt(step),decimals),fiat);
  }
  const feeAssetId=networkId+'/native';
  return {...spec,accounts,from,to,icon:input.icon,available,gas,fee,decimals,step,minimum,
    fiat,price:fiat?.price,contract:address ?? '',allowZeroFee,feeAssetId,
    feeMode:native?'native':'separate',assetId:native?feeAssetId:networkId+'/contract/'+address};
}

export function prepare(id, input, seed=20261221) {
  const spec=cases.find(r=>'PREVIEW-'+r.id===id);
  requireSample(spec && Number.isInteger(seed) && (seed|0)===seed,'仅允许独立预览编号及有符号 32 位种子');
  try {
    const t=reference(spec,input);
    const units=value=>toUnits(value,t.decimals);
    const available=units(t.available), step=BigInt(t.step), minimum=BigInt(t.minimum);
    const native=t.feeMode==='native';
    const ceiling=units(input.ceiling);
    const anchor=t.amount===null ? 0n : units(t.amount);
    requireSample(minimum%step===0n && ceiling>minimum+step &&
      (native ? units(t.gas)===available && ceiling+units(t.fee)<=available : ceiling<=available) &&
      (spec.scenario!=='repair' || available%step===0n && available<units('999999')) &&
      (spec.scenario!=='unit' || anchor===minimum && anchor===step) &&
      (!['pair','unit'].includes(spec.scenario) || anchor>=minimum && anchor%step===0n && anchor+step<ceiling) &&
      (t.id!=='EVM-004' || ceiling<=units('0.1')), '余额、步长、固定示例或本批上限不满足路径条件');
    const paths=amountPaths(t,{ceiling,step,anchor,min:minimum/step});
    const fixed=fixedInputs(t);
    // A key-level refusal is observable. Do not assume typing "-5" clears the 5.
    if (t.scenario==='repair') fixed.splice(1,1,{op:'negative'},{op:'invalid',kind:'minus'});
    return {id,t,seed,paths,fixed};
  } catch (e) {
    if (e.blocked) throw e;
    throw blocked('本批独立参考的格式或精度无效');
  }
}

function reason(e,t) {
  let msg = e?.message?.split('\n')[0] || '检查异常';
  for (const secret of [t.from,t.to,t.contract,...[t.accounts.primary,t.accounts.secondary].flatMap(a=>[a.walletName,a.accountName])])
    if (secret) msg=msg.replaceAll(secret,'…');
  return redactExecutionText(msg.replace(/0x[\da-f]{40}|T[1-9A-HJ-NP-Za-km-z]{33}/ig,'…')).slice(0,200);
}

export async function runPlan({id,t,seed,paths,fixed},driver,stop=()=>{}) {
  const rowSeed=scenarioSeed(seed,t);
  const baseline=runRecord(seed,rowSeed,1), generation=runRecord(seed,rowSeed,2);
  const result={id,status:'blocked',baseline,generation,restored:false};
  try {
    await runSequence(fixed,driver,baseline,stop);
    baseline.completed++;
    await runGenerated(paths.arbitrary,driver,generation,stop,paths.select);
    verify(generation.samples.every(s=>s.state==='home' && s.executed===s.path.length &&
      s.path.includes('preview') && s.path.at(-1)==='cancel'),'未完整预览并返回首页');
    result.status='passed';
  } catch(e) {
    result.status=e.blocked || e.message==='__STOP_REQUESTED__' ? 'blocked':'failed';
    result.firstFailure={stage:baseline.completed?'generated':'fixed',reason:reason(e,t)};
  } finally {
    try {
      await driver.close();
      result.restored=true;
    } catch(e) {
      result.status='failed';
      result.cleanupError=reason(e,t);
    }
  }
  return result;
}
