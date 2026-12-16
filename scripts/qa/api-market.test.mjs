import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ACCOUNTS, NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';
import { cases } from '../../src/tests/api/modules/market.mjs';

export const displayName = '行情接口、持币人及账户持仓离线契约';
const get = number => cases.find(tc => tc.id === 'API-MARKET-' + String(number).padStart(3, '0'));
const sol = NETWORKS.solana;
const eth = NETWORKS.ethereum;
const token = { name: 'USD Coin', symbol: 'USDC', decimals: 6, price: '1', networkId: sol.id, address: sol.usdc };
const websocket = { txs: true, kline: false };
const holder = { accountAddress: 'A'.repeat(44), amount: '1', fiatValue: '0', amountRatio: '0.99' };
const searchHit = { symbol: 'USDC', network: sol.id, address: sol.usdc, price: '1', decimals: 6, isNative: false };
const position = {
  accountAddress: ACCOUNTS.sol, tokenAddress: sol.usdc, symbol: 'USDC',
  amount: '0.000001', tokenPrice: '1', totalPrice: '0.000001',
};
const trade = {
  hash: 'synthetic', owner: 'owner', timestamp: 1700000000, type: 'buy',
  from: { address: '', symbol: 'SOL', price: '100', amount: '0.01' },
  to: { address: sol.usdc, symbol: 'USDC', price: '1', amount: '1' },
};

function expect(number, data, expected = 'failed') {
  const tc = get(number);
  const result = tc.check({ code: 0, data }, tc.query);
  assert.equal(result.status, expected, tc.id + ' ' + result.reason);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.ok(![ACCOUNTS.sol, sol.usdc, holder.accountAddress, 'private'].some(value => result.reason.includes(value)));
}

