// Home/History audit on a synthetic page. No CDP, wallet process or process queries.
import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createAudit, parseMemory } from '../../src/tests/desktop/transfer/cosmos/preview-audit.mjs';

function fixture(t) {
  const dom = new JSDOM(`
    <div data-testid="AccountSelectorTriggerBase"><span data-testid="account-name">A</span></div>
    <span data-testid="account-network-trigger-button-text">Osmosis</span>
    <button data-testid="home-send-button">Send</button>
    <button data-testid="home-tab-portfolio">Spot</button>
    <button data-testid="home-tab-history">History</button>
    <button data-testid="wallet-refresh-manually">Refresh</button>
    <div data-testid="onekey-toast-messages"></div><main></main>`,{runScripts:'outside-only'});
  const {window}=dom;
  const doc=window.document;
  window.HTMLElement.prototype.getBoundingClientRect=()=>({width:10,height:10,right:10,bottom:10});
  t.after(()=>window.close());
  const state={ATOM:'1.23',OSMO:'0.000012',history:[],page:'portfolio',clicks:[]};
  const asset = symbol=>`<div data-testid="home-token-item-cosmos--osmosis-1-${symbol}">
    <div><span>${symbol}</span><span>$35</span></div>
    <div><span>${state[symbol]}</span><span>$45</span></div><div><span>$4</span></div></div>`;
  const render=()=>{
    doc.querySelector('main').innerHTML=state.page==='portfolio' ?
      asset('ATOM')+asset('OSMO')+(state.dupe?asset('ATOM'):'') :
      state.retry ? '<button data-testid="history-pagination-retry">Retry</button>' :
      state.history.length ? state.history.map(tx=>'<div data-testid="tx-action-common-list-view">'+tx+'</div>').join('') :
      '<div data-testid="Wallet-No-History-Empty">No activity yet</div>';
  };
  render();
  const run = (fn,...args)=>window.eval('('+fn+')')(...args);
  const page=Object.assign(new EventEmitter(),{
    evaluate:async(fn,arg)=>run(fn,arg),
    async evaluateHandle(fn,arg) {
      const watcher=run(fn,arg);
      return {evaluate:async(cb,a)=>run(cb,watcher,a),dispose:async()=>{}};
    },
    mainFrame:()=>page, url:()=> 'fixture://wallet',
    locator(selector) {
      const nodes=()=>Array.from(doc.querySelectorAll(selector.replaceAll(':visible','')));
      return {
        count:async()=>nodes().length,
        isEnabled:async()=>!nodes()[0].disabled,
        click:async options=>{
          assert.equal(options.force,undefined);
          assert.equal(nodes().length,1);
          const id=nodes()[0].dataset.testid;
          state.clicks.push(id);
          if (id==='wallet-refresh-manually') {
            const button=nodes()[0];
            button.disabled=true;
            setTimeout(()=>{button.disabled=false;render();},15);
            return;
          }
          assert.ok(['home-tab-portfolio','home-tab-history'].includes(id));
          state.page=id.slice('home-tab-'.length);
          render();
        },
      };
    },
  });
  const audit=createAudit(page,{
    guard:async()=>{},stop:()=>{if(state.stopped)throw Error('__STOP_REQUESTED__');},
    token:'ATOM',network:'Osmosis',feeToken:'OSMO',accountName:'A',decimals:6,feeDecimals:6,
  });
  t.after(()=>audit.close());
  return {page,doc,state,render,audit};
}

test('home balances stay separate from fiat prices and IBC fee units; refresh and restore both tabs',async t=>{
  const {audit,state,page}=fixture(t);
  const result=await audit.begin();
  assert.equal(result.balances.ATOM,'1.23');
  assert.equal(result.balances.OSMO,'0.000012');
  assert.equal(result.exact.ATOM,false);
  assert.equal(result.exact.OSMO,true);
  assert.equal(state.page,'portfolio');
  await audit.end();
  assert.equal(state.page,'portfolio');
  assert.equal(state.clicks.filter(id=>id==='home-tab-history').length,2);
  assert.ok(state.clicks.includes('wallet-refresh-manually'));
  await audit.close();
  assert.equal(page.listenerCount('popup'),0);
  assert.equal(page.listenerCount('dialog'),0);
  assert.equal(page.listenerCount('framenavigated'),0);
});

test('new transfer, unchanged list length or transient submission notification must not pass',async t=>{
  const {audit,state,doc}=fixture(t);
  state.history=['Receive 0.001 ATOM'];
  await audit.begin();
  state.history=['Sent -0.001 ATOM'];
  await assert.rejects(audit.end(),/转出/);
  assert.equal(state.page,'portfolio');
  const other=fixture(t);
  await other.audit.begin();
  const toast=other.doc.querySelector('[data-testid="onekey-toast-messages"]');
  toast.insertAdjacentHTML('beforeend','<span>Transaction submitted</span>');
  toast.textContent='';
  await assert.rejects(other.audit.end(),/提交/);
  assert.equal(doc.querySelector('main').children.length,2);
});

