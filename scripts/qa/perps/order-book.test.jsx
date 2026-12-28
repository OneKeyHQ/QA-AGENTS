/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { useTickOptions } from '@onekeyhq/kit/src/views/Perp/components/OrderBook/useTickOptions';
import { useAggregatedBook } from '@onekeyhq/kit/src/views/Perp/components/OrderBook/useAggregatedBook';
import { getPerpsOrderBookTickOptionWithCache } from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import { calculateRequiredSubscriptions } from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/utils/SubscriptionConfig';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

let mockSaved;
const mockActions = {
  current: {
    ensureOrderBookTickOptionsLoaded: async () => {},
    setOrderBookTickOption: ({ symbol, option }) => {
      mockSaved = { ...mockSaved, [symbol]: option };
    },
  },
};
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useOrderBookTickOptionsAtom: () => [mockSaved],
  useHyperliquidActions: () => mockActions,
}));

// OK-5968 §1. Derive the simulated exchange's price buckets from the actual subscription.
// The expected prices and quantities below are independent of the app's aggregation code.
function stepFor(price, transport) {
  const fast = transport === 'l2';
  const sub = calculateRequiredSubscriptions({
    currentUser: null,
    currentSymbol: 'BTC',
    tradingMode: 'perp',
    isConnected: true,
    orderBookTransport: transport,
    l2BookOptions: getPerpsOrderBookTickOptionWithCache({ coin: 'BTC', options: mockSaved }),
  }).find((x) => x.type === (fast ? ESubscriptionType.L2 : ESubscriptionType.L2_BOOK)).params;
  const figures = fast ? sub.s : sub.nSigFigs;
  return figures == null
    ? 1
    : 10 ** (String(price).length - figures) * (fast ? (sub.m ?? 1) : (sub.mantissa ?? 1));
}
function useBook({ price, orders }) {
  const buckets = new Map();
  // The first render only has a reference price. No book is subscribed before seeding.
  if (mockSaved.BTC) {
    const step = stepFor(price, 'l2Book');
    orders.forEach(([px, sz]) => {
      const bid = Math.floor(px / step) * step;
      buckets.set(bid, (buckets.get(bid) ?? 0) + sz);
    });
  }
  const bids = [...buckets].map(([px, sz]) => ({ px: String(px), sz: String(sz), n: 1 }));
  const state = useTickOptions({
    symbol: 'BTC',
    bids,
    asks: [],
    referencePrice: String(price),
    szDecimals: 5,
    isSpot: false,
  });
  const data = useAggregatedBook(
    'mobileVertical',
    bids,
    [],
    7,
    state.selectedTickOption,
    state.priceDecimals,
    state.sizeDecimals,
  );
  return { state, rows: data.bids.map((row) => [Number(row.price), Number(row.size)]) };
}
test.each([
  [
    'control',
    10,
    [99000, 98000],
    [
      [98000, 1],
      [97990, 2],
    ],
    [
      [98000, 1],
      [97990, 2],
    ],
  ],
  [
    'down',
    100,
    [101000, 100001, 100000, 99999, 99010],
    [
      [99010, 1],
      [99000, 2],
    ],
    [[99000, 3]],
  ],
  [
    'up',
    10,
    [99000, 98000, 99999, 100000, 100001, 101000],
    [
      [101000, 1],
      [100990, 2],
    ],
    [
      [101000, 1],
      [100990, 2],
    ],
  ],
])(
  'R08 OK-70489 %s · label, both transports and quantities',
  async (_, tick, prices, orders, expected) => {
    mockSaved = {};
    const props = (price) => ({ price, orders: price === prices.at(-1) ? orders : [[price, 1]] });
    const { result, rerender, unmount } = renderHook(useBook, { initialProps: props(prices[0]) });
    await act(async () => {});
    const option = result.current.state.tickOptions.find((o) => Number(o.label) === tick);
    expect(option).toBeDefined();
    act(() => result.current.state.setSelectedTickOption(option));
    const observed = prices.map((price) => {
      rerender(props(price));
      return [
        price,
        Number(result.current.state.selectedTickOption.label),
        stepFor(price, 'l2'),
        stepFor(price, 'l2Book'),
      ];
    });
    const final = props(prices.at(-1));
    const first = result.current.rows;
    act(() => result.current.state.setSelectedTickOption(result.current.state.selectedTickOption));
    rerender(final);
    const selected = result.current.rows;
    const steps = () => ['l2', 'l2Book'].map((transport) => stepFor(final.price, transport));
    const selectedSteps = steps();
    unmount();
    const mounted = renderHook(useBook, { initialProps: final });
    await act(async () => {});
    const reopened = mounted.result.current;
    expect({
      observed,
      first,
      selected,
      selectedSteps,
      reopenedSteps: steps(),
      reopened: reopened.rows,
      label: reopened.state.selectedTickOption.label,
    }).toEqual({
      observed: prices.map((p) => [p, tick, tick, tick]),
      first: expected,
      selected: expected,
      selectedSteps: [tick, tick],
      reopenedSteps: [tick, tick],
      reopened: expected,
      label: String(tick),
    });
  },
);
