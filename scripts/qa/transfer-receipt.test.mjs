import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { JSDOM } from 'jsdom';
import { readPreview, verifyReceipt } from '../../src/tests/shared/transfer/generative/receipt.mjs';

const receipt = {
  networkId:'bnc', assetId:'native', token:'BNB', feeAssetId:'native', feeToken:'BNB',
  from:'alice', to:'bob', amount:'0.000001', fee:'0.003',
};
const reference = { ...receipt, decimals:18, feeDecimals:18 };

function fixture(t) {
  const {window} = new JSDOM(
    '<style>.off{display:none}</style><section>' +
    '<span data-preview="network" data-network-id="bnc">BNB Chain</span>' +
    '<span data-preview="from">alice</span><span data-preview="to">bob</span>' +
    '<span data-preview="amount" data-asset-id="native">−0.000001 BNB</span>' +
    '<span data-preview="fee" data-asset-id="native">0.003 BNB</span>' +
    '<aside class="off"><span data-preview="amount">-100 BNB</span></aside>' +
    '<p>Old quote 0.000001 BNB</p></section>' +
    '<span data-preview="amount">-200 BNB</span>');
  t.after(()=>window.close());
  const root = window.document.querySelector('section');
  return {root, get:key=>root.querySelector('[data-preview="'+key+'"]')};
}

test('field reader separates outgoing units from a matching fee, hidden rows and unrelated text', t=>{
  const {root,get} = fixture(t);
  const actual = readPreview(root);
  assert.deepEqual(actual,receipt);
  assert.equal(verifyReceipt(actual,reference),actual);
  get('amount').textContent = '-0.000002 BNB';
  get('fee').textContent = '0.000001 BNB';
  assert.throws(()=>verifyReceipt(readPreview(root), {...reference,fee:'0.000001'}), /金额不一致/);
});

test('one 18-decimal unit and an independently computed positive Max cannot be zero', ()=>{
  const pol = {...receipt, networkId:'polygon', token:'POL', feeToken:'POL', amount:'0'};
  const single = {...reference,...pol,amount:'0.000000000000000001'};
  assert.throws(()=>verifyReceipt(pol,single),/金额不一致/);
  const max = {...reference,amount:'Max',expectedMax:9007199254740993n};
  for (const amount of ['0','0.009007199254740992']) {
    assert.throws(()=>verifyReceipt({...receipt,amount},max),/金额不一致/);
  }
  verifyReceipt({...receipt,amount:'0.009007199254740993'},max);
  for (const expectedMax of [undefined,0n,'9007199254740993']) {
    assert.throws(()=>verifyReceipt(receipt,{...max,expectedMax}),{blocked:true});
  }
});

test('one unit below a positive reference never matches at any supported precision', ()=>{
  // Render synthetic base units by digit placement, independent of the reader.
  const text = (units, places)=>{
    const s = String(units).padStart(places+1,'0');
    return places ? s.slice(0,-places)+'.'+s.slice(-places) : s;
  };
  fc.assert(fc.property(fc.integer({min:0,max:36}),
    fc.bigInt({min:1n,max:10n**38n}), (decimals,n)=>{
      const amount = text(n,decimals);
      const terms = {...reference,assetId:'other-asset',token:'OTHER',decimals,amount};
      const row = {...receipt,assetId:'other-asset',token:'OTHER',amount};
      verifyReceipt(row,terms);
      assert.throws(()=>verifyReceipt({...row,amount:text(n-1n,decimals)},terms),/金额不一致/);
    }),{seed:20261221,numRuns:128});
});

test('a signed incoming value or signed fee is a mismatch, not an unsigned amount', t=>{
  const {root,get} = fixture(t);
  for (const value of ['0.000001 BNB','+0.000001 BNB']) {
    get('amount').textContent = value;
    assert.throws(()=>readPreview(root), /转出方向/);
  }
  get('amount').textContent = '-0.000001 BNB';
  get('fee').textContent = '-0.003 BNB';
  assert.throws(()=>readPreview(root), /费用方向/);
  assert.throws(()=>verifyReceipt({...receipt,amount:'-0.000001'},reference), /转出方向/);
});

test('ambiguous, hidden, shortened or mixed fields block rather than inferring a quote', t=>{
  const {root,get} = fixture(t);
  const read = ()=>readPreview(root);
  for (const value of ['-1e-6 BNB','-<0.01 BNB','-0.000001… BNB','-0.000001 BNB 0.003 BNB']) {
    get('amount').textContent = value;
    assert.throws(read,{blocked:true});
  }
  get('amount').textContent = '-0.000001 BNB';
  const extra = get('fee').cloneNode(true);
  root.append(extra);
  assert.throws(read,{blocked:true});
  extra.remove();
  for (const style of ['display:none','visibility:hidden','opacity:0']) {
    root.style.cssText = style;
    assert.throws(read,{blocked:true});
  }
  root.style.cssText = '';
  get('to').textContent = 'b…b';
  assert.throws(read,{blocked:true});
  get('to').textContent = 'bob';
  get('amount').removeAttribute('data-asset-id');
  assert.throws(read,{blocked:true});
  get('amount').setAttribute('data-asset-id','native');
  get('amount').append(get('fee'));
  assert.throws(read,{blocked:true});
  root.append(get('fee'));
  root.remove();
  assert.throws(read,{blocked:true});
});

test('matching symbols cannot substitute for identity, precision or a known recipient', ()=>{
  for (const field of ['networkId','assetId','feeAssetId','from','to','feeToken','token']) {
    assert.throws(()=>verifyReceipt({...receipt,[field]:'other'},reference),err=>!err.blocked);
    assert.throws(()=>verifyReceipt({...receipt,[field]:''},reference),{blocked:true});
    assert.throws(()=>verifyReceipt(receipt,{...reference,[field]:undefined}),{blocked:true});
  }
  for (const field of ['decimals','feeDecimals']) {
    for (const value of [undefined,1.1,-1,37,'6']) {
      assert.throws(()=>verifyReceipt(receipt,{...reference,[field]:value}),{blocked:true});
    }
  }
  assert.throws(()=>verifyReceipt(receipt,{...reference,feeDecimals:6}),{blocked:true});
  assert.throws(()=>verifyReceipt(receipt,{...reference,amount:'0'}),{blocked:true});
  assert.throws(()=>verifyReceipt({...receipt,fee:'0.00…'},reference),{blocked:true});
});

test('foreign fee precision is independent and a free quote requires explicit evidence', ()=>{
  const token = {...receipt,assetId:'contract-x',token:'USDT',fee:'0.000000000000000001'};
  const terms = {...reference,...token,decimals:6};
  verifyReceipt(token,terms);
  assert.throws(()=>verifyReceipt({...token,amount:'0.0000011'},terms),err=>!err.blocked);
  assert.throws(()=>verifyReceipt({...token,fee:'0'},terms), /费用/);
  const free = {...token,fee:'0'};
  const freeTerms = {...terms,fee:'0',allowZeroFee:true,feeMode:'sponsored'};
  verifyReceipt(free,freeTerms);
  assert.throws(()=>verifyReceipt(free,{...freeTerms,feeMode:undefined}),{blocked:true});
  assert.throws(()=>verifyReceipt(free,{...freeTerms,allowZeroFee:false}),{blocked:true});
  assert.throws(()=>verifyReceipt(free,{...terms,fee:undefined}),{blocked:true});
});
