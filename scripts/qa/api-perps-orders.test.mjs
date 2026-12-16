import assert from 'node:assert/strict';
import test from 'node:test';
import { extract, reviewed } from './perps-client-fixture.mjs';

export const displayName = '合约成交历史与订单参数 · 客户端离线回归';

const services = 'kit-bg/src/services/ServiceHyperLiquid/';
const historyFile = services + 'ServiceHyperliquid.ts';
const exchangeFile = services + 'ServiceHyperliquidExchange.ts';
const constantsFile = 'shared/types/hyperliquid/perp.constants.ts';

// Only these selected client methods run. Exchange signing and submission
// (placeOrderRaw), transport, live account state and persistence are absent.
const [history, exchange] = await Promise.all([
  reviewed([
    extract(constantsFile, { constants: ['CACHE_TIME_QUANTIZE_MS'] }),
    extract('shared/src/utils/perpsUtils.ts', { functions: ['isPredictionMarketInstrument'] }),
    'const perpsUtils = { isPredictionMarketInstrument };',
    extract(historyFile, { functions: ['filterSupportedTradeHistoryFills'] }),
    'class Subject {', extract(historyFile, {
      className: 'ServiceHyperliquid',
      methods: ['_getFillKey', '_sortAndDedupeFills', 'getUserFillsByTime',
        'loadTradesHistory', 'appendTradesHistory', 'resetTradesHistory'],
    }), '}',
  ], 'a88c69f49b414724996607a64e821c7e90e7091db02606255d7a518b39b18828'),
  reviewed([
    extract(constantsFile, { constants: ['DEX_SEPARATOR', 'SUB_DEX_LIST'] }),
    extract('shared/src/utils/perpsDexUtils.ts', { functions: ['normalizeDexCoin'] }),
    extract(services + 'utils/coinScopedOrder.ts', {
      functions: ['buildCoinScopedOrderOpenParams', 'getOrderOpenGrouping'],
    }),
    extract(exchangeFile, { constants: ['MARKET_ORDER_TIF'], functions: ['isUserLimitTif', 'normalizeUserLimitTif'] }),
    'class Subject {', extract(exchangeFile, {
      className: 'ServiceHyperliquidExchange',
      methods: ['checkAccountCanTrade', 'placeOrderByCoin', 'orderOpen'],
    }), '}',
  ], 'edc2873c27209b44b88f365a8d1d16d0f72ba1805900c79c7a8a28b42867f15d'),
]);

const historyTest = (name, fn) => test('Perps 成交历史 · ' + name, { skip: history.skip }, fn);
const orderTest = (name, fn) => test('Perps 订单参数 · ' + name, { skip: exchange.skip }, fn);
const user = 'fixture-A';
const other = 'fixture-B';
const endTime = 1_800_000_000_000;
const fill = (tid, time, coin = 'BTC') => ({ tid, time, coin });

function historyClient({ fills = [], loaded = true, fetch = async () => [], active = () => user } = {}) {
  let state = { isLoaded: loaded, fills, accountAddress: user, latestTime: fills[0]?.time ?? 0 };
  const writes = [], requests = [];
  const read = (via, params) => {
    requests.push({ via, ...params });
    return fetch();
  };
  const client = history.create({
    Date: { now: () => endTime + 9999 },
    timerUtils: { getTimeDurationMs: ({ year }) => year * 365 * 86_400_000 },
    perpsActiveAccountAtom: { get: async () => ({ accountAddress: active() }) },
    perpsTradesHistoryDataAtom: {
      get: async () => state,
      set: async next => {
        state = structuredClone(next);
        writes.push(state);
      },
    },
    hyperLiquidApiClients: { infoClient: { userFillsByTime: params => read('rest', params) } },
  });
  client._getUserFillsByTimeMemo = params => read('memo', params);
  client._getUserFillsByTimeMemo.clear = () => requests.push({ via: 'clear' });
  return { client, requests, writes };
}

historyTest('同账户命中缓存，强刷直查最近两年并将结束时间向下对齐到 10 秒', async () => {
  const fills = [fill(1, 10)];
  const { client, requests } = historyClient({ fills });
  assert.deepEqual(await client.loadTradesHistory(user.toUpperCase()), fills);
  assert.deepEqual(requests, []);
  await client.loadTradesHistory(user, { force: true });
  assert.deepEqual(requests, [{ via: 'clear' }, {
    via: 'rest', user, aggregateByTime: true, reversed: true,
    startTime: endTime - 730 * 86_400_000, endTime,
  }]);
});

