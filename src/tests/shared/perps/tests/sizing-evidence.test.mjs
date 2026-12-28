import test from "node:test";
import assert from "node:assert/strict";
import {
  assertManualSizing,
  assertSpotSlider,
  assertOrderDraft,
  sizingDefinitions,
  runSizingDraft,
  assertSliderSizing,
} from "../desktop-sizing-boundaries.mjs";
import {
  projectSizingInput,
  projectSizingSide,
} from "../sizing-projection.mjs";
const input = () => ({
  mode: "manual",
  ready: true,
  symbol: "BTC",
  reference: "100",
  leverage: 10,
  decimals: 4,
  display: "200",
  token: "2",
});
const sides = () =>
  ["long", "short"].map((side) => ({
    side,
    spot: false,
    coin: "BTC",
    account: "Account-A",
    unit: "usd",
    mode: "manual",
    leverage: 10,
    decimals: 4,
    price: "100",
    quantity: "2",
    value: "200",
    text: "预览\n≈ $200.00",
  }));
test("Sizing assertions check both DOM sides against independently fixed input quantity", () => {
  assert.equal(assertManualSizing(input(), sides(), "usd"), "2");
  assert.equal(
    assertManualSizing(
      { ...input(), display: "2" },
      sides().map((v) => ({ ...v, unit: "token", text: "预览\n2.0000 BTC" })),
      "token",
    ),
    "2",
  );
  assert.equal(
    assertManualSizing(
      { ...input(), display: "20" },
      sides().map((v) => ({ ...v, unit: "margin", text: "预览\n2.0000 BTC" })),
      "margin",
    ),
    "2",
  );
});
for (const [label, mutate] of [
  ["missing second side", (i, v) => v.pop()],
  ["duplicate side", (i, v) => (v[1].side = "long")],
  ["stale input unit", (i, v) => (v[0].unit = "token")],
  ["stale coin", (i, v) => (v[1].coin = "ETH")],
  ["wrong quantity", (i, v) => (v[1].quantity = "3")],
  ["wrong committed input", (i, v) => (i.token = "3")],
  ["wrong notional", (i, v) => (v[1].value = "201")],
  ["stale DOM estimate", (i, v) => (v[1].text = "预览\n≈ $201.00")],
  ["different reference", (i, v) => (v[1].price = "101")],
  ["wrong leverage", (i, v) => (v[1].leverage = 20)],
  ["invalid display", (i, v) => (i.display = "NaN")],
  ["infinite reference", (i, v) => (i.reference = "Infinity")],
  ["zero price", (i, v) => (i.reference = "0")],
  ["zero leverage", (i, v) => (i.leverage = 0)],
])
  test(`Manual sizing rejects ${label}`, () => {
    const i = input(),
      v = sides();
    mutate(i, v);
    assert.throws(() => assertManualSizing(i, v, "usd"));
  });
const slider = (mode = "scale", percent = 40) => ({
  input: { ...input(), mode: "slider", percent },
  values: sides().map((v) => ({
    ...v,
    mode: "slider",
    percent,
    orderMode: mode,
    reduceOnly: false,
    twapMark: "100",
    quantity: v.side === "long" ? "1.2" : "2",
    value: v.side === "long" ? "120" : "200",
    text: `预览\n≈ $${v.side === "long" ? "120" : "200"}.00`,
    feeds: [
      {
        coin: "BTC",
        account: "account-a",
        mark: "100",
        leverage: 10,
        maxima: ["3", "5"],
      },
    ],
  })),
});
test("Slider checks distinct long/short remote maxima and actual estimates", () => {
  const s = slider();
  assertSliderSizing(s.input, s.values, "scale", 40);
});
test("TWAP maxima and notional use market-wide mark when the account mark differs", () => {
  const s = slider("twap");
  for (const v of s.values) v.feeds[0].mark = "90";
  assertSliderSizing(s.input, s.values, "twap", 40);
});
test("Scale adjusts account max at mark to midpoint price before percent rounding", () => {
  const s = slider();
  for (const v of s.values) {
    v.feeds[0].mark = "90";
    v.quantity = v.side === "long" ? "1.08" : "1.8";
    v.value = v.side === "long" ? "108" : "180";
    v.text = `≈ $${v.value}.00`;
  }
  assertSliderSizing(s.input, s.values, "scale", 40);
});
test("Zero percent requires zero quantity/value and no estimate", () => {
  const s = slider("scale", 0);
  for (const v of s.values) {
    // Actual EmptySizeSideButton does not subscribe to the account max feed.
    v.feeds = [];
    v.quantity = "0";
    v.value = "0";
    v.text = "预览";
  }
  assertSliderSizing(s.input, s.values, "scale", 0);
  s.values[1].text = "≈ $1.00";
  assert.throws(() => assertSliderSizing(s.input, s.values, "scale", 0));
});
for (const [label, mutate] of [
  ["wrong direction max", (s) => (s.values[1].quantity = "1.2")],
  ["wrong account", (s) => (s.values[1].feeds[0].account = "account-b")],
  ["missing feed", (s) => (s.values[0].feeds = [])],
  [
    "ambiguous feed",
    (s) => s.values[0].feeds.push({ ...s.values[0].feeds[0] }),
  ],
  ["stale DOM", (s) => (s.values[0].text = "≈ $999.00")],
  ["wrong percent", (s) => (s.input.percent = 60)],
  ["wrong order mode", (s) => (s.values[0].orderMode = "twap")],
  ["unexpected reduce only", (s) => (s.values[1].reduceOnly = true)],
  ["wrong notional", (s) => (s.values[1].value = "199")],
])
  test(`Slider rejects ${label}`, () => {
    const s = slider();
    mutate(s);
    assert.throws(() => assertSliderSizing(s.input, s.values, "scale", 40));
  });
