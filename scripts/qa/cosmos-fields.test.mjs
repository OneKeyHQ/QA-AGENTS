import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';

const fields = () => import('../../src/tests/desktop/transfer/cosmos/preview-fields.mjs');
const terms = {currency:'USD',price:'12.5',decimals:2,token:'AKT'};

// Only a local DOM. No browser, clipboard, wallet or navigation implementation.
async function fixture(t, options = {}) {
  const {createFields} = await fields();
  const {window} = new JSDOM(
    '<section data-testid="APP-Modal-Screen">' +
    '<div data-testid="send-recipient-amount-form">' +
    '<textarea data-testid="send-recipient-input">test-account</textarea>' +
    '<div><span>Clear</span><textarea data-testid="send-memo-textarea"></textarea><span id="hint"></span></div></div>' +
    '<div><div id="row"><span>AKT</span><input data-testid="send-amount-input"/></div>' +
    '<div id="toggle"><span></span><svg></svg></div></div>' +
    '<button data-testid="send-max-button">Max</button><span id="error"></span>' +
    '<button data-testid="page-footer-confirm">Next</button></section>',{runScripts:'outside-only'});
  t.after(()=>window.close());
  const doc = window.document;
  const page = new EventEmitter();
  const find = sel => doc.querySelector(sel);
  const recipient = find('[data-testid=send-recipient-input]');
  const memo = find('[data-testid=send-memo-textarea]');
  const amount = find('input'), next = find('button[data-testid=page-footer-confirm]');
  const value = find('#toggle span'), unit = find('#row span');
  const clicks = [], pasted = [];
  let stopped = false;
  if (!options.noPaste) {
    window.DataTransfer = class {
      data = new Map();
      setData(type,text){ this.data.set(type,text); }
      getData(type){ return this.data.get(type); }
    };
    window.ClipboardEvent = class extends window.Event {
      constructor(type, config){ super(type,config); this.clipboardData=config.clipboardData; }
    };
  }
  const amountChanged = () => {
    const insufficient = Number(amount.value)>1;
    next.dataset.testid = insufficient?'send-insufficient-funds-button':'page-footer-confirm';
    next.textContent = insufficient?'Insufficient funds':'Preview';
    next.disabled = !amount.value || insufficient || amount.value==='0';
    if (options.allowInvalid) next.disabled=false;
    find('#error').textContent=amount.value==='0'||options.stale?'Cannot send 0 amount':'';
    value.textContent = options.estimate ?? '$0.01';
  };
  const input = el => el.dispatchEvent(new window.Event('input',{bubbles:true}));
  amount.addEventListener('input',amountChanged);
  memo.addEventListener('input',()=>{
    const over = Buffer.byteLength(memo.value,'utf8')>512 && !options.allowOver;
    find('#hint').textContent = over?'最大为 512 个字符':'';
    next.disabled = over || !recipient.value;
  });
  for (const el of [amount,memo]) {
    el.addEventListener('paste',e=>{
      pasted.push(e.clipboardData.getData('text/plain'));
      if(options.refusePaste) e.preventDefault();
    });
    el.addEventListener('beforeinput',e=>{
      assert.equal(e.inputType,'insertFromPaste');
      if(options.cancelInsert) e.preventDefault();
    });
  }
  find('[data-testid=send-recipient-amount-form] span').onclick = () => {
    memo.value='';
    if(options.clearAddress) recipient.value='';
    input(memo);
  };
  find('button[data-testid=send-max-button]').onclick=()=>{amount.value=options.max??'1';input(amount);};
  find('#toggle').onclick=()=>{
    const fiat=unit.textContent==='AKT';
    unit.textContent=fiat?'$':'AKT';
    amount.value=fiat?(options.linked ?? '0.0125'):(options.back ?? '0.001');
    value.textContent=fiat?'< 0.01 AKT':(options.estimate ?? '$0.01');
  };
  const loc = query => {
    const one=()=>{const rows=query();assert.equal(rows.length,1);return rows[0];};
    return {
      locator:sel=>loc(()=>query().flatMap(node=>{
        if (sel.startsWith('xpath=')){
          const result=doc.evaluate(sel.slice(6),node,null,7,null);
          return Array.from({length:result.snapshotLength},(_,i)=>result.snapshotItem(i));
        }
        return [...node.querySelectorAll(sel.replaceAll(':visible',''))];
      })),
      filter:({hasText})=>loc(()=>query().filter(node=>hasText.test(node.textContent))),
      getByText:pattern=>loc(()=>query().flatMap(node=>[...node.querySelectorAll('span,button')])
        .filter(node=>pattern.test(node.textContent))),
      isVisible:async()=>query().length===1,
      count:async()=>query().length,
      inputValue:async()=>one().value,
      isDisabled:async()=>one().disabled,
      isEditable:async()=>!one().readOnly && !one().disabled,
      textContent:async()=>one().textContent,
      innerText:async()=>one().textContent,
      evaluate:async(fn,arg)=>window.eval('('+fn+')')(one(),arg),
      click:async opts=>{
        const el=one();
        assert.ok(!opts?.force && el!==next && !el.disabled);
        clicks.push(el.textContent);
        el.click();
      },
      selectText:async()=>{ one().focus();one().select(); },
      focus:async()=>one().focus(),
      press:async key=>{
        assert.equal(key,'Backspace');
        const el=one(),start=el.selectionStart,end=el.selectionEnd;
        const from=start===end ? Math.max(0,start-1) : start;
        el.setRangeText('',from,end,'end');
        input(el);
      },
      pressSequentially:async text=>{
        if (text!=='-' || options.allowMinus) one().value+=text;
        input(one());
      },
    };
  };
  Object.assign(page,loc(()=>[doc]));
  page.mainFrame=()=>page;
  const stop=()=>{if(stopped)throw Error('__STOP_REQUESTED__');};
  const guard=async()=>{stop();if(doc.querySelector('[type=password]'))throw Object.assign(Error('locked'),{blocked:true});};
  const adapter=createFields(page,{guard,stop,timeout:35});
  return {adapter,page,amount,memo,recipient,next,clicks,pasted,doc,halt:()=>{stopped=true;}};
}

