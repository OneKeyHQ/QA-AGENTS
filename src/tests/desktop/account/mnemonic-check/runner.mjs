import {
  connectCDP, dismissOverlays, unlockWalletIfNeeded,
} from '../../../helpers/index.mjs';
import { runPreconditions } from '../../../helpers/preconditions.mjs';
import {
  mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults,
} from '../../../helpers/execution-policy.mjs';

export function createMnemonicModuleRunner(testCases) {
  let preReport = null;

  async function setup(page) {
    await unlockWalletIfNeeded(page);
    await dismissOverlays(page);
    preReport = await runPreconditions(page, testCases.map((testCase) => testCase.id));
    return preReport;
  }

  async function run() {
    const { page } = await connectCDP();
    const pre = await setup(page);
    if (pre.canRun === false) throw new Error('公共前置未通过');

    const results = await runUntilRestoreFailure(testCases, async (testCase) => {
      if (pre.shouldSkip?.(testCase.id)) {
        return { testId: testCase.id, status: 'skipped', reason: '用例前置不满足' };
      }
      try {
        const result = await testCase.fn(page);
        if (mustStopAfterResult(result)) {
          return { ...result, testId: testCase.id, status: 'failed', fatalRestore: true };
        }
        if (!['passed', 'skipped', 'failed'].includes(result?.status)) {
          throw new Error('缺少有效执行结果');
        }
        if (result.status === 'passed' && (
          result.partial
          || !result.steps?.length
          || result.steps.some((step) => step.status !== 'passed')
        )) {
          throw new Error('步骤与通过状态不一致');
        }
        return { ...result, testId: testCase.id };
      } catch (error) {
        return {
          testId: testCase.id,
          status: 'failed',
          fatalRestore: Boolean(error?.fatalRestore),
          error: redactExecutionText(error?.message ?? String(error)),
        };
      }
    });

    const summary = summarizeCaseResults(results, testCases.length);
    for (const result of results) {
      console.log(result.testId, result.status, result.error ?? result.reason ?? '');
    }
    console.log(summary);
    return { ...summary, results };
  }

  return { setup, run };
}
