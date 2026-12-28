/** @jest-environment jsdom */
import { act, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions';
import {
  ProviderJotaiContextHyperliquid,
  perpsLedgerUpdatesAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  perpsActiveAccountAtom,
  perpsDepositOrderAtom,
  perpsCommonConfigPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { PerpAccountList } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/List/PerpAccountList';

const mockUser = '0x' + '1'.repeat(40);
const mockLedger = jest.fn();
let mockStore, mockActions, mockTable;
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {},
}));
jest.mock('ethersV6', () => ({ ethers: {} }));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceHyperliquid: { getUserNonFundingLedgerUpdates: (user) => mockLedger(user) } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore', () => ({
  useJotaiContextRootStore: () => mockStore,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockUser }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
}));
jest.mock('react-intl', () => ({ useIntl: () => ({ formatMessage: ({ id }) => id }) }));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpDeposit', () => ({
  usePerpDepositOrder: () => ({ perpDepositOrder: [] }),
}));
jest.mock('@onekeyhq/kit/src/components/MobileTradingTabEmpty', () => ({
  MobileTradingTabEmpty: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/Components/AccountRow', () => ({
  AccountRow: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/List/CommonTableListView',
  () => ({
    CommonTableListView: (props) => {
      mockTable = props;
      return null;
    },
  }),
);
const deposit = {
  hash: '0x' + 'a'.repeat(64),
  time: 1800000000000,
  delta: { type: 'deposit', usdc: '5' },
};
const wrapper = ({ children }) => (
  <ProviderJotaiContextHyperliquid store={mockStore}>{children}</ProviderJotaiContextHyperliquid>
);
beforeEach(() => {
  jest.useFakeTimers();
  mockStore = createStore();
  mockTable = undefined;
  mockLedger.mockReset().mockResolvedValue([deposit]);
  jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({ accountAddress: mockUser });
  jest.spyOn(perpsDepositOrderAtom, 'get').mockResolvedValue({ orders: [] });
  jest.spyOn(perpsCommonConfigPersistAtom, 'get').mockResolvedValue({ perpConfigCommon: {} });
  jest.spyOn(defaultLogger.app.error, 'log').mockImplementation(() => {});
  mockActions = renderHook(() => useHyperliquidActions(), { wrapper }).result.current;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function push(isSnapshot, rows) {
  await act(async () => {
    await mockActions.current.updateLedgerUpdates({
      user: mockUser,
      nonFundingLedgerUpdates: rows,
      isSnapshot,
    });
  });
}
// OK-11789 §5. Exercise the real list and actions. Invoke retry at the action boundary.
test.each(['success', 'retry', 'empty snapshot'])(
  'R07 OK-70488 · cold history / %s',
  async (recovery) => {
    if (recovery !== 'success') mockLedger.mockRejectedValue(new Error('timeout'));
    render(<PerpAccountList isActive />, { wrapper });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockLedger).toHaveBeenCalledWith(mockUser);
    if (recovery === 'success') {
      expect(mockTable).toMatchObject({ listLoading: false, data: [deposit] });
      return;
    }
    const loading = { afterTimeout: mockTable.listLoading };
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60000);
    });
    loading.after60s = mockTable.listLoading;
    await push(false, []);
    loading.afterEmptyDelta = mockTable.listLoading;
    // A failed read followed by an empty delta must not be treated as a complete empty snapshot.
    expect(mockStore.get(perpsLedgerUpdatesAtom())).toMatchObject({ updates: [], isLoaded: false });
    if (recovery === 'retry') {
      mockLedger.mockResolvedValue([deposit]);
      await act(async () => {
        await mockActions.current.loadLedgerUpdatesByRest({ force: true });
      });
      expect(mockTable).toMatchObject({ listLoading: false, data: [deposit] });
      await push(true, [deposit]);
      expect(mockTable).toMatchObject({ listLoading: false, data: [deposit] });
    } else {
      await push(true, []);
      expect(mockTable).toMatchObject({ listLoading: false, data: [] });
    }
    expect(mockStore.get(perpsLedgerUpdatesAtom()).isLoaded).toBe(true);
    expect(loading).toEqual({ afterTimeout: false, after60s: false, afterEmptyDelta: false });
  },
);
