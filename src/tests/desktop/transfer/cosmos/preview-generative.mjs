// The selected Desktop rows run their fixed examples first. fast-check
// generates only legal, bounded preview commands. It never owns a page/session.
import fc from 'fast-check';
import {runRecord,runGenerated,requireSample,verify} from '../../../shared/transfer/generative/model.mjs';
import {open,show,back,cancel,toggles,flag,mode,delta,adjacentAmounts,inputPair,recoveryPlans}
  from '../../../shared/transfer/generative/plans.mjs';
import {memoPlan,exerciseMemo} from './preview-memo-model.mjs';
import {blocked, defaultSeed, formatUnits, toUnits} from '../../../shared/transfer/cosmos/checks.mjs';

export const generatedLines = new Set([27,28,29,30,31,32,33,35,37,45,46,47,48,56,57,58,66,67,68,69,70,71]);
const memoLines = new Set([28,32,66,67,71]);
const nearMaxLines = new Set([29,31]);
const snapshots = line => line===57 || line===58;
export function generationOptions(line,options={}) {
  const randomSeed=options.randomSeed ?? process.env.COSMOS_PREVIEW_SEED ?? defaultSeed;
  const count=options.runs ?? process.env.COSMOS_PREVIEW_RUNS ?? (snapshots(line)?1:2);
  requireSample(/^-?\d{1,10}$/.test(String(randomSeed)) && Number(randomSeed)>=-2147483648 &&
    Number(randomSeed)<=2147483647,'COSMOS_PREVIEW_SEED 须为 32 位整数');
  requireSample(/^[1-4]$/.test(String(count)),'COSMOS_PREVIEW_RUNS 必须在 1 至 4 之间');
  return runRecord(Number(randomSeed),Number(randomSeed)^Math.imul(line,0x9e3779b1),Number(count));
}

function snapshotPlans(line,reserve) {
  if (line===57) return fc.tuple(delta,flag,flag).map(([extra,reverse,above])=>{
    const offsets=[above?1:0,extra];
    if(reverse) offsets.reverse();
    return offsets.flatMap(offset=>[open(offset),...show('Max'),cancel]);
  });
  requireSample(reserve>=3n,'需正数 OSMO 余额且能构造比预留少至少两个单位的快照');
  const short=fc.integer({min:2,max:reserve>16n?16:Number(reserve-1n)});
  return fc.tuple(short,fc.integer({min:0,max:8})).map(([under,over])=>
    [-under,over].flatMap(offset=>[open(offset),...show('0.001'),cancel]));
}

// QA can pre-provision the same external snapshot schedule without opening a
// session. No balance is set by the Desktop adapter.
export function snapshotSchedule(line,reserve,options={}) {
  verify(snapshots(line),'仅支持两组 OSMO 快照用例');
  const {rowSeed,planned}=generationOptions(line,options);
  const paths=fc.sample(snapshotPlans(line,reserve),{seed:rowSeed,numRuns:planned});
  const fixed=line===57?[0,1]:[-1,0];
  return [...fixed,...paths.flat().filter(c=>c.op==='open').map(c=>c.offset)];
}

// Hand-entered principal is independent of the fee. Each fiat command is
// one complete conversion and return to the same original token quantity.
function manualFeePlans(amount,text) {
  const onceOrTwice=fc.integer({min:1,max:2});
  const edit=(n,cycles,changes)=>[
    {op:'enter',value:text(n),mode:'type'},
    ...Array.from({length:cycles},()=>({op:'fiat'})),{op:'preview'},...toggles(changes),
  ];
  return fc.tuple(amount,flag,onceOrTwice,onceOrTwice,fc.integer({min:2,max:4}),onceOrTwice)
    .map(([n,reverse,first,second,before,after])=>{
      const [a,b]=reverse?[n+1n,n]:[n,n+1n];
      return [open(),...edit(a,first,before),back,...edit(b,second,after),cancel];
    });
}

// Only the offline fixture may vary balances and quotes. On Desktop, vary
// the distance to the independently recomputed smallest Max seen this run.
function nearMaxPlans(ceiling,multiFee) {
  requireSample(ceiling>0n,'没有正数 Max');
  const switches=multiFee?fc.integer({min:2,max:4}):fc.constant(0);
  const distance=ceiling>1n?fc.integer({min:1,max:ceiling>16n?16:Number(ceiling-1n)}):fc.constant(0);
  return fc.tuple(switches,distance,mode,flag).map(([changes,below,method,repeat])=>[
    open(),...show('Max'),...toggles(changes),
    ...(below?[back,{op:'below',below,mode:method},{op:'preview'}]:[]),
    back,...show('Max'),...(repeat?[back,...show('Max')]:[]),cancel,
  ]);
}

