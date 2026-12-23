// Use the standard Desktop review callback. Capture the step description only.
// No order builder, fee estimator, signing or submission is loaded here.
import assert from 'node:assert/strict';
import { appFunctions } from './app.mjs';
import { loadSwapCallbacks } from './swap-callbacks.mjs';

const utils = 'packages/kit/src/views/Swap/utils/';
const types = appFunctions('packages/shared/types/swap/types.ts', [
  'ESwapBatchTransferType', 'EProtocolOfExchange', 'ESwapStepStatus', 'ESwapStepType', 'ESwapTabSwitchType',
]);
const execution = types && appFunctions(utils + 'swapTypeUtils.ts',
  ['getSwapExecutionType', 'getSwapExecutionTypeFromQuoteResult'], { bindings: types });
const review = types && appFunctions(utils + 'buildSwapReviewState.ts', [
  'buildSwapBatchTransferType', 'buildShouldSignEveryTime', 'createApproveStep', 'createSendTxStep',
  'createWrapStep', 'createSignStep', 'createBatchApproveSwapStep', 'buildSwapApproveAndSendSteps',
  'resolveSwapReviewTokenAmounts', 'buildSwapReviewState',
], { bindings: {
  ...types, accountUtils: { isExternalAccount: () => false, isHwOrQrAccount: () => false },
  SwapBuildUseMultiplePopoversNetworkIds: ['tron--0x2b6653dc', 'evm--81457'],
} });
const load = execution && review && loadSwapCallbacks(['parseQuoteResultToSteps']);

export const buildPreview = !load ? null : ({ input, receive, quote }) => {
  const writes = [];
  const { parseQuoteResultToSteps } = load({
    ...execution, ...review, currentQuoteRes: quote, fromSelectToken: quote.fromTokenInfo,
    toSelectToken: quote.toTokenInfo, fromTokenAmount: { value: input }, swapToAmount: { value: receive },
    focusSwapPro: false, swapProInputAmount: '', swapFromAddressInfo: { networkId: 'evm--1' },
    settingsPersistAtom: { swapBatchApproveAndSwap: false, currencyInfo: { id: 'usd' } },
    SwapBuildShouldFallBackNetworkIds: ['tron--0x2b6653dc'], isCustomRpcUnavailable: false,
    supportPreBuild: false, swapSlippageRef: { current: { value: 0.5 } }, rateDifference: {}, currencyMap: {},
    reviewStepTexts: { confirmSwap: 'Review', swap: 'Swap' },
    setSwapSteps: value => writes.push(structuredClone(value)),
  });
  parseQuoteResultToSteps();
  assert.equal(writes.length, 1);
  return writes[0];
};
