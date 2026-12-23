import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readCosmosPreview } from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';

const senderAddress='osmo1'+'x'.repeat(38);
const recipientAddress='osmo1'+'y'.repeat(38);
const terms={token:'ATOM',network:'Osmosis',feeToken:'OSMO',recipientAddress,senderAddress,timeout:0,
  proof:{icon:'https://fixture.invalid/atom.png',labels:{from:['One'],to:['Two','Book']},memo:'123456'}};
const modal=`<section data-testid="APP-Modal-Screen">
  <div data-testid="tx-confirmation-body">
    <div data-testid="transfer-tx-amount"><img src="https://fixture.invalid/atom.png"><span>-0.001 ATOM</span></div>
    <div data-testid="transfer-tx-action">
      <div><span>From</span><div><span>${senderAddress}</span><span>One</span></div></div>
      <div><span>To</span><div><span>${recipientAddress}</span><span>Two</span><span>Book</span></div></div>
      <div><span>Network</span><span>Osmosis</span></div>
    </div>
    <div><span>Memo/Tag/Note</span><div><span>123456</span></div></div>
  </div>
  <div data-testid="send-fee-container">0.000012 OSMO</div>
  <button data-testid="send-confirm-button">Confirm</button>
</section>`;
async function receipt(html, config=terms) {
  const {window}=new JSDOM(html,{runScripts:'outside-only'});
  window.HTMLElement.prototype.getBoundingClientRect=()=>({width:40,height:20,right:40,bottom:20});
  try {
    return await readCosmosPreview({evaluate:async fn=>window.eval('('+fn+')')()},config);
  } finally {window.close();}
}
test('IBC independently matches a visible token icon, both labels, fee denomination and exact memo',async()=>{
  assert.equal((await receipt(modal)).amount,'0.001');
  for(const [from,to] of [['OSMO','ATOM'],['atom.png','other.png'],['123456','12345'],['Two','Other'],['Book','Unknown']]){
    await assert.rejects(receipt(modal.replace(from,to)),e=>!e.blocked&&!e.message.includes('osmo1'));
  }
  for(const html of [modal.replace('Memo/Tag/Note','Title'),modal.replace(/<img[^>]+>/,'')]){
    await assert.rejects(receipt(html),{blocked:true});
  }
});
test('gas shortfall requires the actual warning, disabled confirm and independent quote',async()=>{
  const config={...terms,gasShort:true};
  const html=modal.replace('<button','<span>不足以支付网络费用</span><button disabled');
  assert.equal((await receipt(html,config)).fee,'0.000012');
  await assert.rejects(receipt(modal,config),/费用不足/);
  await assert.rejects(receipt(html.replace('不足以支付网络费用','Loading'),config),{blocked:true});
  await assert.rejects(receipt(html,terms),/费用不足/);
});

const chapters=()=>import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
const chapter=n=>'COSMOS-PREVIEW-00'+n;
const lines=[[27,28,29,30,31,32,33,34,35,36,37],[45,46,47,48],[56,57,58],[66,67,68,69,70,71],[77,78]];

