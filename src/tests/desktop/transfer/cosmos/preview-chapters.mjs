// Desktop Cosmos preview. Each L-number identifies the source row in the
// 2026-12-21 review draft. K-041, K-042, K-043, K-120, K-340, K-620.
import { randomUUID } from 'node:crypto';
import { blocked, formatUnits, reserveUnits, toUnits, assertAmount } from '../../../shared/transfer/cosmos/checks.mjs';
import {generatedLines, generationOptions, generateForRow} from './preview-generative.mjs';

const memoBytes = count => 'a'.repeat(count-4)+'🚀';
const akash = (line,amount='0.001') => ({line,network:'Akash',token:'AKT',amount});
const atom = (line,memo) => ({line,network:'Cosmos',token:'ATOM',amount:'0.000001',memo});
const ibc = (line,amount) => ({line,network:'Osmosis',token:'ATOM',amount});
const sections = [
  ['多网络转账参数',[
    akash(27),atom(28,memoBytes(512)),
    {line:29,network:'Cronos POS Chain',token:'CRO',amount:'Max',memo:'😂yes'},
    {line:30,network:'Fetch.ai',token:'FET',amount:'0.0001'},
    {line:31,network:'Juno',token:'JUNO',amount:'Max'},
    {line:32,network:'Osmosis',token:'OSMO',amount:'0.01',memo:'onekey'},
    {...ibc(33,'0.001'),memo:'123456'},
    {line:34,network:'Secret Network',token:'SCRT',amount:'0.0001'},
    {line:35,network:'Celestia',token:'TIA',amount:'0.0002'},
    {line:36,network:'Babylon Genesis',token:'BABY',amount:'1',memo:'👌'},
    {line:37,network:'Noble',token:'USDC',amount:'0.00001'},
  ]],
  ['Akash 金额与操作顺序',[akash(45,'0.000001'),akash(46,'Max'),akash(47,'Max'),akash(48)]],
  ['Osmosis 代币与网络费',[ibc(56,'unit'),ibc(57,'Max'),ibc(58,'0.001')]],
  ['备注与金额拦截及恢复',[
    atom(66,memoBytes(511)),atom(67,memoBytes(512)),
    {...akash(68),invalid:'minus'},{...akash(69,'0.000001'),invalid:'zero'},
    {...akash(70),invalid:'excess'},atom(71,'<script>alert(1)</script>&<>'),
  ]],
  ['Akash 耗时与重复进入',[akash(77),akash(78)]],
];
export const chapters = sections.map(([title,rows],i)=>({
  id:'COSMOS-PREVIEW-00'+(i+1),name:title+' · 仅预览',rows,
}));

function requireData(condition,message) {
  if (!condition) throw blocked(message);
}
function verify(condition,message) {
  if (!condition) throw new Error(message);
}
function reserveFor(c,fee) {
  return reserveUnits(c.feeToken,fee,c.feeDecimals,JSON.stringify({[c.feeToken]:{
    decimals:c.feeDecimals,ratio:c.ratio,source:c.source,
  }}));
}
function positive(text,decimals) {
  try { return toUnits(text,decimals)>0n; }
  catch { return false; }
}

// formatBalance can hide trailing units. A controlled reference may prove
// a short value only if it equals the actual display at base-unit precision.
function exactDisplay(text,decimals,reference) {
  const places=text.split('.')[1]?.length??0;
  const zeros=text.match(/^0\.(0*)/)?.[1].length??0;
  if(reference!==undefined) return positive(reference,decimals) && toUnits(reference,decimals)===toUnits(text,decimals);
  return Math.max(places,4+zeros)>=decimals;
}