historyTest('强刷期间推送的新成交不丢失，同一 tid 保留较新记录，同毫秒按 tid 倒序', async () => {
  const started = Promise.withResolvers();
  const page = Promise.withResolvers();
  const { client, writes } = historyClient({
    fills: [fill(1, 10)],
    fetch: () => { started.resolve(); return page.promise; },
  });
  const pending = client.loadTradesHistory(user, { force: true });
  await started.promise;
  await client.appendTradesHistory([fill(2, 30), fill(5, 40, '#123')], user.toUpperCase());
  assert.deepEqual(writes[0].fills, [fill(2, 30), fill(1, 10)]);
  page.resolve([fill(2, 20), fill(3, 30), fill(4, 50, '#123'), fill(1, 10)]);
  const expected = [fill(3, 30), fill(2, 30), fill(1, 10)];
  assert.deepEqual(structuredClone(await pending), expected);
  assert.deepEqual(writes.at(-1), {
    fills: expected, accountAddress: user.toLowerCase(), isLoaded: true, latestTime: 30,
  });
});

historyTest('缺少 tid 时按成交复合键去重，同交易的不同成交量分别保留', async () => {
  const row = { coin: 'BTC', hash: 'hash', oid: 0, side: 'A', px: '100', sz: '1', time: 10 };
  const second = { ...row, sz: '2' };
  const { client, writes } = historyClient({ loaded: false, fetch: async () => [row, { ...row }, second] });
  await client.loadTradesHistory(user);
  assert.deepEqual(writes[0].fills, [row, second]);
});

historyTest('请求返回或合并完成时账户已切换，均不得将旧成交写入新账户', async () => {
  for (const changeAt of [1, 2]) {
    let reads = 0;
    const { client, writes } = historyClient({
      loaded: false, fetch: async () => [fill(1, 10)],
      active: () => ++reads >= changeAt ? other : user,
    });
    await client.loadTradesHistory(user);
    assert.equal(reads, changeAt);
    assert.deepEqual(writes, []);
  }
});

historyTest('切入另一账户跳过旧缓存，空结果清零时间，重置后不接收推送', async () => {
  const { client, requests, writes } = historyClient({ fills: [fill(1, 10)], active: () => other });
  await client.loadTradesHistory(other);
  assert.equal(requests[0].via, 'memo');
  assert.equal(requests[0].user, other);
  assert.deepEqual(writes[0], { accountAddress: other.toLowerCase(), isLoaded: true, latestTime: 0, fills: [] });
  await client.resetTradesHistory();
  await client.appendTradesHistory([fill(2, 20)], other);
  assert.deepEqual(writes.slice(1), [{ accountAddress: undefined, isLoaded: false, latestTime: 0, fills: [] }]);
});

historyTest('异账户、空推送或全量重复推送均不写入，断连保留已有数据', async () => {
  const row = fill(0, 10);
  const { client, requests, writes } = historyClient({
    fills: [row], fetch: async () => { throw new Error('disconnected'); },
  });
  await client.appendTradesHistory([fill(1, 20)], other);
  await client.appendTradesHistory([], user);
  await client.appendTradesHistory([row], user);
  await assert.rejects(client.loadTradesHistory(user, { force: true }), /disconnected/);
  assert.deepEqual(await client.loadTradesHistory(user), [row]);
  assert.equal(requests.filter(r => r.via === 'rest').length, 1);
  assert.deepEqual(writes, []);
});

const order = {
  expectedAccountAddress: user, coin: 'btc', isBuy: true,
  size: '0.00321', price: '64000.5', orderType: 'limit',
};

function orderClient({ address = user.toUpperCase(), meta = { assetId: 0 }, watch = false, error } = {}) {
  const symbols = [], submissions = [], prices = [];
  class WatchOnly extends Error {}
  const client = exchange.create({
    perpsActiveAccountAtom: { get: async () => ({ accountAddress: address, accountId: 'account' }) },
    accountUtils: { isWatchingAccount: ({ accountId }) => watch && accountId === 'account' },
    OneKeyLocalError: Error, WatchedAccountTradeError: WatchOnly,
    appLocale: { intl: { formatMessage: ({ id }) => id } },
    ETranslations: {
      active_trading_account_changed__msg: 'changed',
      perp_token_info_not_found__msg: 'unknown',
      add_position_perpetuals_only__msg: 'spot',
    },
  });
  client.backgroundApi = { serviceHyperliquid: {
    getSymbolMeta: async ({ coin }) => { symbols.push(coin); return meta; },
  } };
  // Distinct outputs let the tests distinguish execution prices from trigger prices.
  client.slippage = 0.08;
  client._calculateSlippagePrice = input => {
    prices.push(structuredClone(input));
    return 'adjusted-' + input.markPrice;
  };
  client.placeOrderRaw = async (payload, context) => {
    submissions.push(structuredClone({ payload, context }));
    if (error) throw error;
    return { accepted: true };
  };
  return { symbols, submissions, prices, WatchOnly, run: patch => client.placeOrderByCoin({ ...order, ...patch }) };
}

