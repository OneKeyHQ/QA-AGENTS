// Market Chart Tests (Desktop) — MARKET-CHART-001 ~ MARKET-CHART-012
// 2026-07-16_Market-自研图表.md §1–6、§8，2026-08-04_Market-图表设置.md §1–5。§7 前往日期 / 时间范围及 §9–12 人工项未接入。
// 简易/专业、普通代币/主流币/股票、原生指标与设置。不切换 TradingView。
// K-071 独立前置、K-607 按明细汇总。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { redactExecutionText } from '../../helpers/execution-policy.mjs';
import { desktopChart } from '../../shared/market/desktop-chart.mjs';
import { createDesktopMarketModule } from '../../shared/market/desktop-suite.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-chart');
const testCases = desktopChart(SCREENSHOT_DIR)
  .map(([n, name, fn]) => ({ id: `MARKET-CHART-${n}`, name: `Market-图表-${name}`, fn }));

const suite = createDesktopMarketModule({
  displayName: '图表',
  testCases,
  screenshotDir: SCREENSHOT_DIR,
  summaryFile: 'market-chart-summary.json',
  missingIdsError: 'Market 图表用例编号不存在或重复',
  setupFailedError: 'Market 图表公共前置未通过',
});

export const displayName = suite.displayName;
export { testCases };
export const setup = suite.setup;
export const run = suite.run;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
