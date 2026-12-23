import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyFee, legacyFeeCases } from './transfer-fees-legacy.mjs';

const to = 'fixture-fee-recipient';
const receipt = {to,expectedTo:to,feeToken:'BNB'};
const resources = {
  energy:{required:'65000',covered:'50000',deficit:'15000',rate:'100'},
  bandwidth:{required:'300',covered:'250',deficit:'50',rate:'1000'},
};
const samples = [
  ['EVM-005','BNB Chain','USD1','0.000001','0.000002',{fee:'0'}],
  ['EVM-006','BNB Chain','USDT','0.1','0.100001',{fee:'0.003'}],
  ['TRON-001','Tron','USDT','0.0002','0.000201',{fee:'1.55',feeToken:'TRX',resources}],
];

test('Original fee previews block changed principal and recipient but tolerate incorrect or missing fees',async()=>{
  assert.equal(Object.keys(legacyFeeCases).length,3);
  for (const [id,network,token,amount,wrong,details] of samples) {
    const c = legacyFeeCases[id];
    assert.deepEqual([c.network,c.token,c.amount,c.type],[network,token,amount,'preview']);
    assert.equal(c.requiredPreviewTextGroups.length,0);
    const probe = patch=>legacyFee(id,{...receipt,amount,token,...details,...patch});
    const control = await probe({});
    assert.equal(control.status,'passed',id);
    assert.deepEqual(control.optionalMissing,[]);
    assert.equal((await probe({amount:wrong})).status,'failed',id);
    assert.equal((await probe({to:'another-recipient-with-different-suffix'})).status,'failed',id);
    const changed = await probe({fee:details.fee==='0'?'0.003':'0'});
    assert.equal(changed.status,'passed',id);
    if (token==='USD1') assert.deepEqual(changed.optionalMissing,[['0 BNB','免费','Free']]);
    assert.equal((await probe({feeToken:'WRONG'})).status,'passed',id);
    const missing = await probe({fee:undefined});
    assert.equal(missing.status,'passed');
    assert.ok(missing.optionalMissing.some(group=>group.includes('Fee')));
    assert.equal((await probe({expectedTo:''})).status,'blocked');
  }
  await assert.rejects(legacyFee('EVM-009',receipt),/Unknown legacy/);
});

test('TRC20 text groups report missing labels but do not check amounts or resource coverage',async()=>{
  const probe = patch=>legacyFee('TRON-001',{...receipt,amount:'0.0002',feeToken:'TRX',fee:'1.55',resources:patch});
  for (const [key,label] of [['energy','Energy'],['bandwidth','Bandwidth']]) {
    const changed = await probe({...resources,[key]:{...resources[key],covered:'0'}});
    assert.equal(changed.status,'passed');
    assert.deepEqual(changed.optionalMissing,[]);
    const absent = await probe({...resources,[key]:undefined});
    assert.equal(absent.status,'passed');
    assert.equal(absent.optionalMissing.length,1);
    assert.ok(absent.optionalMissing[0].includes(label));
  }
});