// Only the UI surface is replaced. Assertions, row tracking and control flow
// are the same functions as the dedicated Desktop entry points.
function environment(change=()=>{}) {
  const events=[];
  const create=spec=>{
    const {line,token,network}=spec;
    const ibc=network==='Osmosis' && token==='ATOM';
    const decimals=token==='CRO'?8:6;
    const feeToken=ibc?'OSMO':token;
    const config={source:'test',icon:'https://fixture.invalid/'+token,decimals,feeToken,feeDecimals:6,ratio:'1',
      labels:{from:['One'],to:['Two']},multiFee:true,normalNetwork:true,fiat:{price:'1',currency:'USD',decimals:2},referenceFee:'0.000012'};
    if(!ibc) config.feeDecimals=decimals;
    config.available='1';
    if(line===35) Object.assign(config,{minimum:'1',step:'1'});
    if(line===31 || line===47) config.quotes={Normal:'0.000012',Fast:'0.000014'};
    const money=units=>String(units).padStart(decimals+1,'0').replace(new RegExp('(\\d{'+decimals+'})$'),'.$1');
    const mark=(action,value)=>events.push([line,action,value]);
    let amount,clock=0,funds=line===33?1000000:line===58?11:12;
    let level='Normal';
    const balances=()=>({balances:{[token]:'1',...(ibc?{OSMO:money(funds)}:{})},exact:{[token]:true,[feeToken]:true}});
    const quote=()=>{
      const units=level==='Fast'?14:12;
      return {level,amount:amount==='Max'?(ibc?'1':money(10**decimals-units)):amount,fee:money(units)};
    };
    const nativeConfig=line===33?{...config,icon:'https://fixture.invalid/OSMO'}:undefined;
    const state={config,nativeConfig,now:()=>clock,
      prepare:async()=>mark('prepare'),restoreNetwork:async()=>mark('restoreNetwork'),
      waitSnapshot:async units=>{mark('snapshot',units);funds=Number(units);},
      ui:{
        home:async()=>{},start:async()=>{mark('start');clock+=11;},
        open:async o=>{
          mark('open');o.onSend?.();clock+=100;level='Normal';
          if(o.writeMemo) await o.writeMemo(()=>{});
          return token==='BABY'?'2':'1';
        },
        showPreview:async ({onPreview,onReady,gasShort}={})=>{mark('preview',gasShort);onPreview?.();clock+=1000;onReady?.();return {...quote(),insufficient:gasShort};},
        back:async()=>mark('back'),cancel:async()=>mark('cancel'),restore:async()=>mark('restore'),
        changeFee:async(q,target)=>{level=target || 'Fast';mark('level',level);return quote();},
      },
      fields:{
        enter:async(text,mode)=>{mark('enter',mode);amount=text;return text==='Max'?'1':text;},
        fiat:async text=>{
          mark('fiat');
          if(line===37) return Number(text)<0.01?'<$0.01':'$0.01';
        },
        reject:async(kind,value)=>{
          mark(kind,value);
          return {value:value==='-'?'':value,zero:value==='0',insufficient:kind==='excess',disabled:true};
        },
        memoEditor:async()=>{
          let text='';
          const read=value=>{
            text=value;
            const over=Buffer.byteLength(text)>512;
            mark('memo',[Buffer.byteLength(text),over]);
            return {text,over,disabled:over,sameRecipient:true};
          };
          return {write:read,clear:()=>read(''),shorten:()=>read(text.slice(0,-1))};
        },
        memo:async(text,{overflow})=>mark('memo',[Buffer.byteLength(text),overflow]),
        clean:async()=>mark('clean'),
      },
      audit:{
        begin:async()=>{mark('begin');return balances();},end:async()=>{mark('end');return balances();},
        memory:async()=>{mark('rss');return 9999;},close:async()=>mark('close'),check:async()=>{},
      },
    };
    change(state,spec);
    return state;
  };
  return {create,events};
}

test('all five chapters and 26 rows take the actual input paths and release each session',async()=>{
  const {runChapter}=await chapters();
  const {events,create}=environment();
  const generated=[27,28,29,30,31,32,33,35,37,45,46,47,48,56,57,58,66,67,68,69,70,71];
  for(const [index,expected] of lines.entries()){
    const result=await runChapter(chapter(index+1),create,()=>{},undefined,{randomSeed:20261221,runs:2});
    assert.equal(result.status,'passed',JSON.stringify(result.errors)+result.reason);
    assert.deepEqual(result.rowResults.map(r=>r.ids[0]),expected.map(n=>'L'+n));
    assert.ok(result.rowResults.every(r=>r.complete&&r.status==='passed'&&r.detail&&!r.missing));
    assert.deepEqual(Object.keys(result.context.generation??{}),expected.filter(n=>generated.includes(n)).map(n=>'L'+n));
  }
  const values=(line,action)=>events.filter(([n,a])=>n===line&&a===action).map(e=>e[2]);
  assert.deepEqual(values(45,'enter').slice(0,4),['type','paste','type','paste']);
  assert.equal(values(45,'enter').length,8);
  assert.deepEqual(values(46,'level').slice(0,2),['Fast','Normal']);
  assert.ok(values(46,'level').length>=8);
  assert.equal(values(47,'back').length,5);
  assert.ok(values(48,'cancel').length>=6);
  assert.deepEqual(values(58,'preview'),[true,false,true,false,true,false]);
  assert.equal(values(70,'excess')[0],'1.000001');
  assert.ok(values(70,'excess').length>=3);
  assert.deepEqual([28,66,67].map(n=>values(n,'memo')[0][0]),[512,511,513]);
  assert.equal(values(78,'rss').length,6);
  assert.equal(values(78,'start').length,5);
  for(const line of lines.flat()){
    assert.equal(values(line,'close').length,1);
    assert.equal(values(line,'restoreNetwork').length,1);
  }
});

