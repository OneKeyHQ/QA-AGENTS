import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RESULTS_DIR } from '../../helpers/constants.mjs';
import {
  markRestoreFailure, mustStopAfterResult, runUntilRestoreFailure, summarizeCaseResults,
} from '../../helpers/execution-policy.mjs';
import { installNoEvalSafeEvaluate } from '../../helpers/no-eval-cdp.mjs';
import { assertStrictTargetPage, connectPlatform } from '../../helpers/platform-session.mjs';
import { assertNoSearchApproval } from './universal-search-platform.mjs';

const summaryFiles = {
  desktop: 'universal-search-summary.json',
  web: 'web-universal-search-summary.json',
  extension: 'ext-universal-search-summary.json',
};

function normalizeCaseResult(result) {
  const fatalRestore = mustStopAfterResult(result);
  const partial = Boolean(result?.partial || result?.status === 'partial');
  if (fatalRestore || result?.status === 'failed') return { ...result, status: 'failed', fatalRestore, partial };
  if (partial || result?.status === 'skipped') return { ...result, status: 'skipped', partial };
  if (result?.status === 'passed') return result;
  return { status: 'failed', error: 'Search case did not return a valid result' };
}

export async function runUniversalSearch({
  platform, testCases, setup, resultsDir = RESULTS_DIR, connect = connectPlatform,
  summaryFile = summaryFiles[platform],
}, args = []) {
  const [filter] = args;
  const selected = args.length ? testCases.filter(tc => tc.id === filter) : testCases;
  if (args.length > 1 || !selected.length) {
    const error = 'Pass a single registered Universal Search case ID or omit the filter';
    console.error(error);
    return { status: 'error', error };
  }

  mkdirSync(resultsDir, { recursive: true });
  const persist = (file, result) => writeFileSync(resolve(resultsDir, file), JSON.stringify(result, null, 2));
  const { page } = await connect(platform, { strictTarget: true });
  await assertStrictTargetPage(page, platform);
  if (platform === 'extension') await installNoEvalSafeEvaluate(page);
  await assertNoSearchApproval(page);
  await setup(page);

  const results = await runUntilRestoreFailure(selected, async ({ id, name, fn }) => {
    const start = Date.now();
    console.log(`\n[${id}] ${name}`);
    let result;
    try {
      await assertStrictTargetPage(page, platform);
      await assertNoSearchApproval(page);
      result = normalizeCaseResult(await fn(page));
    } catch (error) {
      result = { status: 'failed', error: error?.message ?? String(error), stack: error?.stack, fatalRestore: Boolean(error?.fatalRestore) };
    } finally {
      try {
        await assertStrictTargetPage(page, platform);
        await assertNoSearchApproval(page);
      } catch (error) {
        result = markRestoreFailure(result, error, '恢复平台目标');
      }
    }
    const record = { ...result, testId: id, duration: Date.now() - start, timestamp: new Date().toISOString() };
    persist(`${id}.json`, record);
    console.log(`>> ${id}: ${record.status.toUpperCase()}${record.error ? ` — ${record.error}` : ''}`);
    return record;
  });

  const summary = summarizeCaseResults(results, selected.length);
  const partial = results.some(result => result.partial) || (summary.passed > 0 && summary.skipped > 0);
  const report = { ...summary, partial, timestamp: new Date().toISOString(), results };
  persist(summaryFile, report);
  console.log(`\n${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped, ${summary.notRun} not run`);
  return report;
}

export function runUniversalSearchAsMain(moduleUrl, run) {
  if (!process.argv[1] || pathToFileURL(resolve(process.argv[1])).href !== moduleUrl) return;
  run(process.argv.slice(2)).then(result => process.exit(result.status === 'passed' ? 0 : 1))
    .catch(error => {
      console.error('Universal Search could not run:', error.message);
      process.exit(2);
    });
}
