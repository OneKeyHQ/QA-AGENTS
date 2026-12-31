// Market Detail Tests (Desktop) — MARKET-DETAIL-001 ~ MARKET-DETAIL-019
// 四份 Jira Test 共用本脚本，编号不合并：
// OK-50686 主流币详情页、OK-52085 股票代币详情页、OK-25296 普通代币详情页、OK-23705 风险代币检测。
// 覆盖映射见 src/tests/shared/market/desktop-detail.mjs。K-071 独立前置、K-607 按明细汇总。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { redactExecutionText } from '../../helpers/execution-policy.mjs';
import { desktopDetail } from '../../shared/market/desktop-detail.mjs';
import { createDesktopMarketModule } from '../../shared/market/desktop-suite.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-detail');
const testCases = desktopDetail(SCREENSHOT_DIR)
  .map(([n, name, fn]) => ({ id: `MARKET-DETAIL-${n}`, name: `Market-详情页-${name}`, fn }));

const suite = createDesktopMarketModule({
  displayName: '详情页',
  testCases,
  screenshotDir: SCREENSHOT_DIR,
  summaryFile: 'market-detail-summary.json',
  missingIdsError: 'Market 详情页用例编号不存在或重复',
  setupFailedError: 'Market 详情页公共前置未通过',
});

export const displayName = suite.displayName;
export { testCases };
export const setup = suite.setup;
export const run = suite.run;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
