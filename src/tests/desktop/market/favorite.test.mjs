// Market Favorite Tests (Desktop) — MARKET-FAV-001 ~ MARKET-FAV-007
// 2026-01-21_Market-Token收藏取消收藏.md: Desktop 宽屏冒烟，覆盖映射见 src/tests/shared/market/desktop-favorite.mjs。
// K-071 独立前置、K-168 导入不执行、K-607 按明细汇总。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { redactExecutionText } from '../../helpers/execution-policy.mjs';
import { desktopFavorite } from '../../shared/market/desktop-favorite.mjs';
import { createDesktopMarketModule } from '../../shared/market/desktop-suite.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-favorite');
const testCases = desktopFavorite(SCREENSHOT_DIR)
  .map(([n, name, fn]) => ({ id: `MARKET-FAV-${n}`, name: `Market-收藏-${name}冒烟`, fn }));

const suite = createDesktopMarketModule({
  displayName: '收藏',
  testCases,
  screenshotDir: SCREENSHOT_DIR,
  summaryFile: 'market-favorite-summary.json',
  missingIdsError: 'Market 收藏用例编号不存在或重复',
  setupFailedError: 'Market 收藏公共前置未通过',
});

export const displayName = suite.displayName;
export { testCases };
export const setup = suite.setup;
export const run = suite.run;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