orderTest('当前账户为空或已切换时不查标的、不传递订单', async () => {
  for (const address of ['', other]) {
    const { run, symbols, submissions } = orderClient({ address });
    await assert.rejects(run(), /changed/);
    assert.deepEqual(symbols, []);
    assert.deepEqual(submissions, []);
  }
});

orderTest('缺少标的、命中现货或观察账户时禁止下单', async () => {
  for (const [options, reason] of [[{ meta: null }, /unknown/], [{ meta: { isSpot: true } }, /spot/], [{ watch: true }]]) {
    const { run, symbols, submissions, WatchOnly } = orderClient(options);
    await assert.rejects(run(), reason ?? WatchOnly);
    assert.deepEqual(symbols, ['BTC']);
    assert.deepEqual(submissions, []);
  }
});

orderTest('限价单保留资产编号 0 和原始数量价格，允许的 TIF 透传，缺省或非法时回落 Gtc', async () => {
  for (const [tif, expected] of [[undefined, 'Gtc'], ['Gtc', 'Gtc'], ['Ioc', 'Ioc'], ['Alo', 'Alo'], ['FrontendMarket', 'Gtc']]) {
    const { run, submissions, prices } = orderClient();
    assert.deepEqual(await run({ tif }), { accepted: true });
    assert.equal(submissions.length, 1);
    const [{ payload, context }] = submissions;
    assert.deepEqual(payload, { grouping: 'na', orders: [
      { a: 0, b: true, p: order.price, s: order.size, r: false, t: { limit: { tif: expected } } },
    ] });
    assert.equal(context.expectedAccountAddress, user);
    assert.deepEqual(prices, []);
  }
});

orderTest('加仓和反手共用的市价路径传递目标 DEX 资产和调整后价格，不沿用限价 TIF', async () => {
  const { run, symbols, prices, submissions } = orderClient({ meta: { assetId: 110_000 } });
  await run({ coin: 'XYZ:nvda', isBuy: false, orderType: 'market', price: '180', slippage: 0.02, tif: 'Alo' });
  assert.deepEqual(symbols, ['xyz:NVDA']);
  assert.equal(submissions.length, 1);
  assert.deepEqual(prices, [{ markPrice: '180', isBuy: false, slippage: 0.02 }]);
  assert.deepEqual(submissions[0].payload, { grouping: 'na', orders: [
    { a: 110_000, b: false, p: 'adjusted-180', s: order.size, r: false, t: { limit: { tif: 'FrontendMarket' } } },
  ] });
  assert.equal(submissions[0].context.expectedAccountAddress, user);
});

orderTest('多空方向分别验证单独和组合止盈止损，附单方向相反、同数量、只减仓', async () => {
  for (const isBuy of [true, false]) {
    const tp = isBuy ? '65000' : '63000', sl = isBuy ? '63000' : '65000';
    for (const triggers of [{ tp }, { sl }, { tp, sl }]) {
      const { run, submissions, prices } = orderClient();
      await run({ isBuy, tpTriggerPx: triggers.tp, slTriggerPx: triggers.sl });
      assert.equal(submissions.length, 1);
      const [{ payload: { orders, grouping } }] = submissions;
      assert.equal(grouping, 'normalTpsl');
      assert.equal(orders[0].b, isBuy);
      assert.equal(orders[0].r, false);
      assert.deepEqual(prices, Object.values(triggers).map(markPrice => ({ markPrice, isBuy: !isBuy, slippage: 0.08 })));
      assert.deepEqual(orders.slice(1), Object.entries(triggers).map(([tpsl, triggerPx]) => ({
        a: 0, b: !isBuy, p: 'adjusted-' + triggerPx, s: order.size, r: true,
        t: { trigger: { isMarket: true, triggerPx, tpsl } },
      })));
    }
  }
});

orderTest('模拟订单响应中断时向上抛出错误且不自动重发', async () => {
  const { run, submissions } = orderClient({ error: new Error('lost response') });
  await assert.rejects(run(), /lost response/);
  assert.equal(submissions.length, 1);
});