// No default ratio, price, icon or address-book membership. They must come
// from a per-network reference independent of the receipt under test.
export function checkReference(spec,c) {
  if (spec.line===78 && c?.decimals===6 && c.feeToken==='AKT' && c.feeDecimals===6) return;
  const {line,network,token}=spec;
  const fixed={AKT:6,CRO:8,JUNO:6};
  const decimals=network==='Cosmos'?6:fixed[token];
  const valid=d=>Number.isInteger(d)&&d>=0&&d<=36;
  requireData(c?.source?.trim?.() && c.icon?.trim?.() && valid(c.decimals) && valid(c.feeDecimals) &&
    /^[A-Za-z][A-Za-z0-9]{0,14}$/.test(c.feeToken || ''),'缺少已核实的精度、图标、费用资产或来源');
  requireData(decimals===undefined || decimals===c.decimals,'资产精度与用例不一致');
  const isIbc=network==='Osmosis'&&token==='ATOM';
  if (isIbc) requireData(c.feeToken==='OSMO','IBC 试点需要独立的 OSMO 手续费');
  // Noble network metadata uses uusdc as the native denomination. The
  // transfer and fee rows must both be independently verified in display USDC.
  if (line===37) requireData(c.decimals===6 && c.feeToken==='USDC' && c.feeDecimals===6 &&
    c.fiat?.decimals===2,'Noble 需核实 USDC 同币付费、六位精度和两位法币显示');
  if (token===c.feeToken) requireData(c.decimals===c.feeDecimals,'同币付费须有一致精度');
  else requireData(token==='USDC'||isIbc,'本行要求同币付费');
  if (token===c.feeToken||line>=56 && line<=58) reserveFor(c,'0');
  if (line<=37) {
    requireData(positive(c.fiat?.price,36) && /^[A-Z]{3}$/.test(c.fiat?.currency) &&
      Number.isInteger(c.fiat.decimals) && c.fiat.decimals>=0 && c.fiat.decimals<=12 &&
      typeof c.multiFee==='boolean' && ['from','to'].every(k=>
      Array.isArray(c.labels?.[k]) && c.labels[k].length && c.labels[k].every(v=>typeof v==='string' && v.trim())),
    '缺少法币价格、费用档位或双方钱包及地址簿标签依据');
    if (line===27) requireData(c.multiFee,'本行需存在不同报价的费用档位');
  }
  if(line===31) {
    if(c.maxInput!==undefined) requireData(positive(c.maxInput,6),'缺少独立的 JUNO Max 输入值');
    if(c.multiFee) requireData(c.quotes && Object.values(c.quotes).length>=2 &&
      Object.values(c.quotes).every(f=>positive(f,6)),'缺少独立的 JUNO 多档报价');
    else requireData(positive(c.referenceFee,6),'缺少独立的 JUNO 单档报价');
  }
  if(line===47) requireData(c.quotes && Object.values(c.quotes).length>=2 &&
    Object.values(c.quotes).every(f=>positive(f,c.feeDecimals)),'缺少返回编辑后可独立比对的各档费用报价');
  if (line===57||line===58) requireData(positive(c.referenceFee,c.feeDecimals),
    '缺少预置快照对应的独立费用报价');
  if (line===77) requireData(c.normalNetwork===true,'未确认常规网络计时条件');
}