async function runOne(line,change) {
  const {runChapter}=await chapters();
  const {events,create}=environment(change);
  const result=await runChapter(chapter(lines.findIndex(list=>list.includes(line))+1),create,()=>{},['L'+line]);
  const row=result.rowResults.find(r=>r.ids[0]==='L'+line);
  assert.notEqual(result.status,'passed','an isolated row cannot stand in for its whole chapter');
  return {row,result,actions:events.map(e=>e[1])};
}

test('each of 26 rows rejects changed evidence, including one-unit Max errors, stale fees and wrong re-entry',async()=>{
  for(const line of lines.flat()){
    let attempts=0;
    const {row,actions}=await runOne(line,d=>{
      if(line===78) {
        const begin=d.audit.begin;
        d.audit.begin=async()=>++attempts===4?{balances:{AKT:'0.999999'}}:begin();
      } else if(line===46) {
        const change=d.ui.changeFee;
        d.ui.changeFee=async (...args)=>({...await change(...args),amount:'0.999988'});
      } else if(line===47) {
        const show=d.ui.showPreview;
        d.ui.showPreview=async o=>{
          const value=await show(o);
          return ++attempts===2?{...value,fee:'0.000012'}:value;
        };
      } else {
        const show=d.ui.showPreview;
        d.ui.showPreview=async o=>{
          const value=await show(o);
          if([30,45,48,56,57].includes(line) && !attempts++) return value;
          if(line===58) return {...value,insufficient:false};
          const wrong={29:'0.99999987',31:'0.999987',48:'0.001',57:'0.999999'};
          return {...value,amount:wrong[line]||'0'};
        };
      }
    });
    assert.equal(row.status,'failed','L'+line+' '+row.missing);
    assert.match(row.missing,/金额不一致|余额偏离|档位不符|费用不足状态/);
    assert.ok(actions.includes('end')&&actions.includes('restore')&&actions.includes('close'));
  }
});

test('missing references, stale balances or fee snapshots cannot be reported as success',async()=>{
  for(const [n,change] of [
    [27,d=>delete d.config.fiat],[29,d=>delete d.config.ratio],[31,d=>delete d.config.available],
    [47,d=>delete d.config.quotes],[56,d=>d.config.feeToken='ATOM'],
    [57,d=>d.waitSnapshot=async()=>{}],[58,d=>d.config.referenceFee='bad'],
    [77,d=>d.config.normalNetwork=false],[78,d=>d.audit.memory=async()=>undefined],
  ]) {
    const {row,actions}=await runOne(n,change);
    assert.equal(row.status,'skipped',row.missing);
    assert.ok(row.missing);
    if([27,29,47,56,58,77].includes(n)) assert.ok(!actions.includes('prepare'));
    if(n===57) assert.equal(actions.filter(a=>a==='preview').length,1);
  }
});

test('two seconds is excluded, cold start is separately recorded, missing timestamps block',async()=>{
  for(const [elapsed,status] of [[1999,'passed'],[2000,'failed'],[undefined,'skipped']]){
    const {row,result}=await runOne(77,d=>{
      const values=[0,800,elapsed===undefined?undefined:800+elapsed];
      d.now=()=>values.shift();
    });
    assert.equal(row.status,status,row.missing);
    if(status==='passed') assert.ok(result.steps.some(s=>s.detail.includes('2799.0 ms') && s.detail.includes('1999.0 ms')));
  }
});

