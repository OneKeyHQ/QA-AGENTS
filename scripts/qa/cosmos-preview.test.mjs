import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import * as ui from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';
import * as preview from '../../src/tests/desktop/transfer/cosmos/preview.mjs';
const recipientAddress = 'akash1' + 'x'.repeat(38);
const expected = {token:'AKT', network:'Akash', recipientAddress, timeout:0};
const body = (amount = '-0.001 AKT', recipient = recipientAddress) => `
  <div data-testid="APP-Modal-Screen">
    <div data-testid="tx-confirmation-body">
      <div data-testid="transfer-tx-amount">估算结果<span>${amount}</span></div>
      <div data-testid="transfer-tx-action">
        <div><span>从</span><div><span>${'akash1'+'y'.repeat(38)}</span></div></div>
        <div><span>至</span><div><span>${recipient}</span><span>Account #2</span></div></div>
        <div><span>网络</span><div><span>Akash</span></div></div>
      </div>
    </div>
    <div data-testid="send-fee-container"><span>预计网络费用</span><span>0.001 AKT</span><span>($0.01)</span></div>
    <button data-testid="send-confirm-button">确认</button>
  </div>`;
function pageOf(html) {
  const {window} = new JSDOM(html, {runScripts:'outside-only'});
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const size = this.closest('[hidden]') ? 0 : 20;
    return {width:size, height:size, x:0,y:0,bottom:size,right:size};
  };
  return {window,evaluate: async (fn,arg) => window.eval('('+fn+')')(arg)};
}

test('receipt amount comes only from the outgoing row, never the fee, hidden body or unrelated text', async () => {
  assert.equal(typeof ui.readCosmosPreview, 'function');
  const page = pageOf('<div hidden>'+body()+'</div>0.001 AKT' + body('-0.002 AKT'));
  const res = await ui.readCosmosPreview(page, expected);
  assert.equal(res.amount,'0.002');
  assert.equal(res.fee,'0.001');
});

test('wrong recipient, network, token or incoming direction is a hard failure', async () => {
  for (const input of [body().replace('Akash','Juno'), body('-0.001 JUNO'), body('+0.001 AKT'),
    body('-0.001 AKT','akash1'+'z'.repeat(38)).replace('Account #2',recipientAddress)]) {
    await assert.rejects(ui.readCosmosPreview(pageOf(input),expected), e => !e.blocked && !e.message.includes('akash1'));
  }
});

test('ambiguous amount, truncated address, incomplete quote and unknown password overlay are blocked', async () => {
  for (const input of [body('-1 AKT -2 AKT'), body('-0.001 AKT','akash1xxx…xxxx'),
    body().replace('0.001 AKT</span><span>($0.01)','<0.001 AKT</span><span>($0.01)'),
    body()+'<input type="password"/>', body()+body(), body()+'<button data-testid="dialog-confirm-btn">Approve</button>']) {
    await assert.rejects(ui.readCosmosPreview(pageOf(input),expected), e => e.blocked === true);
  }
});

test('available balance must be scoped to the Max card; rounded and missing balances block', async () => {
  const amountPage = number => pageOf('<div data-testid="APP-Modal-Screen"><div>0.001 AKT</div><div><div><span>可用</span><div><span>' + number + '</span><span>AKT</span></div></div><button data-testid="send-max-button">最大</button></div></div>');
  assert.equal(await ui.readAvailableBalance(amountPage('123.000001'), 'AKT'), '123.000001');
  for (const text of ['–––', '≈ 1', '0.000…', '1,000', '0.00K']) {
    await assert.rejects(ui.readAvailableBalance(amountPage(text),'AKT'), e => e.blocked);
  }
});

