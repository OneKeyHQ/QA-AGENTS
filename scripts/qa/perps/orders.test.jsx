/** @jest-environment jsdom */
import { act } from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { market, review, sdk, toast } from './order-fixture';

const sides = ['long', 'short'];
const slider = (sizePercent = 50) => ({ sizeInputMode: 'slider', sizePercent, size: '' });
const manual = (size) => ({ sizeInputMode: 'manual', sizePercent: 0, size });
const preview = (params, qty, value) => {
  const page = review(params);
  expect(page.text).toContain('perp.position_position_size' + qty + ' BTC');
  if (value) expect(page.text).toContain('perp.trade_order_value$' + value);
  return page;
};
function noOrder() {
  expect(sdk.order).not.toHaveBeenCalled();
  expect(sdk.twapOrder).not.toHaveBeenCalled();
}
function orders(count = 1) {
  expect(toast.mock.calls).toEqual([]);
  expect(sdk.twapOrder).not.toHaveBeenCalled();
  expect(sdk.order).toHaveBeenCalledTimes(1);
  const { orders: legs } = sdk.order.mock.calls[0][0];
  expect(legs).toHaveLength(count);
  return legs;
}
const normalized = (size) => new BigNumber(size).toFixed();

test('F02 OK-70477 BTC/USDC 取消再确认，核对截图中的 50% 限价单及占款', async () => {
  await market({ spot: true, mid: '49200', cash: '147.9861' });
  const params = { type: 'limit', price: '30000', side: 'long', ...slider() };
  preview(params, '0.00246', '73.80').cancel();
  noOrder();
  await preview(params, '0.00246', '73.80').confirm();
  const [order] = orders();
  expect(order).toMatchObject({
    a: 10142,
    b: true,
    p: '30000',
    r: false,
    t: { limit: { tif: 'Gtc' } },
  });
  // Implied hold for an unfilled order, derived from the SDK payload. No ledger is changed.
  const cost = new BigNumber(order.s).times(order.p);
  expect({
    btc: normalized(order.s),
    hold: cost.toFixed(),
    available: new BigNumber('147.9861').minus(cost).toFixed(),
  }).toEqual({
    btc: '0.00246',
    hold: '73.8',
    available: '74.1861',
  });
});

// Literal vectors, independent of the app's own size resolver.
const limits = [
  ['40000', ['0.00250', '0.00500']],
  ['50000', ['0.00200', '0.00400']],
  ['62500', ['0.00160', '0.00320']],
];
const spotCases = limits.flatMap(([price, buy]) =>
  sides.flatMap((side) =>
    [50, 100].flatMap((pct, i) =>
      ['slider', 'manual'].map((mode) => ({
        price,
        side,
        pct,
        mode,
        qty: (side === 'long' ? buy : ['0.00200', '0.00400'])[i],
      })),
    ),
  ),
);
test.each(spotCases)(
  'F02 现货 $side 限价 $price · $mode $pct% → $qty BTC',
  async ({ price, side, pct, mode, qty }) => {
    await market({ spot: true });
    const params = {
      type: 'limit',
      price,
      side,
      ...(mode === 'slider' ? slider(pct) : manual(qty)),
    };
    await preview(params, qty).confirm();
    const [order] = orders();
    expect(order).toMatchObject({
      a: 10142,
      b: side === 'long',
      p: price,
      r: false,
      t: { limit: { tif: 'Gtc' } },
    });
    expect(normalized(order.s)).toBe(normalized(qty));
    expect(
      side === 'long'
        ? new BigNumber(order.s).times(order.p).lte('200')
        : new BigNumber(order.s).lte('0.004'),
    ).toBe(true);
  },
);

const triggers = sides.flatMap((side) =>
  ['market', 'limit'].map((type) => ({
    side,
    type,
    orderMode: 'trigger',
    triggerOrderType: type === 'market' ? 'triggerMarket' : 'triggerLimit',
    triggerPrice: '49000',
    executionPrice: '49000',
    triggerReduceOnly: false,
    ...manual('0.002'),
  })),
);
function checkTrigger({ side, type, executionPrice, triggerPrice }, qty) {
  const [order] = orders();
  const below = Number(triggerPrice) < 50000;
  expect(order).toMatchObject({
    a: 0,
    b: side === 'long',
    r: false,
    ...(type === 'limit' ? { p: executionPrice } : {}),
    t: {
      trigger: {
        isMarket: type === 'market',
        triggerPx: triggerPrice,
        tpsl: (side === 'long') === below ? 'tp' : 'sl',
      },
    },
  });
  expect(normalized(order.s)).toBe(normalized(qty));
}

