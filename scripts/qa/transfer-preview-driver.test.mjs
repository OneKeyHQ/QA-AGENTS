// Local DOM contract for the real driver. No browser transport, wallet or OS clipboard.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {prepare} from '../../src/tests/desktop/transfer/preview/plan.mjs';
import {createDesktopPreviewDriver} from '../../src/tests/desktop/transfer/preview/driver.mjs';
import {encodeRecipient} from '../../src/tests/shared/transfer/generative/recipient.mjs';
import {runRecord,runSequence} from '../../src/tests/shared/transfer/generative/model.mjs';

function fixture(test,changes={}) {
  const trx=changes.tron;
  const chain=trx?'tron':'evm', id=trx?'TRON-003':'EVM-004';
  const account=n=>encodeRecipient({chain},new Uint8Array(20).fill(n));
  const {t}=prepare('PREVIEW-'+id,{id,source:'local test',networkId:trx?'tron--0x2b6653dc':'evm--56',
    token:trx?'TRX':'USDT',feeToken:trx?'TRX':'BNB',contract:trx?'':account(3),payer:'user',
    recipientActive:true,bandwidthCoversFee:true,step:'1',minimum:'1',ceiling:'0.1',
    from:account(1),to:account(2),decimals:trx?6:18,available:'1',gas:'1',fee:trx?'0':'0.001',
    icon:'https://example.invalid/token',accounts:{primary:{walletName:'QA',accountName:'A'},
      secondary:{walletName:'QA',accountName:'B'}}});
  const {window}=new JSDOM('',{runScripts:'outside-only'});
  test.after(()=>window.close());
  window.HTMLElement.prototype.getBoundingClientRect=()=>({width:30,height:20,right:30,bottom:20});
  const doc=window.document, clicks=[], searches=[];
  const button=(id,text)=>'<button data-testid="'+id+'">'+text+'</button>';
  const portfolio=()=>[...new Set([t.token,t.feeToken])].map(symbol=>
    '<div data-testid="home-token-item-'+t.networkId+'-'+symbol+'"><div><span>'+symbol+
    '</span></div><div><span>'+(changes.balance??'1')+'</span></div></div>').join('');
  doc.body.innerHTML='<div data-testid="AccountSelectorTriggerBase"><span data-testid="account-name">A</span></div>'+
    '<span data-testid="account-network-trigger-button-text">'+t.network+'</span>'+button('home-send-button','Send')+
    button('home-tab-history','History')+button('home-tab-portfolio','Assets')+button('wallet-refresh-manually','Refresh')+
    '<aside>'+portfolio()+'</aside><section></section>';
  const show=html=>{doc.querySelector('section').innerHTML=html?'<main data-testid="APP-Modal-Screen">'+
    button('nav-header-close','Close')+html+'</main>':'';};
  const row=button('asset-selector-token-item-'+t.networkId+'-'+t.token,'<span>'+t.token+'</span>');
  const form='<div data-testid="send-recipient-amount-form"><textarea data-testid="send-recipient-input"></textarea>'+
    '<button data-testid="send-recipient-quick-account-tab" aria-selected="true">Accounts</button>'+
    '<span data-testid="send-recipient-quick-wallet-toggle">QA</span>'+button('send-recipient-item-'+t.from,'<span>A</span>')+
    button('send-recipient-item-'+(changes.address??t.to),'<span>B</span>')+'</div>'+button('page-footer-confirm','Next');
  const edit=()=>'<input data-testid="send-amount-input" value="'+value+'"><div><span>Available</span><div><span>1</span>'+
    '<span>'+t.token+'</span></div>'+button('send-max-button','Max')+'</div><span id="warning"></span>'+
    button('page-footer-confirm','Preview');
  const details=(label,data)=>'<div><span>'+label+'</span><span>'+data+'</span></div>';
  const receipt=()=>'<div data-testid="tx-confirmation-body"><div data-testid="transfer-tx-amount"><img src="'+
    (changes.icon??t.icon)+'">-'+value+' '+t.token+'</div><div data-testid="transfer-tx-action">'+
    details('From',t.from)+details('To',changes.to??t.to)+details('Network',t.network)+'</div></div>'+
    '<div data-testid="send-fee-container"><div>'+(trx || changes.sponsored?'':button('send-fee-selector','Standard'))+
    '</div><div><span>'+(changes.fee??t.fee)+' '+t.feeToken+'</span></div></div>'+
    button('send-confirm-button','Confirm')+button('nav-header-back','Edit')+button('send-cancel-button','Cancel');
  let value='';
  function click(el) {
    const label=el.textContent;
    clicks.push(label);
    switch(label) {
      case 'History': doc.querySelector('aside').innerHTML=changes.history?'<div data-testid="tx-action-common-list-view">Sent</div>':
        '<div data-testid="Wallet-No-History-Empty">Empty</div>'; return;
      case 'Assets': doc.querySelector('aside').innerHTML=portfolio(); return;
      case 'Refresh': el.disabled=true; setTimeout(()=>{el.disabled=false;},10); return;
      case 'Send': value=''; return show('<span>Select crypto</span><input placeholder="Search symbol or contract address">'+
        '<article>'+row+(trx?'':row)+'</article>');
      case t.token: return show(form);
      case 'Next': assert.equal(doc.querySelector('textarea').value,t.to); return show(edit());
      case 'Edit': return show(edit());
      case 'Preview': assert.ok(value); return show(receipt());
      case 'Cancel': case 'Close': return show('');
      default: assert.fail('unexpected click '+label);
    }
  }
  function input(text) {
    value=text==='-'?'':text==='-5' && !changes.signed?'5':text;
    doc.querySelector('main input').value=value;
    const zero=/^0(\.0+)?$/.test(value), excess=value.startsWith('1.');
    doc.querySelector('#warning').textContent=zero?'Cannot send 0 amount':'';
    const next=doc.querySelector('[data-testid="page-footer-confirm"]');
    next.disabled=!value || zero || excess;
    next.textContent=excess?'Insufficient funds':'Preview';
  }
  function locator(query,selector) {
    const one=()=>{const els=query();assert.equal(els.length,1);return els[0];};
    const nested=css=>query().flatMap(el=>[...el.querySelectorAll(css)]);
    return {
      selector,count:async()=>query().length,evaluate:async(fn,arg)=>window.eval('('+fn+')')(one(),arg),
      locator:css=>locator(()=>nested(css.replaceAll(':visible','')),css.replaceAll(':visible','')),
      getByText:re=>locator(()=>nested('span,button').filter(e=>typeof re==='string'?e.textContent===re:re.test(e.textContent))),
      filter:({has,hasNot,hasText})=>locator(()=>query().filter(el=>(!has || el.querySelector(has.selector)) &&
        (!hasNot || !el.querySelector(hasNot.selector)) && (!hasText || hasText.test(el.textContent)))),
      textContent:async()=>one().textContent,getAttribute:async k=>one().getAttribute(k),inputValue:async()=>one().value,
      isVisible:async()=>!!one(),isDisabled:async()=>!!one().disabled,isEnabled:async()=>!one().disabled,
      isEditable:async()=>!one().disabled,selectText:async()=>one().select(),
      press:async key=>{assert.equal(key,'Backspace');input('');},pressSequentially:async text=>input(text),
      click:async opts=>{assert.ok(!opts.force);click(one());},
      fill:async text=>{
        one().value=text;
        if (one().placeholder) {
          searches.push(text);
          doc.querySelector('article').innerHTML=text===t.contract?row:'';
        } else assert.equal(one().dataset.testid,'send-recipient-input');
      },
    };
  }
  const page=Object.assign(new EventEmitter(),locator(()=>[doc]),{
    evaluate:async(fn,arg)=>window.eval('('+fn+')')(arg),
    evaluateHandle:async fn=>{
      const observer=await page.evaluate(fn);
      return {evaluate:async read=>read(observer),dispose:async()=>{}};
    },
  });
  const driver=createDesktopPreviewDriver(page,t,()=>{if(changes.stop) throw Error('__STOP_REQUESTED__');});
  return {driver,clicks,searches,t,doc,page};
}