function controlled(overrides = {}) {
  const calls = [];
  let quote;
  const driver = {
    async home() { calls.push('home'); },
    async open() { calls.push('open'); return '1'; },
    async rejectZero() { calls.push('zero'); },
    async preview(amount) {
      calls.push('preview ' + amount);
      quote = {amount:amount === 'Max' ? '0.99' : amount, fee:'0.01',level:'Normal'};
      return quote;
    },
    async changeFee() {
      calls.push('fee');
      return {amount:quote.amount==='0.99' ? '0.98' : quote.amount,fee:'0.02',level:'Fast'};
    },
    async back() { calls.push('back'); },
    async cancel() { calls.push('cancel'); },
    async restore() { calls.push('restore'); },
    ...overrides,
  };
  return {calls, driver};
}
async function withTerms(fn) {
  const saved = process.env.COSMOS_PREVIEW_TERMS;
  process.env.COSMOS_PREVIEW_TERMS = JSON.stringify({AKT:{ratio:'1',decimals:6,source:'fixture'}});
  try { return await fn(); } finally {
    if (saved === undefined) delete process.env.COSMOS_PREVIEW_TERMS;
    else process.env.COSMOS_PREVIEW_TERMS = saved;
  }
}
test('Desktop preview checks zero, fixed and Max, then generated values before cleanup', async () => {
  assert.equal(typeof preview.runPreview, 'function');
  await withTerms(async () => {
    const {driver,calls} = controlled();
    const result = await preview.runPreview('COSMOS-PBT-001', driver);
    assert.equal(result.status,'passed');
    assert.ok(result.context.runId);
    assert.ok(calls.includes('preview 0.001'));
    assert.ok(calls.includes('zero'));
    assert.ok(calls.includes('preview 0.000001'));
    assert.ok(calls.includes('preview Max'));
    assert.ok(result.context.generated > 0 && result.context.generated <= 5);
    assert.equal(calls.at(-1),'restore');
  });
});
test('fixed amount mismatch fails with or without a reserve, never executes a later action', async () => {
  const {driver,calls} = controlled({preview:async amount=>{
    calls.push('preview '+amount);
    return {amount:'0.002',fee:'0.001'};
  }});
  const result = await preview.runPreview('COSMOS-PBT-001', driver);
  assert.equal(result.status,'failed');
  assert.equal(calls.filter(c=>c.startsWith('preview')).length,1);
  assert.equal(calls.at(-1),'restore');
});

test('fee changes invalidate the generated sample budget and stop further previews', async () => {
  await withTerms(async () => {
    const {driver} = controlled();
    const quote = driver.preview;
    let seenMax = false;
    driver.preview = async amount => {
      const row = await quote(amount);
      if (seenMax) row.fee='0.03';
      if (amount==='Max') seenMax = true;
      return row;
    };
    const result = await preview.runPreview('COSMOS-PBT-001',driver);
    assert.equal(result.blocked,true);
    assert.equal(result.status,'skipped');
    assert.equal(result.context.generated,0);
    assert.match(result.reason,/预留变化/);
  });
});
test('missing Max terms block partial coverage, including after an observed fixed amount', async () => {
  const saved = process.env.COSMOS_PREVIEW_TERMS;
  delete process.env.COSMOS_PREVIEW_TERMS;
  try {
    const {driver,calls} = controlled();
    const result = await preview.runPreview('COSMOS-PBT-001', driver);
    assert.equal(result.status,'skipped');
    assert.equal(result.partial,true);
    assert.equal(result.blocked,true);
    assert.ok(calls.includes('preview 0.001'));
  } finally {
    if (saved !== undefined) process.env.COSMOS_PREVIEW_TERMS = saved;
  }
});
test('model checks fee change, back/edit and cancellation; unchanged Max after a fee change fails', async () => {
  await withTerms(async () => {
    const {driver,calls} = controlled();
    const result = await preview.runPreview('COSMOS-MBT-001',driver);
    assert.equal(result.status,'passed');
    assert.ok(calls.includes('fee') && calls.includes('back') && calls.includes('cancel'));
    driver.changeFee = async () => ({amount:'0.99',fee:'0.02',level:'Fast'});
    assert.equal((await preview.runPreview('COSMOS-MBT-001',driver)).status,'failed');
  });
});
test('failure to restore is fatal; invalid case never opens anything', async () => {
  const {driver,calls} = controlled({restore:async()=>{throw Error('modal still open')}});
  await assert.rejects(preview.runPreview('COSMOS-001',driver));
  assert.deepEqual(calls,[]);
  const result = await preview.runPreview('COSMOS-PBT-001',driver);
  assert.equal(result.fatalRestore,true);
  assert.equal(result.status,'failed');
});