const bn = (v) => ({ toFixed: () => v });
const state = () => ({
  activeTradeInstrument: { coin: "BTC" },
  formData: { orderMode: "twap", sizeInputMode: "slider", sizePercent: 40 },
  computedSizeForSide: bn("1.2"),
  effectivePriceBN: bn("99"),
  orderValue: bn("120"),
  side: "long",
  twapReferencePriceBN: bn("100"),
  twapTriggerReferencePriceBN: bn("100"),
  isSpot: false,
  resolvedSizeInputUnit: "usd",
  perpsAccount: { accountAddress: "Account-A" },
  leverage: 10,
  szDecimals: 4,
});
const fiber = (v) => ({
  type: { displayName: "SideButtonInternal" },
  memoizedState: {
    memoizedState: { current: v },
    next: {
      memoizedState: [
        {
          coin: "BTC",
          user: "Account-A",
          markPx: "90",
          maxTradeSzs: ["3", "5"],
          leverage: { value: 10 },
        },
      ],
    },
  },
});
test("Read-only sizing projection retains both independent feed and TWAP reference instead of mid", () => {
  const v = projectSizingSide(fiber(state()), { innerText: "≈ $120.00" });
  assert.equal(v.price, "100");
  assert.equal(v.twapMark, "100");
  assert.equal(v.feeds[0].mark, "90");
  assert.equal(v.feeds[0].account, "Account-A");
  assert.equal(v.feeds[0].leverage, 10);
});
test("Sizing projection fails closed on missing/ambiguous owners and cyclic hooks", () => {
  assert.throws(() => projectSizingSide({}, {}), /owner/);
  const f = fiber(state());
  f.memoizedState.next = { memoizedState: { current: state() } };
  assert.throws(() => projectSizingSide(f, {}), /one committed/);
  const c = fiber(state());
  c.memoizedState.next = c.memoizedState;
  assert.throws(() => projectSizingSide(c, {}), /hook chain/);
  const parent = {};
  parent.return = parent;
  assert.throws(() => projectSizingSide(parent, {}), /parent chain/);
});
test("SizeInput projection rejects ambiguous evidence and cyclic parents", () => {
  const props = {
    activeAsset: { universe: { szDecimals: 4 } },
    referencePrice: "100",
    leverage: 10,
    onRequestManualMode: () => {
      throw Error("must not invoke");
    },
    symbol: "BTC",
    value: "2",
    sizeInputMode: "manual",
    isAssetCtxReady: true,
  };
  const f = { memoizedProps: props };
  assert.equal(projectSizingInput(f, { value: "200" }).token, "2");
  f.return = { memoizedProps: { ...props, referencePrice: "101" } };
  assert.throws(() => projectSizingInput(f, { value: "200" }), /Ambiguous/);
  f.return = f;
  assert.throws(() => projectSizingInput(f, { value: "200" }), /parent chain/);
  assert.throws(() => projectSizingInput({}, {}), /missing/);
});

