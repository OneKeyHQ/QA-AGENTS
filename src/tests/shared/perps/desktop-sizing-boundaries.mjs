// D08 手动用例：docs/qa/testcases/cases/perps/2026-03-20_Perps-条件单模式合并测试.md
// D10 手动用例：docs/qa/testcases/cases/perps/2026-04-21_Perps-现货交易.md
// D11 手动用例：docs/qa/testcases/cases/perps/2026-06-03_Perps-分时分段委托下单.md
// D15 手动用例：docs/qa/testcases/cases/perps/2026-08-03_Perps-交易.md
// Desktop sizing by actual input/slider/mode controls. Positive
// amounts never reach a preview, Buy/Sell, confirm or signing callback.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { locator, restorePair } from "../../helpers/perps-ui.mjs";
import {
  chooseMode,
  chooseUnit,
  priceInput,
  pollForm,
  formRoot,
  snapshotNonOrderForm,
  restoreNonOrderForm,
} from "./non-order-ui.mjs";
import { restoreFormBaseline } from "./form-restoration.mjs";
import { snapshotFinancialState } from "./order-observation.mjs";
import {
  createDesktopRowSuite,
  SampleUnavailable,
} from "./desktop-row-suite.mjs";
import { projectReactAll } from "./react-projection.mjs";
import { projectSizingInput, projectSizingSide } from "./sizing-projection.mjs";
import {
  expectedAddSize,
  expectedAddPercent,
  expectedSpotMaximum,
} from "./add-position-evidence.mjs";
import {
  expectedBboAmounts,
  assertBboNumeric,
} from "./bbo-preview-evidence.mjs";
const amount = (p) => locator(p, "perps.form.size");
const positive = (n) =>
  assert.ok(
    Number.isFinite(Number(n)) && Number(n) > 0,
    "Finite positive sizing input required",
  );
