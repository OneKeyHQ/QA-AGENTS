// Market Home Tests (Desktop) — MARKET-HOME-001 ~ MARKET-HOME-009
// 2026-01-21_Market-首页测试.md §1–5、§7–8: Desktop 宽屏冒烟，覆盖映射见三个共享模块文件头。
// K-071 独立前置、K-168 导入不执行、K-607 按明细汇总。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { redactExecutionText } from '../../helpers/execution-policy.mjs';
import { desktopHomeSmoke } from '../../shared/market/desktop-home.mjs';
import { desktopHomeActions } from '../../shared/market/desktop-home-actions.mjs';
import { desktopHomeFeatured } from '../../shared/market/desktop-home-featured.mjs';
import { createDesktopMarketModule } from '../../shared/market/desktop-suite.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-home');
const { layout, tabs } = desktopHomeSmoke(SCREENSHOT_DIR);
const { trending, filters, sorting, details, favorite } = desktopHomeActions(SCREENSHOT_DIR);
const { highlights, banners } = desktopHomeFeatured(SCREENSHOT_DIR);
const testCases = [
  ['001', '入口与布局', layout],
  ['002', '主标签切换', tabs],
  ['003', '热门时间与网络筛选', trending],
  ['004', '二级筛选切换', filters],
  ['005', '列表排序与滚动分页', sorting],
  ['006', '详情跳转与返回', details],
  ['007', '收藏与取消收藏同步', favorite],
  ['008', '市场热点', highlights],
  ['009', '板块列表', banners],
].map(([n, name, fn]) => ({ id: `MARKET-HOME-${n}`, name: `Market-首页-${name}冒烟`, fn }));

const suite = createDesktopMarketModule({
  displayName: '首页',
  testCases,
  screenshotDir: SCREENSHOT_DIR,
  summaryFile: 'market-home-summary.json',
  missingIdsError: 'Market 首页用例编号不存在或重复',
  setupFailedError: 'Market 首页公共前置未通过',
});

export const displayName = suite.displayName;
export { testCases };
export const setup = suite.setup;
export const run = suite.run;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