// Change only the asset, never the network, account pair or Desktop session.
function osmosisPlans(ceiling) {
  requireSample(ceiling>=4n,'OSMO 扣除费用预留后不足以生成三个相邻的中间金额');
  const max=ceiling>1000n?998:Number(ceiling)-3;
  return fc.tuple(flag,flag,fc.integer({min:1,max}),fc.integer({min:100000,max:999997}))
    .map(([nativeFirst,pasteFirst,base,id])=>[0,1,2].flatMap(i=>{
      const native=nativeFirst===(i%2===0);
      const selection={token:native?'OSMO':'ATOM',memo:(native?'onekey':'')+(id+i)};
      const method=pasteFirst===(i%2===0)?'paste':'type';
      return [{op:'open',selection},...show(formatUnits(BigInt(base+i),6),method),cancel];
    }));
}

// First micro USDC whose value reaches 0.01 of the configured display currency.
// With a non-parity price an exact equality may not be representable.
function fiatThreshold(price,ceiling) {
  const places=price.split('.')[1]?.length??0;
  requireSample(places<=30,'USDC 与法币单价的合计精度超过 36 位');
  const priceUnits=toUnits(price,places);
  const target=10000n*10n**BigInt(places);
  const first=(target+priceUnits-1n)/priceUnits;
  requireSample(first>=4n && first+1n<ceiling,'当前单价或可用余额不足以覆盖法币显示边界及相邻值');
  return first;
}

function editSequence(values,pasteFirst,decimals) {
  return [open(),...values.flatMap((value,i)=>[
    ...(i?[back]:[]),...show(formatUnits(value,decimals),pasteFirst===(i%2===0)?'paste':'type'),
  ]),cancel];
}

function noblePlans(first) {
  const order=fc.shuffledSubarray([0,1,2,3,4],{minLength:5,maxLength:5});
  return fc.tuple(fc.bigInt({min:2n,max:first-2n}),order,flag).map(([extra,indices,pasteFirst])=>{
    const amounts=[1n,first-1n,first,first+1n,extra];
    return editSequence(indices.map(index=>amounts[index]),pasteFirst,6);
  });
}

// The smallest accepted amount and input increment are independently
// verified whole base units. Asset decimals alone cannot establish either.
function adjacentEdits(spec,config,ceiling,record) {
  const {minimum,step,decimals}=config;
  requireSample([minimum,step].every(v=>typeof v==='string' && /^[1-9]\d{0,35}$/.test(v)) &&
    decimals>=4,'需核实最低金额、输入步长及精度');
  const min=BigInt(minimum), unit=BigInt(step), a=toUnits(spec.amount,decimals);
  requireSample(a-unit>=min && (a-min)%unit===0n && a+unit<ceiling,
    '可输入范围无法覆盖原金额及其相邻值');
  Object.assign(record,{decimals,minimum,step});
  return fc.tuple(fc.bigInt({min:0n,max:(a-min)/unit}),flag,flag)
    .map(([n,up,paste])=>{
      const delta=up?unit:-unit;
      return editSequence([min,min+n*unit,a,a+delta,a,a-delta],paste,decimals);
    });
}

function plans({spec,config,record,ceiling},reserve,threshold) {
  const {line}=spec;
  const {multiFee,decimals}=config;
  if(snapshots(line)) return snapshotPlans(line,reserve);
  if(line===33) return osmosisPlans(ceiling);
  if(line===37) return noblePlans(threshold);
  if(line===35) return adjacentEdits(spec,config,ceiling,record);
  if(nearMaxLines.has(line)) {
    if(line===31) requireSample(ceiling>1n,'JUNO 无法生成低于 Max 的正金额');
    return nearMaxPlans(ceiling,multiFee);
  }
  if(memoLines.has(line)) return memoPlan(line).map(memo=>
    [{...open(),memo},...show(spec.amount),cancel]);
  if(line===46) return fc.constantFrom(3,4,5,6).map(n=>
    [open(),...show('Max'),...toggles(n),cancel]);
  // Keep enough room for an adjacent amount. Never sample from an empty
  // domain, exceed the observed fixed-case capacity, or turn an input into Max.
  const anchor=line===30?toUnits('0.0001',decimals):0n;
  const cap=anchor>10000n?anchor+1n:10000n;
  const amount=adjacentAmounts(ceiling,{cap});
  const text=n=>formatUnits(n,decimals);
  if(line===27) return manualFeePlans(amount,text);
  if(line===68 || line===69) return recoveryPlans(line===68,amount,text);
  if(line===30) return fc.tuple(amount,flag,mode,flag).map(([n,reverse,first,same])=>{
    const [a,b]=reverse?[text(n+1n),text(n)]:[text(n),text(n+1n)];
    const other=first==='type'?'paste':'type';
    return [open(),...show(a,first),back,...show(b,other),
      ...(same?[back,...show(b,first)]:[]),back,...show(a,first),cancel];
  });
  if(line===45 || line===56) return inputPair(amount,text,line===45);
  if(line===47) return fc.tuple(amount,mode,fc.integer({min:1,max:3}),flag).map(([n,first,count,reverse])=>{
    const a=reverse?n+1n:n, b=reverse?n:n+1n;
    return [open(),...show('Max'),...toggles(count),back,...show(text(a),first),back,...show(text(b)),cancel];
  });
  if(line===48) return fc.tuple(amount,fc.array(flag,{minLength:2,maxLength:3})).map(([n,edits])=>{
    // The first input of every new form must differ from the last preview.
    let value=n;
    const next=()=>{const result=text(value);value=value===n?n+1n:n;return result;};
    return edits.flatMap(edit=>[open(),...show(next()),...(edit?[back,...show(next())]:[]),cancel]);
  });
  if(line===70) return fc.tuple(amount,fc.array(delta,{minLength:1,maxLength:2})).map(([n,overs])=>
    [open(),...overs.flatMap((extra,i)=>[...(i?[back]:[]),{op:'excess',extra},...show(text(n+BigInt(i)))]),cancel]);
  throw Error('未知生成行');
}

