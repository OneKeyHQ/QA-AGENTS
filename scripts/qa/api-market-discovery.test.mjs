import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../../src/tests/api/modules/market-discovery.mjs';

export const displayName = '热门代币、Top Coins、资产详情与股票行情离线契约';
const baseline = [32,33,34,35,36].map(n=>cases.find(tc=>tc.id==='API-MARKET-0'+n));
const [trending, top, btc, stocks, search] = baseline;
const coin = {
  assetId: 'btc', symbol: 'btc', price: '100000', priceChange24hPercent: '-3.5',
  priceChange7dPercent: '0', marketCap: '2000000000000', volume24h: '0', sparkline24h: [],
};
const native = {
  variantId: 'bitcoin-native', networkId: 'btc--0', tokenAddress: '', isNative: true, isDefault: true,
};
const detail = {
  asset: { assetId: 'btc', symbol: 'BTC', name: 'Bitcoin' },
  market: { price: '1', marketCap: '2', volume24h: '0', priceChange24hPercent: '-1', marketCapRank: 1 },
  selectedVariant: native, variants: [],
};
const apple = { stockId: 'AAPL', symbol: 'AAPL', name: 'Apple', assetType: 'stock', currency: 'USD' };

function expect(tc, data, status = 'failed') {
  const result = tc.check({ code: 0, data }, tc.query);
  assert.equal(result.status, status, tc.id + ' ' + result.reason);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.doesNotMatch(result.reason, /private/i);
}

test('public Market routes match client GET parameters and reject invalid response envelopes', () => {
  assert.deepEqual(baseline.map(tc => [tc.id, tc.path, tc.query]), [
    ['API-MARKET-032', '/utility/v2/market/trending', {}],
    ['API-MARKET-033', '/utility/v1/market/asset/list', { currency: 'usd', type: 'top_coins', page: '1', limit: '3' }],
    ['API-MARKET-034', '/utility/v1/market/asset/detail', { assetId: 'btc', currency: 'usd' }],
    ['API-MARKET-035', '/utility/v1/stocks', { limit: '20', sortBy: 'marketCap', sortType: 'desc' }],
    ['API-MARKET-036', '/utility/v1/stocks/search', { query: 'aapl', limit: '20' }],
  ]);
  for (const tc of cases) {
    assert.equal(tc.module, 'market');
    if (baseline.includes(tc)) assert.deepEqual(tc.sourceIds, []);
    for (const data of [null, {}, 'private', [null]]) expect(tc, data);
    for (const code of ['0', 422]) assert.equal(tc.check({ code, data: [] }).status, 'failed');
  }
});

test('trending uses network-aware identities and separates missing quotes from invalid data', () => {
  const eth = { network: 'evm--1', symbol: 'ETH', name: 'Ether', address: '', decimals: 18, isNative: true, price: '2' };
  const token = { ...eth, isNative: false, address: 'Token', price: '0', volume_24h: '', marketCap: null };
  expect(trending, [eth, token, { ...eth, network: 'evm--8453' }], 'passed');
  const sol = { ...token, network: 'sol--101', price: '1' };
  expect(trending, [sol, { ...sol, address: 'token' }], 'passed');
  expect(trending, [eth, token, { ...token, address: 'token' }]);
  expect(trending, [eth, { ...token, address: '' }]);
  for (const patch of [{ decimals: -1 }, { volume24h: '-1' }, { price: 'private' }, { liquidity: true }]) {
    expect(trending, [eth, { ...token, ...patch }]);
  }
  for (const data of [[], [token], [{ ...token, price: null }]]) expect(trending, data, 'skipped');
});

test('Top Coins checks every row and allows a different ranking, signed changes and optional names', () => {
  const other = { ...coin, assetId: 'other', symbol: 'OTHER', sparkline24h: [1, 0, 2] };
  expect(top, { list: [other, coin], total: 20 }, 'passed');
  expect(top, { list: [], total: 0 }, 'skipped');
  expect(top, { list: [], total: 1 });
  expect(top, { list: [coin], total: 0 });
  for (const patch of [{ assetId: 'btc' }, { marketCap: '-1' }, { volume24h: 'private' },
    { sparkline24h: [1, null] }, { priceChange24hPercent: 'NaN' }, { price: '0' }]) {
    expect(top, { list: [coin, { ...other, ...patch }], total: 2 });
  }
});

test('BTC checks both variant sources, chain identity and nullable rank without assuming a nonempty list', () => {
  assert.equal(btc.check({code:30009,data:detail}).status,'failed');
  expect(btc, { ...detail, asset: {...detail.asset,assetId:'bitcoin'} });
  expect(btc, detail, 'passed');
  expect(btc, { ...detail, variants: [native], market: { ...detail.market, marketCapRank: null } }, 'passed');
  const variant = { ...native, variantId: 'wrapped', networkId: 'evm--1', isNative: false, tokenAddress: 'token' };
  expect(btc, { ...detail, selectedVariant: variant, variants: [native] }, 'passed');
  for (const patch of [{ selectedVariant: variant }, { selectedVariant: null }, { variants: [null] },
    { variants: [{ ...variant, tokenAddress: '' }] }, { variants: [{ ...native, networkId: 'wrong' }] },
    { asset: { ...detail.asset, assetId: 'private' } }, { asset: { ...detail.asset, symbol: 'WBTC' } },
    { market: { ...detail.market, price: '-1' } }, { market: { ...detail.market, marketCapRank: -1 } }]) {
    expect(btc, { ...detail, ...patch });
  }
});

test('stock list and selector check identity and USD while allowing stale or missing off-hours quotes', () => {
  const fund = { ...apple, stockId: 'FUND', symbol: 'FUND', assetType: 'etf', price: '1', priceChange24hPercent: '-2' };
  for (const tc of [stocks, search]) {
    expect(tc, { items: [fund, apple], total: 25, nextCursor: 'opaque' }, 'passed');
    expect(tc, { items: [], total: 0 }, 'skipped');
    expect(tc, { items: [apple], total: 1, nextCursor: 1 });
    expect(tc, { items: [apple], total: 0 });
    for (const patch of [{ stockId: 'aapl' }, { assetType: 'private' }, { price: '-1' }, { volume24h: false },
      { marketCap: 'NaN' }, { currency: 'EUR' }, { sparkline: [1, -1] }]) {
      expect(tc, { items: [apple, { ...fund, ...patch }], total: 2 });
    }
  }
  expect(stocks, { items: [fund], total: 1 }, 'passed');
  for (const patch of [{ stockId: 'OTHER' }, { symbol: 'OTHER' }, { assetType: 'index' }]) {
    expect(search, { items: [{ ...apple, ...patch }], total: 1 });
  }
});
