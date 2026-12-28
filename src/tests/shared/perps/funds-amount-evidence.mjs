import assert from "node:assert/strict";
import { normalizeDecimal } from "./minimum-toast.mjs";

// Runs on the committed amount input. Only project the inputs to the calculation,
// never the product's computed limit or any account identifiers/callbacks.
export function fundsAmountProjection(fiber, element) {
  let field;
  for (let node = fiber; node; node = node.return) {
    const props = node.memoizedProps;
    if (props?.inputProps?.placeholder === "0" && typeof props.reversible === "boolean") {
      field = {
        unit: props.inputProps.leftAddOnProps?.label === "$" ? "USD" : props.tokenSymbol,
        amount: element.value,
        converted: props.valueProps?.value,
        convertedUnit: props.valueProps?.tokenSymbol ?? props.valueProps?.currency,
        reversible: props.reversible,
      };
    }
    const action = props?.params?.actionType;
    if (!field || !props?.selectedAccount || !["deposit", "withdraw"].includes(action)) continue;
    const view = { ...field, action };
    for (let hook = node.memoizedState; hook; hook = hook.next) {
      const pair = hook.memoizedState;
      if (action === "withdraw") {
        const address = props.selectedAccount.accountAddress?.toLowerCase();
        if (address && pair?.accountId === props.selectedAccount.accountId &&
            pair.address === address && pair.reserve?.accountAddress?.toLowerCase() === address &&
            pair.reserve.isEstimate === false) view.reserve = pair.reserve.reserve;
        if (pair?.withdrawDestinationId === "arbitrum" && pair.route)
          view.arbitrumRoute = pair.forceLegacyUsdcWithdraw ? "bridge" : pair.route;
      }
      if (!Array.isArray(pair) || !Array.isArray(pair[1])) continue;
      const [result, deps] = pair;
      const token = deps[0];
      if (action === "deposit" && deps.length === 1 && token?.networkId &&
          result === token.networkId + "::" + (token.contractAddress ?? token.symbol)) {
        view.token = {
          network: token.networkId, contract: token.contractAddress?.toLowerCase(),
          symbol: token.symbol, decimals: token.decimals,
          balance: token.balanceParsed, price: token.price,
        };
      }
      if (action === "withdraw" && deps[0] === action && result?.displayBalance?.endsWith(" USDC")) {
        view.balance = deps[1]; // raw computedValue.withdrawable, before formatting
      }
    }
    return view;
  }
  return null;
}

// Both the balance card and the conversion line can read "5 USDC".
export function isAmountSwitch(fiber) {
  for (let node = fiber; node; node = node.return) {
    const props = node.memoizedProps;
    if (props?.reversible && props.inputProps?.placeholder === "0" &&
        typeof props.valueProps?.onPress === "function") return true;
  }
  return false;
}

export function isArbitrumUsdc(token) {
  return token.network === "evm--42161" &&
    token.contract === "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
}

const scale = 10n ** 24n;
const micro = 1_000_000n;
function fixed(value) {
  const text = normalizeDecimal(String(value));
  const [whole, fraction = ""] = text.split(".");
  assert.ok(fraction.length <= 24, "金额精度超出对照范围");
  return BigInt(whole + fraction.padEnd(24, "0"));
}
function usdc(units) {
  return normalizeDecimal(String(units / micro) + "." + String(units % micro).padStart(6, "0"));
}

export function manualDepositAmount(price) {
  const rate = fixed(price);
  assert.ok(rate > 0n, "需要正数 USDC 报价");
  return usdc(fixed("4.99") * micro / rate);
}

export function coversExchangeBoundary({ balance, price }) {
  return fixed(balance) * fixed(price) >= fixed("5.01") * scale;
}

export function withdrawBoundary(balance, reserve) {
  const available = fixed(balance) - fixed(reserve);
  const limit = available > 0n ? available * micro / scale : 0n;
  return { max: usdc(limit), over: usdc(limit + 1n) };
}
