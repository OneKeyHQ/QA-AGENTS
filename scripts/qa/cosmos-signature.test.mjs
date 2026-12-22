import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { signatureSnapshot } from '../../src/tests/desktop/transfer/cosmos/preview-signature.mjs';
import { readCosmosPreview } from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';

// Mirror SignatureConfirm's Page.Body, grouped Assets, HighlightAddress,
// TxExtraInfoCosmos, Page.FooterActions and TxFeeInfo, with no external I/O.
const from='osmo1'+'a'.repeat(38);
const to='osmo1'+'b'.repeat(38);
const icon='https://example.invalid/atom.svg';
const note='a'.repeat(508)+'🚀';
function fixture(t) {
  const dom=new JSDOM(
    '<section data-testid="APP-Modal-Screen"><div data-testid="sig-confirm-tx-page">'+
    '<main data-testid="tx-confirmation-body"><div>'+
    '<div id="alert"></div>'+
    '<div data-testid="sig-confirm-transaction-preview"><span>-99 ATOM</span></div>'+
    '<div data-testid="sig-confirm-tx-details">'+
    '<div><span>网络</span><div><div></div><span>Osmosis</span></div></div>'+
    '<div><span>账户地址</span><div><span>'+from+'</span></div><div><span>A1</span></div></div>'+
    '<hr/><div id="asset"><span>资产</span><div><div><div id="item">'+
    '<div><div id="primary"><div style="background-image:url('+icon+')"></div></div>'+
    '<div style="position:absolute"><img src="https://example.invalid/osmo.svg"></div></div>'+
    '<div><div><span id="quantity"><span>-</span><span>0.000001</span><span>  ATOM</span></span></div></div>'+
    '</div></div></div></div>'+
    '<div id="recipient"><span>至</span><div><span><span><span>osmo1</span>'+
    'b'.repeat(33)+'<span>bbbbb</span></span></span></div>'+
    '<div><div><span>A2</span></div><div><span>Book</span></div></div></div></div>'+
    '<div id="extra"><span>Memo/Tag/Note</span><span>'+note+'</span></div></div></main>'+
    '<div data-testid="sig-confirm-tx-actions"><div><div id="fees">'+
    '<div><span>预估网络费用</span><span>•</span>'+
    '<button data-testid="sig-confirm-fee-selector-trigger">正常</button></div>'+
    '<div id="quote"><span>0.001 OSMO</span><span>(&lt; $0.01)</span></div></div></div>'+
    '<div><button data-testid="page-footer-cancel">取消</button>'+
    '<button data-testid="page-footer-confirm">确认</button></div></div></div></section>',
    {runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const {window}=dom;
  window.Element.prototype.getBoundingClientRect=()=>({height:20,width:50,bottom:30,right:60});
  const find=selector=>window.document.querySelector(selector);
  const read=window.eval('('+signatureSnapshot.toString()+')');
  const page={evaluate:async fn=>window.eval('('+fn.toString()+')')()};
  return {find,read,page};
}

test('grouped Cosmos details isolate principal, network, badges, literal memo and OSMO fee',t=>{
  const {find,read}=fixture(t);
  const result=read();
  assert.equal(result.amount,'-0.000001 ATOM');
  assert.equal(result.from,from);
  assert.equal(result.to,to);
  assert.equal(result.network,'Osmosis');
  assert.deepEqual([...result.icons],[icon]);
  assert.deepEqual([...result.labels.from],['A1']);
  assert.deepEqual([...result.labels.to],['A2','Book']);
  assert.equal(result.memo,note);
  assert.equal(result.fee,'0.001 OSMO');
  assert.equal(result.level,'正常');
  assert.equal(result.disabled,false);
  assert.equal(result.insufficient,false);
  find('#extra span:last-child').textContent='<script>alert(1)</script>&<>';
  assert.equal(read().memo,'<script>alert(1)</script>&<>');
  find('#extra').remove();
  assert.equal(read().memo,null);
});

test('single ungrouped token and static fee level do not require a fee editor',t=>{
  const {find,read}=fixture(t);
  find('#asset').children[1].replaceWith(find('#item'));
  find('#asset span').textContent='Asset';
  find('#recipient span').textContent='To';
  find('[data-testid="sig-confirm-fee-selector-trigger"]').remove();
  find('#fees span').textContent='Est. network fee';
  assert.equal(read().amount,'-0.000001 ATOM');
  assert.equal(read().level,'');
  find('#primary').replaceChildren();
  assert.equal(read().icons.length,0,'network badge is not a token icon');
});

test('fee insufficiency requires evidence outside the memo and details, disabled state remains independent',t=>{
  const {find,read}=fixture(t);
  const message='OSMO 不足以支付网络费用。至少需补充 0.000001 OSMO';
  find('#extra span:last-child').textContent=message;
  assert.equal(read().insufficient,false);
  find('#alert').innerHTML='<span>'+message+'</span>';
  assert.equal(read().insufficient,true);
  assert.equal(read().disabled,false);
  find('[data-testid="page-footer-confirm"]').disabled=true;
  assert.equal(read().disabled,true);
  find('#alert span').textContent='Insufficient OSMO for network fees. Add at least 0.000001 OSMO';
  assert.equal(read().insufficient,true);
  find('#alert span').textContent='Insufficient ATOM for network fees. Add at least 0.000001 ATOM';
  assert.equal(read(),null);
});

test('ambiguous transfers or fees, skeletons, hidden amounts and unexpected memo markup never pass',t=>{
  for (const selector of ['#asset','#recipient','#quote','#item','#extra']) {
    const {find,read}=fixture(t);
    const el=find(selector);
    el.after(el.cloneNode(true));
    assert.equal(read(),null,selector);
  }
  for (const selector of ['#quantity','#quote span','#asset span','#fees span']) {
    const {find,read}=fixture(t);
    find(selector).hidden=true;
    assert.equal(read(),null,selector);
  }
  const {find,read}=fixture(t);
  const quote=find('#quote');
  quote.append(quote.firstElementChild.cloneNode(true));
  assert.equal(read(),null);
  quote.lastElementChild.remove();
  find('#extra span:last-child').innerHTML='<i>fake</i>';
  assert.equal(read(),null);
});

test('authorization, confirmation risk and additional modal screens are unsafe',t=>{
  for (const other of ['<input type="password">','<div data-testid="sig-confirm-tx-risk-checkbox"></div>',
    '<div data-testid="APP-Modal-Screen"></div>','<div role="dialog"></div>']){
    const {find,read}=fixture(t);
    find('body').insertAdjacentHTML('beforeend',other);
    assert.equal(read().unsafe,true);
  }
});

test('shared preview reader selects SignatureConfirm and rejects wrong IBC fee, memo and icon',async t=>{
  const {find,page}=fixture(t);
  const proof={icon,memo:note,labels:{from:['A1'],to:['A2','Book']}};
  const spec={token:'ATOM',feeToken:'OSMO',network:'Osmosis',senderAddress:from,recipientAddress:to,proof,timeout:30};
  const result=await readCosmosPreview(page,spec);
  await assert.rejects(readCosmosPreview(page,{...spec,proof:undefined}),{blocked:true});
  assert.equal(result.amount,'0.000001');
  assert.equal(result.fee,'0.001');
  await assert.rejects(readCosmosPreview(page,{...spec,feeToken:'ATOM'}),/资产/);
  await assert.rejects(readCosmosPreview(page,{...spec,proof:{...proof,memo:note.slice(0,-2)}}),/备注/);
  await assert.rejects(readCosmosPreview(page,{...spec,proof:{...proof,icon:'https://example.invalid/osmo.svg'}}),/图标/);
  find('#alert').innerHTML='<span>OSMO 不足以支付网络费用。至少需补充 0.000001 OSMO</span>';
  await assert.rejects(readCosmosPreview(page,{...spec,gasShort:true}),/仍允许确认/);
  find('[data-testid="page-footer-confirm"]').setAttribute('aria-disabled','true');
  assert.equal((await readCosmosPreview(page,{...spec,gasShort:true})).insufficient,true);
});
