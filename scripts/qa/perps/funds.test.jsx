/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MobileDepositWithdrawModal from '@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/DepositWithdrawModal';
import ServiceHyperliquidExchange from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange';
import { clearUsdcWithdrawFeeCacheForTest } from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/cctpWithdraw';
import { jotaiDefaultStore as store } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import {
  perpsActiveAccountAtom,
  perpsComputedAccountValueAtom,
  perpsSpotBalancesAtom,
  perpsCommonConfigPersistAtom,
  perpsAbstractionModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid/types';
import {
  HYPERLIQUID_DEPOSIT_ADDRESS,
  USDC_TOKEN_INFO,
  USDC_WITHDRAW_DESTINATIONS,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

const address = '0x' + 'a'.repeat(40);
const mockAccount = {
  accountId: 'wallet-a',
  accountAddress: address,
  indexedAccountId: 'wallet-a',
  deriveType: 'default',
};
let mockAction, mockDestination, mockTokens, mockExchange, mockSubmit;
const mockFeeQuote = { components: [{ kind: 'cctpForwarding', amount: '0.2', isEstimate: false }] };
const mockPreview = jest.fn(async ({ onCancel }) => onCancel());
const mockWithdraw = jest.fn((args) => mockExchange.withdraw(args));
const mockPrecheck = jest.fn();
const mockHyper = jest.fn();
const mockArb = jest.fn();
const mockLegacy = jest.fn();

jest.mock('@nktkas/hyperliquid', () => ({
  HttpTransport: jest.fn(),
  HttpRequestError: class extends Error {},
  ExchangeClient: jest.fn().mockImplementation(() => ({
    withdraw3: mockLegacy,
    sendAsset: mockHyper,
    sendToEvmWithData: mockArb,
  })),
}));
jest.mock('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/usdcWithdrawRoute', () => ({
  getUsdcWithdrawRoute: async () => 'cctp',
  getLiveUsdcWithdrawRoute: async () => 'cctp',
}));
jest.mock('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: { infoClient: { preTransferCheck: (...args) => mockPrecheck(...args) } },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      hyperliquid: new Proxy({}, { get: () => jest.fn() }),
      deposit: { perpDepositInitiate: jest.fn() },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquidExchange: { getUsdcWithdrawFee: async () => mockFeeQuote },
    serviceAccount: { checkIsWalletNotBackedUp: async () => false },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ normalizeTxConfirm: mockPreview }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions', () => ({
  useHyperliquidActions: () => ({ current: { withdraw: mockWithdraw } }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const actual = jest.requireActual('@onekeyhq/kit-bg/src/states/jotai/atoms');
  const { useAtomValue } = require('jotai');
  const {
    jotaiDefaultStore: atomStore,
  } = require('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore');
  return {
    ...actual,
    usePerpsAccountLoadingInfoAtom: () => [{}],
    usePerpsActiveAccountAtom: () => [mockAccount],
    usePerpsComputedAccountValueAtom: () => [
      useAtomValue(actual.perpsComputedAccountValueAtom.atom(), { store: atomStore }),
    ],
    usePerpsCustomSettingsAtom: () => [{}, jest.fn()],
    usePerpsDepositTokensAtom: () => [mockTokens, jest.fn()],
  };
});
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  // 固定弹窗首次取得的预留和费率，后台预检仍运行真实服务。
  usePromiseResult: (_callback, _deps, options) => {
    let result = { wallet: { id: 'wallet-a' } };
    if (options?.revalidateOnReconnect) {
      result = options.watchLoading
        ? {
            accountId: mockAccount.accountId,
            address: mockAccount.accountAddress,
            reserve: {
              accountAddress: mockAccount.accountAddress,
              reserve: '0.01',
              isEstimate: false,
            },
          }
        : { destinationId: mockDestination, quote: mockFeeQuote };
    }
    return { result, isLoading: false, setResult: jest.fn(), run: jest.fn() };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/useUsdcWithdrawRouting',
  () => ({
    useUsdcWithdrawRouting: () => ({
      withdrawRoute: 'cctp',
      withdrawDestinationId: mockDestination,
      isWithdrawRouteReady: true,
      withdrawDestinations: USDC_WITHDRAW_DESTINATIONS,
      setRouteResult: jest.fn(),
      refreshWithdrawRoute: jest.fn(),
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/useWithdrawRetry', () => ({
  useWithdrawRetry: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpDeposit', () => () => ({
  isArbitrumUsdcToken: true,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsAmountKeypad', () => ({
  usePerpsAmountKeypad: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletAccountUtils', () => ({
  isAccountIdDeactivatedBotWallet: async () => false,
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletWarningDialog', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({}),
);

// 仅替换展示组件。保留弹窗事件、可用余额计算、金额换算和提交校验。
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { actionType: mockAction } }),
  useNavigation: () => ({ goBack: jest.fn() }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }, params) =>
      id === 'perp.mini_deposit' ? [id, params?.num, params?.token].join(' ') : id,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }) => <div>{children}</div>;
  const Empty = () => null;
  return {
    Page: Object.assign(Box, { Body: Box }),
    Stack: Box,
    YStack: Box,
    XStack: Box,
    SizableText: Box,
    DashText: Box,
    Icon: Empty,
    IconButton: Empty,
    NavBackButton: Empty,
    Image: Object.assign(Empty, { Source: Empty, Fallback: Empty }),
    Skeleton: Empty,
    Select: Empty,
    Popover: Empty,
    Tooltip: Empty,
    Dialog: {},
    Haptics: { warning: jest.fn() },
    Toast: { error: jest.fn(), message: jest.fn() },
    useMedia: () => ({ gtMd: false }),
    Button: ({ testID, onPress, disabled, children }) => (
      <button
        data-testid={testID}
        disabled={disabled}
        onClick={() => {
          mockSubmit = Promise.resolve(onPress()).catch((error) => error);
        }}
      >
        {children}
      </button>
    ),
  };
});
jest.mock('@onekeyhq/components/src/layouts/Page/PageHeader', () => ({ PageHeader: () => null }));
jest.mock('@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput', () => ({
  AutoSizeAmountInput: ({ value, onChange, tokenSymbol, valueProps, extraContent }) => (
    <>
      <input
        data-testid="amount"
        value={value}
        data-unit={tokenSymbol ?? 'usd'}
        onChange={(e) => onChange(e.target.value)}
      />
      <button data-testid="swap" onClick={valueProps?.onPress}>
        {valueProps?.value}
      </button>
      {extraContent}
    </>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadPanel: ({ action, showAction, shortcuts }) => (showAction ? action : shortcuts),
  AmountKeypadShortcut: require('@onekeyhq/components').Button,
  AmountKeypadKeys: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Perp/PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }) => children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }) => children,
}));
jest.mock('@onekeyhq/kit/src/views/Perp/utils/preloadPerpsDepositSelectTokenModal', () => ({
  preloadPerpsDepositSelectTokenModal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/components/PerpDialogLayout', () => ({
  usePerpDialogButtonSize: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingPanel/inputs/TradingFormInput',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingPanel/modals/DepositTokenSelectionContent',
  () => ({}),
);

const previousScope = globalThis.$onekeyIsInBackground;
const ok = { fee: '0', isSanctioned: false };
const cancelled = new Error('QA stopped before signing');
const mockWouldSign = jest.fn();
function publish(total, hold = '0') {
  store.set(perpsSpotBalancesAtom.atom(), {
    accountAddress: address,
    spotTotalUsd: total,
    balances: [{ coin: 'USDC', token: 0, total, hold, entryNtl: '0' }],
  });
}
beforeEach(() => {
  globalThis.$onekeyIsInBackground = true;
  jest.clearAllMocks();
  clearUsdcWithdrawFeeCacheForTest();
  store.set(perpsActiveAccountAtom.atom(), mockAccount);
  store.set(perpsAbstractionModeAtom.atom(), {
    accountAddress: address,
    mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
    source: 'live',
  });
  for (const a of [perpsActiveAccountAtom, perpsAbstractionModeAtom])
    jest.spyOn(a, 'ready').mockImplementation(async () => a.atom());
  jest.spyOn(perpsCommonConfigPersistAtom, 'get').mockResolvedValue({ perpConfigCommon: {} });
  publish('10.01');
  mockPrecheck.mockReset().mockResolvedValue(ok);
  // SDK 替身调用应用的签名前校验，记录待签金额后即取消。
  let guard;
  mockExchange = new ServiceHyperliquidExchange({
    backgroundApi: {
      serviceHyperliquid: {
        updatePerpsConfigByServerSilently: async () => ({ data: { referrerConfig: {} } }),
      },
      serviceHyperliquidWallet: {
        getOnekeyWallet: async ({ assertBeforeSign }) => {
          guard = assertBeforeSign;
          return { getAddress: async () => address };
        },
      },
      serviceDApp: { proxyRPCCall: async () => ['0x30d40'] },
    },
  });
  for (const sdk of [mockHyper, mockArb])
    sdk.mockImplementation(async (args) => {
      await guard();
      mockWouldSign(args.amount);
      throw cancelled;
    });
  const error = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if (!args.includes(cancelled)) error(...args);
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.$onekeyIsInBackground = previousScope;
  expect(mockLegacy).not.toHaveBeenCalled();
});
function openForm(action, { price = '1', destination = 'hyperevm', balance = '5' } = {}) {
  mockSubmit = undefined;
  mockAction = action;
  mockDestination = destination;
  const token = {
    networkId: 'evm--42161',
    symbol: 'USDC',
    contractAddress: USDC_TOKEN_INFO.address,
    decimals: 6,
    balanceParsed: balance,
    price,
    isNative: false,
  };
  mockTokens = {
    defaultTokens: [token],
    tokens: { [token.networkId]: [token] },
    currentPerpsDepositSelectedToken: token,
  };
  render(<MobileDepositWithdrawModal />);
}
const get = (id) => screen.getByTestId(id);
const click = (id) => fireEvent.click(get(id));
const maxWithdraw = 'perp-withdraw-max';
const maxDeposit = 'perp-deposit-token-max';
const confirm = 'perp-btn';

const destinations = ['hyperevm', 'arbitrum'];
// 总余额、冻结额、可用余额、扣除 0.01 预留后的上限、原 10 USDC 是否仍可提。
const updates = [
  ['10.01', '0', '10.01', '10', true],
  ['10.010001', '0', '10.010001', '10.000001', true],
  ['10.009999', '0', '10.009999', '9.999999', false],
  ['3.01', '0', '3.01', '3', false],
  ['10.01', '7', '3.01', '3', false],
];
function checkRequests(destination, expected) {
  const [sdk, other] = destination === 'hyperevm' ? [mockHyper, mockArb] : [mockArb, mockHyper];
  expect(other).not.toHaveBeenCalled();
  for (const [request] of mockWithdraw.mock.calls) {
    expect(request).toMatchObject({
      userAccountId: mockAccount.accountId,
      userAddress: address,
      destinationId: destination,
      expectedReserve: '0.01',
    });
  }
  expect(mockWouldSign.mock.calls.flat()).toEqual(expected);
  expect(sdk.mock.calls).toEqual(
    expected.map((amount) => [
      expect.objectContaining({ amount, sourceDex: 'spot', token: 'USDC' }),
    ]),
  );
}
test.each(destinations.flatMap((d) => updates.map((row) => [d, ...row])))(
  'F06 OK-70481 %s 预检中刷新余额为 %s，冻结 %s USDC',
  async (destination, total, hold, withdrawable, limit, allowed) => {
    openForm('withdraw', { destination });
    click(maxWithdraw);
    expect(get('amount').value).toBe('10');
    expect(get(confirm).disabled).toBe(false);
    let release;
    mockPrecheck.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    click(confirm);
    await waitFor(() => expect(mockPrecheck).toHaveBeenCalledTimes(1));
    checkRequests(destination, []);
    act(() => publish(total, hold));
    expect(store.get(perpsComputedAccountValueAtom.atom()).withdrawable).toBe(withdrawable);
    await act(async () => {
      release(ok);
      const error = await mockSubmit;
      if (allowed) expect(error).toBe(cancelled);
      else if (error && error !== cancelled) {
        expect(error.message).toMatch(/insufficient|balance|withdrawable|余额|可提/i);
      }
    });
    expect(mockPrecheck).toHaveBeenCalledTimes(1);
    expect(get(confirm).disabled).toBe(!allowed);
    if (!allowed) expect(get(confirm).textContent).toBe('earn.insufficient_balance');
    expect(get('amount').value).toBe('10');
    click(maxWithdraw);
    expect(get('amount').value).toBe(limit);
    if (!allowed && limit === '3') {
      // 重新选择前不允许自动缩量。即使有旧请求泄漏，也验证重新操作的结果。
      const beforeReselect = mockWouldSign.mock.calls.length;
      await act(async () => {
        click(confirm);
        expect(await mockSubmit).toBe(cancelled);
      });
      expect(mockWouldSign.mock.calls.slice(beforeReselect)).toEqual([['3']]);
      checkRequests(destination, ['3']);
    } else checkRequests(destination, allowed ? ['10'] : []);
  },
);
test.each(destinations)(
  'F06 OK-70481 %s 提交前降额，重新选择最大后只提 3 USDC',
  async (destination) => {
    openForm('withdraw', { destination });
    click(maxWithdraw);
    act(() => publish('3.01'));
    expect(get(confirm).disabled).toBe(true);
    expect(get(confirm).textContent).toBe('earn.insufficient_balance');
    click(confirm);
    expect(mockPrecheck).not.toHaveBeenCalled();
    expect(mockWithdraw).not.toHaveBeenCalled();
    checkRequests(destination, []);
    click(maxWithdraw);
    expect(get('amount').value).toBe('3');
    await act(async () => {
      click(confirm);
      expect(await mockSubmit).toBe(cancelled);
    });
    checkRequests(destination, ['3']);
  },
);

const prices = ['0.999', '1', '1.001'];
const mobileShortcut = 'perp-dw-shortcut-100';
const nativeConfirm = 'perp-native-amount-cta';
const depositMinimum = () => screen.queryByText(/^perp\.mini_deposit/)?.textContent;
async function checkDeposit(unit, button, amount, allowed) {
  const input = get('amount');
  expect(input.dataset.unit).toBe(unit);
  const shown = unit === 'usd' ? get('swap').textContent : input.value;
  // 原生键盘低于门槛时以错误提示替换按钮。
  const cta = screen.queryByTestId(button);
  const disabled = cta?.disabled ?? true;
  const minimumError = depositMinimum();
  if (cta)
    await act(async () => {
      click(button);
      expect(await mockSubmit).toBeUndefined();
    });
  const confirmed = mockPreview.mock.calls.map(([{ transfersInfo }]) => {
    expect(transfersInfo).toHaveLength(1);
    expect(transfersInfo[0]).toMatchObject({
      from: address,
      to: HYPERLIQUID_DEPOSIT_ADDRESS,
      tokenInfo: USDC_TOKEN_INFO,
    });
    return transfersInfo[0].amount;
  });
  expect({ shown, disabled, minimumError, confirmed }).toEqual({
    shown: amount,
    disabled: !allowed,
    minimumError: allowed ? undefined : 'perp.mini_deposit 5 USDC',
    confirmed: allowed ? [amount] : [],
  });
}

test.each(
  prices.flatMap((price) =>
    ['usd', 'USDC'].flatMap((unit) => [maxDeposit, mobileShortcut].map((id) => [price, unit, id])),
  ),
)('F08 OK-70482 单价 %s，%s 单位点 %s 应确认 5 USDC', async (price, unit, id) => {
  const native = id === mobileShortcut;
  if (native) jest.replaceProperty(platformEnv, 'isNative', true);
  openForm('deposit', { price });
  if (unit === 'USDC') {
    if (!native) click(maxDeposit);
    click('swap');
  }
  click(id);
  await checkDeposit(unit, native ? nativeConfirm : confirm, '5', true);
});

test('F08 OK-70482 单价 0.999 手输 4.99 USD 被拦截，再点最大恢复 5 USDC', async () => {
  openForm('deposit', { price: '0.999' });
  fireEvent.change(get('amount'), { target: { value: '4.99' } });
  expect(get('swap').textContent).toBe('4.994994');
  const minimum = depositMinimum();
  expect(minimum).toBeDefined();
  expect(get(confirm).disabled).toBe(true);
  click(confirm);
  expect(mockPreview).not.toHaveBeenCalled();
  click(maxDeposit);
  await checkDeposit('usd', confirm, '5', true);
  expect(minimum).toBe('perp.mini_deposit 5 USDC');
});

// 余额覆盖最高一档，最低额拦截不能由余额不足替代。
const tokenInputs = [
  ['4.999999', false],
  ['5', true],
  ['5.000001', true],
];
test.each(prices.flatMap((price) => tokenInputs.map((row) => [price, ...row])))(
  'F08 OK-70482 单价 %s，手输 %s USDC 按实际转出币数校验最低额',
  async (price, amount, allowed) => {
    openForm('deposit', { price, balance: '5.000001' });
    click('swap');
    fireEvent.change(get('amount'), { target: { value: amount } });
    expect(screen.queryByText('earn.insufficient_balance')).toBeNull();
    await checkDeposit('USDC', confirm, amount, allowed);
  },
);
