// Test IDs: API-MARKET-601..609, 611..617, 619..620.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { panelSearch } from '../../src/tests/api/modules/market-panel-search.mjs';

export const displayName = 'Market 面板搜索样本与目标身份 · 离线';
const byId = n => panelSearch.find(c => c.id === 'API-MARKET-' + n);
const address = n => byId(n).query.query;
const row = (network, symbol, decimals, address = '') => ({
  network, symbol, decimals, address, isNative: !address, price: '1.01',
});
const native = [
  row('btc--0','BTC',8), row('sol--101','SOL',9), row('evm--1','ETH',18), row('evm--56','BNB',18),
];
const contracts = [
  row('sol--101','SPX',8,address(611)), row('evm--56','ASTER',18,address(612)),
  row('sol--101','sample',6,address(613)), row('sol--101','sample',9,address(614)),
  { ...row('sui--mainnet','SUI',9,address(615)), isNative:true },
  row('sol--101','PUMP',6,address(616)), row('sol--101','sample',9,address(617)),
  null, row('evm--56','sample',18,address(619)), row('evm--1','sample',18,address(620)),
];
const words = [...native,contracts[4],contracts[5],contracts[6],contracts[1],contracts[8]];

function check(id, data, expected = 'failed') {
  const verdict = byId(id).check({code:0,data});
  assert.equal(verdict.status, expected, id + ' ' + verdict.reason);
  assert.doesNotMatch(verdict.reason, /0x|[0-9A-Za-z]{32,}/);
}

test('all 19 original queries map to 18 requests with immutable provenance and stable IDs', async () => {
  const source = new Map();
  assert.equal(panelSearch.length,18);
  assert.equal(new Set(panelSearch.map(tc=>tc.query.query)).size,18);
  for (const tc of panelSearch) {
    assert.equal(tc.module,'market');
    assert.equal(tc.path,'/utility/v2/market/search');
    assert.deepEqual(tc.sourceIds,[7590067]);
    assert.deepEqual(Object.keys(tc.query),['query']);
    assert.ok(Object.isFrozen(tc.panelRefs));
    for (const ref of tc.panelRefs) {
      assert.ok(!source.has(ref));
      source.set(ref,tc.query.query);
    }
  }
  assert.equal(source.size,19);
  assert.equal(byId(618),undefined);
  assert.deepEqual(byId(612).panelRefs,['MARKET-SEARCH-002#2','MARKET-SEARCH-002#8']);
  const inputs = [9,10].flatMap((length,g)=>Array.from({length},(_,i)=>
    source.get('MARKET-SEARCH-00'+(g+1)+'#'+(i+1))));
  assert.deepEqual(inputs.slice(0,9),['btc','sol','eth','bnb','sui','pump','索拉拉','ASTER','哈基米']);
  // SHA-256 of the original 19 ordered query values in c418aac361.
  assert.equal(createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),
    '9af866f2d6a29ba372123898ec21f162b58a44cac99e900f5f79fbab613f0bc1');
  const baselines = await Promise.all(['sol','bsc'].map(async key=>JSON.parse(await readFile(
    new URL('../../simulators/testdata/builtin-tokens/'+key+'-top-50.json',import.meta.url),'utf8'))));
  for (const i of [0,1,5]) {
    const t=contracts[i],type=i===1?1:0;
    const sample=baselines[type].find(k=>type?k.address.toLowerCase()===t.address.toLowerCase():k.address===t.address);
    assert.equal(sample?.symbol,t.symbol);
    assert.equal(Number(sample.decimals),t.decimals);
  }
});

test('native symbols require the target network, and multilingual keywords require the expected token', () => {
  for(const [i,hit] of words.entries()) {
    const id=601+i;
    check(id,[row('sol--101','other',6,'sample'),hit],'passed');
    check(id,[{...hit,network:'other--1'}]);
    check(id,[{...hit,address:'wrong',isNative:false}]);
    check(id,[{...hit,isNative:!hit.isNative}]);
    check(id,[{...hit,price:'NaN'}]);
    check(id,[{...hit,decimals:-1}]);
    check(id,[{...hit,decimals:1.5}]);
    check(id,[hit,hit]);
    check(id,[]);
    check(id,{});
    assert.equal(byId(id).check({code:0,data:[hit]},{query:'other'}).status,'failed');
    assert.equal(byId(id).check({code:1,data:[hit]}).status,'failed');
  }
});

test('contract matches respect EVM and non-EVM case rules and reject malformed or ambiguous results',()=>{
  for(const [i,hit] of contracts.entries()) {
    if (!hit) continue;
    const id=611+i;
    check(id,[hit],'passed');
    check(id,{list:[hit]},'passed');
    check(id,{token_list:[{...hit,price:1}]},'passed');
    check(id,[{...hit,price:1}]);
    check(id,[{...hit,address:'wrong'}]);
    check(id,[{...hit,isNative:!hit.isNative}]);
    check(id,[{...hit,tokenAddress:'wrong'}]);
    check(id,[{...hit,networkId:'wrong'}]);
    check(id,[{...hit,network:'other--1'}]);
    check(id,[null,hit]);
    check(id,[hit,hit]);
    if (hit.network.startsWith('evm--')) {
      const upper = { ...hit, address:hit.address.toUpperCase() };
      check(id,[upper],'passed');
      check(id,[upper,hit]);
    } else {
      check(id,[{...hit,address:hit.address.toLowerCase()}]);
    }
  }
  check(612,[{...contracts[1],network:'evm--1'}]);
  check(611,[{...contracts[0],decimals:9}]);
  check(616,[{...contracts[5],symbol:'lookalike'}]);
});

test('the search response and query snapshot must stay coherent', () => {
  const hit = contracts[1];
  const { network, address: tokenAddress, ...rest } = hit;
  check(612, { list: [{ ...rest, networkId: network, tokenAddress }] }, 'passed');
  for (const patch of [
    { network: null, networkId: network }, { address: null, tokenAddress },
    { tokenAddress: 0 }, { isNative: true }, { price: '0' }, { price: -1 },
    { decimals: '18' }, { decimals: Number.MAX_SAFE_INTEGER + 1 },
  ]) check(612, [{ ...hit, ...patch }]);
  const tc = byId(612);
  const input = tc.query;
  input.extra = 'unregistered';
  assert.equal(tc.check({ code: 0, data: [hit] }, input).status, 'failed');
  assert.equal(tc.check({ code: 0, data: [hit] }).status, 'passed');
  for (const code of ['0', false, null]) {
    assert.equal(tc.check({ code, data: [hit] }).status, 'failed');
  }
});
