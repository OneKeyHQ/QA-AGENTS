// D20 手动用例：docs/qa/testcases/cases/perps/2026-10-28_Perps-Native存取款.md
// Desktop Native funds: navigate, search, edit and inspect only. Never submit.
// D20 §1/2/4/5; dependent multi-account/quote-failure facets remain explicit.
import assert from "node:assert/strict";
import { locator } from "../../helpers/perps-ui.mjs";
import { unlockWalletIfNeeded } from "../../helpers/index.mjs";
import {
  createDesktopRowSuite,
  SampleUnavailable,
} from "./desktop-row-suite.mjs";
import { pollForm, closePop } from "./non-order-ui.mjs";
import { markRestoreFailure, waitForEvidence } from "./runtime.mjs";
import { projectReactAll } from "./react-projection.mjs";
import { currentInfoTab } from "./info-tab.mjs";
import { assertLedgerView, ledgerTableProjection } from "./account-history-oracle.mjs";
import { normalizeDecimal } from "./minimum-toast.mjs";
import {
  coversExchangeBoundary,
  fundsAmountProjection,
  isAmountSwitch,
  isArbitrumUsdc,
  manualDepositAmount,
  withdrawBoundary,
} from "./funds-amount-evidence.mjs";
const dialogs = (p) => p.getByRole("dialog").filter({ visible: true });
const row = (ids, name, check, extra = {}) => ({
  ids: ids.split(","),
  name,
  check,
  ...extra,
});
// The retained page also has perp-btn. Scope to the current top funds dialog.
const submit = (p) => locator(dialogs(p).last(), "perps.funds.submit");
const input = (p) =>
  dialogs(p)
    .last()
    .getByPlaceholder("0", { exact: true })
    .filter({ visible: true });
