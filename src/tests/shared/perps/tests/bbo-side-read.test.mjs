import test from 'node:test';import assert from 'node:assert/strict';import {readBboPriceSides} from '../bbo-side-read.mjs';
const state=(side,spot=true)=>({side,spot,coin:spot?'@107':'BTC',priceError:null,price:'12',books:[{}]});
const poll=async(read,ready)=>{for(let i=0;i<3;i++){const v=await read();if(ready(v))return v;}throw Error('readiness timeout');};
test('Desktop spot reads both actual toggled sides and restores the original short side',async()=>{
 let side='short';const clicks=[];
 const result=await readBboPriceSides({read:async()=>[state(side)],selectSide:async s=>{clicks.push(s);side=s;},poll,coin:'@107'});
 assert.deepEqual(result.map(s=>s.side),['long','short']);assert.deepEqual(clicks,['long','short','short']);assert.equal(side,'short');
});
test('perpetual still requires two distinct sides and never uses the spot toggle',async()=>{
 const result=await readBboPriceSides({read:async()=>[state('long',false),state('short',false)],selectSide:async()=>{throw Error('Must not toggle');},poll,coin:'BTC'});assert.equal(result.length,2);
 await assert.rejects(readBboPriceSides({read:async()=>[state('long',false),state('long',false)],selectSide:async()=>{},poll,coin:'BTC'}));
});
test('a bad quote still fails; original side is restored, and restore failures are fatal',async()=>{
 for(const restoreFails of [false,true]){
  let side='short',changed=false;
  const read=async()=>[{...state(side),priceError:side==='long'?'invalid':null}];
  const run=readBboPriceSides({read,selectSide:async s=>{if(restoreFails&&changed&&s==='short')throw Error('toggle unavailable');side=s;changed=true;},poll,coin:'@107'});
  await assert.rejects(run,e=>restoreFails?e.fatalRestore===true:/readiness/.test(e.message));
  if(!restoreFails)assert.equal(side,'short');
 }
});
