import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { extract, reviewed } from './perps-client-fixture.mjs';

export const displayName = '合约分时委托 · 请求参数与状态离线回归';

// OK-59156, perps-rules §6.2–6.3.3. Fingerprint the selected 69a579bad8
// client code AND its decimal arithmetic (bignumber.js 9.1.2) before evaluation.
// No app bootstrap, signing, SDK, transport or exchange response is involved.
const app = process.env.APP_MONOREPO_PATH || resolve(import.meta.dirname, '../../../app-monorepo');
const utils = 'shared/src/utils/';
const exchange = 'kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange.ts';
const actions = 'kit/src/states/jotai/contexts/hyperliquid/actions.ts';
const selected = [
  readFile(resolve(app, 'node_modules/bignumber.js/bignumber.js'), 'utf8')
    .then(text => text.replaceAll('\r\n', '\n')),
  extract('shared/types/hyperliquid/perp.constants.ts', { constants: ['MAX_SIGNIFICANT_FIGURES'] }),
  extract(utils + 'perpsUtils.ts', {
    functions: ['_stripDecimalString', '_truncateToDecimals', '_truncateToSigFigs',
      'formatHlSize', 'formatHlPrice', 'getMinimumOrderSize', 'normalizePerpsAccountAddress'],
  }),
  extract(utils + 'hyperliquidTwapUtils.ts', {
    constants: ['TWAP_MIN_DURATION_MINUTES', 'TWAP_MAX_DURATION_MINUTES', 'TWAP_MIN_ORDER_NOTIONAL',
      'TWAP_ESTIMATED_SLICE_INTERVAL_SECONDS', 'TWAP_ESTIMATED_MIN_SLICE_NOTIONAL'],
    functions: ['getTwapTruncatedNotional', 'formatTwapMinimumOrderNotional', 'isTwapTotalNotionalValid',
      'formatTwapPriceForOrder', 'getTwapTriggerAbove', 'getTwapStopPriceErrorKey', 'isTwapStopPriceValid',
      'isValidTwapDuration', 'getTwapEstimatedSliceSize', 'normalizeTwapHistoryTimeMs',
      'buildActiveTwapRuntimeInfoById', 'isTerminalTwapStatus', 'getActiveTwapRuntimeStatus', 'getTwapElapsedMs'],
  }),
  extract(utils + 'hyperliquidScaleOrderUtils.ts', {
    functions: ['getReduceOnlyPositionSnapshotError', 'getReduceOnlyOrderGuardError'],
  }),
  extract(actions, {
    constants: ['TWAP_SLICE_FILLS_MAX_COUNT'],
    functions: ['getTwapHistoryKey', 'sortAndDedupeTwapHistory', 'getTwapSliceFillKey', 'sortAndDedupeTwapSliceFills'],
  }),
  extract('kit/src/views/Perp/utils/accountScopedData.ts', { functions: ['getPerpsAccountScopedListData'] }),
  extract('kit/src/views/Perp/hooks/usePerpsAccountScopedActiveTwapOrders.ts', {
    functions: ['usePerpsAccountScopedActiveTwapOrders'],
  }),
  'class Subject {',
  extract(exchange, {
    className: 'ServiceHyperliquidExchange',
    methods: ['checkAccountCanTrade', '_getOrderAssetPrecisionMap', '_ensureAgentReady',
      '_assertExchangeUserAddress', 'getExchangeClientForTrading', 'placeTwapOrder', 'cancelTwapOrder'],
  }),
  'duration = isValidTwapDuration; estimate = getTwapEstimatedSliceSize;',
  'positionError = getReduceOnlyPositionSnapshotError; sizeError = getReduceOnlyOrderGuardError;',
  'history = sortAndDedupeTwapHistory; fills = sortAndDedupeTwapSliceFills;',
  'active = usePerpsAccountScopedActiveTwapOrders; status = getActiveTwapRuntimeStatus; elapsed = getTwapElapsedMs;',
  '}',
];
const fixture = await reviewed(selected, '6249d418a341e2549bffca46f216b1bb21fc3b5d294435971abd1474847a4a14');
const twapTest = (name, fn) => test('Perps TWAP 离线 · ' + name, { skip: fixture.skip }, fn);

