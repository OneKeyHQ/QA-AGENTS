// Market Chart Tests (Desktop) — MARKET-CHART-001 ~ MARKET-CHART-012
// 2026-07-16_Market-自研图表.md §1–6、§8，2026-08-04_Market-图表设置.md §1–5。§7 前往日期 / 时间范围及 §9–12 人工项未接入。
// 简易/专业、普通代币/主流币/股票、原生指标与设置。不切换 TradingView。
// K-071 独立前置、K-607 按明细汇总。

import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { connectPlatform, assertStrictTargetPage } from '../../helpers/platform-session.mjs';
import { runPreconditions } from '../../helpers/preconditions.mjs';
import { mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults } from '../../helpers/execution-policy.mjs';
import { unlockSearchWalletIfNeeded } from '../../shared/utility/universal-search-platform.mjs';
import { desktopChart } from '../../shared/market/desktop-chart.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-chart');
let _preReport = null;

export const displayName = '图表';

export const testCases = desktopChart(SCREENSHOT_DIR)
  .map(([n, name, fn]) => ({ id: `MARKET-CHART-${n}`, name: `Market-图表-${name}`, fn }));

export async function setup(page, selected = testCases) {
  _preReport = null;
  await assertStrictTargetPage(page, 'desktop');
  await unlockSearchWalletIfNeeded(page);
  _preReport = await runPreconditions(page, selected.map(tc => tc.id));
  return _preReport;
}

export async function run(ids = []) {
  const casesToRun = ids.length ? ids.map(id => testCases.find(tc => tc.id === id)) : testCases;
  if (casesToRun.includes(undefined) || new Set(ids).size !== ids.length) {
    throw new Error('Market 图表用例编号不存在或重复');
  }
  const { page } = await connectPlatform('desktop', { strictTarget: true });
  const pre = await setup(page, casesToRun);
  if (!pre.canRun) throw new Error('Market 图表公共前置未通过');
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const results = await runUntilRestoreFailure(casesToRun, async tc => {
    const start = Date.now();
    console.log(`[${tc.id}] ${tc.name}`);
    let result;
    try {
      result = pre.shouldSkip(tc.id) ? { status: 'skipped', reason: '用例前置不满足' } : await tc.fn(page);
      if (mustStopAfterResult(result)) {
        result = { ...result, status: 'failed', fatalRestore: true };
      } else if (!['passed', 'skipped', 'failed'].includes(result?.status) ||
        (result.status === 'passed' && (result.partial || !result.steps?.length ||
          result.steps.some(step => step.status !== 'passed')))) {
        result = { ...result, status: 'failed', error: '用例状态与步骤不一致' };
      }
    } catch (err) {
      result = { status: 'failed', fatalRestore: true, error: redactExecutionText(err.message) };
    }
    const record = { ...result, testId: tc.id, duration: Date.now() - start, timestamp: new Date().toISOString() };
    writeFileSync(resolve(RESULTS_DIR, `${tc.id}.json`), JSON.stringify(record, null, 2));
    return record;
  });
  const summary = summarizeCaseResults(results, casesToRun.length);
  const report = { ...summary, timestamp: new Date().toISOString(), results };
  writeFileSync(resolve(RESULTS_DIR, 'market-chart-summary.json'), JSON.stringify(report, null, 2));
  console.log(summary);
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
