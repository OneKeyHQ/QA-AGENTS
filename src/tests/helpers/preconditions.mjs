// Generic precondition framework — reads shared/preconditions.json
// and probes live UI to determine which tests can run.
//
// Usage:
//   import { runPreconditions } from '../helpers/preconditions.mjs';
//   const pre = await runPreconditions(page, ['SEARCH-001', 'SEARCH-002', ...]);
//   if (!pre.canRun) { return; }
//   if (pre.shouldSkip('SEARCH-002')) { /* skip */ }
//   // Use pre.probeData for dynamic assertions

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sleep } from './constants.mjs';
import { unlockWalletIfNeeded } from './navigation.mjs';
import {searchPairs,pairPopover,openPairs,closePairs,clickPairTab,locator} from './perps-ui.mjs';
import {snapshotSelectorPreferences,restoreSelectorPreferences} from '../shared/perps/selector-preferences.mjs';
import {waitForEvidence as pollForm} from '../shared/perps/runtime.mjs';
import {projectReactAll} from '../shared/perps/react-projection.mjs';
import {projectSelectorStringStates} from '../shared/perps/search-evidence.mjs';

const PRECONDITIONS_PATH = resolve(import.meta.dirname, '../../../shared/preconditions.json');

function loadPreconditionsDB() {
  const raw = readFileSync(PRECONDITIONS_PATH, 'utf-8');
  return JSON.parse(raw);
}

/**
 * Match test IDs against a pattern like "COSMOS-*" or exact "SEARCH-001".
 */
function matchesTestId(pattern, testId) {
  if (pattern.endsWith('*')) {
    return testId.startsWith(pattern.slice(0, -1));
  }
  return pattern === testId;
}

function isRelevant(requiredBy, testIds) {
  if (!requiredBy || !testIds) return true;
  return requiredBy.some(pat => testIds.some(id => matchesTestId(pat, id)));
}

// ── Main Entry ──────────────────────────────────────────────

/**
 * Run all relevant precondition checks for the given test IDs.
 * @param {import('playwright-core').Page} page
 * @param {string[]} testIds — test IDs about to run (e.g. ['SEARCH-001', 'SEARCH-002'])
 * @returns {{ canRun, warnings, skipped, probeData, shouldSkip(id), report }}
 */
export async function runPreconditions(page, testIds = []) {
  const db = loadPreconditionsDB();
  const needsPicker = isRelevant(getAllRequiredBy(db.data.search?.probes ?? []),testIds) ||
    isRelevant(db.data.sections?.required_by ?? [],testIds);
  if(!needsPicker)return checkPreconditions(page,testIds);
  // Search probes must own their context, not inherit a stale category/query.
  const wasOpen=await pairPopover(page).count()>0;
  const query=wasOpen?await pairPopover(page).locator('input').inputValue():'';
  const before=await snapshotSelectorPreferences(page);
  try {
    await openPairs(page);
    await searchPairs(page,'');
    await clickPairTab(page,'永续合约');
    await locator(page,'perps.selector.secondary_tabs').getByText('全部',{exact:true}).click();
    await pollForm(()=>snapshotSelectorPreferences(page),s=>s.primary==='永续合约'&&s.secondary==='全部','Search prerequisite scope');
    return await checkPreconditions(page,testIds);
  } finally {
    try {
      await restoreSelectorPreferences(page,before);
      await searchPairs(page,query);
      if(!wasOpen)await closePairs(page);
    } catch(error) {error.fatalRestore=true;throw error;}
  }
}