const order = {
  assetId: 0, size: '1.00009', isBuy: true, minutes: 5, randomize: false,
  reduceOnly: false, markPrice: '100', referencePrice: '100',
};
const basic = { a: 0, b: true, s: '1', r: false, m: 5, t: false };
const accountAddress = 'fixture-A';
const interrupted = new Error('offline SDK boundary');
class WatchOnly extends Error {}

function client({ watch = false, agentOk = true, canTrade = true } = {}) {
  const calls = [];
  const record = method => async payload => {
    calls.push([method, structuredClone(payload)]);
    throw interrupted;
  };
  const noop = () => {};
  const api = fixture.create({
    OneKeyLocalError: Error, WatchedAccountTradeError: WatchOnly,
    appLocale: { intl: { formatMessage: ({ id }) => id } },
    ETranslations: new Proxy({}, { get: (_, key) => key }),
    formatLocalizedNumberString: value => value,
    perpsActiveAccountAtom: { get: async () => ({ accountId: 'fixture-id', accountAddress }) },
    perpsActiveAccountStatusAtom: { get: async () => ({ canTrade, details: { agentOk } }) },
    accountUtils: { isWatchingAccount: () => watch },
    convertHyperLiquidResponse: invoke => invoke(),
    defaultLogger: { perp: { hyperliquid: { twapOrder: noop, twapCancel: noop } } },
    extractHyperLiquidErrorResponse: noop, serializeHyperLiquidError: noop, buildHyperLiquidLogResult: noop,
  });
  api.backgroundApi = { simpleDb: { perp: {
    getTradingUniverse: async () => ({ universesByDex: [[{ assetId: 0, szDecimals: 4 }]] }),
    getSpotMeta: async () => ({ universes: [{ assetId: 10001, baseSzDecimals: 3 }] }),
  } } };
  api._buildLogContext = async () => ({});
  api.exchangeClient = { twapOrder: record('place'), twapCancel: record('cancel') };
  return {
    calls,
    submit: patch => api.placeTwapOrder({ ...order, ...patch }),
    cancel: () => api.cancelTwapOrder({ assetId: 0, twapId: 37 }),
  };
}

// Capturing the exact call and interrupting it also detects automatic resubmission.
async function expectPayload(patch, payload) {
  const { submit, calls } = client();
  await assert.rejects(submit(patch), error => error === interrupted);
  assert.deepEqual(calls, [['place', payload]]);
}

async function expectRejected(patch, message) {
  const { submit, calls } = client();
  await assert.rejects(submit(patch), { message });
  assert.deepEqual(calls, []);
}

twapTest('客户端时长校验覆盖两端、相邻分钟、跨 24 小时及非整数', () => {
  const { duration } = fixture.create({});
  for (const value of [5, 6, 1440, 1441, 10079, 10080]) assert.equal(duration(value), true);
  for (const value of [4, 5.5, 10081, '5', NaN, Infinity]) assert.equal(duration(value), false);
});

twapTest('普通与进阶留空均省略 details，保留资产 0，数量向下规整', async () => {
  await expectPayload({}, { twap: basic });
  await expectPayload({ triggerPrice: '', stopPrice: '', minutes: 10080, randomize: true },
    { twap: { ...basic, m: 10080, t: true } });
});

twapTest('仅触发、仅停止及同时设置按确认方向传值，未设置项为 null', async () => {
  await expectPayload({ triggerPrice: '101.019', triggerAbove: true },
    { twap: basic, details: { t: { p: '101.01', a: true }, s: null } });
  await expectPayload({ isBuy: false, stopPrice: '99.99' },
    { twap: { ...basic, b: false }, details: { t: null, s: '99.99' } });
  await expectPayload({ triggerPrice: '99.99', triggerAbove: false, stopPrice: '100', minutes: 10080 },
    { twap: { ...basic, m: 10080 }, details: { t: { p: '99.99', a: false }, s: '100' } });
});

twapTest('最低总额按规整后的数量核验，含 100 USDC 等号与只减仓', async () => {
  const minimum = 'perp_twap_min_order_notional__msg';
  for (const size of ['0', '0.00009', '0.9999', '-1', 'NaN']) {
    await expectRejected({ size, reduceOnly: true }, minimum);
  }
  // 0.00339 × 30000 = 101.7, but only 0.0033 × 30000 = 99 goes on the wire.
  await expectRejected({ size: '0.00339', markPrice: '30000', referencePrice: '30000' }, minimum);
  await expectPayload({ size: '1', reduceOnly: true }, { twap: { ...basic, r: true } });
  await expectPayload({ size: '1.0001' }, { twap: { ...basic, s: '1.0001' } });
});