async function inputState(p) {
  const values = await projectReactAll(amount(p), projectSizingInput);
  assert.equal(values.length, 1);
  assert.equal(values[0].ready, true);
  return values[0];
}
async function sides(p) {
  return projectReactAll(
    locator(p, "perps.perp-long-button").or(
      locator(p, "perps.perp-short-button"),
    ),
    projectSizingSide,
  );
}
function assertSides(input, values, unit) {
  assert.equal(input.ready, true);
  assert.equal(input.symbol, "BTC");
  positive(input.reference);
  positive(input.leverage);
  assert.deepEqual(
    values.map((v) => v.side).sort(),
    ["long", "short"],
    "Both actual sides required",
  );
  for (const v of values) {
    assert.equal(v.spot, false);
    assert.equal(v.coin, "BTC");
    assert.equal(v.unit, unit);
    assert.equal(v.mode, input.mode);
    assert.equal(v.leverage, input.leverage);
    assert.equal(v.decimals, input.decimals);
    assert.equal(
      v.price,
      input.reference,
      "Input and button reference prices agree",
    );
    assert.ok(!/NaN|Infinity/u.test(v.text));
  }
}
export function assertManualSizing(input, values, unit) {
  assert.equal(input.mode, "manual");
  assertSides(input, values, unit);
  const quantity = expectedAddSize({
    display: input.display,
    unit,
    price: input.reference,
    leverage: input.leverage,
    decimals: input.decimals,
  });
  positive(quantity);
  assert.equal(
    input.token,
    quantity,
    "Committed token quantity must match the visible input",
  );
  for (const v of values) {
    assert.equal(v.quantity, quantity);
    const a = expectedBboAmounts({
      quantity,
      price: input.reference,
      leverage: input.leverage,
    });
    assertBboNumeric(
      v.value,
      a.notional,
      "Independent input quantity*reference",
    );
    const estimate =
      unit === "usd"
        ? a.usdSecondary
        : `${Number(quantity).toFixed(input.decimals)} BTC`;
    assert.ok(
      v.text.includes(estimate),
      `Actual DOM estimate required: ${estimate}`,
    );
  }
  return quantity;
}
export function assertSliderSizing(input, values, mode, percent) {
  assert.equal(input.mode, "slider");
  assert.equal(input.percent, percent);
  assertSides(input, values, "usd");
  for (const v of values) {
    assert.equal(v.orderMode, mode);
    assert.equal(v.percent, percent);
    assert.equal(v.reduceOnly, false);
    assert.ok(
      typeof v.account === "string" && v.account.length > 0,
      "Active account identity required",
    );
    // At zero the actual renderer switches to EmptySizeSideButton and stops
    // its max feed subscription. Zero has no dependency on account capacity.
    if (percent === 0) {
      assert.equal(v.quantity, "0", "Zero percent resets quantity");
      assert.equal(v.value, "0", "Zero percent resets notional");
      assert.ok(!/≈\s*\$/u.test(v.text), "Zero percent has no amount estimate");
      continue;
    }
    const raw = v.feeds.filter(
      (x) =>
        x.coin === v.coin &&
        x.account?.toLowerCase() === v.account.toLowerCase(),
    );
    assert.equal(raw.length, 1, "Exactly one account-scoped max feed required");
    assert.equal(raw[0].leverage, input.leverage);
    assert.equal(raw[0].maxima.length, 2);
    const mark = mode === "twap" ? v.twapMark : raw[0].mark;
    positive(mark);
    // Trigger capacity comes from free margin, not regular maxTradeSzs.
    const index = v.side === "long" ? 0 : 1;
    const available = raw[0].available?.[index];
    if (mode === "trigger" && (available == null || Number(available) <= 0))
      throw new SampleUnavailable("条件单需要双向可用保证金大于零的样本");
    const max = expectedAddSize({
      display: mode === "trigger" ? available : raw[0].maxima[index],
      unit: "margin",
      price: input.reference,
      leverage: mode === "trigger" ? input.leverage : mark,
      decimals: v.decimals,
    });
    if (percent && Number(max) === 0)
      throw new SampleUnavailable(
        "当前方向可下单最大值为0，需两侧非零账户样本",
      );
    const q = expectedAddPercent({
      maximum: max,
      percent,
      decimals: v.decimals,
    });
    if (q === "0") throw new SampleUnavailable("滑块数量不足最小步长");
    assert.equal(
      v.quantity,
      q,
      "Quantity must use independent side max and percentage",
    );
    const a = expectedBboAmounts({
      quantity: q,
      price: input.reference,
      leverage: input.leverage,
    });
    assertBboNumeric(v.value, a.notional, "Independent slider notional");
    assert.ok(v.text.includes(a.usdSecondary), "Actual DOM estimate required");
  }
}
async function waitAssertion(read, check, message) {
  let lastError;
  try {
    return await pollForm(
      read,
      (s) => {
        try {
          check(s);
          lastError = null;
          return true;
        } catch (e) {
          if (e instanceof SampleUnavailable) throw e;
          lastError = e;
          return false;
        }
      },
      message,
    );
  } catch (e) {
    if (lastError)
      throw new Error(`${message}: ${lastError.message}`, { cause: lastError });
    throw e;
  }
}
// The outer row restores the original visible form. Fields such as trigger
// prices and reduce-only persist when hidden, so restore them while visible.
export async function runSizingDraft({
  before,
  reduceId,
  readFinancial,
  exercise,
  restore,
  readback,
}) {
  if (
    before.checkboxes.some(
      (c) => !["checked", "unchecked"].includes(c.state),
    ) ||
    (reduceId !== undefined &&
      before.checkboxes.filter((c) => c.id === reduceId).length !== 1)
  )
    throw new SampleUnavailable("无法唯一读回原有勾选状态，跳过表单写入");
  const financialBefore = await readFinancial();
  try {
    return await exercise();
  } finally {
    try {
      if (!isDeepStrictEqual(await readFinancial(), financialBefore))
        throw Error("账户、持仓或委托变化，停止回填");
      await restoreFormBaseline(before, restore, readback);
    } catch (cause) {
      const error = new Error(`下单模式恢复失败：${cause.message}`, { cause });
      error.fatalRestore = true;
      throw error;
    }
  }
}

