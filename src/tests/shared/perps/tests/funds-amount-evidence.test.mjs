import assert from "node:assert/strict";
import test from "node:test";
import { checkDepositMax, checkWithdrawMax, fundsDefinitions } from "../desktop-funds-boundaries.mjs";
import {
  coversExchangeBoundary,
  fundsAmountProjection,
  manualDepositAmount,
  withdrawBoundary,
} from "../funds-amount-evidence.mjs";

test("F08 手输按原始单价换算并截断到六位，不能按最大值补足", () => {
  for (const [price, expected] of [
    ["0.999", "4.994994"], ["1", "4.99"], ["1.001", "4.985014"],
    ["1.00000001", "4.989999"],
  ]) assert.equal(manualDepositAmount(price), expected);
  for (const price of ["", "-1", "NaN", "0"]) assert.throws(() => manualDepositAmount(price));
  assert.equal(coversExchangeBoundary({ balance: "0.00501", price: "1000" }), true);
  assert.equal(coversExchangeBoundary({ balance: "0.005009999999999999", price: "1000" }), false);
});

test("F06 先扣预留再向下取整，上限加一微 USDC 是超额", () => {
  for (const [balance, max, over] of [
    ["10.01", "10", "10.000001"], ["10.009999", "9.999999", "10"],
    ["10.0100019", "10.000001", "10.000002"], ["3.01", "3", "3.000001"],
    ["0.001", "0", "0.000001"],
  ]) assert.deepEqual(withdrawBoundary(balance, "0.01"), { max, over });
  assert.deepEqual(withdrawBoundary("10.010001", "0.0100001"), { max: "10", over: "10.000001" });
  assert.throws(() => withdrawBoundary("10", undefined));
});

// A minimal fake committed form. The only clickable objects are Max and the
// conversion line. No wallet, browser or product service is used by this test.
function form(action, {
  wrongMax, balance = "5", destination = "Arbitrum", route = "cctp", otherAccount, estimate,
} = {}) {
  const deposit = action === "deposit";
  const clicks = [];
  const root = { tag: 3, stateNode: {} };
  root.stateNode.current = root;
  const account = { accountId: "test-id", accountAddress: "test-address" };
  const token = {
    networkId: "evm--42161", contractAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    symbol: "USDC", decimals: 6, balanceParsed: balance, price: "0.999",
  };
  const state = deposit ? [[token.networkId + "::" + token.contractAddress, [token]]] : [
    [{ displayBalance: "10.01 USDC" }, ["withdraw", "10.01"]],
    { withdrawDestinationId: destination.toLowerCase(), route },
    {
      accountId: account.accountId, address: account.accountAddress,
      reserve: { accountAddress: otherAccount ? "other" : account.accountAddress,
        reserve: "0.01", isEstimate: Boolean(estimate) },
    },
  ];
  const modal = {
    return: root, memoizedProps: { params: { actionType: action }, selectedAccount: account },
    memoizedState: state.reduceRight((next, memoizedState) => ({ next, memoizedState }), null),
  };
  let usd = deposit, value = "", quantity = "";
  const field = {
    return: modal,
    get memoizedProps() {
      return {
        reversible: deposit, inputProps: { placeholder: "0", leftAddOnProps: usd ? { label: "$" } : null },
        tokenSymbol: usd ? undefined : "USDC",
        valueProps: { value: usd ? quantity : "5.00", tokenSymbol: usd ? "USDC" : undefined,
          currency: usd ? undefined : "$", onPress() { assert.fail("不能直接调用产品回调"); } },
      };
    },
  };
  const project = (nodes) => (fn, args) => fn(nodes, args);
  const loc = (props) => ({ filter() { return this; }, count: () => 1, ...props });
  const amount = loc({
    evaluateAll: project([{ __reactFiber$test: field, get value() { return value; } }]),
    inputValue: () => value,
    fill(text) { value = text; quantity = usd && text === "4.99" ? "4.994994" : text; },
  });
  const line = {
    __reactFiber$test: field, dispose() {},
    click() { clicks.push("switch"); usd = !usd; value = usd ? "5.00" : quantity; },
  };
  const labels = loc({
    evaluateAll: project([{ __reactFiber$test: modal }, line]),
    nth(i) {
      assert.equal(i, 1, "不能点到余额卡片");
      return { elementHandle: () => line, evaluateAll: project([line]), evaluate: (fn, pin) => fn(line, pin) };
    },
  });
  const max = loc({
    isEnabled: () => true,
    click() {
      clicks.push("max");
      quantity = deposit ? (wrongMax ? "4.994994" : "5") : (wrongMax ? "10.01" : "10");
      value = usd ? "4.99" : quantity;
    },
  });
  const elements = {
    "perp-deposit-token-max": max, "perp-withdraw-max": max,
    "select-trigger": loc({ innerText: () => "至 " + destination }),
    "perp-deposit-token-selector": loc({ innerText: () => "USDC\nArbitrum\n5 USDC" }),
    "perp-btn": loc({
      isDisabled: () => deposit ? quantity !== "5" : value === "10.000001",
      innerText: () => deposit ? "存款" : value === "10.000001" ? "余额不足" : "提现",
    }),
  };
  const dialog = loc({
    last() { return this; },
    getByPlaceholder: () => amount, getByText: () => labels,
    innerText: () => deposit && quantity !== "5" ? "最低存款金额为 5 USDC" : "",
    locator: (selector) => elements[selector.match(/data-testid="([^"]+)"/u)[1]],
  });
  return { page: { getByRole: () => dialog }, clicks, read: () => fundsAmountProjection(field, { value }) };
}