async function executeRow(spec, driver, step, generation) {
  const {line,token,network,memo,invalid}=spec;
  const {ui,fields,audit,config:c,now}=driver;
  const {decimals,feeDecimals,feeToken}=c;
  const multi=line<=37;
  let activeToken=token,activeConfig=c;
  const foreign=()=>feeToken!==activeToken;
  const feeUnits=text=>toUnits(text,feeDecimals);
  const units=text=>toUnits(text,decimals);
  const reserve=fee=>reserveFor(activeConfig,fee);
  const proof={icon:c.icon,memo,labels:multi?c.labels:undefined};
  await step('核对付款账户与网络',async()=>{await driver.prepare();await ui.home();return network+' / '+token;});

  async function begin() {
    return step('记录首页余额与历史基线',()=>audit.begin());
  }
  async function finish() {
    await step('取消后回读账户、余额与历史',async()=>{
      await ui.home();
      await audit.end();
      return '首页显示余额未变，未见新增转出或提交提示';
    });
  }
  if (line===78) {
    const initial=await begin();
    const sample=async()=>{
      const bytes=await audit.memory();
      requireData(Number.isSafeInteger(bytes)&&bytes>0,'缺少 Desktop 主进程内存读数');
      return bytes;
    };
    await step('记录初始内存',async()=>String(await sample())+' B');
    for(let i=1;i<=5;i++){
      if (i>1) {
        const next=await begin();
        verify(next.balances[token]===initial.balances[token],'重复进入期间首页余额偏离首次记录');
      }
      await step('第 '+i+' 次进入并退出发送页',async()=>{
        const start=now();
        await ui.start();
        await ui.cancel();
        await ui.home();
        return Math.round(now()-start)+' ms，RSS '+await sample()+' B';
      });
      await finish();
    }
    return '5 次恢复和 6 次内存读数';
  }
  let balance, rawBalance, baseline, sentAt, samePrincipal, firstBalance, ceiling, observations=0;
  let currentProof=proof;
  const expectedGas=(line===57||line===58)?reserve(c.referenceFee):null;
  let osmosisBaseline, highestOsmoFee=0n;
  async function open(offset,generated=false,note,selection) {
    if(selection) requireData(line===33 && generated && ['OSMO','ATOM'].includes(selection.token),
      '仅 Osmosis 双币用例可切换资产');
    activeToken=selection?.token??token;
    activeConfig=activeToken===token?c:driver.nativeConfig;
    if (offset!==undefined) {
      await step('等待同账户预置快照',()=>driver.waitSnapshot(expectedGas+offset));
    }
    baseline=await begin();
    if(line===33) {
      const visible=['ATOM','OSMO'].map(s=>baseline.balances[s]);
      requireData(visible.every(value=>positive(value,6)),'需能观察到 ATOM 和 OSMO 两种正余额');
      osmosisBaseline??=visible;
      verify(visible.every((value,i)=>value===osmosisBaseline[i]),'跨资产重开时首页余额发生变化');
    }
    if(line===48) {
      firstBalance??=baseline.balances[token];
      verify(firstBalance===baseline.balances[token],'两笔之间首页付款余额发生变化');
    }
    if(offset!==undefined){
      requireData(baseline.exact?.[feeToken]===true,'OSMO 余额显示精度不足，无法确认临界值');
      const observed=feeUnits(baseline.balances[feeToken]);
      requireData(observed===expectedGas+offset && observed>0n,'未观察到指定的 OSMO 临界余额');
    }
    currentProof=note?{...proof,memo:note.expected}:proof;
    if(selection) currentProof={icon:activeConfig.icon,memo:selection.memo,labels:activeConfig.labels};
    const writeMemo=async reselect=>{
      // Never reselect on L32: reselecting would hide a recipient lost
      // during Clear. A missing preservation policy blocks that observation.
      if(note) return note.run(await fields.memoEditor(line===32?undefined:reselect,{
        fresh:line===32 || line===71,
        keepRecipientOnClear:line===32 && c.keepRecipientOnClear===true,
      }));
      if(selection) return fields.memo(selection.memo,{fresh:true,reselect});
      return fields.memo(line===67?memoBytes(513):memo,{overflow:line===67,reselect});
    };
    const value=await step('打开表单并核对收付双方'+(memo?'、备注输入':''),
      ()=>ui.open({requireBalance:true,proof:currentProof,token:activeToken,
        fresh:Boolean(selection) || (line===48 && observations>0) || (generated && (line===32 || line===71)),
        onSend:()=>{sentAt=now();},writeMemo:memo?writeMemo:undefined}));
    requireData(value!=null,'未取得本笔可用余额');
    rawBalance=value;
    balance=units(value);
    if(line===33 && activeConfig.available!==undefined)
      requireData(exactDisplay(value,decimals,activeConfig.available),
        activeToken+' 可用余额与该资产的独立参考不符');
    if(spec.amount==='Max' || offset!==undefined || invalid==='excess')
      requireData(exactDisplay(value,decimals,c.available),'转出币余额精度不足或与本轮预置值不符');
    if (offset!==undefined) {
      samePrincipal??=balance;
      requireData(balance===samePrincipal,'两次快照的 ATOM 本金发生变化');
    }
    if (invalid && !generated) {
      const input={minus:'-',zero:'0',excess:formatUnits(balance+1n,decimals)}[invalid];
      await step('验证非法金额拦截 '+invalid,()=>fields.reject(invalid,input));
    }
    if(generated) return {balance,gas:foreign()?feeUnits(baseline.balances[feeToken]):null};
  }

  function checkQuote(quote,amount,short=false) {
    requireData(quote?.amount && quote?.fee,'当前转出行或费用不可读');
    const currentFee=feeUnits(quote.fee);
    requireData(currentFee>0n,'缺少正数费用，无法核对本批付费场景');
    if(line===33 && currentFee>highestOsmoFee) highestOsmoFee=currentFee;
    if (line===31) {
      const expected=c.multiFee?c.quotes[quote.level]:c.referenceFee;
      requireData(positive(expected,6) && currentFee===feeUnits(expected),'当前 JUNO 报价无法与独立参考对齐');
    } else if (amount==='Max' && !foreign() || line===56) {
      const exactFee=c.quotes?.[quote.level];
      requireData(exactDisplay(quote.fee,feeDecimals,exactFee),'费用精度不足或本轮预置报价发生变化');
    }
    if(expectedGas!==null) {
      requireData(currentFee===feeUnits(c.referenceFee),'报价漂移，快照条件失效');
      verify(Boolean(quote.insufficient)===short,'费用不足状态未按快照变化');
    }
    const held=foreign()?0n:reserve(quote.fee);
    const maximum=balance-held;
    if(ceiling===undefined || maximum<ceiling) ceiling=maximum;
    const requested=amount==='Max'?maximum:units(amount);
    requireData(requested>0n && requested<=maximum,'本次可用余额不足以构造该场景');
    if (amount!=='Max' && requested>1n)
      requireData(requested<maximum,'中间金额须严格小于本次最大可转额');
    if(line===56) requireData(baseline.exact?.[feeToken] &&
      feeUnits(baseline.balances[feeToken])>=reserve(quote.fee),'无法核实 OSMO 足额');
    if(line===47 && amount==='Max') requireData(maximum>units('0.001'),'新 Max 不大于手填金额');
    assertAmount(formatUnits(requested,decimals),quote.amount,decimals);
    if (amount==='Max') verify(units(quote.amount)+held===balance,'转出金额与总预留之和不等于可用余额');
    observations++;
    return '转出 '+quote.amount+' '+activeToken+'，费用 '+quote.fee+' '+feeToken+
      (memo?'，备注 '+Buffer.byteLength(currentProof.memo,'utf8')+' 字节逐字相同':'');
  }
  const fiat=amount=>step('核算法币并切回原币',()=>fields.fiat(amount,{...activeConfig.fiat,token:activeToken}));
  async function enter(amount,mode,autoFiat=multi) {
    if(line===33 && activeToken==='OSMO')
      requireData(units(amount)+reserve(formatUnits(highestOsmoFee,6))<balance,
        'OSMO 可用余额扣除已观察费用的预留后不足以构造中间金额');
    const entered=await step('输入 '+amount+' · '+mode,async()=>{
      const value=await fields.enter(amount,mode);
      if(line===31 && amount==='Max') {
        // Editing can display the entire balance. Only the receipt deducts
        // the quoted reserve in the ordinary full-balance mode.
        verify(units(value)>0n && units(value)<=balance,'JUNO Max 输入超出余额范围');
        if(c.maxInput===undefined) requireData(units(value)===balance,'JUNO Max 未填全部余额，缺独立输入依据');
        else verify(units(value)===units(c.maxInput),'JUNO Max 与独立输入预期不符');
      }
      return value;
    });
    if (autoFiat) {
      const estimate=await fiat(entered);
      if(amount==='Max') await step('切回后重新选定 Max',async()=>{
        const current=await fields.enter('Max');
        assertAmount(entered,current,decimals);
        return 'Max 输入值一致';
      });
      return estimate;
    }
  }
  async function inspect(amount,short) {
    let quote;
    await step(short?'验证费用不足且不能确认':'核对当前预览与独立预期',async()=>{
      let previewAt,readyAt;
      quote=await ui.showPreview({gasShort:short,onPreview:()=>{previewAt=now();},onReady:()=>{readyAt=now();}});
      const detail=checkQuote(quote,amount,short);
      if (line!==77) return detail;
      const elapsed=readyAt-previewAt,total=readyAt-sentAt;
      requireData(Number.isFinite(total)&&total>=elapsed&&elapsed>=0,'缺少完整计时点');
      const timing='发送至就绪 '+total.toFixed(1)+' ms，预览等待 '+elapsed.toFixed(1)+' ms';
      verify(elapsed<2000,timing+'，未达到小于 2 秒的要求');
      return detail+'，'+timing;
    });
    return quote;
  }
  async function preview(amount,mode='type',short=false) {
    await enter(amount,mode);
    return inspect(amount,short);
  }
  async function change(quote,amount,target) {
    let updated;
    await step('切换费用并用新报价复算',async()=>{
      updated=await ui.changeFee(quote,target);
      requireData(quote.level && updated.level && updated.level!==quote.level &&
        feeUnits(updated.fee)!==feeUnits(quote.fee),'费用档位或报价无法区分');
      if(target) verify(updated.level===target,'没有切回原费用档位');
      const detail=checkQuote(updated,amount);
      if (line===46) {
        const delta=reserve(updated.fee)-reserve(quote.fee);
        requireData(delta!==0n,'费用变化但预留未变化');
        verify(units(quote.amount)-units(updated.amount)===delta,'Max 变化量未抵消预留变化');
      }
      return detail;
    });
    return updated;
  }
  async function cancel() {
    await step('取消并返回首页',()=>ui.cancel());
    await finish();
  }

  if(line===45 || line===56) {
    for(const n of [1n,2n]){
      const amount=formatUnits(n,decimals);
      for(const mode of line===45?['type','paste']:['type']){
        await open();
        await preview(amount,mode);
        await cancel();
      }
    }
  } else if (line===57 || line===58) {
    for (const offset of line===57?[0n,1n]:[-1n,0n]) {
      await open(offset);
      await preview(spec.amount,'type',offset<0n);
      await cancel();
    }
  } else {
    await open();
    let quote=await preview(spec.amount);
    if (line===30) {
      await step('返回并清空金额',()=>ui.back());
      quote=await preview(spec.amount,'paste');
    }
    if ((multi && c.multiFee) || line===46 || line===47) {
      const other=await change(quote,spec.amount);
      if (line===46) await change(other,spec.amount,quote.level);
      if (line===47) {
        await step('返回编辑，替换旧 Max',()=>ui.back());
        const current=await preview('0.001');
        requireData(current.level && Object.hasOwn(c.quotes,current.level),'第二次预览无可核对的费用档位');
        verify(feeUnits(current.fee)===feeUnits(c.quotes[current.level]),'返回后报价与当前费用档位不符');
      }
    }
    await cancel();
    if (line===48) {
      await open();
      await preview('0.000001');
      await cancel();
    }
  }
  const fixed=observations;
  let extra='';
  if (generation) {
    const {record,stop}=generation;
    record.fixedPreviews=fixed;
    if(multi) record.multiFee=c.multiFee;
    if(line===30 || line===37) record.decimals=decimals;
    let config=c;
    if(line===33) {
      const native=driver.nativeConfig;
      requireData(native,'跨资产生成需要独立的 Osmosis/OSMO 参考数据');
      checkReference({line:32,network,token:'OSMO'},native);
      requireData(native.decimals===6 && decimals===6 && feeDecimals===6 && native.feeToken===feeToken &&
        native.icon!==c.icon && native.fiat.currency===c.fiat.currency &&
        native.fiat.decimals===c.fiat.decimals &&
        ['from','to'].every(k=>JSON.stringify(native.labels[k])===JSON.stringify(c.labels[k])),
        '双币参考需六位精度、不同图标、相同法币与同一对收付账户');
      config={...c,ratio:native.ratio};
      // Limit the generator using the highest fixed quote. Recheck against
      // the selected form's available balance before typing each native amount.
      const held=reserveFor(native,formatUnits(highestOsmoFee,6));
      const nativeCeiling=feeUnits(baseline.balances.OSMO)-held;
      if(nativeCeiling<ceiling) ceiling=nativeCeiling;
      if(native.available!==undefined) {
        requireData(positive(native.available,6),'缺少可核对的 OSMO 可用余额');
        const available=feeUnits(native.available)-held;
        if(available<ceiling) ceiling=available;
      }
    }
    let last;
    const real={
      open,fiat,cancel,
      // L27 models the fiat round-trip as its own explicit, repeatable command.
      enter:(amount,mode)=>enter(amount,mode,multi && line!==27),
      inspect:async(amount,short)=>{last=await inspect(amount,short);return last;},
      toggle:async(amount,target)=>{last=await change(last,amount,target);return last;},
      back:()=>step('生成路径返回编辑',()=>ui.back()),
      reject:(text,kind='excess')=>step('检查生成的金额拦截 '+kind,()=>{
        if(kind==='excess') requireData(exactDisplay(rawBalance,decimals,c.available),
          '超额输入需要本次可核对的完整余额');
        return fields.reject(kind,text);
      }),
    };
    extra=await step('属性与状态模型',()=>generateForRow({spec,config,record,stop,ceiling},real));
  }
  return '固定 '+fixed+' 次金额与费用核对，取消及恢复已检查'+(extra?'，'+extra:'');
}