async function withSizingMode(p, name, exercise, reduceKey) {
  await chooseMode(p, name);
  await requireRestorableDraft(p);
  const before = await snapshotNonOrderForm(p);
  assert.equal(before.mode, name);
  let reduceId;
  if (reduceKey) {
    const reduce = locator(p, reduceKey);
    assert.equal(await reduce.count(), 1);
    reduceId = await reduce.getAttribute("data-testid");
    assert.ok(reduceId, "Missing reduce-only checkbox ID");
  }
  return runSizingDraft({
    before,
    reduceId,
    readFinancial: () => snapshotFinancialState(p),
    exercise: async () => {
      if (reduceKey) await clearReduceOnly(p, reduceKey);
      return exercise();
    },
    restore: async (state) => {
      // Even 0% uses the slider handler. Re-focus before restoring manual size.
      try {
        if ((await inputState(p)).mode === "slider") {
          await amount(p).blur();
          await enterManualMode(p);
        }
      } finally {
        await restoreNonOrderForm(p, state);
      }
    },
    readback: () => snapshotNonOrderForm(p),
  });
}
async function clearReduceOnly(p, key) {
  const reduce = locator(p, key);
  assert.equal(await reduce.count(), 1);
  const selected = () =>
    reduce.evaluate((e) =>
      e.firstElementChild?.classList.contains("_bg-bgPrimary"),
    );
  if (await selected()) await reduce.click();
  await pollForm(selected, (v) => v === false, "关闭只减仓");
}
async function withAdvancedSizing(p, mode, exercise, range = ["90", "110"]) {
  await requireRestorableDraft(p);
  await restorePair(p, "BTCUSDC");
  const reduceKey =
    mode === "scale" ? "perps.form.scale_reduce" : "perps.form.twap_reduce";
  return withSizingMode(
    p,
    mode === "scale" ? "分段委托" : "分时委托",
    async () => {
      await chooseUnit(p, "usd");
      if (mode === "scale") {
        await (await priceInput(p, "价格下限")).fill(range[0]);
        await (await priceInput(p, "价格上限")).fill(range[1]);
      }
      await amount(p).fill("200");
      await waitAssertion(
        async () => ({ input: await inputState(p), values: await sides(p) }),
        (s) => assertManualSizing(s.input, s.values, "usd"),
        "Initial manual amount and both estimates",
      );
      return exercise();
    },
    reduceKey,
  );
}
export async function dragSlider(p, percent) {
  // Pinned PerpTradingForm renders SegmentSlider without a testID. The old
  // registered perp-size-slider belongs to a superseded component.
  const control = formRoot(p).getByRole("slider");
  assert.equal(await control.count(), 1);
  assert.equal(await control.getAttribute("aria-disabled"), "false");
  assert.equal(await control.getAttribute("aria-valuemin"), "0");
  assert.equal(await control.getAttribute("aria-valuemax"), "100");
  const box = await control.boundingBox();
  assert.ok(box && box.width > 32);
  // Start away from a segment hit area, then move while captured. A click near
  // a segment mark can snap to 25/50/75 rather than the requested 20/40/60/80.
  await p.mouse.move(
    box.x + 8 + (box.width - 16) * 0.13,
    box.y + box.height / 2,
  );
  await p.mouse.down();
  try {
    await p.mouse.move(
      box.x + 8 + ((box.width - 16) * percent) / 100,
      box.y + box.height / 2,
      { steps: 3 },
    );
  } finally {
    await p.mouse.up();
  }
  await pollForm(
    () => control.getAttribute("aria-valuenow"),
    (s) => s === String(percent),
    "Exact rendered slider percentage",
  );
}
const sliderCheck = async (p) => {
  for (const mode of ["twap", "scale"]) {
    await withAdvancedSizing(p, mode, async () => {
      for (const percent of [0, 20, 40, 60, 80, 100]) {
        await dragSlider(p, percent);
        await waitAssertion(
          async () => ({ input: await inputState(p), values: await sides(p) }),
          (s) => assertSliderSizing(s.input, s.values, mode, percent),
          `独立max/mark核对${mode}/${percent}双向数量与DOM金额`,
        );
      }
    });
  }
  return "两模式六百分比，两侧数量/价值与实际DOM估值逐项；0无非零估值；未点击订单按钮";
};
// OK-70477: compare a committed slider quantity to spendable balance, never
// to another derived UI value. A spot draft has one active direction.
export function assertSpotSlider(input, values, price, percent, side) {
  assert.equal(input.ready, true);
  assert.equal(input.symbol, "BTC");
  assert.equal(input.mode, "slider");
  assert.equal(input.percent, percent);
  assert.equal(input.display, `${percent}%`);
  assert.equal(input.decimals, 5);
  assert.equal(input.reference, price);
  assert.equal(values.length, 1);
  const [v] = values;
  assert.equal(v.spot, true);
  assert.equal(v.type, "limit");
  assert.equal(v.orderMode, "standard");
  assert.ok(["BTC", "UBTC"].includes(v.base));
  assert.equal(v.quote, "USDC");
  assert.equal(v.side, side);
  assert.equal(v.mode, "slider");
  assert.equal(v.percent, percent);
  assert.equal(v.unit, "usd");
  assert.equal(v.price, price);
  assert.equal(v.decimals, input.decimals);
  if (!v.balances.length)
    throw new SampleUnavailable("当前方向没有可用现货资产样本");
  assert.equal(v.balances.length, 1, "唯一的当前方向余额");
  const [balance] = v.balances;
  assert.equal(balance.coin, side === "long" ? v.quote : v.base);
  const maximum = expectedSpotMaximum({
    ...balance,
    price,
    side,
    decimals: v.decimals,
  });
  const quantity = expectedAddPercent({
    maximum,
    percent,
    decimals: v.decimals,
  });
  if (quantity === "0") throw new SampleUnavailable("现货余量不足一个数量步长");
  assert.equal(v.quantity, quantity, "现货按限价及未冻结余额计算币数");
  const a = expectedBboAmounts({ quantity, price, leverage: 1 });
  assertBboNumeric(v.value, a.notional, "限价 × 委托币数");
  assert.ok(v.text.includes(a.usdSecondary), "现货按钮美元估值");
}

