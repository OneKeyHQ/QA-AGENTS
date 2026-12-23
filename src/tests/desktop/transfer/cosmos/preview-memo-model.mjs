// The recipient form closes when ui.open returns. Execute this submodel
// inside its writeMemo callback, before the only permitted Next action.
import fc from 'fast-check';

const check=(ok,message)=>{ if(!ok) throw Error(message); };
const bytes=text=>Buffer.byteLength(text,'utf8');

// Construct exact boundaries without filtering random strings. The model
// independently measures UTF-8, including the generated multi-byte tail.
function note(size) {
  const alphabet=fc.constantFrom('é','汉','🚀','🙂','ß','b');
  return fc.tuple(
    fc.shuffledSubarray(['é','中','🚀'],{minLength:3,maxLength:3}),
    fc.array(alphabet,{maxLength:10}),
    fc.constantFrom('start','middle','end'),fc.nat(500),
  ).map(([chars,extra,position,offset])=>{
    const insert=chars.concat(extra).join('');
    const filler=size-new TextEncoder().encode(insert).length;
    // Keep a single removable ASCII code point at the end of every 513 B note.
    const max=filler-Number(size===513);
    const at=position==='start'?0:position==='end'?max:offset%(max+1);
    return {op:'write',size,text:'a'.repeat(at)+insert+'a'.repeat(filler-at)};
  });
}

export function memoPlan(line) {
  if(line===32 || line===71) {
    return fc.tuple(note(511),note(512),fc.boolean(),line===71?note(513):fc.constant(null))
      .map(([short,full,reverse,over])=>{
        const [a,b]=reverse?[full,short]:[short,full];
        return over
          ? {steps:[a,b,over,{op:'shorten'}],expected:over.text.slice(0,-1)}
          : {steps:[a,{op:'clear'},b],expected:b.text};
      });
  }
  if(line===28 || line===66) return note(line===28?512:511).map(write=>({
    expected:write.text,steps:[write],
  }));
  check(line===67,'未知的备注边界');
  return fc.tuple(note(513),note(513),note(512),fc.boolean(),fc.boolean())
    .map(([first,second,legal,directFirst,warmup])=>{
      const fix=[{op:'shorten'}], reset=[{op:'clear'},legal];
      const steps=[...(warmup?[legal]:[]),first,...(directFirst?fix:reset),
        second,...(directFirst?reset:fix)];
      return {steps,expected:directFirst?legal.text:second.text.slice(0,-1)};
    });
}

// Only generated synthetic characters appear in these labels. No field
// readbacks, account or recipient identifiers are copied into the record.
const describe=c=>c.op==='write'?
  'write('+c.size+'B,'+c.text.replace(/a{2,}/g,s=>'a×'+s.length)+')':c.op;

export async function exerciseMemo(plan, editor, sample, record, stop) {
  const model={phase:'empty',text:''};
  const log=sample.memo={path:plan.steps.map(describe),executed:0,state:'empty'};
  const commands=plan.steps.map(cmd=>({
    check:m=>cmd.op==='write'?m.phase!=='over':m.phase==='over' || (cmd.op==='clear' && m.phase==='valid'),
    toString:()=>describe(cmd),
    async run(m,real) {
      stop();
      sample.current=describe(cmd);
      let text;
      if(cmd.op==='write') {
        text=cmd.text;
        check(bytes(text)===cmd.size,'生成的备注字节边界不符');
      } else if(cmd.op==='shorten') {
        check(m.text.endsWith('a'),'直接修正需要单字节尾字符');
        text=m.text.slice(0,-1);
      } else {
        check(cmd.op==='clear','未知的备注操作');
        text='';
      }
      const over=bytes(text)>512;
      const actual=cmd.op==='write'?await real.write(text):await real[cmd.op]();
      stop();
      check(actual?.sameRecipient===true,'备注模型发现收款人已改变');
      check(actual.text===text,'备注模型回读与本步预期不符');
      check(actual.over===over && actual.disabled===over,'备注模型的上限提示或下一步状态不符');
      m.text=text;
      log.state=m.phase=over?'over':text?'valid':'empty';
      log.executed++;
      record.memoCommands++;
      sample.current='open';
    },
  }));
  await fc.asyncModelRun(()=>({model,real:editor}),commands);
  check(log.executed===commands.length && model.phase==='valid' && model.text===plan.expected,
    '备注模型未完成或最终备注与预览预期不一致');
}
