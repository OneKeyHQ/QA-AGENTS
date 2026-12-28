/** @jest-environment jsdom */
// OK-23930 §4. Observe SDK calls and object identities, not wall-clock timing.
import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import { appEventBus, EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EPerpsSubscriptionCategory,
  ESubscriptionType,
} from '@onekeyhq/shared/types/hyperliquid/types';
import { usePerpsNativeChartMarks } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsNativeChartMarks';
import { account, historyService } from './trades';

const mockLoad = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceHyperliquid: { loadTradesHistory: (...args) => mockLoad(...args) } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp', coin: 'SOL' }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  usePerpsActiveAccountAtom: () => [{ accountAddress: account }],
  usePerpsCustomSettingsAtom: () => [{ showTradeMarks: true }],
  usePerpsTradesHistoryRefreshHookAtom: () => [{ refreshHook: 0 }],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  ...jest.requireActual('@onekeyhq/shared/src/eventBus/appEventBus'),
  appEventBus: new (require('events').EventEmitter)(),
}));

const wrapper = ({ children }) => (
  <IntlProvider locale="en-US" messages={enMessages}>
    {children}
  </IntlProvider>
);
const fill = (coin, tid) => ({
  coin,
  tid,
  oid: tid,
  px: '146.75',
  sz: '1.25',
  side: 'B',
  time: 1800000000000 + tid * 60000,
  startPosition: '0',
  dir: 'Open Long',
  closedPnl: '0',
  hash: '0x' + tid.toString(16).padStart(64, '0'),
  crossed: false,
  fee: '0.01',
  feeToken: 'USDC',
  twapId: null,
});
async function mount(coins) {
  const hooks = coins.map((coin) =>
    renderHook(() => usePerpsNativeChartMarks(true, { coin, mode: 'perp' }), { wrapper }),
  );
  await act(async () => {});
  const read = () => hooks.map((hook) => hook.result.current[0].props.marks);
  expect(read().every((marks) => marks.length > 0)).toBe(true);
  return { read, unmount: () => hooks.forEach((hook) => hook.unmount()) };
}
function checkMark(marks, trade) {
  const id = [trade.coin, trade.tid, trade.time].join(':');
  expect(marks.filter((m) => m.id === id)).toEqual([
    expect.objectContaining({
      label: 'B',
      time: trade.time / 1000,
      text: expect.stringContaining('1.25 @ 146.75'),
    }),
  ]);
}

// App's Jest setup replaces addEventListener. Dispatch actual DOM network transitions.
const listen = globalThis.addEventListener;
beforeAll(() => {
  globalThis.addEventListener = window.EventTarget.prototype.addEventListener.bind(window);
});
afterAll(() => {
  globalThis.addEventListener = listen;
});

test.each(
  [1, 2, 4].flatMap((count) => ['online', 'stale-online', 'stale-ws'].map((mode) => [count, mode])),
)('P01 OK-70490 · %i panels, %s', async (count, mode) => {
  jest.spyOn(Date, 'now').mockReturnValue(1800010000000);
  const coins = ['SOL', 'BTC', 'ETH', 'HYPE'].slice(0, count);
  const { service, sdk } = historyService(coins.map((coin, i) => fill(coin, i + 1)));
  mockLoad.mockImplementation((...args) => service.loadTradesHistory(...args));
  const reads = [];
  for (let round = 1; round <= (count === 4 ? 2 : 1); round++) {
    const chart = await mount(coins);
    expect(sdk).not.toHaveBeenCalled();
    const incoming = coins.map((coin, i) => fill(coin, round * 10 + i));
    sdk.mockResolvedValue(incoming);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    if (mode !== 'online') service.markTradesHistoryStale(account);
    await act(async () => {
      if (mode === 'stale-ws') appEventBus.emit(EAppEventBusNames.PerpsWebSocketRecovered);
      else window.dispatchEvent(new Event('online'));
    });
    reads.push(sdk.mock.calls.length);
    expect(sdk.mock.calls[0]?.[0]).toMatchObject({
      user: account,
      aggregateByTime: true,
      reversed: true,
      startTime: expect.any(Number),
    });
    for (const [params] of sdk.mock.calls) expect(params).toEqual(sdk.mock.calls[0][0]);
    chart.read().forEach((marks, i) => {
      checkMark(marks, incoming[i]);
      expect(marks.every((m) => m.id.startsWith(coins[i] + ':'))).toBe(true);
    });
    chart.unmount();
    sdk.mockClear();
  }
  expect(reads).toEqual(reads.map(() => 1));
});

function push(user, fills) {
  act(() => {
    appEventBus.emit(EAppEventBusNames.HyperliquidDataUpdate, {
      type: EPerpsSubscriptionCategory.ACCOUNT,
      subType: ESubscriptionType.USER_FILLS,
      data: { user, fills },
    });
  });
}
test.each([1, 4].flatMap((n) => ['other account', 'other market'].map((kind) => [n, kind])))(
  'P02 OK-70491 · %i panels, %s',
  async (count, kind) => {
    const seed = Array.from({ length: 2000 }, (_, i) => fill('SOL', i + 1));
    mockLoad.mockResolvedValue(seed);
    const chart = await mount(Array(count).fill('SOL'));
    chart.read().forEach((marks) => expect(marks).toHaveLength(2000));
    const original = JSON.stringify(chart.read());
    const unrelated = (i) =>
      kind === 'other market'
        ? push(account, [fill('BTC', i)])
        : push('0x' + '2'.repeat(40), [fill('SOL', i)]);
    for (let i = 0; i < 3; i++) unrelated(3000 + i);
    const seen = new WeakSet(chart.read().flat());
    let arrays = 0,
      objects = 0;
    for (let i = 0; i < 10; i++) {
      const before = chart.read();
      unrelated(4000 + i);
      chart.read().forEach((marks, index) => {
        if (marks !== before[index]) arrays++;
        marks.forEach((mark) => {
          if (!seen.has(mark)) objects++;
          seen.add(mark);
        });
      });
    }
    expect(JSON.stringify(chart.read()) === original).toBe(true);
    const first = fill('SOL', 5001),
      second = fill('SOL', 5002);
    for (const batch of [[first], [second, fill('BTC', 5003)]]) {
      for (let repeat = 0; repeat < 2; repeat++) {
        push(account, batch);
        chart.read().forEach((marks) => {
          expect(marks).toHaveLength(2000);
          expect(marks.every((mark) => mark.id.startsWith('SOL:'))).toBe(true);
          checkMark(marks, first);
          if (batch.length > 1) checkMark(marks, second);
        });
      }
    }
    chart.unmount();
    expect({ arrays, objects }).toEqual({ arrays: 0, objects: 0 });
  },
);