// BTC SizeInput truncates the reference to five significant figures. Button
// calculations must still use the original tick (e.g. 50000.5, not 50000).
export function assertOrderDraft(
  input,
  values,
  { type, trigger, price, token },
) {
  const mode = trigger ? "trigger" : "standard";
  assert.equal(input.decimals, 5);
  assert.equal(values.length, 2);
  for (const v of values) {
    assert.equal(v.orderMode, mode);
    assert.equal(v.type, type);
    if (v.reduceOnly && mode === "standard")
      throw new SampleUnavailable("普通单需要关闭只减仓的基线");
    assert.equal(v.reduceOnly, false);
    if (trigger) {
      assert.equal(v.trigger, trigger);
      assert.equal(
        v.triggerType,
        type === "limit" ? "triggerLimit" : "triggerMarket",
      );
      if (type === "limit") assert.equal(v.execution, price);
    }
    assert.equal(v.price, type === "market" ? v.mid : price);
  }
  const reference = values[0].price;
  positive(reference);
  assert.equal(
    input.reference,
    /^\d{5,}\.\d+$/u.test(reference) ? reference.split(".")[0] : reference,
  );
  const raw = { ...input, reference };
  if (token) {
    assert.equal(assertManualSizing(raw, values, "token"), token);
  } else {
    assert.equal(input.display, "50%");
    assertSliderSizing(raw, values, mode, 50);
  }
}