async function checkPreconditions(page, testIds = []) {
  const db = loadPreconditionsDB();
  const warnings = [];
  const skipped = new Set();
  const probeData = {};
  let canRun = true;

  console.log('\n' + '─'.repeat(60));
  console.log('  PRECONDITION CHECK');
  console.log('─'.repeat(60));

  // 1. CDP connection
  try {
    const title = await page.title();
    console.log(`  [OK] CDP 连接正常 — "${title}"`);
  } catch {
    console.log('  [BLOCK] CDP 连接失败');
    canRun = false;
    return buildResult(false, warnings, skipped, probeData);
  }

  // 2. Wallet unlocked
  if (db.environment.wallet.unlocked) {
    try {
      await unlockWalletIfNeeded(page);
      console.log('  [OK] 钱包已解锁');
    } catch (e) {
      console.log(`  [BLOCK] 解锁异常: ${e.message}`);
      return buildResult(false, warnings, skipped, probeData);
    }
  }

  // 3. Network reachable
  if (db.environment.network.reachable) {
    const netOk = await page.evaluate(async () => {
      try {
        await fetch('https://www.google.com/favicon.ico', { mode: 'no-cors', signal: AbortSignal.timeout(5000) });
        return true;
      } catch { return false; }
    });
    if (!netOk) {
      console.log('  [WARN] 网络不通，后台数据依赖的用例可能失败');
      warnings.push({ check: 'network', level: 'warn', message: '网络不通' });
    } else {
      console.log('  [OK] 网络连通');
    }
  }

  // 4. Search probes (if relevant tests are in the list)
  if (db.data.search && isRelevant(getAllRequiredBy(db.data.search.probes), testIds)) {
    console.log('\n  Search probes:');
    for (const probe of db.data.search.probes) {
      if (!isRelevant(probe.required_by, testIds)) continue;

      const tokens = await probeSearch(page, probe.query, probe.expected_tokens);
      probeData[`search_${probe.query}`] = tokens;

      const hasExpected = probe.expected_tokens.some(t => tokens.includes(t));
      if (hasExpected) {
        console.log(`    [OK] "${probe.query}" → ${tokens.join(', ')}`);
      } else {
        const msg = `${probe.message}（实际: ${tokens.join(', ') || '无结果'}）`;
        console.log(`    [WARN] "${probe.query}" → ${msg}`);
        warnings.push({ check: `search_${probe.query}`, level: 'warn', message: msg });
        if (probe.on_fail === 'skip') {
          for (const tid of probe.required_by) {
            testIds.filter(id => matchesTestId(tid, id)).forEach(id => skipped.add(id));
          }
        }
      }
    }
  }

  // 5. Section tabs (if relevant)
  if (db.data.sections && isRelevant(db.data.sections.required_by, testIds)) {
    console.log('\n  Section tabs:');
    const tabs = await probeSectionTabs(page);
    probeData.sectionTabs = tabs;

    const expected = db.data.sections.expected_tabs;
    const missing = expected.filter(t => !tabs.includes(t));
    if (missing.length === 0) {
      console.log(`    [OK] 全部 ${tabs.length} 个版块 tab 存在`);
    } else {
      console.log(`    [WARN] 缺少版块: ${missing.join(', ')}`);
      warnings.push({ check: 'sections', level: 'warn', message: `缺少版块: ${missing.join(', ')}` });
    }

    // Probe token counts per section
    if (db.data.sections.token_expectations) {
      for (const [tabName, expectation] of Object.entries(db.data.sections.token_expectations)) {
        if (!tabs.includes(tabName)) continue;
        if (!isRelevant(expectation.required_by, testIds)) continue;

        const tokens = await probeSectionTokens(page, tabName);
        probeData[`section_${tabName}`] = tokens;

        if (tokens.length < (expectation.min_count || 0)) {
          const msg = `版块「${tabName}」代币数 ${tokens.length} < 最低要求 ${expectation.min_count}`;
          console.log(`    [WARN] ${msg}`);
          warnings.push({ check: `section_${tabName}`, level: 'warn', message: msg });
        } else {
          const preview = tokens.length > 4 ? tokens.slice(0, 4).join(', ') + `... (${tokens.length})` : tokens.join(', ');
          console.log(`    [OK] ${tabName}: ${preview}`);
        }

        if (expectation.expected_tokens) {
          const found = expectation.expected_tokens.filter(t => tokens.includes(t));
          if (found.length < expectation.expected_tokens.length) {
            const missingTokens = expectation.expected_tokens.filter(t => !tokens.includes(t));
            console.log(`    [WARN] ${tabName} 缺少代币: ${missingTokens.join(', ')}`);
            warnings.push({ check: `section_${tabName}_tokens`, level: 'warn',
              message: `${tabName} 缺少: ${missingTokens.join(', ')}` });
          }
        }
      }
    }
  }

  // 6. Balance checks (soft — just log)
  if (db.data.balances && isRelevant(getAllRequiredBy(db.data.balances.requirements), testIds)) {
    console.log('\n  Balance requirements:');
    const relevant = db.data.balances.requirements.filter(r => isRelevant(r.required_by, testIds));
    for (const req of relevant) {
      console.log(`    [INFO] ${req.account} 需要 ${req.min} ${req.token} (${req.network}) — 不足时 fallback`);
    }
  }

  // 7. Referral check
  if (db.data.referral && isRelevant(db.data.referral.required_by, testIds)) {
    const cardVisible = await page.evaluate(() => {
      const text = document.body?.textContent || '';
      return text.includes('推荐计划') || text.includes('Referral');
    });
    if (!cardVisible) {
      console.log('  [WARN] 推荐计划卡片不可见（可能已绑定），REFER-001 将跳过');
      warnings.push({ check: 'referral', level: 'warn', message: db.data.referral.message });
      for (const tid of db.data.referral.required_by) {
        testIds.filter(id => matchesTestId(tid, id)).forEach(id => skipped.add(id));
      }
    }
  }

  // Summary
  const runnableCount = testIds.length - skipped.size;
  if (skipped.size > 0) {
    console.log(`\n  Skipped: ${[...skipped].join(', ')}`);
  }
  if (warnings.length > 0) {
    console.log(`  Warnings: ${warnings.length}`);
  }
  console.log(`\n  ${canRun ? `READY — ${runnableCount}/${testIds.length} tests runnable` : 'BLOCKED — cannot run'}`);
  console.log('─'.repeat(60) + '\n');

  return buildResult(canRun, warnings, skipped, probeData);
}