test('stop requests prevent both further navigation and automatic cleanup clicks', async () => {
  const {driver,calls} = controlled();
  preview.setStopCheck(() => calls.includes('open'));
  try {
    await assert.rejects(preview.runPreview('COSMOS-PBT-001',driver), /__STOP_REQUESTED__/);
    assert.deepEqual(calls,['home','open']);
  } finally {
    preview.setStopCheck();
  }
});

test('Desktop adapter blocks existing authorization, locked and unfinished transaction screens without a click', async () => {
  for (const marker of ['dialog-confirm-btn','password-input','verifying-password','APP-Modal-Screen','tx-confirmation-body','send-confirm-button']) {
    const {doc, driver, clicks} = fixture();
    doc.body.insertAdjacentHTML('beforeend','<div data-testid="' + marker + '"></div>');
    await assert.rejects(driver.open(), e => e.blocked,marker);
    await driver.restore();
    assert.deepEqual(clicks,[]);
  }
});

test('changed fee tier without observable price difference is incomplete evidence', async () => {
  await withTerms(async () => {
    const {driver} = controlled({changeFee:async () => ({amount:'0.99',fee:'0.01',level:'Fast'})});
    const result = await preview.runPreview('COSMOS-MBT-001',driver);
    assert.equal(result.status,'skipped');
    assert.equal(result.blocked,true);
  });
});

test('fixed checks survive an unobservable balance, Max is blocked independently', async () => {
  await withTerms(async () => {
    const {driver,calls} = controlled({open:async () => undefined});
    const result = await preview.runPreview('COSMOS-PBT-001',driver);
    assert.ok(calls.includes('preview 0.001'));
    assert.equal(result.status,'skipped');
    assert.equal(result.blocked,true);
    assert.equal(calls.includes('preview Max'),false);
  });
});

