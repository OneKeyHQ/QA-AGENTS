import assert from 'node:assert/strict';
import test from 'node:test';
import { ACCOUNTS, NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';
import {
  checkTokens, checkTokenSearch, tokenBody, tokenSearchBody,
} from '../../src/tests/api/modules/wallet-tokens.mjs';

export const displayName = '钱包单链及所有网络资产、批量代币详情';
const evm = { networkId: 'evm--1', accountAddress: '0xAbCd' };
const sol = { networkId: 'sol--101', accountAddress: 'SensitiveSol' };
const native = { symbol: 'ETH', name: 'Ethereum', isNative: true, address: '', decimals: 18 };
const funds = { balance: '1000000000000000000', balanceParsed: '1', fiatValue: '2500', price: '2500', price24h: '-3.4' };
const group = () => ({ keys: '', map: {}, data: [], fiatValue: '0' });
const blank = () => ({ tokens: group(), riskTokens: group(), smallBalanceTokens: group() });
function list(key = 'evm--1_0xabcd_native') {
  return { ...blank(), tokens: { keys: 'snapshot', data: [{...native, $key:key}],
    map: { [key]: {...funds} }, fiatValue:'2500' } };
}
const details = () => ['usdc','usdt'].map(symbol => ({
  ...funds, balance:'1000000', balanceParsed:'1', fiatValue:'1', price:1,
  info:{ symbol:symbol.toUpperCase(), name:symbol, decimals:6, isNative:false,
    address:NETWORKS.ethereum[symbol].toLowerCase() },
}));

test('all-networks token requests keep per-chain identity and exclude caller settings', () => {
  const expected = {...evm,contractList:[],hiddenTokens:[],unblockedTokens:[],blockedTokens:[],
    withoutDappToken:true,withoutWalletToken:false};
  assert.deepEqual(tokenBody({...evm,accountId:'private',isForceRefresh:true}),expected);
  assert.deepEqual(tokenBody(evm,true),{...expected,isAllNetwork:true,isForceRefresh:false});
  const bitcoin = tokenBody({networkId:'btc--0', xpub:'placeholder'});
  assert.equal(bitcoin.xpub,'placeholder');
  assert.ok(!('accountAddress' in bitcoin));
  assert.throws(()=>tokenBody({networkId:'btc--0'}));
});

test('a zero balance and an unavailable quote are distinct from malformed balances and prices', () => {
  const body = list();
  const entry = Object.values(body.tokens.map)[0];
  Object.assign(entry,{balance:'0',balanceParsed:'0',fiatValue:null,price:null,price24h:null});
  assert.equal(checkTokens(body,evm).status,'passed');
  for (const [field,value] of [['balance',null],['balanceParsed',false],['balance','-1'],
    ['balanceParsed','NaN'],['fiatValue',''],['price',Infinity],['price24h','abc']]) {
    const invalid = structuredClone(body);
    Object.values(invalid.tokens.map)[0][field] = value;
    const result = checkTokens(invalid,evm);
    assert.equal(result.status,'failed');
    assert.ok(result.reason.includes(field));
  }
});

test('normal, risk and dust groups require complete, unique row-to-balance mappings before an empty skip', () => {
  assert.equal(checkTokens(blank(),evm).status,'skipped');
  for (const name of ['tokens','riskTokens','smallBalanceTokens']) {
    const body = blank();
    body[name] = list().tokens;
    assert.equal(checkTokens(body,evm).status,'passed');
    for (const change of [
      g=>{g.data=null;}, g=>{g.keys=1;}, g=>{g.map={};}, g=>{g.map.extra={...funds};},
      g=>{g.data.push({...g.data[0]});}, g=>{g.data[0].networkId='evm--56';},
      g=>{g.data[0].decimals=-1;}, g=>{g.data[0].isNative=false;},
    ]) {
      const invalid = structuredClone(body);
      change(invalid[name]);
      assert.equal(checkTokens(invalid,evm).status,'failed');
    }
    delete body[name];
    assert.equal(checkTokens(body,evm).status,'failed');
  }
});

test('token list groups accept the exact unavailable quote placeholder only for price', () => {
  for (const name of ['tokens','riskTokens','smallBalanceTokens']) {
    const body=blank();
    body[name]=list().tokens;
    const entry=Object.values(body[name].map)[0];
    Object.assign(entry,{price:'--',price24h:0,fiatValue:'0'});
    const result=checkTokens(body,evm);
    assert.equal(result.status,'passed');
    assert.match(result.reason,/1 条暂无报价/);
    for (const field of ['balance','balanceParsed','fiatValue','price24h']) {
      const broken=structuredClone(body);
      Object.values(broken[name].map)[0][field]='--';
      assert.equal(checkTokens(broken,evm).status,'failed');
    }
    for (const price of ['','-','-- ','-0.01','NaN','Infinity','abc']) {
      entry.price=price;
      assert.equal(checkTokens(body,evm).status,'failed');
    }
  }
});

test('批量详情按代币统计暂无报价，保留占位符和真实零价', () => {
  for (const [prices,unavailable] of [[[0,'0'],0],[['--',0],1],[['0','--'],1],[['--','--'],2]]) {
    const batch=details().map((entry,i)=>({...entry,price:prices[i]}));
    const result=checkTokenSearch(batch);
    assert.equal(result.status,'passed');
    if (unavailable) assert.ok(result.reason.includes(unavailable+' 条暂无报价'));
    else assert.doesNotMatch(result.reason,/暂无报价/);
    assert.deepEqual(batch.map(entry=>entry.price),prices);
  }
});

test('批量详情的价格占位符不掩盖其他字段错误或另一条代币的异常价格', () => {
  for (const field of ['balance','balanceParsed','fiatValue','price24h']) {
    const batch=details();
    batch[0].price='--';
    batch[0][field]='--';
    const result=checkTokenSearch(batch);
    assert.equal(result.status,'failed');
    assert.ok(result.reason.includes(field));
  }
  for (const price of ['','-','-- ','-0.01','NaN','Infinity','abc',false]) {
    const batch=details();
    batch[0].price='--';
    batch[1].price=price;
    const result=checkTokenSearch(batch);
    assert.equal(result.status,'failed');
    assert.match(result.reason,/代币详情\[1\] price 格式异常/);
  }
});

test('单链和所有网络均区分价格占位符与零价，并保留后端原值', () => {
  for (const all of [false,true]) {
    const query=tokenBody(evm,all);
    const body=blank();
    for (const [name,price] of [['tokens','--'],['riskTokens',0],['smallBalanceTokens','0']]) {
      const key='evm--1_0xabcd_'+name;
      body[name]=list(key).tokens;
      Object.assign(body[name].map[key],{price,fiatValue:'0'});
    }
    const original=structuredClone(body);
    const result=checkTokens(body,query);
    assert.equal(result.status,'passed');
    assert.match(result.reason,/共 3 条，其中 1 条暂无报价/);
    assert.deepEqual(body,original);
  }
});

test('reject foreign account and network keys without disclosing them, preserve non-EVM case', () => {
  assert.equal(checkTokens(list('sol--101_SensitiveSol_native'),sol).status,'passed');
  for (const key of ['sol--101_sensitivesol_native','sol--101_SensitiveSol2_native','evm--1_SensitiveSol_native']) {
    const result = checkTokens(list(key),sol);
    assert.equal(result.status,'failed');
    assert.doesNotMatch(result.reason,/sensitivesol/i);
  }
  assert.equal(checkTokens({...list(),accountAddress:'another'},evm).status,'failed');
  assert.equal(checkTokens({...blank(),networkId:'evm--10'},evm).status,'failed');
});

test('batch details match both exact Ethereum contracts even out of order and reject duplicates or substitutions', () => {
  const query = tokenSearchBody();
  assert.equal(query.networkId,'evm--1');
  assert.ok(query.accountAddress === ACCOUNTS.evm);
  assert.deepEqual(query.contractList,[NETWORKS.ethereum.usdc,NETWORKS.ethereum.usdt]);
  assert.equal(checkTokenSearch(details().reverse(),query).status,'passed');
  for (const change of [
    d=>d.pop(), d=>d.push(d[0]), d=>{d[1]=d[0];}, d=>{d[0].info.address='private';},
    d=>{d[1].info.decimals=18;}, d=>{d[0].info.symbol='USDT';},
    d=>{d[1].info.networkId='evm--56';}, d=>{d[1].balanceParsed='bad';}, d=>{d[0].info=null;},
  ]) {
    const body=details();
    change(body);
    const result=checkTokenSearch(body,query);
    assert.equal(result.status,'failed');
    assert.doesNotMatch(result.reason,/private|0x[0-9a-f]{40}/i);
  }
});
