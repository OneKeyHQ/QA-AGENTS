/** @jest-environment jsdom */
import { act, render, fireEvent } from '@testing-library/react';
import { createContext, useContext } from 'react';
import SetTpslModal from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/SetTpslModal';
import { showClosePositionDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/ClosePositionModal';
const mockIntl = { formatMessage: ({ id }) => id };
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
const mockActualPos = { coin: 'BTC', szi: '0.01000', entryPx: '48000', liquidationPx: '39000' };
const mockOwner = '0x' + '1'.repeat(40);
const mockOrdersClose = jest.fn(async (p) => p);
const mockResetForm = jest.fn();
const mockClose = jest.fn();
const mockShow = jest.fn(() => ({ close: mockClose, isExist: () => true }));
jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children, onPress }) => <div onClick={onPress}>{children}</div>;
  return {
    Page: Object.assign(Stack, { Header: Stack, Body: Stack, Footer: Stack }),
    Checkbox: () => null,
    getFontSize: () => 14,
    XStack: Stack,
    YStack: Stack,
    SizableText: Stack,
    Dialog: { show: (x) => mockShow(x) },
    Icon: () => null,
    Divider: () => null,
    Toast: { error: jest.fn() },
    Button: ({ onPress, disabled, testID, children }) => (
      <button data-testid={testID} disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceHyperliquid: { getMarketOrderReferencePrice: async () => '50000' } },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (cb, dep, o) => ({
    result: o ? '50000' : { assetId: 0, coin: 'BTC', universe: { szDecimals: 5 } },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  usePerpsMidByCoin: (coin) => {
    const mid = useContext(mockMid);
    return coin === 'ETH' ? mid : '50000';
  },
  usePerpsActiveOpenOrdersAtom: () => [
    { accountAddress: mockOwner, openOrdersByCoin: { ETH: [] } },
  ],
  useHyperliquidActions: () => ({
    current: {
      getOrderSigner: () => ({ type: 'agent' }),
      setPositionTpsl: mockSubmit,
      ordersClose: mockOrdersClose,
      resetTradingForm: mockResetForm,
    },
  }),
  usePerpsAllMidsAtom: () => [{ mids: { BTC: '50000' } }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsPositionSessionGuard: () => () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/config', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAssetAtom: () => [{ coin: 'BTC', universe: { szDecimals: 5 } }],
  usePerpsActiveAssetCtxMidPriceBySource: () => undefined,
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockOwner }],
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/useCoinOrderBookTop', () => ({
  useCoinOrderBookTop: () => ({ bestBid: '49999', bestAsk: '50001' }),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsAccountScopedActivePositions', () => ({
  usePerpsAccountScopedPositionsState: () => ({
    accountAddress: mockOwner,
    activePositions: [
      { position: { ...mockActualPos } },
      { position: { coin: 'ETH', szi: '1', entryPx: '1830', leverage: { value: 22 } } },
    ],
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsAccountScopedCacheAddress', () => ({
  useIsPerpsAccountSelectionResolved: () => true,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }) => children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }) => children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/PerpDialogLayout', () => ({
  usePerpDialogButtonSize: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/PerpKeyboardAwareDialogContent', () => ({
  PerpKeyboardAwareDialogContent: ({ children }) =>
    typeof children === 'function' ? children(false) : children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/PerpsSlider', () => ({
  PerpsSlider: ({ value, onChange }) => (
    <button data-testid="slider" onClick={() => onChange(50)}>
      {value}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/TradingGuardWrapper', () => ({
  TradingGuardWrapper: ({ children }) => children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/TradingPanel/inputs/TradingFormInput', () => ({
  TradingFormInput: ({ suffix, onChange, validator, value }) => (
    <input
      data-testid={suffix ? 'amount' : 'limit'}
      value={value}
      onChange={(e) => {
        if (!validator || validator(e.target.value)) onChange(e.target.value);
      }}
    />
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/AggressiveLimitPriceWarning',
  () => ({ AggressiveLimitPriceWarning: () => null }),
);

const mockMid = createContext(undefined);
let mockMode;
const mockEnsure = jest.fn(),
  mockSubmit = jest.fn(),
  mockBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockBack }),
  useRoute: () => ({
    params: {
      coin: 'ETH',
      assetId: 1,
      szDecimals: 4,
      tradingUiMode: mockMode,
      expectedAccountAddress: mockOwner,
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/useEnableTradingWithDepositFallback', () => ({
  useEnsureTradingEnabled: () => mockEnsure,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/Simple/SimpleTpsl', () => ({
  SimpleTpslPnl: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/TradingPanel/inputs/TpslInput', () => ({
  TpslInput: ({ tpsl, onChange, tpError }) => (
    <>
      <input
        data-testid="tp"
        value={tpsl.tpPrice}
        onChange={(e) => onChange({ ...tpsl, tpPrice: e.target.value })}
      />
      {tpError}
    </>
  ),
}));

