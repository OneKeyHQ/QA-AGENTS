// D15-155/171. Use existing native long positions only, never touch submission.
import assert from "node:assert/strict";
import { locator, typeInput } from "../../helpers/perps-ui.mjs";
import { SampleUnavailable } from "./desktop-row-suite.mjs";
import { snapshotFinancialState } from "./order-observation.mjs";
import { readFillSnapshot } from "./fill-snapshot.mjs";
import { projectReactAll } from "./react-projection.mjs";
import { closeDialog, pollForm } from "./non-order-ui.mjs";
import { expectedPositionTp } from "./position-tpsl-evidence.mjs";
import { markRestoreFailure } from "./runtime.mjs";
import { recordBeforeRestore } from "./restore-diagnostics.mjs";

// The two sticky table halves can scroll independently. Bind the exact visible
// label to its committed position row and action column before opening it.
export function positionAction(fiber, element) {
  let action,
    editable = false;
  for (let f = fiber; f; f = f.return) {
    const p = f.memoizedProps;
    if (typeof p?.onPress === "function" || typeof p?.onClick === "function") editable = true;
    if (typeof p?.onClosePosition === "function" && !p.mockedPosition) action = "close";
    if (typeof p?.onSetTpsl === "function" && p.coin && !p.mockedPosition) action = "tp";
    const pos = p?.mockedPosition?.activePosition?.position;
    if (pos && editable && action) {
      return {
        action,
        label: element.innerText.trim(),
        coin: pos.coin,
        size: String(pos.szi),
        entry: String(pos.entryPx),
        liquidation: pos.liquidationPx,
      };
    }
  }
  return null;
}

async function withPositionDialog(page, coin, label, check) {
  await locator(page, "perps.position.tab").click();
  const before = await snapshotFinancialState(page);
  const pos = before.positions.find((v) => v.coin === coin && Number(v.size) > 0);
  if (!pos) throw new SampleUnavailable(`需已有 ${coin} 多仓，不自动开仓`);
  const d = page.getByRole("dialog").filter({ visible: true });
  assert.equal(await d.count(), 0);
  const fills = await readFillSnapshot(before.account);
  const targets = page.getByText(label, { exact: true }).filter({ visible: true });
  const actions = await projectReactAll(targets, positionAction);
  const matches = actions.flatMap((v, i) =>
    v?.coin === coin && v.label === label && v.action === (label === "--/--" ? "tp" : "close")
      ? [i]
      : [],
  );
  if (!matches.length)
    throw new SampleUnavailable(
      `需要可见的 ${coin} 持仓行入口 ${label}，不改持仓按钮设置或现有止盈止损`,
    );
  assert.equal(matches.length, 1, "入口必须唯一");
  const index = matches[0],
    sample = actions[index];
  assert.equal(sample.size, pos.size);
  assert.equal(sample.entry, pos.entry);
  const target = targets.nth(index);
  const handle = await target.elementHandle();
  let primary;
  try {
    assert.deepEqual(await projectReactAll(target, positionAction), [sample]);
    assert.ok(await target.evaluate((el, pinned) => el === pinned, handle));
    await handle.click();
    await d.waitFor({ state: "visible" });
    assert.ok(await d.getByText(coin, { exact: true }).count(), "弹窗资产必须匹配持仓");
    assert.deepEqual(await snapshotFinancialState(page), before);
    return await check(d, sample, before.account);
  } catch (e) {
    primary = e;
    await recordBeforeRestore(page, "position-dialog", e);
    throw e;
  } finally {
    try {
      await closeDialog(page);
      assert.equal(await d.count(), 0);
      assert.deepEqual(await snapshotFinancialState(page), before, "取消后账户、仓位和委托不变");
      assert.deepEqual(await readFillSnapshot(before.account), fills, "取消后无新增成交");
    } catch (err) {
      throw markRestoreFailure(primary, err, "关闭持仓预览并复核账户、仓位、委托和成交");
    } finally {
      await handle.dispose().catch(() => {});
    }
  }
}