test('cleanup failures halt remaining rows and a stop never leads to interaction',async()=>{
  const {runChapter}=await chapters();
  const {create,events}=environment(d=>d.restoreNetwork=async()=>{throw Error('原网络未恢复');});
  const result=await runChapter(chapter(2),create);
  assert.equal(result.fatalRestore,true);
  assert.equal(result.status,'failed');
  assert.deepEqual(result.rowResults.map(r=>r.status),['failed','skipped','skipped','skipped']);
  assert.equal(events.filter(e=>e[1]==='prepare').length,1);
  const interrupted=environment(d=>d.ui.showPreview=async()=>{throw Error('__STOP_REQUESTED__');});
  await assert.rejects(runChapter(chapter(2),interrupted.create),/__STOP_REQUESTED__/);
  assert.deepEqual(interrupted.events.slice(-2).map(e=>e[1]),['clean','close']);
  assert.equal(interrupted.events.some(e=>['cancel','restoreNetwork','restore'].includes(e[1])),false);
});

test('real preview module exports the five runnable chapters, rejects duplicate/mixed IDs before setup',async()=>{
  const module=await import('../../src/tests/desktop/transfer/cosmos/preview.mjs');
  const {chapters:groups}=await chapters();
  assert.deepEqual(module.testCases.slice(2).map(c=>[c.id,c.name]),groups.map(c=>[c.id,c.name]));
  assert.ok(module.testCases.every(c=>typeof c.fn==='function'));
  for(const ids of [[chapter(1),chapter(1)],[chapter(1),'COSMOS-001'],[chapter(6)]])
    await assert.rejects(module.run({},ids),/仅接受/);
});

test('reference and row filters are strict, snapshot polling is read-only',async()=>{
  const {selectedLines,references,waitForSnapshot}=await import('../../src/tests/desktop/transfer/cosmos/preview-session.mjs');
  const group=(await chapters()).chapters[2];
  assert.deepEqual(selectedLines(group,'L57, L58'),['L57','L58']);
  for(const filter of ['','L56,L56','L77']) assert.throws(()=>selectedLines(group,filter),{blocked:true});
  const config=environment().create(group.rows[1]).config;
  for(const raw of ['','{','{}',JSON.stringify({'Cosmos/ATOM':config})])
    assert.throws(()=>references(group.rows[1],raw),{blocked:true});
  assert.deepEqual(references(group.rows[1],JSON.stringify({'Osmosis/ATOM':config})),config);
  const wait=(amount,exact)=>waitForSnapshot({home:async()=>{}},{
    readBalances:async()=>({balances:{OSMO:amount},exact:{OSMO:exact}}),
  },config,()=>{},12n,0);
  assert.match(await wait('0.000012',true),/回读/);
  await assert.rejects(wait('0.000011',true),{blocked:true});
  await assert.rejects(wait('0.000012',false),{blocked:true});
});

test('only exact approved networks can be selected and an unrelated network is never changed back',async()=>{
  const {networkSession}=await import('../../src/tests/desktop/transfer/cosmos/preview-session.mjs');
  let name='Akash',search='',guarded=false;
  const events=[];
  const control=css=>({
    locator:control,getByText:(s,options)=>{assert.equal(options.exact,true);return control(s);},
    inputValue:async()=>search,waitFor:async()=>{},count:async()=>1,
    click:async()=>{assert.equal(guarded,true);guarded=false;
      if(css.includes('trigger-button')) events.push('selector');
      else {assert.equal(css,search);events.push(search);name=search;}},
    selectText:async()=>{},press:async key=>assert.equal(key,'Backspace'),
    pressSequentially:async s=>{search=s;},
  });
  const ui={guard:async()=>{guarded=true;},identity:async()=>name};
  const session=networkSession({locator:control},ui,()=>{},'Cosmos');
  await session.prepare();
  await session.restoreNetwork();
  assert.deepEqual(events,['selector','Cosmos','selector','Akash']);
  await session.prepare();
  name='Noble';
  await assert.rejects(session.restoreNetwork(),{blocked:true});
  name='Other';
  await assert.rejects(session.prepare(),{blocked:true});
  assert.equal(events.length,6);
});

test('a token badge cannot substitute for the main icon, risk confirmation blocks',async()=>{
  await assert.rejects(receipt(modal.replace('atom.png','other.png').replace('</div>','<div style="position:absolute"><img src="https://fixture.invalid/atom.png"></div></div>')),/图标/);
  await assert.rejects(receipt(modal.replace('<button','<span data-testid="sig-confirm-tx-risk-checkbox">Risk</span><button')),{blocked:true});
});