test('actual chapter generators drive the DOM adapter on form rows including repeat edits',async t=>{
  const {runChapter}=await import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
  const {formFixture}=await import('./cosmos-form-fixture.mjs');
  t.mock.method(console,'log',()=>{});
  for(const [group,selected] of [[1,['L28','L30','L32','L35']],[4,['L66','L67','L68','L69','L71']]]){
    const result=await runChapter('COSMOS-PREVIEW-00'+group,async spec=>{
      const sim=formFixture(spec);
      const dom=await fixture(t,{clearAddress:spec.line!==32,estimate:spec.line===32?'$0.01':'< $0.01'});
      const {adapter,doc,recipient,next,memo,amount}=dom;
      const unit=doc.querySelector('#row span');
      unit.textContent=spec.token;
      // For this controlled 1:1 rate the numeric value is unchanged.
      doc.querySelector('#toggle').onclick=()=>{
        unit.textContent=unit.textContent===spec.token?'$':spec.token;
      };
      let proof;
      return {...sim,fields:adapter,ui:{
        async home(){},
        async open(params){
          proof=params.proof;
          next.textContent='Next';
          next.disabled=false;
          memo.value='';
          amount.value='';
          await params.writeMemo?.(async()=>{
            assert.equal(recipient.value,'');
            assert.ok(next.disabled);
            recipient.value='test-account';
            next.disabled=false;
          });
          assert.equal(next.disabled,false);
          assert.equal(recipient.value,'test-account');
          return '1';
        },
        async showPreview(){
          assert.equal(next.disabled,false);
          assert.equal(next.textContent,'Preview');
          assert.equal(memo.value,proof.memo??'');
          return {amount:amount.value,fee:'0.000012',level:'Normal',insufficient:false};
        },
        async back(){},async cancel(){},async restore(){},
      }};
    },()=>{},selected,{randomSeed:20261221,runs:2});
    for(const key of selected){
      const row=result.rowResults.find(r=>r.ids[0]===key);
      assert.equal(row.status,'passed',row.missing);
      assert.equal(result.context.generation[key].completed,2);
    }
  }
});

