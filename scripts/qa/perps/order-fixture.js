// Render the app's confirmation dialog. Connect its real hooks and Jotai actions to
// the app's test exchange, whose SDK is entirely in memory.
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { createContext, useContext } from 'react';
import { atom, createStore } from 'jotai';
import { createIntl } from 'react-intl';
import {
  createPerpsTestExchange,
  perpsTestSdk as sdk,
  perpsTestSdkModule,
} from '@onekeyhq/kit/src/views/Perp/__fixtures__/perpsTestExchange';

const account = { accountId: 'wallet-a', accountAddress: '0x' + '1'.repeat(40) };
const status = {
  canTrade: true,
  details: { accountId: account.accountId, signingMode: 'main', agentOk: false },
};
const positions = { accountAddress: account.accountAddress, activePositions: [] };
const intl = createIntl({ locale: 'en', onError: () => {} });
const toast = jest.fn();
const api = {};
const SingleAssetMid = createContext(undefined);
const pass = ({ children }) => children;
const box = ({ children }) => <div>{children}</div>;
const empty = () => null;
let env, store, form, actions, dialog;
const frame = () => ({
  accountAddress: account.accountAddress,
  coin: 'BTC',
  leverage: { value: 10, type: 'cross' },
  markPx: env.mark,
  maxTradeSzs: env.caps,
  availableToTrade: ['100', '100'],
});
const activeAsset = {
  coin: 'BTC',
  mode: 'perp',
  assetId: 0,
  universe: { szDecimals: 5, maxLeverage: 50 },
};
const spotAsset = {
  coin: '@142',
  mode: 'spot',
  assetId: 10142,
  universe: {
    baseName: 'BTC',
    quoteName: 'USDC',
    name: '@142',
    baseSzDecimals: 5,
    displayName: 'BTC',
  },
};
const instrument = () => (env.spot ? spotAsset : activeAsset);
const balances = () => [
  { coin: 'BTC', total: '0.004', hold: '0' },
  { coin: 'USDC', total: env.cash, hold: '0' },
];
const readOnly = (get) => ({ atom: () => atom(get()), get: async () => get() });
jest.doMock(
  '@onekeyfe/react-native-native-overlay',
  () => ({ OverlayPageHostScope: pass, OverlayPageOwnerScope: pass }),
  { virtual: true },
);
const mockModules = {
  '@nktkas/hyperliquid': perpsTestSdkModule,
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients': {
    hyperLiquidApiClients: {
      infoClient: { clearinghouseState: async () => ({ assetPositions: [] }) },
    },
  },
  '@onekeyhq/shared/src/locale/appLocale': {
    appLocale: { intl, onLocaleChange: () => () => {}, getLocale: () => 'en' },
  },
  '@onekeyhq/shared/src/logger/logger': {
    defaultLogger: {
      app: { error: { log: jest.fn() } },
      perp: {
        common: { perpTradingModeSwitch: jest.fn() },
        hyperliquid: {
          orderOpen: jest.fn(),
          placeSpotOrder: jest.fn(),
          multiOrder: jest.fn(),
          orderTrigger: jest.fn(),
          twapOrder: jest.fn(),
          apiRequestFailure: jest.fn(),
        },
      },
    },
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true, isNativeAndroid: false, isWeb: false },
  },
  '@onekeyhq/shared/src/utils/appVisibility': {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
  },
  '@onekeyhq/shared/src/errors/utils/errorToastUtils': {
    __esModule: true,
    default: { toastIfError: toast },
  },
  'react-intl': { useIntl: () => intl },

  '@onekeyhq/components': {
    Button: ({ children, testID, onPress, disabled, loading }) => (
      <button data-testid={testID} onClick={onPress} disabled={disabled || loading}>
        {children}
      </button>
    ),
    Badge: box,
    Checkbox: empty,
    DashText: box,
    SizableText: box,
    XStack: box,
    YStack: box,
    useMedia: () => ({ md: true, gtMd: false }),
    Toast: { error: toast, success: jest.fn() },
    Dialog: {
      show: (props) => {
        // App onClose calls close() again. Model the idempotent Dialog lifecycle.
        let closed = false;
        dialog = {
          content: props.renderContent,
          close: () => {
            if (closed) return;
            closed = true;
            props.onCloseStart?.();
            props.onClose?.();
          },
        };
        return dialog;
      },
    },
  },
  '@onekeyhq/kit/src/hooks/usePromiseResult': { usePromiseResult: () => ({ result: undefined }) },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': { __esModule: true, default: api },
  '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore': {
    jotaiContextStore: { getStore: () => store },
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useTradingFormAtom: () => [form],
    useTradingFormCalculationParams: () => form,
    useTradingFormOrderPriceParams: () => form,
    useBboForOrderPrice: () => undefined,
    usePerpsMidByCoin: (coin) =>
      require('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms').usePerpsMidByCoin(coin),
    usePerpsActivePositionAtom: () => [positions],
    useActiveTradeInstrumentAtom: () => [instrument()],
    useHyperliquidActions: () => actions,
    useTradingLoadingAtom: () => [false],
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    perpsActiveAssetAtom: readOnly(() => activeAsset),
    perpsActiveAssetCtxAtom: readOnly(() => ({
      coin: 'BTC',
      ctx: { markPrice: env.mark, midPrice: env.ctx },
    })),
    perpsActiveAssetDataAtom: readOnly(frame),
    usePerpsActiveAssetCtxMidPriceBySource: () => useContext(SingleAssetMid) ?? env.ctx,
    spotActiveAssetAtom: readOnly(() => (env.spot ? spotAsset : undefined)),
    spotActiveAssetCtxAtom: readOnly(() =>
      env.spot
        ? { coin: spotAsset.coin, ctx: { midPrice: env.mid, markPrice: env.mid } }
        : undefined,
    ),
    // Pause exactly at the asynchronous market check after the user confirms.
    tradingModeAtom: {
      get: async () => {
        env.checks++;
        await env.gate?.promise;
        return instrument().mode;
      },
    },
    perpsActiveAccountStatusAtom: readOnly(() => status),
    perpsActiveAccountAtom: readOnly(() => account),
    perpsCommonConfigPersistAtom: readOnly(() => ({ perpConfigCommon: {} })),
    appIsLocked: readOnly(() => false),
    EJotaiContextStoreNames: { perps: 'perps' },
    perpsCustomSettingsAtom: readOnly(() => ({ mobileTradingMode: 'pro' })),
    usePerpsActiveAccountAtom: () => [account],
    usePerpsActiveAccountStatusAtom: () => [status],
    usePerpsActiveAssetAtom: () => [activeAsset],
    usePerpsActiveAssetDataAtom: () => [frame()],
    usePerpsTradingPreferencesAtom: () => [
      { sizeInputUnit: form?.sizeInputMode === 'manual' ? 'token' : 'usd' },
      jest.fn(),
    ],
    usePerpsCustomSettingsAtom: () => [
      { skipOrderConfirm: false, mobileTradingMode: 'pro' },
      jest.fn(),
    ],
    useSpotActiveAssetCtxMarkPriceAtom: () => [undefined],
    usePerpsTwapMarkPrice: () => env.mark,
    useSpotBalancesAtom: () => [{ balances: balances() }],
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms/spot': {
    useSpotActiveAssetCtxMidPriceAtom: () => [env.spot ? env.mid : undefined],
    useSpotActiveAssetCtxMarkPriceAtom: () => [undefined],
  },
};
const ui = {
  hooks: {
    useOrderConfirm: (opts) =>
      require('@onekeyhq/kit/src/views/Perp/hooks/useOrderConfirm').useOrderConfirm(opts),
    useTradingCalculationsForSide: (side) =>
      require('@onekeyhq/kit/src/views/Perp/hooks/useTradingCalculationsForSide').useTradingCalculationsForSide(
        side,
      ),
  },
  'hooks/useActiveTradeDisplay': { useActiveTradeDisplay: () => ({ baseName: 'BTC' }) },
  'hooks/usePerpsAccountScopedCacheAddress': { useIsPerpsAccountSelectionResolved: () => true },
  'hooks/usePerpsAccountScopedActivePositions': {
    usePerpsAccountScopedActivePositions: () => [],
    usePerpsAccountScopedPositionsState: () => positions,
  },
  'hooks/usePerpsMarketDataFreshness': {
    usePerpsOrderFormMarketDataFreshness: () => ({ isReady: true }),
    getCurrentPerpsMarketDataFreshness: () => ({ isReady: true }),
  },
  PerpsProviderMirror: { PerpsProviderMirror: pass },
  PerpsAccountSelectorProviderMirror: { PerpsAccountSelectorProviderMirror: pass },
  'components/PerpDialogLayout': { usePerpDialogButtonSize: () => null },
  'components/TradingGuardWrapper': { TradingGuardWrapper: pass },
  'components/TradingPanel/components/LiquidationPriceDisplay': { LiquidationPriceDisplay: empty },
  'components/TradingPanel/modals/AggressiveLimitPriceWarning': {
    AggressiveLimitPriceWarning: empty,
  },
};
for (const [name, value] of Object.entries(mockModules)) jest.doMock(name, () => value);
for (const [name, value] of Object.entries(ui))
  jest.doMock('@onekeyhq/kit/src/views/Perp/' + name, () => value);