test('EVM: disambiguate same-symbol tokens by full contract, repair invalid input, return, cancel and audit',async test=>{
  const {driver,searches,clicks,t,page}=fixture(test);
  const record=runRecord(1,2,1);
  await runSequence([{op:'open'},{op:'negative'},{op:'invalid',kind:'minus'},{op:'invalid',kind:'zero',literal:'0.000'},
    {op:'invalid',kind:'excess',extra:1},{op:'enter',mode:'type',value:'0.001'},{op:'preview'},
    {op:'back'},{op:'invalid',kind:'empty'},{op:'enter',mode:'type',value:'0.002'},{op:'preview'},{op:'cancel'}],driver,record);
  await driver.close();
  assert.equal(record.samples[0].negativeReadback,'5');
  assert.equal(record.previews,2);
  assert.deepEqual(searches,[t.contract.slice(0,-1),t.contract]);
  const audit=['History','Refresh','Assets','Refresh'];
  assert.deepEqual(clicks,[...audit,'Send','USDT','Next','Preview','Edit','Preview','Cancel',...audit]);
  assert.deepEqual(page.eventNames(),[]);
});

test('TRX: zero-fee receipt with independent bandwidth evidence still requires unchanged history',async test=>{
  const changes={tron:true}, {driver,searches,clicks,page}=fixture(test,changes);
  await driver.open();
  await driver.enter('0.001','type');
  assert.equal(await driver.observe({input:'0.001'}),false);
  changes.history=true;
  await assert.rejects(driver.cancel(),/新的转出/);
  await assert.rejects(driver.close(),/复核未完成/);
  assert.deepEqual(searches,[]);
  assert.equal(clicks.filter(x=>x==='Cancel').length,1);
  assert.deepEqual(page.eventNames(),[]);
});