beforeEach(() => jest.clearAllMocks());
const confirmId = 'perp-processed-value-btn';
const input = (element, value) => fireEvent.change(element, { target: { value } });
// OK-24222 §4.1 / OK-46812 §10. A real dialog with UI primitives replaced by DOM elements.
test.each(['simple', 'pro'].flatMap((mode) => ['market', 'limit'].map((type) => [mode, type])))(
  'R11 OK-70485 %s %s · clear, zero and restore',
  (mode, type) => {
    showClosePositionDialog({
      tradingUiMode: mode,
      type,
      position: { ...mockActualPos },
      expectedAccountAddress: mockOwner,
      intl: mockIntl,
    });
    const props = mockShow.mock.calls[0][0];
    try {
      const view = render(props.renderContent);
      const amount = view.getByTestId('amount');
      const slider = view.getByTestId('slider');
      if (type === 'limit') input(view.getByTestId('limit'), '50000');
      const row = () => ({
        amount: amount.value,
        pct: Number(slider.textContent),
        disabled: view.getByTestId(confirmId).disabled,
        profit: view.queryByText('perp.tp_sl_profit')?.nextElementSibling?.textContent ?? '',
      });
      const half = { amount: '0.005', pct: 50, disabled: false, profit: '$10.00' };
      input(amount, '0.005');
      expect(row()).toEqual(half);
      for (const value of ['0.00', '0.0', '0.', '0', '']) input(amount, value);
      const cleared = row();
      input(amount, '0');
      expect(row()).toEqual({ amount: '0', pct: 0, disabled: true, profit: '$0.00' });
      if (mode === 'simple') fireEvent.click(slider);
      else input(amount, '0.005');
      expect(row()).toEqual(half);
      expect(cleared).toEqual({
        amount: '',
        pct: 0,
        disabled: true,
        profit: expect.stringMatching(/^(?:--|-?\$?0(?:\.0+)?)?$/),
      });
    } finally {
      props.onClose();
      expect(mockOrdersClose).not.toHaveBeenCalled();
    }
  },
);

// OK-24222 §4.1.1 / OK-46812 §10. Stop before the real setPositionTpsl action.
test.each(
  ['simple', 'pro'].flatMap((mode) => ['control', 'open', 'pending'].map((t) => [mode, t])),
)('R03 OK-70486 %s · missing quote at %s', async (mode, timing) => {
  mockMode = mode;
  const page = (price) => (
    <mockMid.Provider value={price}>
      <SetTpslModal />
    </mockMid.Provider>
  );
  const view = render(page(timing === 'open' ? undefined : '1830'));
  const confirm = view.getByTestId(confirmId);
  const tp = view.getByTestId('tp');
  input(tp, '1840');
  if (timing === 'pending') {
    let resume;
    mockEnsure.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resume = resolve;
        }),
    );
    fireEvent.click(confirm);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    view.rerender(page(undefined));
    await act(async () => {
      resume();
    });
  }
  if (timing === 'open')
    await act(async () => {
      fireEvent.click(confirm);
    });
  expect(tp.value).toBe('1840');
  const missing = {
    disabled: confirm.disabled,
    orders: mockSubmit.mock.calls.length,
    closed: mockBack.mock.calls.length,
  };
  for (const [mid, disabled] of [
    ['1850', true],
    ['1840.1', true],
    ['1840', true],
    ['1839.9', false],
    ['1830', false],
  ]) {
    view.rerender(page(mid));
    expect(tp.value).toBe('1840');
    expect(confirm.disabled).toBe(disabled);
    expect(view.container.textContent.includes('perps.pro_order_trigger_price')).toBe(disabled);
  }
  if (timing !== 'control') expect(missing).toEqual({ disabled: true, orders: 0, closed: 0 });
  expect(mockSubmit).not.toHaveBeenCalled();
  if (timing === 'open') {
    view.unmount();
    expect(mockSubmit).not.toHaveBeenCalled();
    return;
  }
  await act(async () => {
    fireEvent.click(confirm);
  });
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  expect(mockSubmit).toHaveBeenCalledWith(
    expect.objectContaining({
      assetId: 1,
      tradingUiMode: mode,
      expectedAccountAddress: mockOwner,
      isBuy: true,
      positionSize: '0',
      tpTriggerPx: '1840',
      slTriggerPx: undefined,
    }),
  );
});