test("F08 同显示金额手输与最大分开，双单位切换并防止错点相同文本的余额", async () => {
  const sample = form("deposit");
  await checkDepositMax(sample.page);
  assert.deepEqual(sample.clicks, ["max", "switch", "max", "switch", "max"]);
  await assert.rejects(checkDepositMax(form("deposit", { wrongMax: true }).page), /实际可转/u);
  const rounded = form("deposit", { balance: "4.999999" });
  await assert.rejects(checkDepositMax(rounded.page), { code: "PERPS_SAMPLE_UNAVAILABLE" });
  assert.deepEqual(rounded.clicks, []);
});

test("F06 仅提交前表单，拒绝误用全额、其他账户预留和估算；非 CCTP 样本跳过", async () => {
  for (const destination of ["Arbitrum", "HyperEVM"]) {
    const sample = form("withdraw", { destination });
    await checkWithdrawMax(sample.page);
    assert.deepEqual(sample.clicks, ["max", "max"]);
    assert.doesNotMatch(JSON.stringify(sample.read()), /test-id|test-address/u);
  }
  await assert.rejects(checkWithdrawMax(form("withdraw", { wrongMax: true }).page), assert.AssertionError);
  for (const params of [{ estimate: true }, { otherAccount: true }]) {
    const bad = form("withdraw", params);
    await assert.rejects(checkWithdrawMax(bad.page), /已匹配的预留费/u);
    assert.deepEqual(bad.clicks, []);
  }
  const bridge = form("withdraw", { route: "bridge" });
  await assert.rejects(checkWithdrawMax(bridge.page), { code: "PERPS_SAMPLE_UNAVAILABLE" });
  assert.deepEqual(bridge.clicks, []);
});

test("F06 和 F08 登记在原章节，只覆盖提交前，不计整行通过", () => {
  for (const [id, issue] of [["002", "OK-70482"], ["004", "OK-70481"]]) {
    const rows = fundsDefinitions.find((suite) => suite.id === "PERPS-DESKTOP-FUNDS-" + id).rows;
    const row = rows.find((r) => r.name.includes(issue));
    assert.equal(row.complete, false);
    assert.match(row.missing, /提交/u);
  }
});