// Read prices and visible text in the same render. Do not infer a market
// execution price from the mark price, from another ticker, or from PnL.
export function projectPreview(fiber, input) {
  function slider(node) {
    const p = node.memoizedProps;
    if (p?.segments === 4 && p.min === 0 && p.max === 100 && p.showBubble) return p.value;
    for (let child = node.child; child; child = child.sibling) {
      const value = slider(child);
      if (value !== undefined) return value;
    }
  }
  for (let f = fiber; f; f = f.return) {
    const p = f.memoizedProps;
    if (!p?.expectedAccountAddress || !p.onClose) continue;
    const coin = p.position?.coin ?? p.coin;
    if (!coin) continue;
    let mid;
    for (let h = f.memoizedState; h; h = h.next) {
      const tuple = h.memoizedState;
      if (!Array.isArray(tuple)) continue;
      const [value, deps] = tuple;
      if (p.position && deps?.[1] === coin && deps[0]?.[coin]) mid = deps[0][coin];
      if (!p.position && value && Object.hasOwn(value, "midFormattedByDecimals")) mid = value.mid;
    }
    return {
      coin,
      account: p.expectedAccountAddress.toLowerCase(),
      slider: p.position ? slider(f) : undefined,
      mid,
      value: input.value,
      text: input.closest('[role="dialog"]').innerText,
    };
  }
  throw Error("持仓弹窗未绑定到可核对的账户与市场");
}

async function readPreview(d, input, coin, account) {
  const [state] = await projectReactAll(input, projectPreview);
  assert.ok(
    state && state.account === account && state.coin === coin,
    "预览账户和持仓币种必须匹配",
  );
  delete state.account;
  const confirm = locator(d, "perps.perp-processed-value-btn");
  const guarded = await locator(d, "perps.perp-is-disabled-btn").count();
  assert.equal((await confirm.count()) + guarded, 1, "确认按钮或账户门禁必须唯一");
  if (!guarded) {
    assert.equal((await confirm.innerText()).trim(), "确认订单");
    state.disabled =
      (await confirm.isDisabled()) || (await confirm.getAttribute("aria-disabled")) === "true";
  }
  return state;
}

export function halfBtc(size) {
  const [whole, frac = ""] = size.split(".");
  if (!/^\d+(?:\.\d+)?$/u.test(size) || /[1-9]/u.test(frac.slice(5))) return null;
  const ticks = BigInt(whole + frac.slice(0, 5).padEnd(5, "0"));
  if (!ticks || ticks % 2n) return null;
  const amount = String(ticks / 2n).padStart(6, "0");
  return (amount.slice(0, -5) + "." + amount.slice(-5)).replace(/\.?0+$/u, "");
}

export function assertCloseSnapshot(state, value, entry, exit) {
  const { slider, disabled, text } = state;
  const positive = Number(value) > 0;
  assert.equal(state.value, value, "平仓数量必须与输入完全一致");
  assert.equal(slider, positive ? 50 : 0, "平仓滑杆");
  const line = text.match(/预期利润[ \t]*(?:\r?\n)?[ \t]*([^\r\n]*)/u)?.[1]?.trim();
  const profit = line === "确认订单" ? "" : line ?? "";
  if (value === "") {
    // If the entire row disappears, a stale detached dollar value is still
    // visible to the user. Reject such values as well as labeled nonzero PnL.
    if (!profit) assert.doesNotMatch(text, /\$[\d.,]*[1-9]|NaN|Infinity|\d+\s*USD\b/u);
    assert.ok(
      ["", "--", "$0.00", "-$0.00"].includes(profit),
      `清空平仓数量后不应显示非零预期利润，实际 ${profit}`,
    );
  } else {
    const expected = positive
      ? expectedPositionTp({ entry, exit, size: value, leverage: "1" }).profit
      : "$0.00";
    // The UI determines the sign before rounding a loss smaller than half a cent.
    const roundedLoss = positive && Number(exit) < Number(entry) && expected === "$0.00";
    assert.equal(roundedLoss && profit === "-$0.00" ? "$0.00" : profit, expected, "平仓预期利润与独立计算不符");
  }
  if (disabled !== undefined) assert.equal(disabled, !positive, "确认按钮状态");
  return `${value || "空框"} / ${slider}% / ${profit || "隐藏"} / ${disabled === undefined ? "门禁" : disabled ? "禁用" : "可确认"}`;
}