async function requireRestorableDraft(p) {
  if (
    (await inputState(p)).mode !== "manual" ||
    (await amount(p).inputValue()).endsWith("%") ||
    (await locator(p, "perps.form.bbo_selector").count())
  )
    throw new SampleUnavailable("请保留可恢复的手输草稿，关闭最优价");
  const tpsl = locator(p, "perps.perp-tpsl-checkbox");
  if (
    (await tpsl.count()) &&
    (await tpsl.evaluate((e) =>
      e.firstElementChild?.getAttribute("aria-checked"),
    )) !== "false"
  )
    throw new SampleUnavailable("切换模式会清空止盈止损，请保留原有草稿");
}
async function enterManualMode(p) {
  // Desktop exits slider mode on focus. The first paste can otherwise land
  // in the previous percentage input handler and silently clear the value.
  await amount(p).focus();
  await pollForm(
    () => inputState(p),
    (s) => s.mode === "manual",
    "手输数量模式",
  );
}
async function fillManualSize(p, token) {
  await enterManualMode(p);
  await amount(p).fill(token);
}
async function checkDraft(p, check, message) {
  await waitAssertion(
    async () => ({ input: await inputState(p), values: await sides(p) }),
    ({ input, values }) => check(input, values),
    message,
  );
}
async function fillPrice(p, label, value) {
  const field = await priceInput(p, label);
  await field.fill(value);
  assert.equal(await field.inputValue(), value);
}
async function spotCheck(p) {
  await requireRestorableDraft(p);
  await restorePair(p, "BTC/USDC");
  return withSizingMode(p, "限价单", async () => {
    await chooseUnit(p, "usd");
    const buy = await locator(p, "perps.perp-long-button").count();
    const sell = await locator(p, "perps.perp-short-button").count();
    assert.equal(buy + sell, 1, "现货单一方向");
    const side = buy ? "long" : "short";
    for (const price of ["30000", "40000", "50000", "62500"]) {
      await fillPrice(p, "价格", price);
      for (const percent of [50, 100]) {
        await dragSlider(p, percent);
        await checkDraft(
          p,
          (i, vs) => assertSpotSlider(i, vs, price, percent, side),
          `现货 ${side} 限价 ${price}，滑块 ${percent}%`,
        );
      }
    }
    return `BTC/USDC ${buy ? "买入" : "卖出"}，四档限价的50%和100%数量、名义金额与按钮估值，未点击下单`;
  });
}
async function triggerCheck(p, slider) {
  await requireRestorableDraft(p);
  await restorePair(p, "BTCUSDC");
  for (const type of ["market", "limit"]) {
    await withSizingMode(
      p,
      type === "market" ? "市价止盈止损" : "限价止盈止损",
      async () => {
        const price = slider ? "50000" : "49000";
        if (type === "limit") await fillPrice(p, "价格", price);
        for (const trigger of slider
          ? ["49000"]
          : ["49000", "49999", "50000", "50001"]) {
          await fillPrice(p, "触发价格", trigger);
          const draft = { type, trigger, price };
          if (slider) {
            await chooseUnit(p, "usd");
            await dragSlider(p, 50);
            await checkDraft(
              p,
              (i, vs) => assertOrderDraft(i, vs, draft),
              `条件单 ${type} 双向滑块数量和估值`,
            );
          }
          await chooseUnit(p, "token");
          const token = slider ? "0.01" : "0.002";
          await fillManualSize(p, token);
          await checkDraft(
            p,
            (i, vs) => assertOrderDraft(i, vs, { ...draft, token }),
            `条件单 ${type} 触发价 ${trigger} 手输 ${token} BTC`,
          );
        }
      },
      "perps.perp-trigger-reduce-only-checkbox",
    );
  }
  return slider
    ? "市价和限价条件单，双向50%按可用保证金计算，再手输0.01000 BTC核对币数与估值"
    : "市价和限价条件单，四档触发价、限价执行价、双向0.002 BTC与估值";
}
async function standardCheck(p) {
  await requireRestorableDraft(p);
  await restorePair(p, "BTCUSDC");
  for (const type of ["market", "limit"]) {
    await withSizingMode(
      p,
      type === "market" ? "市价单" : "限价单",
      async () => {
        await chooseUnit(p, "usd");
        if (type === "limit") await fillPrice(p, "价格", "50000");
        await dragSlider(p, 50);
        await checkDraft(
          p,
          (i, vs) => assertOrderDraft(i, vs, { type, price: "50000" }),
          `普通单 ${type} 50%双向数量和估值`,
        );
      },
    );
  }
  return "普通市价、50000美元限价，双向50%按可开上限和实际价格校验币数与估值";
}
async function advancedCheck(p) {
  for (const mode of ["twap", "scale"]) {
    await withAdvancedSizing(
      p,
      mode,
      async () => {
        await dragSlider(p, 50);
        await checkDraft(
          p,
          (i, vs) => {
            assert.equal(i.display, "50%");
            assert.equal(i.decimals, 5);
            if (mode === "scale") assert.equal(i.reference, "50000");
            assertSliderSizing(i, vs, mode, 50);
          },
          `${mode} 50%双向数量和估值`,
        );
      },
      ["49000", "51000"],
    );
  }
  return "分时、49000至51000美元分段，双向50%总量与估值";
}