function spot({ side = "long", price = "30000", percent = 50 } = {}) {
  const i = {
    ...input(),
    decimals: 5,
    reference: price,
    leverage: 1,
    mode: "slider",
    display: `${percent}%`,
    percent,
  };
  const v = {
    ...sides()[0],
    side,
    spot: true,
    base: "UBTC",
    quote: "USDC",
    type: "limit",
    orderMode: "standard",
    mode: "slider",
    price,
    percent,
    decimals: 5,
    leverage: 1,
    quantity: "0.00246",
    value: "73.8",
    text: "购买 BTC\n≈ $73.80",
    balances: [{ coin: "USDC", total: "150.0001", hold: "2.014" }],
  };
  return { i, v, check: () => assertSpotSlider(i, [v], price, percent, side) };
}
test("OK-70477 uses free USDC and the limit, rejects 0.00404 BTC and stale notional", () => {
  const s = spot();
  s.check();
  s.v.quantity = "0.00404";
  s.v.value = "121.2";
  s.v.text = "购买 BTC\n≈ $121.20";
  assert.throws(s.check, /现货按限价/);
  s.v.quantity = "0.00246";
  assert.throws(s.check, /限价 × 委托币数/);
  s.v.value = "73.8";
  assert.throws(s.check, /现货按钮/);
});
for (const [price, buy, value] of [
  ["40000", "0.0025", "80"],
  ["50000", "0.002", "100"],
  ["62500", "0.0016", "125"],
]) {
  test(`OK-70477 50% at ${price} uses quote for bids, base for asks`, () => {
    const bid = spot({ price });
    Object.assign(bid.v, {
      quantity: buy,
      value: "100",
      text: "≈ $100.00",
      balances: [{ coin: "USDC", total: "240", hold: "40" }],
    });
    bid.check();
    const ask = spot({ side: "short", price });
    Object.assign(ask.v, {
      quantity: "0.002",
      value,
      text: `≈ $${value}.00`,
      balances: [{ coin: "UBTC", total: "0.006", hold: "0.002" }],
    });
    ask.check();
    ask.v.balances[0].coin = "USDC";
    assert.throws(ask.check);
  });
}
test("Spot 100% floors at five decimals and skips absent or frozen samples", () => {
  const s = spot({ percent: 100 });
  Object.assign(s.v, {
    quantity: "0.00493",
    value: "147.9",
    text: "≈ $147.90",
  });
  s.check();
  s.v.balances[0].hold = "150.0001";
  assert.throws(s.check, { code: "PERPS_SAMPLE_UNAVAILABLE" });
  s.v.balances = [];
  assert.throws(s.check, { code: "PERPS_SAMPLE_UNAVAILABLE" });
});

function order({ type = "limit", trigger, token, mid = "50000" } = {}) {
  const limit = trigger && token === "0.002" ? "49000" : "50000";
  const price = type === "market" ? mid : limit;
  const mode = trigger ? "trigger" : "standard";
  const i = {
    ...input(),
    mode: token ? "manual" : "slider",
    decimals: 5,
    reference: type === "market" ? "50000" : limit,
    display: token ?? "50%",
    token,
    percent: 50,
  };
  const values = sides().map((v) => ({
    ...v,
    price,
    mid,
    type,
    mode: i.mode,
    orderMode: mode,
    unit: token ? "token" : "usd",
    trigger,
    triggerType: type === "market" ? "triggerMarket" : "triggerLimit",
    execution: limit,
    reduceOnly: false,
    decimals: 5,
    percent: 50,
    quantity: token ?? (trigger ? "0.01" : "0.002"),
    value:
      price === "49000"
        ? "98"
        : token === "0.01" || (trigger && !token)
          ? "500"
          : "100",
    text: token
      ? `${Number(token).toFixed(5)} BTC`
      : trigger
        ? "≈ $500.00"
        : "≈ $100.00",
    feeds: [
      {
        coin: "BTC",
        account: "Account-A",
        leverage: 10,
        mark: "50000",
        maxima: ["0.004", "0.004"],
        available: ["100", "100"],
      },
    ],
  }));
  return {
    i,
    values,
    check: () => assertOrderDraft(i, values, { type, trigger, price, token }),
  };
}
for (const type of ["market", "limit"]) {
  test(`OK-70478 ${type} preserves trigger, execution and manual size on both sides`, () => {
    for (const trigger of ["49000", "49999", "50000", "50001"]) {
      const s = order({ type, trigger, token: "0.002" });
      s.check();
      s.values[1].trigger = "48000";
      assert.throws(s.check);
      s.values[1].trigger = trigger;
      if (type === "limit") {
        s.values[0].execution = "49001";
        assert.throws(s.check);
      }
    }
  });
  test(`OK-70479 ${type} checks current side maximum before any order action`, () => {
    const s = order({ type });
    s.check();
    s.values[1].feeds[0].maxima[1] = "0.008";
    assert.throws(s.check, /Quantity must use/);
  });
  test(`OK-70480 ${type} uses side margin even when mid and mark differ`, () => {
    for (const mark of ["49900", "50000", "50100"]) {
      const s = order({ type, trigger: "49000" });
      for (const v of s.values) v.feeds[0].mark = mark;
      s.check();
      s.values[1].feeds[0].available[1] = "90";
      assert.throws(s.check, /Quantity must use/);
      s.values[1].feeds[0].available[1] = "0";
      assert.throws(s.check, { code: "PERPS_SAMPLE_UNAVAILABLE" });
      order({ type, trigger: "49000", token: "0.01" }).check();
    }
  });
}
test("Market sizing preserves fractional mid for notional despite truncated SizeInput reference", () => {
  const s = order({ type: "market", token: "0.002", mid: "50000.5" });
  for (const v of s.values) v.value = "100.001";
  s.check();
  s.values[0].value = "100";
  assert.throws(s.check, /Independent input/);
});
test("New sizing groups explicitly retain incomplete manual coverage", () => {
  const extra = sizingDefinitions.slice(2);
  assert.deepEqual(
    extra.flatMap((d) => d.rows.flatMap((r) => r.ids)),
    ["D10-78", "D08-53", "D08-55", "D15-87", "D11-230"],
  );
  assert.ok(
    extra.every((d) => d.rows.every((r) => r.complete === false && r.missing)),
  );
});
test("Spot projection keeps only the selected funding coin and trigger state is side-specific", () => {
  const f = fiber({
    ...state(),
    activeTradeInstrument: {
      coin: "@1",
      universe: {
        baseName: "UBTC",
        quoteName: "USDC",
      },
    },
    isSpot: true,
  });
  f.memoizedState.next.memoizedState.push({
    isLoaded: true,
    balances: [
      { coin: "UBTC", total: "7" },
      { coin: "USDC", total: "20" },
    ],
  });
  const v = projectSizingSide(f, {});
  assert.deepEqual(v.balances, [{ coin: "USDC", total: "20", hold: "0" }]);
  const g = fiber({
    ...state(),
    formData: {
      orderMode: "trigger",
      triggerPrice: "49000",
      executionPrice: "50000",
      triggerOrderType: "triggerLimit",
      triggerReduceOnly: false,
    },
  });
  g.memoizedState.next.memoizedState[0].availableToTrade = ["90", "100"];
  const u = projectSizingSide(g, {});
  assert.deepEqual(u.feeds[0].available, ["90", "100"]);
  assert.equal(u.trigger, "49000");
  assert.equal(u.execution, "50000");
  assert.equal(u.reduceOnly, false);
});