twapTest('触发价无效、方向缺失、格式化后等价或确认后行情越界均不提交', async () => {
  for (const patch of [{ triggerPrice: '101' }, { triggerPrice: '101', triggerAbove: 'true' },
    { triggerPrice: '0.009', triggerAbove: false }, { triggerPrice: 'NaN', triggerAbove: false }]) {
    await expectRejected(patch, 'perps_input_trigger_price');
  }
  for (const [triggerPrice, triggerAbove, markPrice] of [
    ['100.009', true, '100'], ['101', true, '101.01'], ['99', false, '98.99'], ['101', true, ''],
  ]) {
    await expectRejected({ triggerPrice, triggerAbove, markPrice }, 'target_market_data_changed__msg');
  }
});

twapTest('买卖停止价严格比较触发价或标记价，区分上下限的错误原因', async () => {
  for (const [isBuy, triggerPrice, invalid, valid, message] of [
    [true, undefined, ['99.99', '100.009'], '100.01', 'perp_twap_max_price_above_mark__msg'],
    [false, undefined, ['100', '100.01'], '99.99', 'perp_twap_min_price_below_mark__msg'],
    [true, '101', ['100.99', '101.009'], '101.01', 'perp_twap_max_price_above_trigger__msg'],
    [false, '99', ['99', '99.01'], '98.99', 'perp_twap_min_price_below_trigger__msg'],
  ]) {
    const params = { isBuy, triggerPrice, triggerAbove: triggerPrice ? isBuy : undefined };
    for (const stopPrice of invalid) await expectRejected({ ...params, stopPrice }, message);
    await expectPayload({ ...params, stopPrice: valid }, {
      twap: { ...basic, b: isBuy },
      details: { t: triggerPrice ? { p: triggerPrice, a: isBuy } : null, s: valid },
    });
  }
});

twapTest('现货强制关闭只减仓，触发方向看标记价，总额看传入的中间价', async () => {
  const spot = { assetId: 10001, reduceOnly: true, markPrice: '102', size: '1.0009',
    triggerPrice: '101', triggerAbove: false };
  await expectPayload(spot, { twap: { ...basic, a: 10001 }, details: { t: { p: '101', a: false }, s: null } });
  for (const referencePrice of ['', '99.99']) {
    await expectRejected({ ...spot, referencePrice }, 'perp_twap_min_order_notional__msg');
  }
});

twapTest('观察账户、Agent 未就绪或无交易权限时，下单及取消均不触达 SDK', async () => {
  for (const flags of [{ watch: true }, { canTrade: false }, { agentOk: false }]) {
    const { submit, cancel, calls } = client(flags);
    const error = flags.watch ? WatchOnly : /Agent authorization required/;
    await assert.rejects(submit({}), error);
    await assert.rejects(cancel(), error);
    assert.deepEqual(calls, []);
  }
});

twapTest('取消使用原资产和分时订单编号，中断后不重复提交', async () => {
  const { cancel, calls } = client();
  await assert.rejects(cancel(), error => error === interrupted);
  assert.deepEqual(calls, [['cancel', { a: 0, t: 37 }]]);
});

twapTest('只减仓检查账户快照和反向仓位，允许恰好平仓', () => {
  const { positionError, sizeError } = fixture.create({});
  const snapshot = positionsAccountAddress => positionError({ reduceOnly: true, accountAddress, positionsAccountAddress });
  assert.equal(snapshot(accountAddress.toLowerCase()), undefined);
  for (const owner of [null, 'fixture-B']) assert.match(snapshot(owner), /position data unavailable/);
  for (const [side, positionSize, wrongSide] of [['long', '-1', '1'], ['short', '1', '-1']]) {
    const limit = { side, positionSize, reduceOnly: true, size: '1' };
    for (const position of [undefined, '0', wrongSide]) {
      assert.match(sizeError({ ...limit, positionSize: position }), /opposite open position/);
    }
    assert.equal(sizeError(limit), undefined);
    assert.match(sizeError({ ...limit, size: '1.0001' }), /exceeds/);
  }
});