// Independent reference state. Only the observed pre-send balance, fee quote
// and the approved policy enter the oracle. A rendered Max is never an input.
function reserveOracle(fee,ratio) {
  const [integer,fraction='']=ratio.split('.');
  const divisor=10n**BigInt(fraction.length);
  return (fee*BigInt(integer+fraction)+divisor-1n)/divisor;
}
function verifyReceipt(m,q,terms,line) {
  const feeUnits=toUnits(q.fee,terms.feeDecimals);
  const held=reserveOracle(feeUnits,terms.ratio);
  if(line===47) {
    requireSample(q.level && Object.hasOwn(terms.quotes,q.level),'模型缺少当前档位报价');
    verify(feeUnits===toUnits(terms.quotes[q.level],terms.feeDecimals),'模型预期与当前档位费用不符');
  }
  const foreign=terms.feeToken!==m.token;
  const expected=m.input==='Max'?m.balance-(foreign?0n:held):toUnits(m.input,terms.decimals);
  const observed=toUnits(q.amount,terms.decimals);
  verify(expected>0n && observed===expected,'模型预期转出量与预览不符');
  if(nearMaxLines.has(line) && m.input==='Max' && (m.minMax===undefined || expected<m.minMax))
    m.minMax=expected;
  const short=foreign && m.gas<held;
  verify(Boolean(q.insufficient)===short,'模型的手续费可用状态与预览不符');
  if(short && line!==58) throw blocked('当前手续费余额不足以验证正向路径');
  m.previousTier=m.tier;
  m.tier=q.level;
  m.last=observed;
  m.held=held;
  return short;
}

export async function generateForRow(scope,real) {
  const {spec,record,stop,config,ceiling}=scope;
  const reserve=snapshots(spec.line)?reserveOracle(toUnits(config.referenceFee,config.feeDecimals),config.ratio):null;
  const threshold=spec.line===37?fiatThreshold(config.fiat.price,ceiling):undefined;
  const paths=plans(scope,reserve,threshold);
  if(threshold!==undefined) record.threshold=String(threshold);
  if(nearMaxLines.has(spec.line)) record.nearMax=ceiling>1n;
  if(memoLines.has(spec.line)) record.memoCommands=0;
  // Bind Cosmos rules to the common transfer states without exposing
  // confirmation, signing, or any other non-preview action to the model.
  const driver={
    token:spec.token,decimals:config.decimals,
    reject:real.reject,back:real.back,fiat:real.fiat,cancel:real.cancel,
    async open(cmd,sample) {
      const note=cmd.memo && {expected:cmd.memo.expected,
        run:editor=>exerciseMemo(cmd.memo,editor,sample,record,stop)};
      const balances=await real.open(cmd.offset===undefined?undefined:BigInt(cmd.offset),true,note,cmd.selection);
      if(note) verify(sample.memo?.state==='valid','未执行生成的备注检查');
      if(snapshots(spec.line))
        requireSample(balances.gas===reserve+BigInt(cmd.offset) && balances.gas>0n,'模型缺少对应 OSMO 快照');
      return balances;
    },
    async enter(value,method,m) {
      if(spec.line===33) requireSample(toUnits(value,6)<m.balance,'本次所选资产余额不足以构造中间金额');
      const estimate=await real.enter(value,method);
      if(spec.line===37) {
        const small=toUnits(value,6)<threshold;
        verify(typeof estimate==='string' && estimate.length>0 && estimate.startsWith('<')===small,
          'USDC 法币小额标记与独立价格边界不符');
      }
    },
    async observe(m,op) {
      if(op==='preview') {
        const q=await real.inspect(m.input,snapshots(spec.line) && m.gas<reserve);
        return verifyReceipt(m,q,config,spec.line);
      }
      const {previousTier,last,held}=m;
      const q=await real.toggle(m.input,previousTier);
      if(previousTier) verify(q.level===previousTier,'切档未回到模型指定档位');
      const short=verifyReceipt(m,q,config,spec.line);
      if(m.input==='Max') verify(last-m.last===m.held-held,'同笔 Max 的变化未抵消预留差额');
      else verify(m.last===last,'切换费用改变了手填本金');
      return short;
    },
  };
  await runGenerated(paths,driver,record,stop);
  const memo=record.memoCommands?'，另执行 '+record.memoCommands+' 个备注命令':'';
  return '生成 '+record.completed+' 条，执行 '+record.commands+' 个模型命令'+memo+'，随机种子 '+record.randomSeed;
}