const {
  useHyperliquidActions,
} = require('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
const {
  ProviderJotaiContextHyperliquid: Provider,
  perpsAllMidsAtom,
  activeTradeInstrumentAtom,
  perpsActivePositionAtom,
  tradingFormAtom,
  tradingFormEnvAtom,
} = require('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
const {
  showOrderConfirmDialog,
} = require('@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/OrderConfirmModal');
const background = globalThis.$onekeyIsInBackground;
afterEach(() => {
  globalThis.$onekeyIsInBackground = background;
  jest.restoreAllMocks();
});

export async function market({
  spot = false,
  mid = '50000',
  ctx = mid,
  mark = mid,
  cash = '200',
  cap = '0.004',
} = {}) {
  jest.clearAllMocks();
  globalThis.$onekeyIsInBackground = true;
  env = { spot, mid, ctx, mark, cash, caps: [cap, cap], checks: 0 };
  store = createStore();
  store.set(activeTradeInstrumentAtom(), instrument());
  store.set(perpsActivePositionAtom(), positions);
  publishMids();
  actions = renderHook(useHyperliquidActions, { wrapper: WithMarket }).result.current;
  const serviceHyperliquid = {
    getTwapHistory: async () => [],
    getUserTwapSliceFills: async () => [],
    getTwapStates: async () => [],
    getSymbolMeta: async () =>
      spot
        ? { assetId: 10142, isSpot: true, spotUniverse: spotAsset.universe }
        : { assetId: 0, isSpot: false },
    getActiveAssetDataByCoin: async () => ({ ...frame(), user: account.accountAddress }),
    getMarketOrderReferencePrice: async () => env.mid,
  };
  const exchange = createPerpsTestExchange(serviceHyperliquid);
  exchange.backgroundApi.serviceAccount = { getAccountDeviceSafe: async () => undefined };
  await exchange.setup({ userAddress: account.accountAddress, userAccountId: account.accountId });
  Object.assign(api, {
    serviceHyperliquid,
    serviceHyperliquidExchange: exchange,
    simpleDb: { perp: { getExpectMaxBuilderFee: async () => 0 } },
    serviceHyperliquidSubscription: { getSubscriptionsHandlerDisabledCount: async () => 0 },
  });
  sdk.order.mockImplementation(async ({ orders }) => ({
    status: 'ok',
    response: {
      type: 'order',
      data: { statuses: orders.map((_, i) => ({ resting: { oid: i + 1 } })) },
    },
  }));
  sdk.twapOrder = jest.fn().mockResolvedValue({
    status: 'ok',
    response: { type: 'twapOrder', data: { status: { running: { twapId: 123 } } } },
  });
  return env;
}
function publishMids() {
  store.set(perpsAllMidsAtom(), { mids: env.mid === '0' ? {} : { [instrument().coin]: env.mid } });
}
function WithMarket({ children }) {
  return <Provider store={store}>{children}</Provider>;
}
export function review(params) {
  form = {
    ...store.get(tradingFormAtom()),
    side: 'long',
    type: 'market',
    orderMode: 'standard',
    price: '50000',
    sizeInputMode: 'slider',
    sizePercent: 50,
    size: '',
    leverage: env.spot ? 1 : 10,
    ...params,
  };
  store.set(tradingFormAtom(), form);
  if (env.spot) {
    // Mirror PerpTradingFormEnvSync. The real calculation hook supplies limit-based
    // caps, while the environment's markPrice field holds the mid. The expected
    // order amounts are independent constants in the cases.
    const caps = renderHook(
      () => [
        ui.hooks.useTradingCalculationsForSide('long').maxTradeSz,
        ui.hooks.useTradingCalculationsForSide('short').maxTradeSz,
      ],
      { wrapper: WithMarket },
    );
    store.set(tradingFormEnvAtom(), {
      markPrice: env.mid,
      availableToTrade: [env.cash, '0.004'],
      maxTradeSzs: caps.result.current.map(String),
      leverageValue: 1,
      fallbackLeverage: 1,
      szDecimals: 5,
    });
    caps.unmount();
  }
  showOrderConfirmDialog({
    sourcePage: { hostKey: 'test-host', ownerKey: 'test-owner' },
    intl,
    expectedAccountAddress: account.accountAddress,
    overrideSide: form.side,
    tradingUiMode: 'pro',
  });
  const current = dialog;
  const tree = () => (
    <SingleAssetMid.Provider value={env.ctx}>{current.content}</SingleAssetMid.Provider>
  );
  const view = render(tree(), { wrapper: WithMarket });
  const button = () => view.getByTestId('perp-btn');
  return {
    text: view.container.textContent,
    canConfirm: () => !button().disabled,
    cancel: () => {
      current.close();
      view.unmount();
    },
    refresh: () =>
      act(() => {
        publishMids();
        view.rerender(tree());
      }),
    confirm: async () => {
      await act(async () => {
        fireEvent.click(button());
      });
    },
    unmount: view.unmount,
  };
}
export { sdk, toast };