describe.each(triggers)('F03 OK-70478 $side $triggerOrderType', (params) => {
  test.each(['49000', '49999', '50000', '50001'])(
    '单币缺价，全市场 50000，触发价 %s',
    async (triggerPrice) => {
      await market({ ctx: '0' });
      const form = { ...params, triggerPrice };
      await preview(form, '0.00200').confirm();
      if (triggerPrice === '50000') {
        noOrder();
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Trigger price must differ from current price' }),
        );
      } else checkTrigger(form, '0.002');
    },
  );
  test('打开后两处均缺价，恢复后须重新确认', async () => {
    const env = await market();
    const page = preview(params, '0.00200');
    env.mid = env.ctx = '0';
    page.refresh();
    if (page.canConfirm()) {
      await page.confirm();
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringMatching(/price unavailable/i) }),
      );
    }
    noOrder();
    env.mid = env.ctx = '50000';
    page.refresh();
    noOrder();
    page.unmount();
    toast.mockClear();
    const restored = preview(params, '0.00200');
    noOrder();
    await restored.confirm();
    checkTrigger(params, '0.002');
  });
});

const modes = [
  { kind: 'market', type: 'market' },
  { kind: 'limit', type: 'limit' },
  {
    kind: 'scale',
    orderMode: 'scale',
    type: 'limit',
    scaleLowerPrice: '49000',
    scaleUpperPrice: '51000',
    scaleOrderCount: '2',
    scaleReduceOnly: false,
    scaleTif: 'Gtc',
  },
  {
    kind: 'twap',
    orderMode: 'twap',
    type: 'market',
    twapDurationMinutes: '5',
    twapReduceOnly: false,
    twapTriggerPrice: '',
    twapStopPrice: '',
  },
];
function checkConfirmed(kind, side) {
  const base = { a: 0, b: side === 'long', r: false };
  if (kind === 'twap') {
    expect(toast.mock.calls).toEqual([]);
    expect(sdk.order).not.toHaveBeenCalled();
    expect(sdk.twapOrder).toHaveBeenCalledTimes(1);
    const { twap } = sdk.twapOrder.mock.calls[0][0];
    expect(twap).toMatchObject({ ...base, m: 5 });
    expect(normalized(twap.s)).toBe('0.002');
    return;
  }
  const legs = orders(kind === 'scale' ? 2 : 1);
  const tif = kind === 'market' ? 'FrontendMarket' : 'Gtc';
  for (const o of legs) expect(o).toMatchObject({ ...base, t: { limit: { tif } } });
  if (kind === 'scale') {
    expect(legs.map((o) => [o.p, normalized(o.s)]).sort()).toEqual([
      ['49000', '0.001'],
      ['51000', '0.001'],
    ]);
  } else {
    if (kind === 'limit') expect(legs[0].p).toBe('50000');
    expect(normalized(legs[0].s)).toBe('0.002');
  }
}
describe.each(modes.flatMap((mode) => sides.map((side) => ({ ...mode, side }))))(
  'F04 OK-70479 $kind $side',
  ({ kind, ...params }) => {
    test.each(['0.004', '0.008', '0.00201', '0.00200', '0.00199', '0'])(
      '确认 0.00200 后本方向上限变为 %s BTC',
      async (cap) => {
        const env = await market();
        const page = preview(params, '0.00200', '100.00');
        env.gate = Promise.withResolvers();
        const before = env.checks;
        await page.confirm();
        expect(env.checks).toBeGreaterThan(before);
        noOrder();
        env.caps = params.side === 'long' ? [cap, '0.004'] : ['0.004', cap];
        await act(async () => {
          env.gate.resolve();
        });
        if (new BigNumber(cap).lt('0.002')) {
          // Retain any leaked request and independently check recovery in the same flow.
          const leaked = {
            orders: sdk.order.mock.calls.slice(),
            twaps: sdk.twapOrder.mock.calls.slice(),
          };
          sdk.order.mockClear();
          sdk.twapOrder.mockClear();
          const feedback = toast.mock.calls.map(([e]) => [e.title, e.message].join(' ')).join(' ');
          page.unmount();
          toast.mockClear();
          env.caps = ['0.004', '0.004'];
          const retry = preview(params, '0.00200', '100.00');
          noOrder();
          await retry.confirm();
          checkConfirmed(kind, params.side);
          expect(leaked).toEqual({ orders: [], twaps: [] });
          expect(feedback).toMatch(
            /insufficient|exceed|not enough|capacity|max[_ ]?(trade|size|order)|余额不足|额度不足|可开.*不足/i,
          );
        } else checkConfirmed(kind, params.side);
      },
    );
  },
);

describe.each(triggers)('F05 OK-70480 $side $triggerOrderType', (params) => {
  test.each(
    ['49900', '50000', '50100'].flatMap((mark) =>
      ['slider', 'manual'].map((mode) => ({ mark, mode })),
    ),
  )('中间价 50000，标记价 $mark，$mode', async ({ mark, mode }) => {
    await market({ mark, cap: '0.02' });
    const form = {
      ...params,
      executionPrice: '50000',
      ...(mode === 'slider' ? slider() : manual('0.01000')),
    };
    await preview(form, '0.01000').confirm();
    checkTrigger(form, '0.01000');
  });
});