function safeError(e) {
  if (e?.message==='__STOP_REQUESTED__') throw e;
  const detail=String(e?.message||'未取得检查结果').split('\n')[0]
    .replace(/\b[a-z0-9]+1[a-z0-9]{20,}\b/gi,'[地址]').slice(0,180);
  if (e?.blocked) return blocked(detail);
  return Error(/locator\.|page\.|Timeout|evaluate:/.test(detail)?'页面操作未完成，原始定位信息已隐藏':detail);
}

export async function runChapter(id, create, stop=()=>{}, selected, options={}) {
  const chapter=chapters.find(c=>c.id===id);
  if(!chapter) throw Error('未知的 Desktop Cosmos 预览章节');
  // Offline transfer profiles import the chapter data. Load Desktop helpers
  // only on execution because their constants read the local wallet config.
  const {createStepTracker, safeStep}=await import('../../../helpers/components.mjs');
  const t=createStepTracker(id);
  const rowResults=[];
  const context={testId:id,runId:randomUUID(),layer:'preview',platform:'desktop',startedAt:new Date().toISOString()};
  let halted=false, fatalRestore=false;
  for(const spec of chapter.rows){
    stop();
    const key='L'+spec.line;
    const row={ids:[key],complete:false,status:'skipped',detail:'',missing:''};
    rowResults.push(row);
    if(halted || (selected && !selected.includes(key))){
      row.missing=halted?'前序行失败或受阻，未执行':'本次未选择该行';
      t.skip(key,row.missing);
      continue;
    }
    let driver,started=false,auditing=false;
    const step=async (name,fn)=>{
      stop();
      try {
        const result=await fn();
        stop();
        t.add(key+' '+name,'passed',typeof result==='string'?result:'');
        return result;
      } catch(error) {
        const problem=safeError(error);
        problem.message=name+' · '+problem.message;
        throw problem;
      }
    };
    let failure, generation;
    try {
      if(generatedLines.has(spec.line)){
        const record=generationOptions(spec.line,options);
        context.generation??={};
        context.generation[key]=record;
        generation={record,stop};
      }
      driver=await create(spec);
      checkReference(spec,driver.config);
      started=true;
      const {audit}=driver;
      const tracked={...audit,
        begin:async()=>{const value=await audit.begin();auditing=true;return value;},
        end:async()=>{auditing=false;return audit.end();},
      };
      row.detail=await executeRow(spec,{...driver,audit:tracked},step,generation);
      await audit.check();
    } catch(error) {
      failure=error;
    } finally {
      if(driver){
        const cleanup=async (name,fn)=>{
          try {await fn();}
          catch(error){
            if(error.message==='__STOP_REQUESTED__'){failure=error;return;}
            fatalRestore=true;
            const reason=safeError(error);
            await safeStep(null,t,'恢复 '+key+' '+name,async()=>{throw reason;});
            row.missing='清理失败 · '+reason.message;
          }
        };
        if(started && failure?.message!=='__STOP_REQUESTED__') {
          await cleanup('本次弹层',async()=>{stop(); await driver.ui.restore();});
          if(auditing && !fatalRestore && failure?.message!=='__STOP_REQUESTED__')
            await cleanup('取消后审计',async()=>{stop(); await driver.ui.home(); await driver.audit.end();});
        }
        await cleanup('表单监听',()=>driver.fields.clean());
        if(started && failure?.message!=='__STOP_REQUESTED__' && !fatalRestore) {
          await cleanup('原网络与账户',async()=>{stop(); await driver.restoreNetwork();});
        }
        await cleanup('历史与监听',()=>driver.audit.close());
      }
    }
    if(failure) {
      const error=safeError(failure);
      const record=generation?.record;
      const sample=record?.samples.at(-1);
      const position=record?.fixedPreviews?
        '随机种子 '+record.randomSeed+'，已完成 '+record.completed+'/'+record.planned+
        (sample?.current?'，停在 '+sample.current:''):'';
      row.missing=[error.message,position,row.missing].filter(Boolean).join(' · ');
      if(error.blocked) t.skip(key,error.message);
      else await safeStep(null,t,key,async()=>{throw error;});
    }
    halted=Boolean(failure || fatalRestore);
    row.complete=!halted;
    row.status=fatalRestore?'failed':failure?(failure.blocked?'skipped':'failed'):'passed';
    if (!halted) t.add(key+' 恢复完成','passed',row.detail);
  }
  context.endedAt=new Date().toISOString();
  const result=t.result();
  return {...result,rowResults,context,fatalRestore,blocked:rowResults.some(r=>r.status==='skipped'),
    reason:rowResults.find(r=>r.missing && (!selected||selected.includes(r.ids[0])))?.missing ??
      rowResults.find(r=>r.missing)?.missing};
}