test('generated AKT, CRO and JUNO cycles use DOM fiat conversion, Max re-selection and retained memo',async t=>{
  const {runChapter}=await import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
  const {feeFixture}=await import('./cosmos-fee-fixture.mjs');
  t.mock.method(console,'log',()=>{});
  for(const [line,badReturn] of [[27,false],[29,false],[31,false],[27,true]]){
    const key='L'+line;
    const {adapter,doc,next,memo,amount,clicks}=await fixture(t,{estimate:line===27?'< $0.01':'$0.10'});
    const unit=doc.querySelector('#row span');
    let sim,original;
    const result=await runChapter('COSMOS-PREVIEW-001',spec=>{
      sim=feeFixture(spec,{balance:line===29?100000000n:1000000n});
      sim.config.fiat.price='0.1';
      unit.textContent=spec.token;
      // One whole token in the form. Convert by shifting the decimal point.
      doc.querySelector('#toggle').onclick=()=>{
        if(unit.textContent===spec.token){
          original=amount.value;
          amount.value=original==='1'?'0.1':original.replace(/^0\./,'0.0');
          unit.textContent='$';
        }else{
          amount.value=badReturn && sim.stats.opens>1?'0.001':original;
          unit.textContent=spec.token;
        }
      };
      return {...sim,fields:{
        ...adapter,
        async memo(text,options){return sim.fields.memo(await adapter.memo(text,options));},
        async enter(text,mode){
          const actual=await adapter.enter(text,mode);
          assert.equal(actual,await sim.fields.enter(text,mode));
          return actual;
        },
        async fiat(text,terms){
          await adapter.fiat(text,terms);
          await sim.fields.fiat(amount.value,terms);
        },
      },ui:{
        ...sim.ui,
        async open(params){
          next.textContent='Next';
          next.disabled=false;
          amount.value=memo.value='';
          return sim.ui.open(params);
        },
        async showPreview(params){
          assert.equal(next.disabled,false);
          assert.equal(memo.value,spec.memo??'');
          assert.equal(unit.textContent,spec.token);
          return sim.ui.showPreview(params);
        },
      }};
    },()=>{},[key],{randomSeed:20261221,runs:2});
    const row=result.rowResults.find(r=>r.ids[0]===key);
    const record=result.context.generation[key];
    if(badReturn){
      assert.equal(row.status,'failed');
      assert.match(row.missing,/金额不一致/);
      assert.equal(record.samples[0].current,'fiat');
      assert.equal(sim.stats.previews,1);
      continue;
    }
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.completed,2);
    const maxClicks=clicks.filter(s=>s==='Max').length;
    assert.equal(clicks.length-maxClicks,2*sim.stats.fiats);
    if(line===27) assert.ok(sim.stats.fiats>sim.stats.previews);
    else assert.equal(maxClicks,2*(sim.stats.previews-record.completed));
  }
});

test('L37 DOM round trips keep tiny USDC intact on both sides of the USD 0.01 threshold at 1.25',async t=>{
  const {runChapter}=await import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
  const {assetFixture}=await import('./cosmos-asset-fixture.mjs');
  t.mock.method(console,'log',()=>{});
  for(const stale of [false,true]){
    const {adapter,amount,doc,clicks,pasted}=await fixture(t);
    const unit=doc.querySelector('#row span'),quote=doc.querySelector('#toggle span');
    unit.textContent='USDC';
    // All five generated amounts are at most 0.008001 USDC. Represent their
    // exact converted value in hundredths of a micro-dollar, without floats.
    let original,converted,sim;
    amount.addEventListener('input',()=>{
      original=amount.value;
      const micro=BigInt((original.split('.')[1]??'').padEnd(6,'0'));
      const usd=micro*125n;
      converted='0.'+String(usd).padStart(8,'0');
      quote.textContent=usd<1000000n && !(stale && micro===7999n)?'< $0.01':'$0.01';
    });
    doc.querySelector('#toggle').onclick=()=>{
      const toFiat=unit.textContent==='USDC';
      unit.textContent=toFiat?'$':'USDC';
      amount.value=toFiat?converted:original;
    };
    const result=await runChapter('COSMOS-PREVIEW-001',spec=>{
      sim=assetFixture(spec,{price:'1.25'});
      return {...sim,fields:{
        ...adapter,
        async enter(text,mode){
          const value=await adapter.enter(text,mode);
          assert.equal(value,await sim.fields.enter(amount.value,mode));
          return value;
        },
        async fiat(text,terms){
          const observed=await adapter.fiat(text,terms);
          assert.equal(unit.textContent,'USDC');
          assert.equal(amount.value,text);
          assert.equal(observed,await sim.fields.fiat(amount.value,terms));
          return observed;
        },
      }};
    },()=>{},['L37'],{randomSeed:20261221,runs:2});
    const row=result.rowResults.find(r=>r.ids[0]==='L37');
    const record=result.context.generation.L37;
    assert.equal(record.threshold,'8000');
    assert.equal(sim.stats.cancels,sim.stats.opens);
    if(stale){
      assert.equal(row.status,'failed');
      assert.match(row.missing,/法币估值/);
      assert.match(record.samples[0].current,/\(0\.007999\)$/);
      assert.ok(!sim.observations.some(o=>o.input==='0.007999'));
      continue;
    }
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.completed,2);
    assert.equal(clicks.length,22);
    assert.ok(pasted.length);
    for(const input of ['0.000001','0.007999','0.008','0.008001']){
      const observations=sim.observations.filter(o=>o.input===input);
      assert.equal(observations.length,2);
      const expected=['0.000001','0.007999'].includes(input)?'<$0.01':'$0.01';
      assert.ok(observations.every(o=>o.amount===input && o.estimate===expected));
    }
  }
});

