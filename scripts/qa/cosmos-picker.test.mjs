import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {createCosmosPreviewDriver} from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';

const asset={line:33,network:'Osmosis',token:'ATOM',feeToken:'OSMO'};
const accounts={primary:{walletName:'QA',accountName:'A'},secondary:{walletName:'QA',accountName:'B'}};
const sender='osmo1'+'x'.repeat(38);

// Local DOM only. Unknown actions, including transaction confirmation, throw.
function fixture(t,options={}) {
  const {window}=new JSDOM(
    '<div data-testid="AccountSelectorTriggerBase"><span data-testid="account-name">A</span></div>'+
    '<span data-testid="account-network-trigger-button-text">Osmosis</span>'+
    '<button data-testid="home-send-button">Send</button><aside></aside>',{runScripts:'outside-only'});
  t.after(()=>window.close());
  window.HTMLElement.prototype.getBoundingClientRect=()=>({width:40,height:20,right:40,bottom:20});
  const doc=window.document;
  const clicks=[];
  const render=content=>{doc.querySelector('aside').innerHTML=content?
    '<main data-testid="APP-Modal-Screen"><button data-testid="nav-header-close">Close</button>'+content+'</main>':'';};
  const tokenRow=(token,network='osmosis-1')=>
    '<button data-testid="asset-selector-token-item-cosmos--'+network+'-'+token+'"><span>'+token+'</span></button>';
  let token,recipient;
  function recipients() {
    recipient='osmo1'+(options.changed?'z':'y').repeat(38);
    render('<div data-testid="send-recipient-amount-form">'+
      '<button data-testid="send-recipient-quick-account-tab" aria-selected="true">Accounts</button>'+
      '<span data-testid="send-recipient-quick-wallet-toggle">QA</span>'+
      '<button data-testid="send-recipient-item-'+sender+'"><span>A</span></button>'+
      '<button data-testid="send-recipient-item-'+recipient+'"><span>B</span></button></div>'+
      '<button data-testid="page-footer-confirm">Next</button>');
  }
  function click(el) {
    const label=el.textContent;
    clicks.push(label);
    if(label==='Send'){
      if(options.direct) return recipients();
      return render('<span>Select crypto</span>'+tokenRow('ATOM','cosmoshub-4')+tokenRow('OSMO')+
        tokenRow('ATOM')+(options.duplicate?tokenRow('ATOM'):'')+
        (options.locked?'<input type="password">':''));
    }
    if(['ATOM','OSMO'].includes(label)){
      assert.equal(el.parentElement.dataset.testid,'asset-selector-token-item-cosmos--osmosis-1-'+label);
      token=label;
      return recipients();
    }
    if(label==='B') return;
    if(label==='Next') return render('<input data-testid="send-amount-input" value="'+(options.oldAmount||'')+'">'+
      '<div><span>Available</span><div><span>1</span><span>'+(options.wrongBalance?'ATOM':token)+
      '</span></div><button data-testid="send-max-button">Max</button></div>'+
      '<button data-testid="page-footer-confirm">Preview</button>');
    if(label==='Preview') return render('<section data-testid="tx-confirmation-body">'+
      '<div data-testid="transfer-tx-amount">-0.001 '+token+'</div>'+
      '<div data-testid="transfer-tx-action"><div><span>From</span><span>'+sender+'</span></div>'+
      '<div><span>To</span><span>'+recipient+'</span></div><div><span>Network</span><span>Osmosis</span></div></div></section>'+
      '<div data-testid="send-fee-container">0.000012 OSMO</div>'+
      '<button data-testid="send-confirm-button">Confirm</button><button data-testid="send-cancel-button">Cancel</button>');
    if(label==='Cancel' || label==='Close') return render('');
    assert.fail('unapproved simulated action');
  }
  function locator(query) {
    const one=()=>{const rows=query();assert.equal(rows.length,1);return rows[0];};
    return {
      locator:css=>locator(()=>query().flatMap(node=>[...node.querySelectorAll(css.replaceAll(':visible',''))])),
      getByText:(text,match)=>locator(()=>query().flatMap(node=>[...node.querySelectorAll('span,button')])
        .filter(el=>typeof text==='string'?match.exact && el.textContent===text:text.test(el.textContent))),
      filter:({visible,hasText})=>locator(()=>query().filter(el=>visible?!el.hidden:hasText.test(el.textContent))),
      count:async()=>query().length,textContent:async()=>one().textContent,
      getAttribute:async key=>one().getAttribute(key),inputValue:async()=>one().value,
      isEnabled:async()=>!one().disabled,click:async opt=>{assert.ok(!opt.force);click(one());},
      evaluate:async(fn,arg)=>window.eval('('+fn+')')(one(),arg),
    };
  }
  const page={...locator(()=>[doc]),evaluate:async fn=>window.eval('('+fn+')')()};
  const ui=createCosmosPreviewDriver(page,accounts,()=>{},{...asset,...options.asset});
  return {ui,clicks};
}

test('L33 scopes the symbol to Osmosis, preserves the address pair and reads each new asset and fee',async t=>{
  const {ui,clicks}=fixture(t);
  for(const token of ['ATOM','OSMO','ATOM']){
    assert.equal(await ui.open({token,fresh:true}),'1');
    assert.equal((await ui.showPreview()).fee,'0.000012');
    await ui.cancel();
    await ui.restore();
  }
  assert.deepEqual(clicks,['ATOM','OSMO','ATOM'].flatMap(s=>['Send',s,'B','Next','Preview','Cancel']));
});

test('foreign tokens, other rows, disabled balance checks and non-fresh switches fail before Send',async t=>{
  for(const [params,overrides] of [
    [{token:'OSMO'}],[{token:'OTHER',fresh:true}],[{token:'OSMO',fresh:true,requireBalance:false}],
    [{token:'OSMO',fresh:true},{line:56}],[{token:'OSMO',fresh:true},{network:'Cosmos'}],
  ]){
    const {ui,clicks}=fixture(t,{asset:overrides});
    await assert.rejects(ui.open(params),{blocked:true});
    assert.deepEqual(clicks,[]);
  }
});

test('ambiguous or bypassed picker, an old amount, changed balance symbol or identity stop before preview',async t=>{
  for(const [options,expected] of [[{duplicate:true},/不唯一/],[{direct:true},/未经过/],
    [{oldAmount:'0.01'},/上一笔金额/],[{wrongBalance:true},/可用余额/]]){
    const {ui,clicks}=fixture(t,options);
    await assert.rejects(ui.open({token:options.duplicate?'ATOM':'OSMO',fresh:true}),expected);
    await ui.restore();
    assert.equal(clicks.at(-1),'Close');
    assert.ok(!clicks.includes('Preview'));
  }
  const options={};
  const {ui,clicks}=fixture(t,options);
  await ui.open({token:'OSMO',fresh:true});
  await ui.cancel();
  options.changed=true;
  await assert.rejects(ui.open({token:'ATOM',fresh:true}),/重开时账户地址发生变化/);
  await ui.restore();
  assert.deepEqual(clicks.slice(-3),['Send','ATOM','Close']);
});

test('authorization during asset selection stops both selection and cleanup clicks',async t=>{
  const {ui,clicks}=fixture(t,{locked:true});
  await assert.rejects(ui.open({token:'ATOM',fresh:true}),{blocked:true});
  await assert.rejects(ui.restore(),{blocked:true});
  assert.deepEqual(clicks,['Send']);
});