test('Market GET cases are unique and use fixed network-specific fixtures, without personal parameters on public reads', async () => {
  const wethSource = await readFile(new URL('../../docs/qa/requirements/DeFi-EtherFi-Liquid金库.md', import.meta.url), 'utf8');
  const match = wethSource.match(/^\|\s*WETH\s*\|\s*(0x[0-9a-f]{40})\s*\|\s*18\s*\|/im);
  assert.ok(match);
  assert.deepEqual(get(9).query, { networkId: eth.id, tokenAddress: match[1] });
  assert.deepEqual(get(30).query, get(9).query);
  assert.deepEqual(get(7).sourceIds, [7560828]);
  assert.equal(get(7).path, '/utility/v2/market/account/portfolio');
  assert.deepEqual(get(7).query, { networkId: sol.id, tokenAddress: sol.usdc, accountAddress: ACCOUNTS.sol, currency: 'usd' });
  assert.deepEqual(get(27).sourceIds, []);
  assert.deepEqual(get(27).query, { configVersion: '2' });
  assert.deepEqual(get(8).query, { query: 'USDC' });
  for (const [item, network] of [[get(1), sol], [get(31), eth]]) {
    assert.equal(item.path, '/utility/v2/market/token/list');
    assert.deepEqual(item.query, {
      networkId: network.id, sortBy: 'liquidity', sortType: 'desc', page: '1', limit: '20',
    });
  }
  assert.equal(get(4).query.limit, '10');
  const requests = new Set();
  for (const tc of cases) {
    assert.equal(tc.module, 'market');
    assert.match(tc.path, /^\/utility\/v[23]\/market\//);
    assert.equal('accountAddress' in tc.query, tc.path.includes('/market/account/'));
    const key = tc.path + JSON.stringify(Object.entries(tc.query).sort());
    assert.ok(!requests.has(key), tc.id);
    requests.add(key);
    for (const body of [{ code: 0, data: {} }, { code: 0, data: null }, { code: 0, data: 'private' }]) {
      assert.equal(tc.check(body).status, 'failed', tc.id);
    }
  }
});

test('account chart marks respect the requested account, seconds, direction and cursor', t => {
  t.mock.timers.enable({apis:['Date'],now:1700000000000});
  const tc=get(37), query=tc.query;
  assert.equal(tc.path,'/utility/v2/market/account/token/transactions');
  assert.deepEqual(query,{...get(7).query,timeFrom:String(1700000000-7*86400),timeTo:'1700000000'});
  const first={...trade,amount:'1',timestamp:Number(query.timeFrom)};
  const last={...first,type:'sell',timestamp:Number(query.timeTo),from:trade.to,to:trade.from};
  const check=(data,status='failed')=>assert.equal(tc.check({code:0,data},query).status,status);
  t.mock.timers.tick(60000);
  assert.notEqual(tc.query.timeFrom,query.timeFrom);
  check({list:[first,last],hasMore:true,cursor:'next'},'passed');
  check({list:[]},'skipped');
  for (const patch of [{timestamp:first.timestamp-1},{timestamp:last.timestamp+1},{timestamp:1700000000000},
    {type:'other'},{hash:''},{from:null},{amount:'-1'},{accountAddress:'other'},
    {to:{...first.to,symbol:''}},{networkId:eth.id}]) check({list:[last,{...first,...patch}]});
  for (const data of [{list:[],networkId:eth.id},{list:[],accountAddress:'other'},
    {list:[first],total:0},{list:[],hasMore:true},{list:[],cursor:3}]) check(data);
  assert.equal(tc.check({code:503,data:{list:[]}},query).status,'failed');
});

test('market category metadata accepts new category names and rejects ambiguous tab identifiers',()=>{
  const base={networkList:[{networkId:sol.id,name:'Solana'}],refreshInterval:30,minLiquidity:0};
  const row={categoryId:'newList',name:'新上线'};
  for (const perpsCategories of [[],[row,{...row,categoryId:'future'}]]) {
    expect(27,{...base,perpsCategories},'passed');
  }
  for (const perpsCategories of [null,{},[row,row],[row,null],[{...row,name:' '}],[{...row,categoryId:''}]]) {
    expect(27,{...base,perpsCategories});
  }
});

test('the full token list is validated even beyond the first 20 rows', () => {
  for (const n of [1, 31]) {
    const { networkId } = get(n).query;
    const list = Array.from({ length: 100 }, (_, i) => ({ ...token, networkId, address: 'token' + i }));
    for (const length of [19, 20, 21, 100]) {
      expect(n, { list: list.slice(0, length), total: length }, 'passed');
    }
    expect(n, { list, total: 99 });
    expect(n, { list: list.with(20, { ...list[20], price: '-1' }), total: 100 });
    expect(n, { list: list.with(99, list[0]), total: 100 });
    expect(n, { list: list.with(99, { ...list[99], networkId: 'other' }), total: 100 });
    for (const message of ['"limit" 必须小于或等于 20', 'private']) {
      const rejected = get(n).check({ code: 422, message, data: { list, total: 100 } });
      assert.equal(rejected.status, 'failed');
      assert.match(rejected.reason, /422/);
      assert.doesNotMatch(rejected.reason, /private|limit/);
    }
  }
});

test('lists and details distinguish case-sensitive mints from case-insensitive Ethereum contracts', () => {
  expect(1, { list: [token], total: 1 }, 'passed');
  expect(1, { list: [token], total: 1, networkId: eth.id });
  expect(1, { list: [token, { ...token }], total: 2 });
  expect(1, { list: [{ ...token, price: '-1' }], total: 1 });
  expect(1, { list: [], total: 0 }, 'skipped');
  const weth = { ...token, networkId: eth.id, address: get(9).query.tokenAddress.toLowerCase(), symbol: 'WETH', decimals: 18 };
  expect(31, { list: [weth], total: 1 }, 'passed');
  expect(31, { list: [weth, { ...weth, address: weth.address.toUpperCase() }], total: 2 });
  expect(31, { list: [token], total: 1 });
  expect(30, { token: weth, websocket }, 'passed');
  for (const patch of [{ decimals: 6 }, { symbol: 'ETH' }, { networkId: sol.id }, { isNative: true }, { price: '0' }]) {
    expect(30, { token: { ...weth, ...patch }, websocket });
  }
  expect(2, { token, websocket }, 'passed');
  expect(2, { token, websocket, tokenAddress: eth.usdc });
  expect(2, { token: { ...token, address: token.address.toLowerCase() }, websocket });
  expect(2, { token, websocket: { txs: 'true', kline: false } });
});

test('trade direction binds the correct side to the requested asset and rejects unusable pagination', () => {
  const sell = { ...trade, from: trade.to, to: trade.from, type: 'sell' };
  expect(4, { list: [trade, sell], total: 2, hasMore: true, cursor: 'opaque' }, 'passed');
  expect(4, { list: [], hasMore: false }, 'skipped');
  expect(4, { list: Array.from({ length: 11 }, (_, i) => ({ ...trade, hash: 'transaction-' + i })) });
  for (const patch of [{ hasMore: true }, { cursor: 123 }, { hasMore: 'false' }, { total: 0 }, { networkId: eth.id }]) {
    expect(4, { list: [trade], ...patch });
  }
  for (const patch of [{ type: 'sell' }, { from: trade.to }, { timestamp: 0 }, { volumeUSD: -1 },
    { to: { ...trade.to, amount: '0' } }, { to: { ...trade.to, symbol: 'OTHER' } }]) {
    expect(4, { list: [sell, { ...trade, ...patch }] });
  }
});

test('holder ratios use separate units and preserve the smallest excess above either inclusive boundary', () => {
  for (const patch of [
    { amountRatio: '0', percentage: '0' }, { amountRatio: '1.000', percentage: '100.00' },
    { amountRatio: '0.99999999999999999999', percentage: '99.999999999999999999' },
  ]) expect(5, { list: [{ ...holder, ...patch }] }, 'passed');
  for (const patch of [{ amountRatio: '1.00000000000000000001' }, { percentage: '100.00000000000000001' },
    { amountRatio: '-0.01' }, { percentage: -1 }, { fiatValue: 'NaN' }, { amount: '0' }]) {
    expect(5, { list: [{ ...holder, ...patch }] });
  }
  expect(5, { list: [holder, holder] });
  expect(5, { list: [holder], tokenAddress: get(9).query.tokenAddress });
  const addr = '0x' + 'ab'.repeat(20);
  const other = { ...holder, accountAddress: addr };
  expect(9, { list: [other] }, 'passed');
  expect(9, { list: [other, { ...other, accountAddress: addr.toUpperCase() }] });
  for (const n of [5,9]) {
    expect(n, { list: [] }, 'skipped');
    assert.match(get(n).check({code:0,data:{list:[]}}).reason,/第三方数据源.*持币人榜单/);
    for (const bad of [{}, { list: null }, { list: {} }, { list: [], networkId: 'wrong' }]) expect(n,bad);
    assert.equal(get(n).check({code:503,data:{list:[]}}).status,'failed');
  }
});

test('my portfolio requires the requested account, token and nonnegative decimal strings, even on later rows', () => {
  expect(7, { list: [position] }, 'passed');
  expect(7, { list: [{ ...position, amount: '0', totalPrice: '0' }] }, 'passed');
  expect(7, { list: [] }, 'skipped');
  expect(7, { list: [], accountAddress: 'private' });
  expect(7, { list: [holder] });
  expect(7, { list: [position], networkId: eth.id });
  for (const key of Object.keys(position)) {
    const row = { ...position };
    delete row[key];
    expect(7, { list: [row] });
  }
  for (const patch of [{ accountAddress: 'private' }, { tokenAddress: eth.usdc }, { networkId: eth.id },
    { symbol: 'USDT' }, { amount: '-1' }, { tokenPrice: 1 }, { totalPrice: '1e2' }]) {
    expect(7, { list: [position, { ...position, ...patch }] });
  }
  for (const body of [{ code: 500 }, { code: '0' }, { code: 0, success: false }, { code: 0, error: 'private' }]) {
    assert.equal(get(7).check({ ...body, data: { list: [] } }).status, 'failed');
  }
});

test('portfolio profit supports losses and zero, while incomplete supported PnL never passes', () => {
  const pnl = { isPnlSupported: true, totalPnlUsd: '-0.1', totalPnlPercent: '-1', unrealizedPnlUsd: '0', unrealizedPnlPercent: '0' };
  expect(7, { list: [{ ...position, pnl }] }, 'passed');
  expect(7, { list: [{ ...position, pnl: { isPnlSupported: false } }] }, 'passed');
  expect(7, { list: [{ ...position, pnl: { isPnlSupported: false, totalPnlUsd:'--' } }] }, 'passed');
  expect(7, { list: [{ ...position, pnl: { isPnlSupported: false, totalPnlUsd:{} } }] });
  expect(7, { list: [{ ...position, pnl: { ...pnl, totalPnlUsd:'--' } }] });
  for (const bad of [null, {}, { isPnlSupported: true }, { ...pnl, totalPnlUsd: 'NaN' }, { ...pnl, isPnlSupported: 1 }]) {
    expect(7, { list: [{ ...position, pnl: bad }] });
  }
});

test('symbol and contract searches reject lookalikes and conflicts without depending on live ranking', () => {
  const ethereum = { ...searchHit, network: eth.id, address: eth.usdc.toLowerCase() };
  const lookalike = { ...searchHit, address: 'B'.repeat(44) };
  expect(8, [lookalike, ethereum, searchHit], 'passed');
  expect(8, [ethereum], 'passed');
  expect(6, [ethereum]);
  expect(6, [lookalike, searchHit], 'passed');
  for (const n of [6, 8]) {
    expect(n, [lookalike]);
    expect(n, [searchHit, searchHit]);
    expect(n, [null, searchHit]);
    expect(n, [{ ...searchHit, decimals: 9 }]);
    expect(n, [{ ...searchHit, price: 1 }]);
    expect(n, { token_list: [{ ...searchHit, price: 1 }] }, 'passed');
    expect(n, [], 'skipped');
  }
});

test('public Market configuration validates network identity and finite policy values', () => {
  const network = { networkId: sol.id, name: 'Solana' };
  const config = { networkList: [network], minLiquidity: 0, refreshInterval: 5 };
  expect(27, config, 'passed');
  for (const patch of [{ networkList: [] }, { networkList: [network, network] },
    { networkList: [{ ...network, networkId: ' ' }] }, { minLiquidity: -1 },
    { refreshInterval: 0 }, { refreshInterval: Infinity }, { minLiquidity: false }]) {
    expect(27, { ...config, ...patch });
  }
});