export async function checkClosePreview(page, type) {
  assert.ok(["market", "limit"].includes(type));
  const limit = type === "limit",
    label = limit ? "限价" : "市价";
  return withPositionDialog(page, "BTC", label, async (d, sample, account) => {
    const half = halfBtc(sample.size);
    if (!half) throw new SampleUnavailable("BTC 仓位不能按 0.00001 BTC 步长精确减半");
    await d.getByText(label + "单", { exact: true }).waitFor({ state: "visible" });
    const inputs = locator(d, "perps.perp-input");
    assert.equal(await inputs.count(), limit ? 2 : 1);
    const input = inputs.last();
    const price =
      Number(sample.entry) === 48000
        ? "50000"
        : String(Math.ceil(Math.max(Number(sample.entry), Number(sample.liquidation || 0)) * 1.05));
    if (limit) await typeInput(inputs.first(), price);
    const evidence = [];
    let guarded = false,
      meaningful = true;
    for (const value of [half, "", "0", half]) {
      if (value === "") {
        await input.press("End");
        for (let i = half.length; i > 0; i--) {
          await input.press("Backspace");
          assert.equal(await input.inputValue(), half.slice(0, i - 1));
        }
      } else await typeInput(input, value);
      const state = await pollForm(
        () => readPreview(d, input, "BTC", account),
        (s) => s.slider === (value === half ? 50 : 0),
        "等待平仓滑杆同步输入",
      );
      if (limit) assert.equal(await inputs.first().inputValue(), price);
      const exit = limit ? price : state.mid;
      if (!Number(exit)) throw new SampleUnavailable("当前 BTC 无可独立核对的中间价");
      guarded ||= state.disabled === undefined;
      const detail = assertCloseSnapshot(state, value, sample.entry, exit);
      if (value === "") {
        const full = expectedPositionTp({
          entry: sample.entry,
          exit,
          size: sample.size,
          leverage: "1",
        });
        meaningful = full.profit !== "$0.00";
      }
      evidence.push(`${label} ${exit} → ${detail}`);
    }
    const result = `BTC ${sample.size}，开仓价 ${sample.entry}；${evidence.join("；")}`;
    if (guarded) throw new SampleUnavailable(result + "；账户门禁替换确认按钮，未启用交易");
    if (!meaningful)
      throw new SampleUnavailable(result + "；整仓盈亏舍入为零，无法区分整仓回填与清零");
    return result;
  });
}

export function assertTpSnapshot(state, trigger) {
  assert.ok(Number(state.mid) > 0 && Number.isFinite(Number(state.mid)), "需有效 ETH 中间价");
  const invalid = Number(trigger) <= Number(state.mid);
  assert.equal(state.value, trigger, "止盈触发价保留");
  assert.equal(state.text.includes("止盈触发价格必须高于中间价"), invalid, "止盈方向提示");
  assert.equal(state.disabled, invalid, "止盈确认按钮状态");
  return `中间价 ${state.mid} / 止盈 ${trigger} / ${invalid ? "方向错误且禁用" : "可确认"}`;
}

// Mid prices can be half a tick. Keep both neighbours testable then, without
// rounding the midpoint into an equality case that did not actually occur.
export function ethTrigger(mid, delta) {
  const ticks = Number(mid) * 10;
  if (!Number.isFinite(ticks) || ticks <= 10000 || ticks >= 99999)
    throw new SampleUnavailable("需相邻两档均为 0.1 USD 的 ETH 中间价");
  if (!delta && !Number.isInteger(ticks)) return null;
  const base = delta < 0 ? Math.ceil(ticks) : Math.floor(ticks);
  return String((base + delta) / 10);
}

export async function checkPositionTp(page) {
  return withPositionDialog(page, "ETH", "--/--", async (d, sample, account) => {
    const tp = locator(page, "perps.chart_order.tp_price");
    const sl = locator(page, "perps.chart_order.sl_price");
    await tp.waitFor({ state: "visible" });
    assert.equal(await tp.inputValue(), "");
    assert.equal(await sl.inputValue(), "");
    const read = () => readPreview(d, tp, sample.coin, account);
    const evidence = [];
    let equalityChecked = false;
    for (const delta of [-1, 0, 1]) {
      const { mid, disabled } = await read();
      if (disabled === undefined) throw new SampleUnavailable("账户门禁替换确认按钮，不启用交易");
      const trigger = ethTrigger(mid, delta);
      if (trigger === null) continue;
      await typeInput(tp, trigger);
      const state = await read();
      if (state.disabled === undefined)
        throw new SampleUnavailable("输入后出现账户门禁，不启用交易");
      if (Number(state.mid) !== Number(mid))
        throw new SampleUnavailable(`输入时 ETH 行情从 ${mid} 变至 ${state.mid}，不判临界值通过`);
      assert.equal(await sl.inputValue(), "");
      evidence.push(assertTpSnapshot(state, trigger));
      equalityChecked ||= delta === 0;
    }
    if (!equalityChecked)
      throw new SampleUnavailable(evidence.join("；") + "；中间价介于两档之间，无法输入相等值");
    return evidence.join("；");
  });
}