for (const mode of ["trigger", "twap", "scale"]) {
  test(`Sizing restores ${mode} prices and reduce-only before leaving, even on failure`, async () => {
    const reduceId = `perp-${mode}-reduce-only-checkbox`;
    const before = {
      checkboxes: [{ id: reduceId, state: "checked" }],
      fields: [{ value: "" }, { value: "48000" }],
    };
    for (const fail of [false, true]) {
      let live = structuredClone(before);
      const result = runSizingDraft({
        before,
        reduceId,
        readFinancial: async () => ({ account: "Account-A", orders: [] }),
        exercise: async () => {
          live.checkboxes[0].state = "unchecked";
          live.fields[0].value = "50001";
          live.fields[1].value = "49000";
          if (fail) throw Error("quote changed");
          return "checked";
        },
        restore: async (saved) => {
          live = structuredClone(saved);
        },
        readback: async () => live,
      });
      if (fail) await assert.rejects(result, /quote changed/);
      else assert.equal(await result, "checked");
      assert.deepEqual(live, before);
    }
  });
}
test("Sizing skips before writing if reduce-only is missing, ambiguous or unreadable", async () => {
  const box = { id: "reduce", state: "checked" };
  let writes = 0;
  for (const checkboxes of [[], [box, box], [{ ...box, state: "unknown" }]]) {
    await assert.rejects(
      runSizingDraft({
        before: { checkboxes },
        reduceId: box.id,
        exercise: async () => {
          writes++;
        },
      }),
      { code: "PERPS_SAMPLE_UNAVAILABLE" },
    );
  }
  assert.equal(writes, 0);
});
test("Sizing aborts the queue if an intermediate mode fails restoration or readback", async () => {
  for (const reject of [true, false]) {
    await assert.rejects(
      runSizingDraft({
        before: { checkboxes: [], fields: [{ value: "" }] },
        readFinancial: async () => ({ account: "Account-A", orders: [] }),
        exercise: async () => {
          throw Error("quote changed");
        },
        restore: async () => {
          if (reject) throw Error("input unavailable");
        },
        readback: async () => ({
          checkboxes: [],
          fields: [{ value: "50001" }],
        }),
      }),
      { fatalRestore: true },
    );
  }
});
test("Sizing never restores a draft into a different account or changed order state", async () => {
  for (const next of [
    { account: "Account-B", orders: [] },
    { account: "Account-A", orders: [1] },
  ]) {
    let financial = { account: "Account-A", orders: [] };
    let restored = false;
    const before = { checkboxes: [] };
    await assert.rejects(
      runSizingDraft({
        before,
        readFinancial: async () => financial,
        exercise: async () => {
          financial = next;
        },
        restore: async () => {
          restored = true;
        },
        readback: async () => before,
      }),
      { fatalRestore: true },
    );
    assert.equal(restored, false);
  }
});