test('paste and keyboard routes actually differ, adjacent amounts survive readback, Max is observed',async t=>{
  const {adapter,amount,pasted,clicks}=await fixture(t);
  for (const text of ['0.000001','0.000002']) {
    assert.equal(await adapter.enter(text),text);
    assert.equal(await adapter.enter(text,'paste'),text);
    assert.equal(amount.value,text);
  }
  assert.deepEqual(pasted,['0.000001','0.000002']);
  assert.equal(await adapter.enter('Max'),'1');
  assert.deepEqual(clicks,['Max']);
});

test('paste unsupported or denied is blocked, never typed in its place',async t=>{
  for(const option of [{noPaste:true},{refusePaste:true},{cancelInsert:true}]){
    const {adapter,amount}=await fixture(t,option);
    await assert.rejects(adapter.enter('0.000001','paste'),{blocked:true});
    assert.equal(amount.value,'');
  }
});

test('memo 511/512 accepted; 513 rejected, cleared and missing recipient reselected before 512',async t=>{
  const sample=n=>'a'.repeat(n-4)+'🚀';
  const {adapter,pasted,clicks,recipient,next}=await fixture(t,{clearAddress:true});
  for(const n of [511,512]) assert.equal(await adapter.memo(sample(n)),sample(n));
  let restores=0;
  const restored=await adapter.memo(sample(513),{overflow:true,reselect:async()=>{
    restores++;recipient.value='test-account';next.disabled=false;
  }});
  assert.equal(restored,sample(512));
  assert.equal(restores,1);
  assert.deepEqual(clicks,['Clear']);
  assert.deepEqual(pasted.map(value=>Buffer.byteLength(value)),[511,512,513,512]);
});

test('OSMO Clear must never hide recipient loss by silently reselecting the same account',async t=>{
  const {runChapter}=await import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
  const {formFixture}=await import('./cosmos-form-fixture.mjs');
  for(const keepRecipientOnClear of [undefined,true]){
    const {adapter}=await fixture(t,{clearAddress:true});
    let sim;
    const result=await runChapter('COSMOS-PREVIEW-001',spec=>{
      sim=formFixture(spec);
      sim.config.keepRecipientOnClear=keepRecipientOnClear;
      sim.fields.memoEditor=adapter.memoEditor;
      return sim;
    },()=>{},['L32'],{runs:1});
    const row=result.rowResults.find(r=>r.ids[0]==='L32');
    assert.equal(row.status,keepRecipientOnClear?'failed':'skipped',row.missing);
    assert.match(row.missing,/收款/);
    assert.equal(sim.events.includes('reselect'),false);
    assert.equal(sim.stats.previews,1);
    assert.equal(sim.stats.opens,sim.stats.cancels);
  }
});

test('fresh cross-asset memo catches old content before clearing or pasting anything',async t=>{
  const {adapter,memo,next,pasted,clicks}=await fixture(t);
  assert.equal(await adapter.memo('onekey',{fresh:true}),'onekey');
  for (const value of ['onekey',' ', 'a'.repeat(513)]) {
    memo.value=value;
    next.disabled=value.length>512;
    await assert.rejects(adapter.memo('123456',{fresh:true}),/上一笔备注/);
    assert.equal(memo.value,value);
  }
  assert.deepEqual(pasted,['onekey']);
  assert.deepEqual(clicks,[]);
  next.disabled=false;
  assert.equal(await adapter.memo('123456'),'123456');
});

