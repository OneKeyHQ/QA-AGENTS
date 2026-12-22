import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {observePublicSearchQuotes} from '../universal-search-oracle.mjs';
const req=(query,cursor='')=>({url:()=>`https://utility.example/utility/v2/market/search?query=${query}${cursor}`});
const token=(price,address='0x1')=>({network:'evm--1',address,price,symbol:'ETH',name:'Ether',privateField:'must not be retained'});
test('价格断言绑定本轮真实响应，拒绝错词且不保留响应无关字段',async()=>{
 const page=new EventEmitter(),o=observePublicSearchQuotes(page),r=req('ETH');page.emit('request',r);page.emit('response',{url:r.url,request:()=>r,json:async()=>({code:0,data:[token('100.125')]})});
 const quotes=await o.forQuery('V2MarketToken','ETH');assert.equal(quotes.get('evm--1:0x1'),'100.125');assert.equal(await o.forQuery('V2MarketToken','BTC'),null);assert.equal(JSON.stringify([...quotes]).includes('privateField'),false);
 o.dispose();assert.equal(page.listenerCount('request')+page.listenerCount('response'),0);
});
test('旧请求迟到不能覆盖同词新响应',async()=>{
 const page=new EventEmitter(),o=observePublicSearchQuotes(page),old=req('ETH'),newer=req('ETH');let resolveOld;
 page.emit('request',old);page.emit('response',{url:old.url,request:()=>old,json:()=>new Promise(r=>{resolveOld=r})});
 page.emit('request',newer);page.emit('response',{url:newer.url,request:()=>newer,json:async()=>({code:0,data:[token('200')]})});
 assert.equal((await o.forQuery('V2MarketToken','ETH')).get('evm--1:0x1'),'200');resolveOld({code:0,data:[token('100')]});await Promise.resolve();assert.equal((await o.forQuery('V2MarketToken','ETH')).get('evm--1:0x1'),'200');o.dispose();
});

test('完整结果从同一真实响应独立解析，后续索引新增不能制造漏结果，UI真漏行仍失败',async()=>{
 const {assertIdentitySet}=await import('../universal-search-contract.mjs');
 const page=new EventEmitter(),o=observePublicSearchQuotes(page),r=req('ETH');page.emit('request',r);page.emit('response',{request:()=>r,json:async()=>({code:0,data:[token('100'),token('200','0x2')]})});
 const input=await o.forQueryRows('V2MarketToken','ETH');assert.equal(input.length,2);assert.equal(input[0].raw,undefined);assert.equal(input[0].privateField,undefined);
 const visible=[{type:'V2MarketToken',id:'evm--1:0x1'},{type:'V2MarketToken',id:'evm--1:0x2'}];assert.doesNotThrow(()=>assertIdentitySet(visible,input));assert.throws(()=>assertIdentitySet(visible.slice(0,1),input));
 assert.throws(()=>assertIdentitySet(visible,[...input,{type:'V2MarketToken',id:'evm--1:new-listing'}]));o.dispose();
});
