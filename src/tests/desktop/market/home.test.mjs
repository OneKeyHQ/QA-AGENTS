// Market Home Tests (Desktop) — MARKET-HOME-001 ~ MARKET-HOME-009
// 2026-01-21_Market-首页测试.md §1–5、§7–8: Desktop 宽屏冒烟，覆盖映射见三个共享模块文件头。
// K-071 独立前置、K-168 导入不执行、K-607 按明细汇总。

import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, screenshot, RESULTS_DIR } from '../../helpers/index.mjs';
import { connectPlatform, assertStrictTargetPage } from '../../helpers/platform-session.mjs';
import { runPreconditions } from '../../helpers/preconditions.mjs';
import { mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults } from '../../helpers/execution-policy.mjs';
import { unlockSearchWalletIfNeeded } from '../../shared/utility/universal-search-platform.mjs';
import { desktopHomeSmoke } from '../../shared/market/desktop-home.mjs';
import { desktopHomeActions } from '../../shared/market/desktop-home-actions.mjs';
import { desktopHomeFeatured } from '../../shared/market/desktop-home-featured.mjs';
import { MarketPage } from '../../helpers/pages/index.mjs';
import { openSearchModal } from '../../helpers/components.mjs';
import { createMarketHomeTests } from '../../shared/market/home.mjs';
import { marketLabelAliases, marketTabLabels } from '../../shared/market/market-tabs.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'market-home');
let _preReport = null;

// ── Platform-specific Navigation ─────────────────────────────

const _marketPageCache = { page: null, mp: null };
function getMarketPage(page) {
  if (_marketPageCache.page !== page) {
    _marketPageCache.mp = new MarketPage(page);
    _marketPageCache.page = page;
  }
  return _marketPageCache.mp;
}

async function goToMarket(page) {
  await getMarketPage(page).navigate();
}

const triggerSearch = (page) => openSearchModal(page);

/** Click a main tab — Desktop layout: main tabs are at y~155-180. */
async function clickMainTab(page, tab) {
  const labels = marketTabLabels(tab);
  const ok = await page.evaluate((names) => {
    for (const sp of document.querySelectorAll('span')) {
      if (!names.includes((sp.textContent || '').trim())) continue;
      const r = sp.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.y > 135 && r.y < 210) {
        sp.click();
        return true;
      }
    }
    return false;
  }, labels);
  if (!ok) throw new Error(`Cannot click main tab: ${tab}`);
  await sleep(1500);
}

/** Click a filter chip — Desktop layout: chips can sit beside or below main tabs. */
async function clickFilterChip(page, label) {
  const labels = marketLabelAliases(label);
  const ok = await page.evaluate((names) => {
    const nodes = document.querySelectorAll('span, div, button');
    for (const el of nodes) {
      const text = (el.textContent || '').trim();
      if (!names.includes(text)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.y > 155 && r.y < 290) {
        el.scrollIntoView({ inline: 'center', block: 'nearest' });
        el.click();
        return true;
      }
    }
    return false;
  }, labels);
  if (!ok) throw new Error(`Cannot click filter chip: ${label}`);
  await sleep(1200);
}

// ── Test Cases (from shared module) ──────────────────────────

export const displayName = '首页';

const { testCases } = createMarketHomeTests({
  prefix: 'MARKET-HOME',
  homeSmoke: { ...desktopHomeSmoke(SCREENSHOT_DIR), ...desktopHomeActions(SCREENSHOT_DIR), ...desktopHomeFeatured(SCREENSHOT_DIR) },
  namePrefix: '',
  goToMarket,
  triggerSearch,
  clickMainTab,
  clickFilterChip,
  screenshotOnFail: (p, n) => screenshot(p, SCREENSHOT_DIR, n),
});

export { testCases };

export async function setup(page, selected = testCases) {
  _preReport = null;
  await assertStrictTargetPage(page, 'desktop');
  await unlockSearchWalletIfNeeded(page);
  _preReport = await runPreconditions(page, selected.map(tc => tc.id));
  return _preReport;
}

// ── Main (CLI Runner) ────────────────────────────────────────

export async function run(ids = []) {
  const casesToRun = ids.length ? ids.map(id => testCases.find(tc => tc.id === id)) : testCases;
  if (casesToRun.includes(undefined) || new Set(ids).size !== ids.length) {
    throw new Error('Market 首页用例编号不存在或重复');
  }
  const { page } = await connectPlatform('desktop', { strictTarget: true });
  const pre = await setup(page, casesToRun);
  if (!pre.canRun) throw new Error('Market 首页公共前置未通过');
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
  writeFileSync(resolve(RESULTS_DIR, 'market-home-summary.json'), JSON.stringify(report, null, 2));
  console.log(summary);
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(summary => process.exit(summary.status === 'passed' ? 0 : 1))
    .catch(error => { console.error(redactExecutionText(error.message)); process.exit(1); });
}