// ── Step Tracker with precondition-aware assertions ──────────

/**
 * Enhanced step tracker that auto-downgrades assertions to 'skipped'
 * when the data dependency was flagged in precondition warnings.
 */
export function createTracker(testId, preReport) {
  const steps = [];
  const errors = [];
  const skippedSteps = [];
  const isTestSkipped = preReport?.shouldSkip(testId);

  return {
    steps, errors, skippedSteps,

    /**
     * @param {string} name — step description
     * @param {'passed'|'failed'} status
     * @param {string} detail
     * @param {{ dataKey?: string }} opts — dataKey links to a precondition check.
     *   If that check warned, 'failed' → 'skipped' automatically.
     */
    add(name, status, detail = '', opts = {}) {
      let finalStatus = status;

      if (status === 'failed' && opts.dataKey && preReport) {
        const warned = preReport.warnings?.some(w =>
          w.message?.includes(opts.dataKey) || w.check?.includes(opts.dataKey)
        );
        if (warned) {
          finalStatus = 'skipped';
          skippedSteps.push(name);
          detail = `数据「${opts.dataKey}」前置不可用 — ${detail}`;
        }
      }

      if (finalStatus === 'passed' && /^SKIP:/.test(detail)) finalStatus = 'skipped';
      steps.push({ name, status: finalStatus, detail, time: new Date().toISOString() });
      const icon = finalStatus === 'passed' ? 'OK' : finalStatus === 'skipped' ? 'SKIP' : 'FAIL';
      console.log(`  [${icon}] ${name}${detail ? ' — ' + detail : ''}`);
      if (finalStatus === 'failed') errors.push(`${name}: ${detail}`);
    },

    result() {
      const skipped = steps.filter(s => s.status === 'skipped').length;
      const status = errors.length ? 'failed'
        : isTestSkipped || skipped || !steps.length ? 'skipped' : 'passed';
      return { status, partial: skipped > 0 && steps.some(s => s.status === 'passed'), steps, errors, skippedSteps };
    },
  };
}

// ── Internal helpers ────────────────────────────────────────

function buildResult(canRun, warnings, skipped, probeData) {
  const skippedArr = [...skipped];
  return {
    canRun,
    warnings,
    skipped: skippedArr,
    probeData,
    shouldSkip: (id) => skipped.has ? skipped.has(id) : skippedArr.includes(id),
    report: { canRun, warnings, skipped: skippedArr, probeData, timestamp: new Date().toISOString() },
  };
}

function getAllRequiredBy(items) {
  if (!items) return [];
  return items.flatMap(i => i.required_by || []);
}

async function probeSearch(page,query,expected) {
  await searchPairs(page,query);
  const tokens=await pollForm(async()=>{
    const [strings]=await projectReactAll(pairPopover(page).locator('input'),projectSelectorStringStates);
    const tokens=await getVisibleTokens(page);
    const empty=await pairPopover(page).getByText('未找到匹配的代币',{exact:true}).count()>0;
    return {committed:strings.includes(query.trim().slice(0,64)),tokens,empty};
  },s=>s.committed&&(s.empty||expected.some(t=>s.tokens.includes(t))),`Search prerequisite committed results ${query}`);

  await searchPairs(page,'');
  return tokens.tokens;
}

async function probeSectionTabs(page) {
  return page.evaluate(() => {
    const pops = document.querySelectorAll('[data-testid="TMPopover-ScrollView"]');
    let pop = null;
    for (const p of pops) { if (p.getBoundingClientRect().width > 0 && p.querySelector('input[data-testid*="perp-token-selector-search"]')) { pop = p; break; } }
    if (!pop) return [];
    const tabs = [];
    const known = ['自选','永续合约','加密货币','股票','贵金属','指数','大宗商品','外汇','预上线'];
    for (const sp of pop.querySelectorAll('span')) {
      const t = sp.textContent?.trim();
      if (t && known.includes(t) && sp.getBoundingClientRect().width > 0 && !tabs.includes(t)) tabs.push(t);
    }
    return tabs;
  });
}

async function probeSectionTokens(page, tabName) {
  await clickPairTab(page,tabName);
  return (await pollForm(async()=>({
    state:await snapshotSelectorPreferences(page),tokens:await getVisibleTokens(page),
    empty:await pairPopover(page).getByText('暂无数据',{exact:true}).count()>0,
  }),s=>s.state.secondary===tabName&&(s.tokens.length>0||s.empty),`Prerequisite category ${tabName}`)).tokens;
}

async function getVisibleTokens(page) {
  return pairPopover(page).locator('[data-testid^="perp-token-selector-row-"]').evaluateAll(rows=>rows.map(e=>e.innerText.split('\n')[0].trim()).filter(Boolean));
}