test('balance and address mismatches stop before amount entry',async test=>{
  for(const changes of [{balance:'2'},{address:'0x'+'8'.repeat(40)}]){
    const {driver,clicks}=fixture(test,changes);
    await assert.rejects(driver.open(),/余额|收付地址/);
    await driver.close();
    assert.ok(!clicks.includes('Next'));
  }
});

test('mismatched receipt or fee stops at preview and cleans up via Cancel only',async test=>{
  for(const changes of [{to:'0x'+'5'.repeat(40)},{fee:'0.02'},{icon:'https://example.invalid/wrong'},{sponsored:true}]){
    const {driver,clicks}=fixture(test,changes);
    await driver.open();
    await driver.enter('0.01');
    await assert.rejects(driver.observe({input:'0.01'}),/收付地址|独立报价|图标|自付/);
    await driver.close();
    assert.deepEqual(clicks.slice(-6,-4),['Preview','Cancel']);
  }
});

test('private mode, lock screen and user stop prevent all subsequent clicks, including cleanup',async test=>{
  for(const html of ['<span data-testid="private-send-how-it-works">Private</span>','<input type="password">','']){
    const changes={}, {driver,doc,clicks,page}=fixture(test,changes);
    await driver.open();
    await driver.enter('0.01');
    if (html) doc.querySelector('main').insertAdjacentHTML('beforeend',html);
    else changes.stop=true;
    await assert.rejects(driver.observe({input:'0.01'}),/私密|解锁|STOP_REQUESTED/);
    await assert.rejects(driver.close(),/私密|解锁|STOP_REQUESTED/);
    assert.equal(clicks.at(-1),'Next');
    assert.deepEqual(page.eventNames(),[]);
  }
});

test('an unrelated transaction during editing is never dismissed as our preview',async test=>{
  const {driver,doc,clicks,page}=fixture(test);
  await driver.open();
  doc.querySelector('main').innerHTML='<div data-testid="tx-confirmation-body"></div>'+
    '<button data-testid="page-footer-cancel">Cancel</button>';
  await assert.rejects(driver.enter('0.01'),/意外进入确认页/);
  await assert.rejects(driver.close(),/未知交易页面/);
  assert.equal(clicks.at(-1),'Next');
  assert.deepEqual(page.eventNames(),[]);
});
test('a retained negative sign stops before preview',async test=>{
  const {driver,clicks}=fixture(test,{signed:true});
  await assert.rejects(runSequence([{op:'open'},{op:'negative'},{op:'invalid',kind:'minus'},
    {op:'cancel'}],driver,runRecord(1,2,1)),/负号/);
  await driver.close();
  assert.ok(!clicks.includes('Preview'));
});
