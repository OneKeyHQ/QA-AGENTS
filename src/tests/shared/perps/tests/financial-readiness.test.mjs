import test from 'node:test';import assert from 'node:assert/strict';
import {waitForFinancialSnapshot} from '../order-observation.mjs';
const account='0x'+'1'.repeat(40),other='0x'+'2'.repeat(40);
const states=()=>[{account,kind:'orders',scope:'perp',data:[]},{account,kind:'orders',scope:'spot',data:[]},{account,kind:'positions',data:[]},{account,kind:'twap',data:[]}];
test('unbound refresh defaults must not be interpreted as a different financial account or a zero baseline',async()=>{
 const ready=states(),pending=states();pending[1].account='';let reads=0;
 const result=await waitForFinancialSnapshot(async()=>++reads===1?pending:ready,{interval:1,timeout:100,onPending:()=>{}});
 assert.equal(result.account,account);assert.equal(reads,2);
});
test('two real full accounts fail immediately; a later good frame must not hide the identity anomaly',async()=>{
 let reads=0;const mixed=states();mixed[1].account=other;
 await assert.rejects(waitForFinancialSnapshot(async()=>{reads++;return mixed;},{interval:1,timeout:100,onPending:()=>{}}),e=>e.fatalRestore===true);
 assert.equal(reads,1);
});
test('missing or perpetually unbound stores remain blocked, with diagnostics that omit addresses',async()=>{
 const pending=states();pending[1].account='';
 await assert.rejects(waitForFinancialSnapshot(async()=>pending,{interval:1,timeout:3,onPending:()=>{}}),e=>e.code==='PERPS_READINESS_TIMEOUT'&&!JSON.stringify(e.diagnostics).includes(account));
});
