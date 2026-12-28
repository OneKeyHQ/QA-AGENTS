import test from "node:test";
import assert from "node:assert/strict";
import { loadAgenticCatalog } from "../agentic-catalog.mjs";
import {
  halfBtc,
  assertCloseSnapshot,
  assertTpSnapshot,
  positionAction,
  projectPreview,
  ethTrigger,
} from "../position-dialog-preview.mjs";

function closeState(value, profit, patch = {}) {
  const positive = Number(value) > 0;
  return {
    value,
    slider: positive ? 50 : 0,
    disabled: !positive,
    text: "仓位\n0.01 BTC\n开仓价格\n48000\n预期利润\n" + profit + "\n确认订单",
    ...patch,
  };
}

test("OK-70485 仅选可用 BTC 步长精确减半的已有多仓", () => {
  assert.equal(halfBtc("0.010"), "0.005");
  assert.equal(halfBtc("0.00002"), "0.00001");
  assert.equal(halfBtc("20.000000"), "10");
  for (const size of ["0", "-0.01", "0.00001", "0.000002", "not-a-size"])
    assert.equal(halfBtc(size), null);
});

test("OK-70485 半仓、清空、输入零和重新输入各自核对金额、滑杆和确认状态", () => {
  for (const [value, profit] of [
    ["0.005", "$10.00"],
    ["", "--"],
    ["0", "$0.00"],
    ["0.005", "$10.00"],
  ])
    assertCloseSnapshot(closeState(value, profit), value, "48000", "50000");
  assertCloseSnapshot(closeState("0.005", "-$10.00"), "0.005", "48000", "46000");
  assertCloseSnapshot(closeState("", "$0.00"), "", "48000", "50000");
  for (const bad of [
    closeState("", "$10.00"),
    closeState("", "$NaN"),
    closeState("", "20 USD"),
    closeState("", "$0.00abc"),
    closeState("", "$20.00"),
    closeState("", "-$20.00"),
    closeState("", "$0.00", { slider: 50 }),
    closeState("", "--", { disabled: false }),
    closeState("", "$20.00", { disabled: undefined }),
    closeState("0", "$20.00"),
    closeState("0", "--"),
    closeState("0.005", "$20.00"),
    closeState("0.005", "$10.00", { disabled: true }),
  ])
    assert.throws(() => assertCloseSnapshot(bad, bad.value, "48000", "50000"));
});

test("OK-70485 微量浮亏可显示负零，非零利润和正收益误报负号仍失败", () => {
  const check = (profit, exit) =>
    assertCloseSnapshot(closeState("0.00001", profit), "0.00001", "50000", exit);
  check("-$0.00", "49990");
  check("$0.00", "49990");
  assert.throws(() => check("-$0.01", "49990"));
  assert.throws(() => check("-$0.00", "50010"));
});

test("OK-70486 多仓止盈必须严格高于中间价，缺价不能充当有效行情", () => {
  assert.deepEqual(
    [-1, 0, 1].map((d) => ethTrigger("1840", d)),
    ["1839.9", "1840", "1840.1"],
  );
  assert.deepEqual(
    [-1, 0, 1].map((d) => ethTrigger("1840.05", d)),
    ["1840", null, "1840.1"],
  );
  const trigger = "1840",
    text = "止盈触发价格必须高于中间价";
  for (const mid of ["1850", "1840.1", "1840", "1839.9"]) {
    const disabled = mid !== "1839.9";
    const state = { mid, value: trigger, disabled, text: disabled ? text : "" };
    assertTpSnapshot(state, trigger);
    assert.throws(() => assertTpSnapshot({ ...state, disabled: !disabled }, trigger));
    assert.throws(() => assertTpSnapshot({ ...state, text: disabled ? "" : text }, trigger));
    assert.throws(() => assertTpSnapshot({ ...state, value: "" }, trigger));
  }
  for (const mid of [undefined, "0", "NaN"]) {
    assert.throws(() =>
      assertTpSnapshot({ value: trigger, mid, disabled: false, text: "" }, trigger),
    );
  }
});

test("同名市价标签只能命中持仓动作列，禁用的止盈入口不能触发", () => {
  const never = () => assert.fail("仅读取已提交的组件属性");
  const position = { coin: "BTC", szi: "0.01", entryPx: "48000" };
  const row = { memoizedProps: { mockedPosition: { activePosition: { position } } } };
  const actions = { memoizedProps: { onClosePosition: never }, return: row };
  const tp = { memoizedProps: { coin: "BTC", onSetTpsl: never }, return: row };
  const button = { memoizedProps: { onPress: never }, return: actions };
  const element = { innerText: "市价" };
  assert.equal(positionAction(button, element).action, "close");
  assert.equal(positionAction({ ...button, return: row }, element), null);
  assert.equal(positionAction(tp, { innerText: "--/--" }), null);
  assert.equal(positionAction({ ...button, return: tp }, { innerText: "--/--" }).action, "tp");
});

test("平仓和止盈按同一次渲染的本币行情核对，平仓读实际滑杆值", () => {
  const base = { onClose() {}, expectedAccountAddress: "0xA" };
  const input = { value: "0.005", closest: () => ({ innerText: "预期利润\n$10.00" }) };
  const form = {
    memoizedProps: { ...base, position: { coin: "BTC" } },
    memoizedState: { memoizedState: ["50000", [{ BTC: "50000", ETH: "1840" }, "BTC"]] },
    child: { memoizedProps: { value: 50, segments: 4, max: 100, min: 0, showBubble: true } },
  };
  const state = projectPreview(form, input);
  assert.equal(state.mid, "50000");
  assertCloseSnapshot(state, input.value, "48000", state.mid);
  const tpsl = {
    memoizedProps: { ...base, coin: "ETH" },
    memoizedState: { memoizedState: [{ mid: "1840.1", midFormattedByDecimals: "1840.1" }, []] },
  };
  assert.equal(projectPreview(tpsl, input).mid, "1840.1");
  assert.throws(() => projectPreview({ memoizedProps: {} }, input));
});

test("新增预览只进入账户范围，独立可选且不将部分场景计作整行通过", async () => {
  const modules = ["position-boundaries", "tpsl-preview-boundaries"];
  const ids = [
    "PERPS-DESKTOP-POSITION-003__D15-155",
    "PERPS-DESKTOP-POSITION-004__D15-155",
    "PERPS-DESKTOP-TPSL-PREVIEW-002__D15-171",
  ];
  const { tasks } = await loadAgenticCatalog(null, { modules, scope: "account", skills: ids });
  assert.deepEqual(tasks.map((t) => t.id).sort(), ids);
  assert.ok(
    tasks.every(
      (t) => typeof t.run === "function" && t.permission === "account" && !t.complete && t.missing,
    ),
  );
  const { excluded } = await loadAgenticCatalog(null, { modules, scope: "public" });
  assert.deepEqual(
    excluded
      .filter((t) => ids.includes(t.id))
      .map((t) => t.id)
      .sort(),
    ids,
  );
});
