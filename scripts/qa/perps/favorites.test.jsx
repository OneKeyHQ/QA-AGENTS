/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { FavoritesBar } from '@onekeyhq/kit/src/views/Perp/components/FavoritesBar/FavoritesBar.web';
import { toAssetId } from '@onekeyhq/shared/src/utils/perpsDexUtils';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }) => <div>{children}</div>;
  return {
    ...jest.requireActual('@onekeyhq/components/src/hooks/useDeferredPromise'),
    Stack: Box,
    XStack: Box,
    SizableText: Box,
    Icon: () => null,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/components/src/layouts/SortableListView/useWebPointerReorder', () => ({
  useWebPointerReorder: () => ({ getItemProps: () => ({}), isDragging: false }),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/FavoritesBar/FavoriteTokenItem', () => ({
  FavoriteTokenItem: ({ coinName, onPress }) => (
    <button onClick={onPress} data-testid="favorite">
      {coinName}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
const mockActions = {
  current: {
    markAllAssetCtxsRequired: jest.fn(),
    markAllAssetCtxsNotRequired: jest.fn(),
    switchTradeInstrument: jest.fn(),
  },
};
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp' }],
  useHyperliquidActions: () => mockActions,
}));
const mockFavorites = createContext([]);
const bar = (coins) => (
  <mockFavorites.Provider value={coins}>
    <FavoritesBar />
  </mockFavorites.Provider>
);
let mockListed;
const mockSpot = { favorites: [] };
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpTokenFavoritesPersistAtom: () => [{ favorites: useContext(mockFavorites) }],
  useSpotTokenFavoritesPersistAtom: () => [mockSpot],
  usePerpsFavoritesOrderPersistAtom: () =>
    useState({ sequence: [{ mode: 'perp', coinName: 'BTC' }] }),
}));
function mockUniverse() {
  const names = [
    ['BTC'],
    ['xyz:KRAKEN'],
    ['para:GOLD'],
    mockListed ? ['io:ETH', 'io:KRAK'] : ['io:ETH'],
  ];
  return {
    universesByDex: names.map((list, dexIndex) =>
      list.map((name, index) => ({
        name,
        assetId: toAssetId({ dexIndex, index }),
        maxLeverage: 6,
        szDecimals: 4,
        marginTableId: 0,
      })),
    ),
  };
}
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingUniverse: async () => mockUniverse(),
      refreshTradingMeta: jest.fn(),
    },
  },
}));
const tickers = () => screen.queryAllByTestId('favorite').map((node) => node.textContent);
test.each([true, false])(
  'R10 OK-70484 · market present at first render = %s',
  async (initiallyListed) => {
    mockActions.current.switchTradeInstrument.mockClear();
    mockListed = initiallyListed;
    const page = render(bar(['BTC']));
    await waitFor(() => expect(tickers()).toEqual(['BTC']));
    // Keep the same bar instance while the selector receives a newly listed instrument.
    mockListed = true;
    page.rerender(bar(['BTC', 'io:KRAK']));
    await waitFor(() => expect(tickers()).toEqual(['BTC', 'io:KRAK']));
    fireEvent.click(screen.getByText('io:KRAK'));
    expect(mockActions.current.switchTradeInstrument).toHaveBeenCalledTimes(1);
    expect(mockActions.current.switchTradeInstrument).toHaveBeenLastCalledWith({
      coin: 'io:KRAK',
      mode: 'perp',
    });
    page.unmount();
    const reopened = render(bar(['BTC', 'io:KRAK']));
    await waitFor(() => expect(tickers()).toEqual(['BTC', 'io:KRAK']));
    reopened.rerender(bar(['BTC']));
    await waitFor(() => expect(tickers()).toEqual(['BTC']));
  },
);
