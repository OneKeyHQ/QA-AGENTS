import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifyPublicSearch,publicSearchOracle} from '../universal-search-oracle.mjs';
test('合约独立API保持dex身份与原始顺序、剔除下架及短词误命中',()=>{
  const raw=[{type:'xyz',name:'TSLA'},{type:'perps',name:'ETH'},{type:'xyz',name:'OLD'},{type:'perps',name:'BTC'}];
  const metas=[{universe:[{name:'xyz:TSLA'},{name:'ETH'},{name:'xyz:OLD',isDelisted:true},{name:'BTC'}]}];
  assert.deepEqual(qualifyPublicSearch('Perp',raw,{metas,query:'黄金'}).map(r=>r.id),['xyz:TSLA','ETH','BTC']);
  assert.deepEqual(qualifyPublicSearch('Perp',raw,{metas,query:'et'}).map(r=>r.id),['ETH']);
  assert.deepEqual(qualifyPublicSearch('Perp',raw,{metas,query:'et',aliases:{BTC:{aliases:['ether-alias']}}}).map(r=>r.id),['ETH','BTC']);
});
test('帮助内容独立范围为完整且官方文章，第三方URL不能成为oracle',()=>{
  assert.deepEqual(qualifyPublicSearch('HelpCenter',[{id:'a',title:'Backup',url:'https://help.onekey.so/en/a'},{id:'b',title:'Bad',url:'https://help.onekey.so.evil/a'},{id:'c',url:'https://help.onekey.so/c'}]).map(r=>r.id),['a']);
});
test('股票oracle跟随真实cursor读取完整集合，重复cursor不能无限请求',async()=>{
  const calls=[];const page={evaluate:async()=> 'https://utility.example/utility/v1/stocks/search?q=A'};
  let repeat=false;
  const request=async url=>{const u=new URL(url);calls.push(u);return {ok:true,json:async()=>({code:0,data:{items:[{stockId:u.searchParams.has('cursor')?'B':'A'}],nextCursor:u.searchParams.has('cursor')&&!repeat?null:'next'}})}};
  assert.deepEqual((await publicSearchOracle(page,'MarketStock','A',{env:{},request})).map(r=>r.id),['A','B']);
  assert.equal(calls[1].searchParams.get('cursor'),'next');
  repeat=true;await assert.rejects(publicSearchOracle(page,'MarketStock','A',{env:{},request}),/cursor progresses/);
});

test('独立搜索使用本包实际公开请求头，不能省略版本过滤或转发凭据',async()=>{
 const page={evaluate:async()=> 'https://utility.example/utility/v2/market/search?query=BTC'};let seen;
 await publicSearchOracle(page,'V2MarketToken','BTC',{env:{},headers:{'x-onekey-request-version':'6.9.0','x-onekey-request-build-number':'2026120201','x-onekey-request-platform':'desktop-macosStore',authorization:'secret',cookie:'secret'},request:async(url,opts)=>{seen=opts.headers;return {ok:true,json:async()=>({code:0,data:[{network:'evm--1',address:'0x1',name:'Token',symbol:'TOK'}]})}}});
 assert.equal(seen['x-onekey-request-platform'],'desktop-macosStore');assert.equal(seen['x-onekey-request-build-number'],'2026120201');assert.equal(seen.authorization,undefined);assert.equal(seen.cookie,undefined);
});
