// Desktop standard ETH sell. Supply the balance and reserve snapshots locally.
import assert from 'node:assert/strict';
import { appFunctions } from './app.mjs';
import { loadSwapCallbacks } from './swap-callbacks.mjs';

const kit = 'packages/kit/src/';
const utils = kit + 'views/Swap/utils/';
const amounts = appFunctions(utils + 'swapBalanceUtils.ts', [
  'toFiniteNonNegativeBigNumber', 'getSwapSafeInputBalanceAmount', 'checkSwapBalanceSufficientFromAmount',
], { bigNumber: true });
const entry = appFunctions('packages/shared/src/utils/swapEntryUtils.ts', ['shouldReserveSwapGas']);
const validation = appFunctions(kit + 'utils/validateAmountInput.ts', ['validateAmountInput']);
const callbacks = amounts && entry && validation &&
  loadSwapCallbacks(['checkNativeTokenGasToast', 'onBalanceMaxPress']);

export const maxSwapQuote = !callbacks ? null : ({ balance, reserveGas }) => {
  const fromSelectToken = { networkId: 'evm--1', symbol: 'ETH', decimals: 18, isNative: true, contractAddress: '' };
  const safeFromTokenBalanceAmount = amounts.getSwapSafeInputBalanceAmount({ balance });
  const reserve = amounts.getSwapSafeInputBalanceAmount({ balance: reserveGas });
  assert.ok(reserve && safeFromTokenBalanceAmount?.gt(reserve), '需明确预留额且预留后仍有可用 ETH');
  const writes = [];
  const { onBalanceMaxPress } = callbacks({
    fromSelectToken, safeFromTokenBalanceAmount,
    BigNumber: safeFromTokenBalanceAmount.constructor,
    shouldReserveFromTokenGas: entry.shouldReserveSwapGas(fromSelectToken),
    swapNativeTokenReserveGas: [
      { networkId: 'evm--10', reserveGas: '1' },
      { networkId: 'evm--1', reserveGas },
    ],
    validateAmountInput: validation.validateAmountInput,
    focusSwapPro: false,
    setFromInputAmount: value => writes.push(value),
    // Toast presentation is not part of the balance or preview calculation.
    numberFormat: text => text, reserveGasFormatter: {}, intl: { formatMessage: () => '' },
    ETranslations: {}, Toast: { message() {} },
  });
  onBalanceMaxPress();
  onBalanceMaxPress();
  assert.equal(writes.length, 2, '连续两次 Max 均须回填');
  assert.ok(writes.every(write => write.isInput === true && typeof write.value === 'string'));
  const [input, repeated] = writes.map(write => write.value);
  const sufficient = amounts.checkSwapBalanceSufficientFromAmount({
    balance, amount: repeated, tokenSymbol: fromSelectToken.symbol,
  }).isSufficient;
  return { input, repeated, sufficient };
};
