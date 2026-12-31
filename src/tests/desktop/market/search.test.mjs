// Market Search Tests (Desktop) — MARKET-SEARCH-001 ~ MARKET-SEARCH-008
// 2026-01-21_Market-搜索功能测试.md: Desktop 宽屏冒烟，覆盖映射见 src/tests/shared/market/desktop-search.mjs。
// K-071 独立前置、K-168 导入不执行、K-607 按明细汇总。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { redactExecutionText } from '../../helpers/execution-policy.mjs';
import { desktopSearch } from '../../shared/market/desktop-search.mjs';
import { createDesktopMarketModule } from '../../shared/market/desktop-suite.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-search');
const testCases = desktopSearch(SCREENSHOT_DIR)
  .map(([n, name, fn]) => ({ id: `MARKET-SEARCH-${n}`, name: `Market-搜索-${name}冒烟`, fn }));

const suite = createDesktopMarketModule({
  displayName: '搜索',
  testCases,
  screenshotDir: SCREENSHOT_DIR,
  summaryFile: 'market-search-summary.json',
  missingIdsError: 'Market 搜索用例编号不存在或重复',
  setupFailedError: 'Market 搜索公共前置未通过',
});

export const displayName = suite.displayName;
export { testCases };
export const setup = suite.setup;
export const run = suite.run;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
