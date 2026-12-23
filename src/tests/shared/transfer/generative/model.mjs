// Shared preview-only model. Chain bindings own observations and fee policy.
import fc from 'fast-check';
import {blocked, formatUnits, toUnits} from './amounts.mjs';

export function requireSample(condition,message) {
  if(!condition) throw blocked(message);
}
export function verify(condition,message) {
  if(!condition) throw Error(message);
}

export function runRecord(randomSeed, rowSeed, planned) {
  requireSample(Number.isInteger(randomSeed) && (randomSeed|0)===randomSeed &&
    Number.isInteger(rowSeed) && (rowSeed|0)===rowSeed,'需要有符号 32 位随机种子');
  requireSample(Number.isInteger(planned) && planned>=1 && planned<=4,'生成轮数应在 1–4 之间');
  return {randomSeed,rowSeed,planned,version:fc.__version,completed:0,commands:0,previews:0,samples:[]};
}

const states={
  open:['home'],negative:['edit'],enter:['edit','rejected'],excess:['edit'],invalid:['edit','rejected','filled','negativeReadback'],
  fiat:['filled'],below:['edit'],preview:['filled'],fee:['ready'],back:['ready'],
  cancel:['ready','short','rejected','edit'],
};

export function label(cmd) {
  if(cmd.selection) return 'open('+cmd.selection.token+','+cmd.selection.memo+')';
  if(cmd.op==='open' && cmd.offset!==undefined) return 'open(R'+(cmd.offset>=0?'+':'')+cmd.offset+')';
  if(cmd.op==='negative') return 'type(-5)';
  if(cmd.op==='enter') return cmd.value==='Max'?'Max':cmd.mode+'('+cmd.value+')';
  if(cmd.op==='below') return cmd.mode+'(Max-'+cmd.below+')';
  if(cmd.op==='excess') return 'reject(B+'+cmd.extra+')';
  if(cmd.op==='invalid') return 'reject('+(cmd.literal??(cmd.kind==='excess'?'B+'+cmd.extra:cmd.kind))+')';
  return cmd.op;
}

export function invalidInput(cmd, balance, decimals, step=1n) {
  if(cmd.literal!==undefined) {
    const text=cmd.literal;
    requireSample((cmd.kind==='minus' && /^-\d+$/.test(text)) ||
      (cmd.kind==='zero' && toUnits(text,decimals)===0n) ||
      (cmd.kind==='excess' && toUnits(text,decimals)>balance),'固定非法输入不符合当前样本条件');
    return text;
  }
  switch(cmd.kind) {
    case 'empty': return '';
    case 'minus': return '-';
    case 'zero': return '0';
    case 'excess': return formatUnits(balance+BigInt(cmd.extra)*step,decimals);
    default: throw Error('未定义的金额拦截类型');
  }
}

export function checkRejection(observed,kind,text,previous) {
  requireSample(observed && typeof observed.value==='string' &&
    ['disabled','zero','insufficient'].every(k=>typeof observed[k]==='boolean'),'缺少输入值、错误提示或按钮证据');
  verify(observed.value===(kind==='minus'?'':text) && observed.disabled &&
    observed.zero===(kind==='zero') && observed.insufficient===(kind==='excess'),
    '金额模型拦截状态不符 '+(previous??'empty')+' → '+kind);
}

async function advance(cmd,m,driver,sample,record) {
  switch(cmd.op) {
    case 'open': {
      const {balance,gas}=await driver.open(cmd,sample);
      const {token,memo}=cmd.selection??driver;
      if(cmd.selection) verify((!m.closed || token!==m.token) && memo!==m.memo,'未切换目标资产或备注');
      const key=driver.assetId??token;
      m.principals[key]??=balance;
      requireSample(m.principals[key]===balance,'同一条生成路径的本金发生变化');
      Object.assign(m,{balance,gas,token,memo,phase:'edit',input:null,invalid:null,tier:null,previousTier:null});
      break;
    }
    case 'excess':
      await driver.reject(formatUnits(m.balance+BigInt(cmd.extra),driver.decimals));
      m.phase='rejected';
      break;
    case 'negative': {
      // Desktop can suppress the minus keystroke and keep the digit. The
      // following standalone minus must still clear the field and disable Preview.
      const value=await driver.negative();
      requireSample(typeof value==='string','缺少负数输入回读');
      verify(value==='' || value==='5','负号仍能写入或数字异常');
      sample.negativeReadback=value;
      m.phase='negativeReadback';
      break;
    }
    case 'invalid': {
      verify(m.phase!=='negativeReadback' || (cmd.kind==='minus' && cmd.literal===undefined),'负数回读后须先核对独立负号拦截');
      const text=invalidInput(cmd,m.balance,driver.decimals,driver.step);
      checkRejection(await driver.reject(text,cmd.kind),cmd.kind,text,m.invalid);
      Object.assign(m,{invalid:cmd.kind,phase:'rejected',input:null});
      break;
    }
    case 'enter':
    case 'below': {
      let value=cmd.value;
      if(cmd.op==='below') {
        requireSample(m.minMax>BigInt(cmd.below),'本轮可转上限已不足以构造邻近金额');
        value=formatUnits(m.minMax-BigInt(cmd.below),driver.decimals);
      }
      await driver.enter(value,cmd.mode,m);
      Object.assign(m,{invalid:null,input:value,phase:'filled'});
      break;
    }
    case 'fiat':
      await driver.fiat(m.input);
      break;
    case 'preview':
    case 'fee': {
      const short=await driver.observe(m,cmd.op);
      m.phase=short?'short':'ready';
      record.previews++;
      break;
    }
    case 'back':
      await driver.back(m.input);
      Object.assign(m,{phase:'edit',input:null,previousTier:null,tier:null});
      break;
    case 'cancel':
      await driver.cancel();
      m.phase='home';
      m.input=null;
      m.closed++;
      break;
    default: throw Error('不支持的模型命令');
  }
}

export async function runSequence(path,driver,record,stop=()=>{}) {
  const sample={path:path.map(label),executed:0,state:'home'};
  record.samples.push(sample);
  const model={phase:'home',closed:0,principals:Object.create(null)};
  const commands=path.map(cmd=>({
    check(m) {
      // Never let asyncModelRun silently skip an inapplicable command.
      verify(Object.hasOwn(states,cmd.op) && states[cmd.op].includes(m.phase),'非法模型转换 '+m.phase);
      return true;
    },
    toString:()=>label(cmd),
    async run(m,real) {
      stop();
      sample.current=label(cmd);
      await advance(cmd,m,real,sample,record);
      stop();
      record.commands++;
      sample.executed++;
      sample.state=m.phase;
      delete sample.current;
    },
  }));
  await fc.asyncModelRun(()=>({model,real:driver}),commands);
  verify(model.phase==='home' && model.closed>0 && sample.executed===commands.length,
    '模型存在未执行的命令或未恢复首页');
  return sample;
}

// Never shrink, retry, or replay against a stateful session. A deterministic
// failure keeps its seed, sample ordinal, command and fast-check path.
export async function runGenerated(paths,driver,record,stop=()=>{},select=path=>path,execute=runSequence) {
  const property=fc.asyncProperty(paths,async draw=>{
    stop();
    await execute(select(draw,record.completed),driver,record,stop);
    record.completed++;
  });
  const result=await fc.check(property,{seed:record.rowSeed,numRuns:record.planned,endOnFailure:true});
  if(result.failed) {
    record.counterexamplePath=result.counterexamplePath;
    throw result.errorInstance ?? Error('生成路径未通过');
  }
  verify(record.completed===record.planned && record.previews>0,'生成式检查未完整执行');
}