twapTest('子单估算按币种数量返回，覆盖低于单片下限、总量封顶和缺少行情', () => {
  const { estimate } = fixture.create({});
  const input = { midPrice: '100', szDecimals: 4, durationMinutes: 5 };
  for (const [size, expected] of [['2.20009', '0.2'], ['1', '0.1'], ['0.05', '0.05']]) {
    assert.equal(estimate({ ...input, size })?.toFixed(), expected);
  }
  assert.equal(estimate({ ...input, size: '1', durationMinutes: 10080 })?.toFixed(), '0.1');
  for (const patch of [{ midPrice: '' }, { midPrice: '0' }, { durationMinutes: 4 }]) {
    assert.equal(estimate({ ...input, size: '1', ...patch }), undefined);
  }
});

const epoch = 1_800_000_000;
const event = (twapId, time, status) => ({
  twapId, time: epoch + time, state: { coin: 'BTC', timestamp: epoch }, status: { status },
});

twapTest('同标的不同订单隔离，迟到激活取最早时间，重复事件不复活终态', () => {
  const orders = { accountAddress, twapOrders: [{ twapId: 1 }, { twapId: 2 }] };
  const historyState = { accountAddress };
  const api = fixture.create({
    useMemo: compute => compute(),
    usePerpsActiveTwapOrdersAtom: () => [orders],
    usePerpsTwapHistoryAtom: () => [historyState],
  });
  historyState.history = api.history([
    event(1, 20, 'finished'), event(2, 20, 'activated'), event(1, 20, 'finished'),
    event(1, 12, 'activated'), event(1, 10, 'activated'), event(undefined, 30, 'stopped'),
  ]);
  const current = api.active(accountAddress.toLowerCase());
  assert.equal(current.historyRows.length, 5);
  assert.equal(current.activeRuntimeInfoById.size, 2);
  assert.deepEqual(structuredClone(current.activeRuntimeInfoById.get(1)),
    { reportedStatus: 'finished', activatedAt: (epoch + 10) * 1000 });
  assert.deepEqual(structuredClone(current.twapOrders), [{ twapId: 2 }]);
  for (const owner of ['fixture-B', undefined]) {
    const switched = api.active(owner);
    assert.equal(switched.twapOrders.length, 0);
    assert.equal(switched.historyRows.length, 0);
  }
  historyState.accountAddress = 'fixture-B';
  assert.deepEqual(structuredClone(api.active(accountAddress).twapOrders), orders.twapOrders);
});

twapTest('等待、已激活零成交与终态分开处理，触发前不计时，结束后冻结', () => {
  const { status, elapsed } = fixture.create({});
  const waiting = { triggerPrice: '101', executedSize: '0' };
  assert.equal(status(waiting), 'waitingForTrigger');
  assert.equal(status({ ...waiting, reportedStatus: 'activated' }), 'activated');
  assert.equal(status({ ...waiting, reportedStatus: 'waitingForTrigger', executedSize: '0.1' }), 'activated');
  for (const reportedStatus of ['finished', 'stopped', 'terminated', 'error']) {
    assert.equal(status({ ...waiting, reportedStatus, executedSize: '0.1' }), reportedStatus);
  }
  const timer = { triggerPrice: '101', minutes: 5, timestamp: 0, now: 500000 };
  assert.equal(elapsed({ ...timer, status: 'waitingForTrigger' }), 0);
  assert.equal(elapsed({ ...timer, status: 'activated' }), undefined);
  assert.equal(elapsed({ ...timer, activatedAt: 400000 }), 100000);
  assert.equal(elapsed({ ...timer, activatedAt: 400000, endTime: 450000 }), 50000);
  assert.equal(elapsed({ ...timer, activatedAt: 100000 }), 300000);
});

twapTest('成交去重保留不同订单的同编号成交及同笔订单的不同分片', () => {
  const { fills } = fixture.create({});
  const a = { twapId: 1, fill: { tid: 7, time: epoch } };
  const b = { twapId: 2, fill: { tid: 7, time: epoch + 1 } };
  const legacy = { twapId: 1, fill: { hash: 'fixture', oid: 1, time: epoch + 2,
    coin: 'BTC', side: 'B', px: '100', sz: '1' } };
  const next = { twapId: 1, fill: { ...legacy.fill, time: epoch + 3, sz: '0.5' } };
  assert.deepEqual(structuredClone(fills([a, next, b, a, legacy, b, legacy])), [next, legacy, b, a]);
});
