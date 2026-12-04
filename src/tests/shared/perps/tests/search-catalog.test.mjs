import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSearchMarketCatalog} from '../search-catalog.mjs';
test('perp search remains independent and never requests unrelated spot contexts',async()=>{
 const raw=await loadSearchMarketCatalog('永续合约',{hip3Dexs:['xyz']},{perps:async dex=>{assert.deepEqual(dex,['xyz']);return [{name:'BTC'},{name:'xyz:ETH'}];},spots:async()=>{throw Error('Unrelated spot request');}});
 assert.deepEqual(raw.map(r=>r.coin),['BTC','xyz:ETH']);assert.ok(raw.every(r=>r.spot===false));
});
test('spot search requests spot only and retains independent volume eligibility',async()=>{
 const raw=await loadSearchMarketCatalog('现货',{}, {perps:async()=>{throw Error('Unrelated perpetual request');},spots:async()=>[{coin:'@1',base:'BTC',quote:'USDC',context:{dayNtlVlm:'2000'}},{coin:'@2',base:'ETH',quote:'USDC',context:{dayNtlVlm:'999'}}]});
 assert.deepEqual(raw.map(r=>r.coin),['@1']);assert.ok(raw.every(r=>r.spot===true));
});


test('market identity uses the complete public universe while eligibility remains separately filtered',async()=>{
 const {loadSearchMarketWindow}=await import('../search-catalog.mjs');
 const window=await loadSearchMarketWindow('现货',{}, {spots:async()=>[{coin:'@1',base:'BTC',quote:'USDC',context:{dayNtlVlm:'2000'}},{coin:'@2',base:'KITTEN',quote:'USDC',context:{dayNtlVlm:'968'}}]});
 assert.deepEqual(window.catalog.map(r=>r.coin),['@1','@2']);assert.deepEqual(window.eligible.map(r=>r.coin),['@1']);
});