test('memo over-limit false pass fails without advancing',async t=>{
  const {adapter,clicks}=await fixture(t,{allowOver:true});
  await assert.rejects(adapter.memo('a'.repeat(509)+'🚀',{overflow:true}),/513/);
  assert.deepEqual(clicks,[]);
});

test('memo editor observes mixed UTF-8 boundaries, direct deletion, repeat overflow and clear',async t=>{
  const {adapter,clicks,pasted,memo}=await fixture(t);
  const editor=await adapter.memoEditor();
  const a='中é'+'a'.repeat(506), b=a+'a', c=b+'a';
  const expected=(text,over=false)=>({text,over,disabled:over,sameRecipient:true});
  assert.deepEqual(await editor.write(a),expected(a));
  assert.deepEqual(await editor.write(b),expected(b));
  assert.deepEqual(await editor.write(c),expected(c,true));
  memo.select();
  assert.deepEqual(await editor.shorten(),expected(b));
  assert.deepEqual(await editor.write(c),expected(c,true));
  assert.deepEqual(await editor.clear(),expected(''));
  assert.deepEqual(await editor.write(b),expected(b));
  assert.deepEqual(clicks,['Clear']);
  assert.deepEqual(pasted,[a,b,c,c,b]);
});

test('editor blocks unsupported edits and stops before an edit after a lock or stop',async t=>{
  const {adapter,pasted,clicks,memo,doc,halt}=await fixture(t);
  const editor=await adapter.memoEditor();
  for (const text of ['','a'.repeat(514)]) await assert.rejects(editor.write(text),{blocked:true});
  const text='a'.repeat(509)+'🚀';
  await editor.write(text);
  await assert.rejects(editor.shorten(),{blocked:true});
  doc.body.insertAdjacentHTML('beforeend','<input type="password">');
  await assert.rejects(editor.clear(),{blocked:true});
  halt();
  await assert.rejects(editor.write('a'),/__STOP_REQUESTED__/);
  assert.equal(memo.value,text);
  assert.deepEqual(pasted,[text]);
  assert.deepEqual(clicks,[]);
});

test('a stale overflow hint after shortening fails even when Next has recovered',async t=>{
  const {adapter,memo,next,doc}=await fixture(t);
  const editor=await adapter.memoEditor();
  await editor.write('a'.repeat(513));
  memo.addEventListener('input',()=>{ doc.querySelector('#hint').textContent='最大为 512 个字符'; });
  await assert.rejects(editor.shorten(),/提示未清除/);
  assert.equal(next.disabled,false);
});

test('editor cannot continue with a changed recipient, an enabled empty address or restored stale memo',async t=>{
  for (const fault of ['changed','enabled','stale']) {
    const {adapter,memo,next,recipient}=await fixture(t,{clearAddress:true});
    let restores=0;
    const editor=await adapter.memoEditor(async()=>{
      restores++;
      recipient.value=fault==='changed'?'another-account':'test-account';
      next.disabled=false;
      if (fault==='stale') memo.value='old';
    });
    await editor.write('a'.repeat(513));
    if (fault==='enabled') memo.addEventListener('input',()=>{next.disabled=false;});
    await assert.rejects(editor.clear(),e=>!e.blocked && /收款人改变|地址为空|备注回读/.test(e.message) &&
      !e.message.includes('account'));
    assert.equal(restores,fault==='enabled'?0:1);
  }
});

test('minus, zero and excess require their respective UI and recovery before preview',async t=>{
  const {adapter,next,clicks}=await fixture(t);
  for(const [kind,text] of [['minus','-'],['zero','0'],['excess','1.000001']]){
    await adapter.reject(kind,text);
    assert.equal(next.disabled,true);
    await adapter.enter('0.001');
    assert.equal(next.disabled,false);
  }
  assert.deepEqual(clicks,[]);
});