async function closeTop(p) {
  const top = dialogs(p).last();
  const handle = await top.elementHandle();
  assert.ok(handle);
  const button = top
    .locator(
      '[data-testid="dialog-header-close"], [data-testid="nav-header-close"]',
    )
    .filter({ visible: true });
  assert.equal(await button.count(), 1, "Unique top-dialog close");
  await button.click();
  await p.waitForFunction(
    (e) => !e.isConnected || !e.getBoundingClientRect().width,
    handle,
    { timeout: 10000 },
  );
}
export async function closeFunds(p) {
  await closePop(p);
  for (let i = 0; i < 4 && (await dialogs(p).count()); i++) await closeTop(p);
  assert.equal(
    await dialogs(p).count(),
    0,
    "No funds/portfolio overlay remains",
  );
}
export async function openFunds(p, action) {
  await unlockWalletIfNeeded(p);
  assert.equal(await dialogs(p).count(), 0, "Clean funds entry");
  await locator(p, "perps.perp-portfolio-button").click();
  await dialogs(p).waitFor({ state: "visible" });
  const portfolioActions = locator(p, "perps.perp-portfolio-buttons-btn");
  if (await portfolioActions.count())
    await portfolioActions.filter({ hasText: action }).click();
  else if (
    action === "存款" &&
    (await locator(p, "perps.perp-deposit-button").count())
  )
    await locator(p, "perps.perp-deposit-button").click();
  else
    throw new SampleUnavailable(
      `${action}入口不可用；当前账户无投资组合资金操作区`,
    );
  await unlockWalletIfNeeded(p);
  let methodChooser = false;
  if (action === "存款") {
    const method = dialogs(p)
      .last()
      .getByText(/^从 .+ 转入$/u)
      .filter({ visible: true });
    // The feature config can intentionally bypass this chooser. Wait for either
    // real branch, never treat a chain-receive address as a wallet form.
    await pollForm(
      async () => ({
        method: await method.count(),
        form: await locator(p, "perps.funds.token_selector").count(),
      }),
      (x) => x.method === 1 || x.form === 1,
      "Deposit method or Native form",
    );
    if (await method.count()) {
      methodChooser = true;
      await method.click();
      await unlockWalletIfNeeded(p);
    }
    await locator(p, "perps.funds.token_selector").waitFor({
      state: "visible",
    });
  } else
    await locator(dialogs(p).last(), "perps.funds.withdraw_network")
      .filter({ hasText: /^至 /u })
      .waitFor({ state: "visible" });
  assert.equal(await input(p).count(), 1, "One visible amount field");
  assert.equal(await submit(p).count(), 1, "One current funds submit control");
  return { methodChooser };
}
export async function accountFingerprint(p) {
  const text = await locator(p, "perps.account.boundary").innerText();
  const id = text.match(/0x[\da-f]+(?:\.\.\.|…)[\da-f]+/iu)?.[0];
  assert.ok(id, "Readable account identity required");
  return id.toLowerCase();
}
async function withFunds(p, action, check) {
  const account = await accountFingerprint(p);
  try {
    return await check(await openFunds(p, action));
  } finally {
    try {
      await closeFunds(p);
      assert.equal(
        await accountFingerprint(p),
        account,
        "Funds inspection preserves selected account",
      );
    } catch (e) {
      throw markRestoreFailure(null, e, "关闭资金表单并回读原账户");
    }
  }
}
async function assertDisabled(p) {
  const state = await submit(p).getAttribute("aria-disabled");
  assert.equal(state, "true", "Invalid funds amount cannot submit");
}
async function typeValid(p, text) {
  await input(p).fill(text);
  assert.equal(await input(p).inputValue(), text);
}
async function assertMalformed(p, precision) {
  for (const raw of [
    "-1",
    "+1",
    "abc",
    "NaN",
    "Infinity",
    "1e3",
    "1,000",
    "😀",
    "1 2",
    `1.${"1".repeat(precision + 1)}`,
  ]) {
    await typeValid(p, "0");
    await input(p).fill(raw);
    assert.equal(
      await input(p).inputValue(),
      "0",
      `Reject ${JSON.stringify(raw)}`,
    );
    await assertDisabled(p);
  }
  for (const raw of ["", "0", "0.00"]) {
    await typeValid(p, raw);
    await input(p).press("Tab");
    await assertDisabled(p);
  }
}
async function readAmount(p, action) {
  const views = await projectReactAll(input(p), fundsAmountProjection);
  assert.equal(views.length, 1, "当前表单只有一个金额输入框");
  assert.equal(views[0]?.action, action, "金额必须来自当前资金操作");
  return views[0];
}
async function depositSample(p) {
  const { token, unit, reversible } = await readAmount(p, "deposit");
  if (!token || !reversible || !token.price || token.balance == null)
    throw new SampleUnavailable("当前存款资产、可用余额、报价或单位切换不可用");
  if (token.network === "evm--42161" && token.symbol === "USDC" && !token.contract)
    throw new SampleUnavailable("缺少 Arbitrum USDC 合约，不能区分直充与兑换入金");
  assert.equal(unit, "USD", "默认美元输入");
  return token;
}
async function switchAmount(p, to) {
  const candidates = dialogs(p).last()
    .getByText(to === "USDC" ? /^[\d,.]+\s*USDC$/u : /^\$\s*[\d,.]+$/u)
    .filter({ visible: true });
  const matches = await projectReactAll(candidates, isAmountSwitch);
  assert.equal(matches.filter(Boolean).length, 1, "只能点击金额下方的单位切换行");
  const target = candidates.nth(matches.indexOf(true));
  const handle = await target.elementHandle();
  try {
    assert.deepEqual(await projectReactAll(target, isAmountSwitch), [true]);
    assert.ok(await target.evaluate((el, pinned) => el === pinned, handle));
    await handle.click();
  } finally {
    await handle.dispose();
  }
  await pollForm(async () => (await readAmount(p, "deposit")).unit, (unit) => unit === to, "切换到 " + to);
}
export async function checkDepositMax(p) {
  const token = await depositSample(p);
  if (!isArbitrumUsdc(token) || normalizeDecimal(String(token.balance)) !== "5")
    throw new SampleUnavailable("F08 需要当前 Arbitrum 原生 USDC 精确余额 5，不切换资产或账户");
  assert.equal(token.decimals, 6);
  assert.equal(token.symbol, "USDC");
  const card = locator(dialogs(p).last(), "perps.funds.token_selector");
  assert.match(await card.innerText(), /USDC\s*Arbitrum\s*5(?:\.0+)?\s*USDC/iu);
  const manual = manualDepositAmount(token.price);
  if (!(Number(manual) > 0 && Number(manual) < 5))
    throw new SampleUnavailable("当前币价下手输 4.99 美元无法形成有效的低于最低额对照");
  const max = locator(dialogs(p).last(), "perps.funds.token_max");
  const verify = async (unit, expected) => {
    const view = await readAmount(p, "deposit");
    if (view.token?.price !== token.price || view.token?.balance !== token.balance)
      throw new SampleUnavailable("价格或余额变化，无法在相同条件下对照最大和手输");
    assert.deepEqual(view.token, token, "保持同一资产");
    assert.equal(view.unit, unit);
    assert.equal(view.convertedUnit, unit === "USD" ? "USDC" : "$");
    if (unit === "USD") assert.match(view.amount, /^\d+(?:\.\d{1,2})?$/u, "美元输入使用两位以内小数");
    const quantity = unit === "USD" ? view.converted : view.amount;
    assert.equal(normalizeDecimal(quantity), expected, unit + " 模式实际可转 USDC 数量");
    const below = expected !== "5";
    await pollForm(async () => ({
      minimum: (await dialogs(p).last().innerText()).match(/最低存款金额为[^\n]*/u)?.[0],
      disabled: await submit(p).isDisabled(),
      button: (await submit(p).innerText()).trim(),
    }), (v) => v.disabled === below && v.button === "存款" &&
      (below ? /^最低存款金额为\s*5(?:\.0+)?\s*USDC$/u.test(v.minimum) : !v.minimum),
    unit + " " + expected + " USDC 的最低额提示及存款按钮");
  };
  await max.click();
  await verify("USD", "5");
  await switchAmount(p, "USDC");
  await verify("USDC", "5");
  await typeValid(p, "4.999999");
  await verify("USDC", "4.999999");
  await max.click();
  await verify("USDC", "5");
  await switchAmount(p, "USD");
  // Clear first so filling the same rendered cents still dispatches a real edit.
  await typeValid(p, "");
  await typeValid(p, "4.99");
  await verify("USD", manual);
  await max.click();
  await verify("USD", "5");
  return "当前单价 " + token.price + "，两种单位最大均 5 USDC；手输 $4.99 得 " +
    manual + " USDC，低于最低额禁用，再点最大恢复；未提交";
}
export async function checkWithdrawMax(p) {
  const dialog = dialogs(p).last();
  const max = locator(dialog, "perps.funds.withdraw_max");
  const network = locator(dialog, "perps.funds.withdraw_network").filter({ hasText: /^至 /u });
  const target = (await network.innerText()).trim();
  if (!/^至 (?:Arbitrum|HyperEVM)$/iu.test(target))
    throw new SampleUnavailable("F06 需要 HyperEVM 或 Arbitrum CCTP 通道，不切换当前配置");
  const ready = await pollForm(async () => ({
    ready: await max.count() === 1 && await max.isEnabled(),
    retry: /重试|观察账户/u.test(await submit(p).innerText()),
  }), (v) => v.ready || v.retry, "提现通道与预留费就绪");
  if (ready.retry) throw new SampleUnavailable("当前提现通道待重试或账户不支持，不点击操作按钮");
  const source = await readAmount(p, "withdraw");
  assert.equal(source.unit, "USDC");
  if (/Arbitrum/iu.test(target) && source.arbitrumRoute !== "cctp")
    throw new SampleUnavailable("当前 Arbitrum 通道不具备已确认的 CCTP 路由");
  if (!source.balance) throw new SampleUnavailable("当前无可提现余额样本");
  assert.ok(source.reserve != null, "最大值可用时需有已匹配的预留费");
  const amounts = withdrawBoundary(source.balance, source.reserve);
  if (Number(amounts.max) < 2) throw new SampleUnavailable("可提上限不足 2 USDC");
  for (const over of [false, true, false]) {
    if (over) await typeValid(p, amounts.over);
    else await max.click();
    const view = await readAmount(p, "withdraw");
    assert.equal((await network.innerText()).trim(), target);
    assert.equal(view.unit, "USDC");
    if (view.balance !== source.balance || view.reserve !== source.reserve ||
        view.arbitrumRoute !== source.arbitrumRoute || !(await max.isEnabled()))
      throw new SampleUnavailable("当前可提余额、通道就绪状态或预留已变化，不能作固定上限对照");
    assert.equal(normalizeDecimal(view.amount), over ? amounts.over : amounts.max);
    if (!over && /最低提现金额为/u.test(await dialog.innerText()))
      throw new SampleUnavailable("当前上限小于含通道费用的最低提现额");
    assert.equal((await submit(p).innerText()).trim(), over ? "余额不足" : "提现");
    assert.equal(await submit(p).isDisabled(), over, "超额一步禁用，重选最大后恢复");
  }
  return target + "，最大值等于可提现余额扣预留后向下取六位；超额 0.000001 USDC 被拦截，重选最大恢复，未提交";
}
async function checkAccountHistory(p) {
  await locator(p, "perps.account.history_tab").click();
  await pollForm(() => currentInfoTab(p), (tab) => tab === "Account", "账户历史标签已激活");
  const table = locator(p, "perps.position.table_body")
    .or(locator(p, "perps.history.empty_state"));
  const view = await waitForEvidence(
    async () => {
      const matching = (await projectReactAll(table, ledgerTableProjection)).filter(Boolean);
      assert.ok(matching.length <= 1, "账户历史应只有一个可见表格");
      return matching[0] ?? null;
    },
    (state) => state && (!state.loading || state.error || state.empty),
    "账户历史 60 秒仍未结束加载或缺少有效表格",
    { timeout: 60000, interval: 500 },
  );
  const result = assertLedgerView(view);
  assert.equal(await currentInfoTab(p), "Account");
  if (result === "error") return "加载结束，原页显示失败提示和重试入口，未点击";
  return result === "empty"
    ? "当前账户加载结束并显示空态，未观察到首次查询超时"
    : `账户历史 ${view.count} 条，当前页 ${view.rendered} 条逐笔匹配，无重复哈希`;
}
export const fundsDefinitions = [
  {
    id: "PERPS-DESKTOP-FUNDS-001",
    name: "Desktop 钱包存款 §1 入口与资产搜索",
    rows: [
      row(
        "D20-21",
        "方式选择与当前账户钱包存款表单",
        (p) =>
          withFunds(p, "存款", async (state) => {
            assert.ok(
              state.methodChooser,
              "Configured deposit must show method selection",
            );
            assert.match(
              await locator(p, "perps.funds.token_selector").innerText(),
              /[A-Za-z]/u,
            );
            assert.equal(await input(p).inputValue(), "");
            return "先选择从当前钱包转入，再进入资产/金额表单，关闭后当前账户不变";
          }),
        {
          complete: false,
          missing:
            "金额区所属账户已按入口上下文核对；尚未独立读取链上来源地址和产品内部账号ID",
        },
      ),
      row(
        "D20-26",
        "按币名/网络大小写及首尾空格搜索、无结果和清空",
        (p) =>
          withFunds(p, "存款", async () => {
            await locator(p, "perps.funds.token_selector").click();
            const items = locator(p, "perps.funds.token_row");
            await items.first().waitFor({ state: "visible" });
            const search = dialogs(p)
              .last()
              .getByPlaceholder(/^(搜索代币|Search tokens)$/u)
              .filter({ visible: true });
            assert.equal(await search.count(), 1, "One asset-list search");
            const names = async () =>
              items.evaluateAll((es) =>
                es.map((e) =>
                  e.innerText
                    .split("\n")
                    .map((v) => v.trim())
                    .filter(Boolean)
                    .slice(0, 2),
                ),
              );
            const original = await names();
            assert.ok(original.length > 0);
            const keyword = original[0][0];
            assert.match(keyword, /^[A-Za-z0-9]+$/u);
            const sets = [];
            for (const q of [
              keyword.toLowerCase(),
              keyword.toUpperCase(),
              `  ${keyword}  `,
            ]) {
              await search.fill(q);
              await pollForm(
                () => items.count(),
                (n) => n > 0,
                "Asset results",
              );
              sets.push(await names());
            }
            assert.deepEqual(sets[0], sets[1]);
            assert.deepEqual(sets[1], sets[2]);
            await search.fill("qa-no-asset-abcdef123456");
            await pollForm(
              () => items.count(),
              (n) => n === 0,
              "Empty asset search",
            );
            assert.match(
              await dialogs(p).last().innerText(),
              /未找到|没有结果|No results/u,
            );
            await search.fill("");
            await pollForm(
              () => items.count(),
              (n) => n === original.length,
              "Clear search",
            );
            assert.deepEqual(await names(), original);
            return `当前${original.length}项，${keyword}大小写/空白一致，无结果与清空独立核对`;
          }),
        {
          complete: false,
          missing:
            "目前不切换资产；网络搜索、同名其他网络的合约/余额联动仍需真实资产原始数据对账",
        },
      ),
    ],
  },
  {
    id: "PERPS-DESKTOP-FUNDS-002",
    name: "Desktop 钱包存款 §2 金额输入边界",
    rows: [
      row(
        "D20-42",
        "默认美元两位精度、空零及非法值",
        (p) =>
          withFunds(p, "存款", async () => {
            await assertMalformed(p, 2);
            return "空/零禁止提交；负数、非数、科学计数及超2位美元精度逐项拒绝；未触发确认或签名";
          }),
        {
          complete: false,
          missing:
            "尚需切换代币单位及最终确认金额对账；本用例只检查提交前输入层",
        },
      ),
      row(
        "D20-39",
        "OK-70482 F08 原生 USDC 余额恰好 5，双单位最大值、手输与恢复",
        (p) => withFunds(p, "存款", () => checkDepositMax(p)),
        {
          complete: false,
          missing: "仅当前价格、余额和提交前表单；未检查 ETH 手续费、固定三档价格、移动端 100% 和最终确认金额",
        },
      ),
      row(
        "D20-40",
        "兑换入金美元最低额4.99/5/5.01的提示与按钮",
        (p) =>
          withFunds(p, "存款", async () => {
            const token = await depositSample(p);
            if (isArbitrumUsdc(token))
              throw new SampleUnavailable("原生 USDC 直充按币数检查；美元最低额需要兑换入金资产");
            if (!coversExchangeBoundary(token))
              throw new SampleUnavailable("兑换入金资产余额不足 5.01 美元，余额不足与最低额提示会重叠");
            await typeValid(p, "4.99");
            await input(p).press("Tab");
            await assertDisabled(p);
            assert.match(
              await dialogs(p).last().innerText(),
              /最[小低].*(?:存款|存入)|(?:存款|存入).*最[小低]/u,
            );
            for (const amount of ["5", "5.01"]) {
              await typeValid(p, amount);
              await input(p).press("Tab");
              assert.equal(await input(p).inputValue(), amount);
              await pollForm(async () => /最低存款金额为/u.test(await dialogs(p).last().innerText()),
                (below) => !below, "达到美元下限后最低额提示应清除");
            }
            return "4.99 显示最低额错误且禁用，5/5.01 保留输入并清除最低额提示，未验证报价放行";
          }),
        {
          complete: false,
          missing:
            "当前手续费、报价放行及各兑换入金资产的完整对照需额外样本",
        },
      ),
    ],
  },
  {
    id: "PERPS-DESKTOP-FUNDS-004",
    name: "Desktop 提现 §4 网络及金额校验",
    rows: [
      row(
        "D20-66",
        "目标网络入口、实际开放选项与当前选中项",
        (p) =>
          withFunds(p, "提现", async () => {
            const trigger = locator(
              dialogs(p).last(),
              "perps.funds.withdraw_network",
            ).filter({ hasText: /^至 /u });
            const current = (await trigger.innerText()).trim();
            assert.ok(current.length > 0);
            await trigger.click();
            const panel = locator(p, "perps.overlay.popover");
            await panel.waitFor({ state: "visible" });
            const labels = (await panel.innerText())
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean);
            assert.ok(
              labels.length >= 1 && labels.length <= 7,
              "Configured target networks only",
            );
            assert.equal(new Set(labels).size, labels.length);
            assert.ok(
              labels.some((v) => current.includes(v)),
              "Current destination belongs to available networks",
            );
            await closePop(p);
            return JSON.stringify({ current, labels });
          }),
        {
          complete: false,
          missing:
            "当前只验证开放选项及选中值；尚未逐网络切换并对照地址、通道和费用，不能按六网络已验证计数",
        },
      ),
      row(
        "D20-69",
        "OK-70481 F06 提交前可提上限、超额一步及重选最大",
        (p) => withFunds(p, "提现", () => checkWithdrawMax(p)),
        {
          complete: false,
          missing: "只核对当前账户和通道的表单；D20-82/83 的提交后余额变化与待签请求由离线测试验证",
        },
      ),
      row(
        "D20-70",
        "空、零、负值、六位精度及超余额",
        (p) =>
          withFunds(p, "提现", async () => {
            await assertMalformed(p, 6);
            await typeValid(p, "999999999");
            await input(p).press("Tab");
            await assertDisabled(p);
            assert.match(
              await dialogs(p).last().innerText(),
              /余额不足|Insufficient/u,
            );
            await typeValid(p, "0");
            await input(p).press("Tab");
            assert.doesNotMatch(
              await dialogs(p).last().innerText(),
              /NaN|Infinity/u,
            );
            return "超余额禁止提交；非法、超6位精度拒绝，空/零禁用，修正后无非有限数";
          }),
        {
          complete: false,
          missing:
            "需余额足够账户进一步确认修正为有效金额后错误解除及最终确认金额；没有点击提交",
        },
      ),
    ],
  },
  {
    id: "PERPS-DESKTOP-FUNDS-005",
    name: "Desktop 账户历史 §5 加载结果与去重",
    rows: [
      row(
        "D20-90,D20-91",
        "OK-70488 账户历史持续加载、失败提示与空态互斥",
        checkAccountHistory,
        {
          complete: false,
          missing: "只读现有账户，未注入首次超时、空增量、原页重试或完整快照",
        },
      ),
    ],
  },
];
export const fundsBoundarySuite = createDesktopRowSuite(fundsDefinitions);
