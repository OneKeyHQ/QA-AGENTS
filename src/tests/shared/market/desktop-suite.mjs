// Desktop Market 首页 / 搜索 / 收藏 / 详情页 / 图表共用 CLI 与 Dashboard 入口。
// 保留各模块原有错误文案、结果文件和 K-168 导入不执行约定。

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RESULTS_DIR } from '../../helpers/index.mjs';
import { connectPlatform, assertStrictTargetPage } from '../../helpers/platform-session.mjs';
import { runPreconditions } from '../../helpers/preconditions.mjs';
import { mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults } from '../../helpers/execution-policy.mjs';
import { unlockSearchWalletIfNeeded } from '../utility/universal-search-platform.mjs';

export function createDesktopMarketModule({
  displayName, testCases, screenshotDir, summaryFile, missingIdsError, setupFailedError,
}) {
  async function setup(page, selected = testCases) {
    await assertStrictTargetPage(page, 'desktop');
    await unlockSearchWalletIfNeeded(page);
    return runPreconditions(page, selected.map(tc => tc.id));
  }

  async function run(ids = []) {
    const casesToRun = ids.length ? ids.map(id => testCases.find(tc => tc.id === id)) : testCases;
    if (casesToRun.includes(undefined) || new Set(ids).size !== ids.length) {
      throw new Error(missingIdsError);
    }
    const { page } = await connectPlatform('desktop', { strictTarget: true });
    const pre = await setup(page, casesToRun);
    if (!pre.canRun) throw new Error(setupFailedError);
    mkdirSync(screenshotDir, { recursive: true });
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
        result = { ...err.caseResult, status: 'failed', fatalRestore: true, error: redactExecutionText(err.message) };
      }
      const record = { ...result, testId: tc.id, duration: Date.now() - start, timestamp: new Date().toISOString() };
      writeFileSync(resolve(RESULTS_DIR, `${tc.id}.json`), JSON.stringify(record, null, 2));
      return record;
    });
    const summary = summarizeCaseResults(results, casesToRun.length);
    const report = { ...summary, timestamp: new Date().toISOString(), results };
    writeFileSync(resolve(RESULTS_DIR, summaryFile), JSON.stringify(report, null, 2));
    console.log(summary);
    return report;
  }

  return { displayName, testCases, setup, run };
}