test('zero, excess and minus can replace each other while remaining disabled',async t=>{
  const {adapter,clicks,next}=await fixture(t);
  for(const [kind,text] of [['zero','0'],['excess','1.000001'],['zero','0'],['minus','-']]){
    assert.deepEqual(await adapter.reject(kind,text),{
      value:kind==='minus'?'':text,zero:kind==='zero',insufficient:kind==='excess',disabled:true,
    });
  }
  await adapter.enter('0.000001','paste');
  assert.equal(next.disabled,false);
  assert.deepEqual(clicks,[]);
});

test('stale zero warning on a different invalid input fails despite disabled preview',async t=>{
  for(const [kind,text] of [['excess','1.000001'],['minus','-']]) {
    const {adapter,next}=await fixture(t,{stale:true});
    await adapter.reject('zero','0');
    await assert.rejects(adapter.reject(kind,text),/非法输入拦截不符/);
    assert.equal(next.disabled,true);
  }
});

test('enabled invalid submission, accepted minus and stale warnings fail',async t=>{
  for(const [opts,kind,val] of [[{allowInvalid:true},'zero','0'],[{allowMinus:true},'minus','-'],[{allowInvalid:true},'excess','1.000001']]){
    const {adapter,clicks}=await fixture(t,opts);
    await assert.rejects(adapter.reject(kind,val),e=>!e.blocked);
    assert.deepEqual(clicks,[]);
  }
  const {adapter}=await fixture(t,{stale:true});
  await adapter.reject('zero','0');
  await assert.rejects(adapter.enter('0.001'),/恢复/);
});

test('fiat preview, conversion, original amount and sub-cent hint are independently checked',async t=>{
  for(const option of [{},{estimate:'< $0.01',linked:'0.000001',back:'0.000001'}]){
    const {adapter,clicks}=await fixture(t,option);
    const value=option.back??'0.001';
    await adapter.enter(value);
    await adapter.fiat(value,{...terms,price:option.back?'1':terms.price});
    assert.equal(clicks.length,2);
  }
  for(const option of [{estimate:'$0.02'},{linked:'0.125'},{back:'0.001001'}]){
    const {adapter}=await fixture(t,option);
    await adapter.enter('0.001');
    await assert.rejects(adapter.fiat('0.001',terms),e=>!e.blocked);
  }
});

test('Max uses the observed quantity, including values beyond Number precision',async t=>{
  const max='9007199254740993.00000001';
  const {adapter,amount,clicks}=await fixture(t,{
    max,estimate:'$9,007,199,254,740,993.00',linked:max,back:max,
  });
  await adapter.enter('Max');
  await adapter.fiat('Max',{...terms,price:'1'});
  assert.equal(amount.value,max);
  assert.equal(clicks.length,3);
});

test('ambiguous, read-only and non-reversible widgets block without clicks',async t=>{
  const {adapter,amount,clicks,doc}=await fixture(t);
  const clone=amount.cloneNode();
  amount.after(clone);
  await assert.rejects(adapter.enter('1'),{blocked:true});
  clone.remove();
  amount.readOnly=true;
  await assert.rejects(adapter.reject('minus','-'),{blocked:true});
  amount.readOnly=false;
  await adapter.enter('0.001');
  doc.querySelector('#toggle svg').remove();
  await assert.rejects(adapter.fiat('0.001',terms),{blocked:true});
  assert.deepEqual(clicks,[]);
});

test('unknown rate blocks before switch, lock and stop suppress edits',async t=>{
  const {adapter,amount,doc,halt,clicks}=await fixture(t);
  await adapter.enter('0.001');
  await assert.rejects(adapter.fiat('0.001',undefined),{blocked:true});
  doc.body.insertAdjacentHTML('beforeend','<input type="password">');
  await assert.rejects(adapter.enter('1'),{blocked:true});
  halt();
  await assert.rejects(adapter.enter('1'),/__STOP_REQUESTED__/);
  assert.equal(amount.value,'0.001');
  assert.deepEqual(clicks,[]);
});

test('special memo stays literal; unexpected popup, dialog and navigation are reported and listeners removed',async t=>{
  const value='<script>alert(1)</script>&<>';
  for (const event of ['dialog','popup','framenavigated']) {
    const {adapter,page,memo}=await fixture(t);
    await adapter.memo(value);
    assert.equal(memo.value,value);
    page.emit(event,page);
    await assert.rejects(adapter.clean(),/备注/);
    assert.equal(page.eventNames().length,0);
  }
});