// Real driver against a minimal local DOM. There is no CDP, wallet or transport.
// Any attempted action outside the positive list (including confirm) fails here.
function fixture({allowZero = false, recipientFailure, chapter=false} = {}) {
  const asset='<div data-testid="home-token-item-cosmos--akashnet-2-AKT"><div><span>AKT</span></div><div><span>1</span></div></div>';
  const portfolio=chapter?'<button data-testid="home-tab-history">History</button><button data-testid="home-tab-portfolio">Assets</button>'+
    '<button data-testid="wallet-refresh-manually">Refresh</button><aside>'+asset+'</aside>':'';
  const home = '<div data-testid="AccountSelectorTriggerBase"><span data-testid="account-name">A</span></div>' +
    '<span data-testid="account-network-trigger-button-text">Akash</span><button data-testid="home-send-button">Send</button>'+portfolio;
  const {window,evaluate} = pageOf(home);
  const doc = window.document;
  const clicks = [];
  const accounts = {primary:{walletName:'QA',accountName:'A'},secondary:{walletName:'QA',accountName:'B'}};
  const modal = content => '<main data-testid="APP-Modal-Screen">' + content + '</main>';
  const recipient = modal('<button data-testid="nav-header-close">X</button><div data-testid="send-recipient-amount-form">' +
    '<button data-testid="send-recipient-quick-account-tab">Accounts</button>' +
    '<span data-testid="send-recipient-quick-wallet-toggle">QA</span>' +
    '<button data-testid="send-recipient-item-akash1' + 'y'.repeat(38) + '"><span>A</span></button>' +
    '<button data-testid="send-recipient-item-' + recipientAddress + '"><span>B</span></button></div>' +
    '<button data-testid="page-footer-confirm">Next</button>');
  const amount = modal('<button data-testid="nav-header-back">Back to accounts</button><input data-testid="send-amount-input"/>' +
    '<div><span>Available</span><div><span>1</span><span>AKT</span></div><button data-testid="send-max-button">Max</button></div>' +
    '<button data-testid="page-footer-confirm">Preview</button>');
  const receipt = (value,level) => body('-' + value + ' AKT')
    .replace('估算结果',chapter?'<img src="https://fixture.invalid/AKT">':'估算结果')
    .replace('<span>预计网络费用</span>','<div>预计网络费用<button data-testid="send-fee-selector">'+level+'</button></div><div>')
    .replace('($0.01)</span></div>','($0.01)</span></div></div>')
    .replace('0.001 AKT</span><span>($0.01)', (level === 'Normal' ? '0.01' : '0.02') + ' AKT</span><span>($0.01)')
    .replace('>确认</button>','>Confirm</button><button data-testid="nav-header-back">Edit</button><button data-testid="send-cancel-button">Cancel</button>');
  const screens = {
    Send: () => recipient, Accounts: () => recipient, B: () => recipient, Next: () => amount,
    Max: () => amount.replace('<input ', '<input value="1" '),
    Preview: () => receipt(doc.querySelector('input').value === '1' ? '0.99' : doc.querySelector('input').value,'Normal'),
    Normal: () => doc.body.innerHTML + '<section><button data-testid="dialog-header-close">X</button><span>Fast</span><button data-testid="send-callback-btn">Save</button></section>',
    Fast: () => doc.body.innerHTML, Save: () => receipt('0.98','Fast'), Edit: () => amount,
    'Back to accounts': () => recipient, X: () => '', Cancel: () => '',
  };
  const locate = query => {
    const one = () => {const rows = query(); assert.equal(rows.length,1); return rows[0];};
    return {
      locator: css => locate(() => query().flatMap(node => css.startsWith('xpath=')
        ? [doc.evaluate(css.slice(6),node,null,9,null).singleNodeValue].filter(Boolean)
        : [...node.querySelectorAll(css.replaceAll(':visible',''))])),
      getByText: text => locate(() => query().flatMap(node => [...node.querySelectorAll('span,button')])
        .filter(el => typeof text === 'string' ? el.textContent === text : text.test(el.textContent))),
      filter: ({hasText}) => locate(() => query().filter(el => hasText.test(el.textContent))),
      count: async () => query().length,
      textContent: async () => one().textContent,
      isEnabled: async () => {
        if (recipientFailure && one().dataset.testid?.endsWith(recipientAddress))
          throw new Error(recipientFailure);
        return !one().disabled;
      },
      isDisabled: async () => one().disabled,
      isEditable: async () => !one().disabled,
      isVisible: async () => query().length === 1,
      evaluate: async (fn,arg) => window.eval('('+fn+')')(one(),arg),
      click: async options => {
        assert.equal(options.force, undefined);
        const label = one().textContent;
        clicks.push(label);
        if(chapter && label==='Refresh'){
          const target=one();
          target.disabled=true;
          setTimeout(()=>{target.disabled=false;},20);
          return;
        }
        if(chapter && (label==='History'||label==='Assets')){
          doc.querySelector('aside').innerHTML=label==='Assets'?asset:'<div data-testid="Wallet-No-History-Empty">Empty</div>';
          return;
        }
        assert.ok(Object.hasOwn(screens,label));
        doc.body.innerHTML = home + screens[label]().replace(home,'');
      },
      selectText: async () => one().select(),
      press: async key => {assert.equal(key,'Backspace'); one().value = '';},
      pressSequentially: async value => {
        one().value = value;
        if (value === '0' && !allowZero) {
          doc.querySelector('[data-testid="page-footer-confirm"]').disabled = true;
          doc.querySelector('main').insertAdjacentHTML('beforeend','<span>Cannot send 0 amount</span>');
        }
      },
      inputValue: async () => one().value,
    };
  };
  const page = {...locate(() => [doc]),evaluate};
  return {driver:ui.createAkashPreviewDriver(page,accounts),clicks,doc,page,accounts,window};
}

test('L48 uses the Desktop session for fixed and generated reopens, including refreshed history and balance',async t=>{
  const {page,accounts,clicks,window}=fixture({chapter:true});
  t.after(()=>window.close());
  const {createChapterSession}=await import('../../src/tests/desktop/transfer/cosmos/preview-session.mjs');
  const {runChapter}=await import('../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs');
  const {EventEmitter}=await import('node:events');
  const local=Object.assign(new EventEmitter(),page,{
    evaluateHandle:async fn=>{
      const watcher=await page.evaluate(fn);
      return {evaluate:async cb=>cb(watcher),dispose:async()=>{}};
    },
  });
  const raw=JSON.stringify({'Akash/AKT':{source:'fixture',ratio:'1',icon:'https://fixture.invalid/AKT',
    decimals:6,feeToken:'AKT',feeDecimals:6}});
  const create=spec=>createChapterSession(local,accounts,spec,()=>{},raw);
  const result=await runChapter('COSMOS-PREVIEW-002',create,()=>{},['L48'],{randomSeed:20261221,runs:1});
  const last=result.rowResults.at(-1);
  assert.equal(last.status,'passed',last.missing);
  assert.equal(result.status,'skipped');
  const model=result.context.generation.L48;
  assert.equal(model.completed,1);
  const rendered={open:'Send',preview:'Preview',cancel:'Cancel',back:'Edit'};
  const extra=model.samples[0].path.map(c=>rendered[c]).filter(Boolean);
  assert.deepEqual(clicks.filter(x=>['Send','Preview','Cancel','Confirm','Edit'].includes(x)),
    ['Send','Preview','Cancel','Send','Preview','Cancel',...extra]);
  assert.equal(clicks.filter(x=>x==='History').length,4+2*extra.filter(x=>x==='Send').length);
  assert.equal(local.eventNames().length,0);
});