export const sizingDefinitions = [
  {
    id: "PERPS-DESKTOP-SIZING-001",
    name: "分时分段滑块与双向估值",
    rows: [
      {
        ids: ["D11-62", "D11-78"],
        name: "两模式六百分比与双向独立数值",
        check: sliderCheck,
      },
      {
        ids: ["D11-179"],
        name: "分段最大数量客户端断言",
        check: sliderCheck,
        complete: false,
        missing:
          "最大值与估值已实现；原预期另含每笔最低额可提交，此脚本不点击订单按钮。",
      },
    ],
  },
  {
    id: "PERPS-DESKTOP-SIZING-002",
    name: "分段三单位换算保持同一数量",
    rows: [
      {
        ids: ["D11-181"],
        name: "参考价100的USD200→币种→成本→USD连续切换",
        check: (p) =>
          withAdvancedSizing(p, "scale", async () => {
            let token;
            for (const unit of ["usd", "token", "margin", "usd"]) {
              await chooseUnit(p, unit);
              const s = await waitAssertion(
                async () => ({
                  input: await inputState(p),
                  values: await sides(p),
                }),
                (x) => assertManualSizing(x.input, x.values, unit),
                "Actual unit and both rendered estimates",
              );
              assert.equal(s.input.reference, "100");
              const q = assertManualSizing(s.input, s.values, unit);
              token ??= q;
              assert.equal(q, token, "Unit switch preserves token quantity");
              if (unit === "usd") assert.equal(s.input.display, "200");
            }
            return "真实单位控件连续切换，数量恒定2BTC/估值200，成本按当前杠杆；未点击预览";
          }),
        complete: false,
        missing:
          "实现使用价格区间参考价，原文标记价措辞仍需对齐，不以不同价格样本自动判完整。",
      },
    ],
  },
  {
    id: "PERPS-DESKTOP-SIZING-003",
    name: "现货限价单百分比与实际可用余额",
    rows: [
      {
        ids: ["D10-78"],
        name: "OK-70477 现货当前方向四档限价与百分比",
        check: spotCheck,
        complete: false,
        missing:
          "仅当前方向的桌面表单，移动端确认与待签数量、挂单和冻结余额不在本脚本执行。",
      },
    ],
  },
  {
    id: "PERPS-DESKTOP-SIZING-004",
    name: "条件单触发价、执行价和双向数量",
    rows: [
      {
        ids: ["D08-53"],
        name: "OK-70478 条件单四档触发价与手输币数",
        check: (p) => triggerCheck(p, false),
        complete: false,
        missing:
          "实时报价下仅核表单，单币报价缺失、等价拦截与提交方向需离线模拟。",
      },
      {
        ids: ["D08-55"],
        name: "OK-70480 条件单滑块转手输与双向估值",
        check: (p) => triggerCheck(p, true),
        complete: false,
        missing: "标记价相对中间价偏移、确认与待签数量对比需离线模拟。",
      },
    ],
  },
  {
    id: "PERPS-DESKTOP-SIZING-005",
    name: "普通单按方向核对可开额度与50%估值",
    rows: [
      {
        ids: ["D15-87"],
        name: "OK-70479 普通市价和限价的双向数量",
        check: standardCheck,
        complete: false,
        missing: "只核对确认前的表单，确认后可开额度变化及待签数量需离线模拟。",
      },
    ],
  },
  {
    id: "PERPS-DESKTOP-SIZING-006",
    name: "分时分段按方向核对可开额度与50%估值",
    rows: [
      {
        ids: ["D11-230"],
        name: "OK-70479 分时和分段的双向总量",
        check: advancedCheck,
        complete: false,
        missing:
          "只核对确认前总量与估值，时长、拆单、额度变化与待签数量需隔离核验。",
      },
    ],
  },
];
export const sizingSuite = createDesktopRowSuite(sizingDefinitions);