test('fee balance changes, account changes and unexpected browser surfaces fail closed',async t=>{
  const {audit,state,render}=fixture(t);
  await audit.begin();
  state.OSMO='0.000011';
  render();
  await assert.rejects(audit.end(),/余额/);
  const other=fixture(t);
  other.doc.querySelector('[data-testid="account-name"]').textContent='A1';
  await assert.rejects(other.audit.begin(),/账户/);
  assert.deepEqual(other.state.clicks,[]);
  for(const type of ['popup','framenavigated','alert','confirm','prompt']){
    const f=fixture(t);
    await f.audit.begin();
    let dismissed=0;
    if (['popup','framenavigated'].includes(type)) f.page.emit(type,f.page);
    else f.page.emit('dialog',{type:()=>type,dismiss:async()=>dismissed++});
    await assert.rejects(f.audit.end(),/弹窗|跳转/);
    assert.equal(dismissed,type==='alert'?1:0);
    await f.audit.close();
    await f.audit.check();
    assert.equal(f.page.eventNames().length,0);
  }
});

test('unreadable balance and duplicate token row cannot serve as evidence, stop suppresses tab actions',async t=>{
  const {audit,state,render}=fixture(t);
  for(const amount of ['****','1e-3','1.3K','0…','<0.00001','1,2','1,234','1.5.3']){
    state.ATOM=amount;
    render();
    await assert.rejects(audit.readBalances(),{blocked:true});
  }
  state.ATOM='1.23';
  state.dupe=true;
  render();
  await assert.rejects(audit.readBalances(),{blocked:true});
  state.stopped=true;
  await assert.rejects(audit.begin(),/__STOP_REQUESTED__/);
  assert.deepEqual(state.clicks,[]);
});

test('a retry or unknown history fails closed and returns to the original portfolio',async t=>{
  const {audit,state,doc}=fixture(t);
  state.retry=true;
  await assert.rejects(audit.begin(),{blocked:true});
  assert.equal(state.page,'portfolio');
  state.retry=false;
  state.history=['Sent -1 AKT'];
  await audit.begin();
  state.history=['Received +1 AKT',...state.history];
  await assert.rejects(audit.end(),{blocked:true});
  assert.equal(state.page,'portfolio');
  assert.equal(doc.querySelector('main').children.length,2);
});

test('fee snapshots are passive, and a returned object cannot change the stored comparison',async t=>{
  const {audit,state,render}=fixture(t);
  state.ATOM='1,234.56';
  render();
  assert.equal((await audit.readBalances()).balances.ATOM,'1234.56');
  assert.deepEqual(state.clicks,[]);
  const result=await audit.begin();
  result.balances.ATOM='1';
  state.ATOM='1';
  render();
  await assert.rejects(audit.end(),/余额/);
});

test('one watcher spans repeated cycles and catches a disappearing password overlay',async t=>{
  const {audit,page,state,doc}=fixture(t);
  await audit.begin();
  await audit.end();
  await audit.begin();
  assert.equal(page.listenerCount('popup'),1);
  const password=doc.createElement('input');
  password.type='password';
  doc.body.appendChild(password);
  password.remove();
  state.clicks=[];
  await assert.rejects(audit.check(),{blocked:true});
  assert.deepEqual(state.clicks,[]);
  await audit.close();
  assert.equal(page.listenerCount('popup'),0);
  doc.querySelector('[data-testid="onekey-toast-messages"]').textContent='交易已提交';
  page.emit('popup',page);
  await audit.check();
  await assert.rejects(audit.begin(),{blocked:true});
});

test('a network switch may render the portfolio later, and an unexpected network stops all actions',async t=>{
  const {audit,state,doc,render}=fixture(t);
  doc.querySelector('main').replaceChildren();
  setTimeout(render,10);
  await audit.begin();
  state.clicks=[];
  doc.querySelector('[data-testid="account-network-trigger-button-text"]').textContent='Cosmos';
  await assert.rejects(audit.end(),{blocked:true});
  assert.deepEqual(state.clicks,[]);
});

test('only positive RSS from the specified OneKey main executable counts as memory evidence',()=>{
  const path='/Applications/OneKey.app/Contents/MacOS/OneKey';
  assert.equal(parseMemory(' 2048 '+path+'\n',path),2097152);
  for(const line of ['','0 '+path,'1 /bin/node','33 '+path+' Helper','55 '+path+'\n21 '+path])
    assert.throws(()=>parseMemory(line,path),{blocked:true});
  for(const alt of ['/tmp/OtherOneKey.app/Contents/MacOS/OneKey','/bin/node'])
    assert.throws(()=>parseMemory('123 '+alt,alt),{blocked:true});
});