test('Desktop locator sequence reads both accounts, rejects zero, reopens, edits and cancels without confirm', async () => {
  const {driver,clicks} = fixture();
  assert.equal(await driver.open(),'1');
  await driver.rejectZero();
  await driver.cancel();
  assert.equal(await driver.open(),'1');
  const initial = await driver.preview('Max');
  assert.deepEqual(initial,{amount:'0.99',fee:'0.01',level:'Normal'});
  assert.deepEqual(await driver.changeFee(initial),{amount:'0.98',fee:'0.02',level:'Fast'});
  await driver.back();
  assert.equal((await driver.preview('0.001')).amount,'0.001');
  await driver.cancel();
  await driver.restore();
  assert.deepEqual(clicks, ['Send','Accounts','B','Next','Back to accounts','X',
    'Send','Accounts','B','Next','Max','Preview','Normal','Fast','Save','Edit','Preview','Cancel']);
});

test('an unexpected authorization during edit blocks typing, navigation and cleanup clicks', async () => {
  const {driver,clicks,doc} = fixture();
  await driver.open();
  doc.body.insertAdjacentHTML('beforeend','<input type="password">');
  await assert.rejects(driver.preview('0.001'), e => e.blocked);
  await assert.rejects(driver.restore(), e => e.blocked);
  assert.deepEqual(clicks,['Send','Accounts','B','Next']);
  assert.equal(doc.querySelector('input').value,'');
});

test('neither an outgoing amount nor a fee can be extracted from a scientific, compound or fiat fragment', async () => {
  for (const amount of ['1e-3 AKT','0.01.123 AKT','-0.1.01 AKT','--1 AKT','+ -1 AKT','USD-1 AKT','$-1 AKT',
    '-1 AKT/USD','~ -1 AKT','0.1 -1 AKT','-1 AKT 7','-1,000 AKT','-1 AKT 0.001 USD']) {
    await assert.rejects(ui.readCosmosPreview(pageOf(body(amount)),expected), undefined,amount);
  }
  for (const fee of ['$0.001 AKT','1e5 AKT','1e-3 AKT','1.2.03 AKT','0.002 AKT or 1 AKT','0.001 AKT/USD','0.001 JUNO']) {
    const html = body().replace('>0.001 AKT</span>', '>'+fee+'</span>');
    await assert.rejects(ui.readCosmosPreview(pageOf(html),expected), undefined,fee);
  }
});

test('an enabled zero-amount Preview without a validation message is a failure and is never clicked', async () => {
  const {driver,clicks} = fixture({allowZero:true});
  await driver.open();
  await assert.rejects(driver.rejectZero(), e => !e.blocked && /零金额未禁用预览/.test(e.message));
  assert.equal(clicks.includes('Preview'),false);
  await driver.restore();
});

test('recipient locator errors cannot leak the address or swallow a stop signal', async () => {
  const {driver} = fixture({recipientFailure:'timeout: send-recipient-item-' + recipientAddress});
  const result = await preview.runPreview('COSMOS-PBT-001',driver);
  assert.equal(JSON.stringify(result).includes(recipientAddress), false);
  assert.equal(result.blocked, true);
  const stopped = fixture({recipientFailure:'__STOP_REQUESTED__'});
  await assert.rejects(preview.runPreview('COSMOS-PBT-001',stopped.driver),/__STOP_REQUESTED__/);
  assert.deepEqual(stopped.clicks,['Send','Accounts']);
});
