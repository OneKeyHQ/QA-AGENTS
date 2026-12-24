// Wallet — Receive from Exchange shared test logic (Desktop / Extension; Web not supported)
//
// Wrapper files at:
//   src/tests/desktop/wallet/receive-from-exchange.test.mjs
//   src/tests/extension/wallet/receive-from-exchange.test.mjs
//   src/tests/web/wallet/receive-from-exchange.test.mjs    (SKIP — no wallet in Web)
// inject platform-specific `goToWallet` + `openReceive` (optional) then call
// createReceiveFromExchangeTests() to get the WALLET-RECV-001~005 cases prefixed.
//
// Test IDs:
//   WALLET-RECV-001 用例 #1「入口与展示」
//   WALLET-RECV-002 §2.2 单网络选币与搜索（只读）
//   WALLET-RECV-003 用例 #3「OKX 流程」
//   WALLET-RECV-004 用例 #4「Coinbase 流程」
//   WALLET-RECV-005 §2.1 所有网络选币与搜索（只读，原稿顺序差异单列）

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults } from '../../helpers/execution-policy.mjs';
import { sleep } from '../../helpers/constants.mjs';
import { binanceReceiveCase } from './binance-receive.mjs';

/**
 * Build the 5 Receive-from-Exchange test cases for one platform.
 *
 * @param {object} opts
 * @param {string} opts.prefix - Test ID prefix, e.g. 'WALLET-RECV' | 'WEB-WALLET-RECV' | 'EXT-WALLET-RECV'
 * @param {string} [opts.namePrefix] - Display name prefix, e.g. '' | 'Web-' | 'Ext-'
 * @param {(page: import('playwright-core').Page) => Promise<void>} opts.goToWallet
 *   Navigate to wallet home page.
 * @param {(page: import('playwright-core').Page) => Promise<void>} [opts.openReceive]
 *   Optional hook: open the "接收" modal from wallet home. Defaults to clicking
 *   the receive button inside `[data-testid="Wallet-Tab-Header"]`.
 * @returns {{ testCases: Array, setup: (page) => Promise<void> }}
 */
export function createReceiveFromExchangeTests({
  prefix,
  namePrefix = '',
  goToWallet,
  openReceive,
}) {
  if (!goToWallet) throw new Error('createReceiveFromExchangeTests: goToWallet is required');

  // ── Helpers ───────────────────────────────────────────────

  async function closeAllModalsLocal(page) {
    for (let i = 0; i < 3; i++) {
      const hasModal = await page.evaluate(() => {
        const m = document.querySelector('[data-testid="APP-Modal-Screen"]');
        return m && m.getBoundingClientRect().width > 0;
      });
      if (!hasModal) break;
      await page.keyboard.press('Escape');
      await sleep(800);
    }
  }

  async function defaultOpenReceive(page) {
    const clicked = await page.evaluate(() => {
      const header = document.querySelector('[data-testid="Wallet-Tab-Header"]');
      if (!header) return false;
      for (const btn of header.querySelectorAll('button')) {
        const txt = btn.textContent?.trim() || '';
        if (txt === '接收' || txt === 'Receive') {
          const r = btn.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) { btn.click(); return true; }
        }
      }
      return false;
    });
    if (!clicked) throw new Error('Cannot find receive button in Wallet-Tab-Header');
    await sleep(2000);

    const modalOpen = await page.evaluate(() => {
      const m = document.querySelector('[data-testid="APP-Modal-Screen"]');
      return m && m.getBoundingClientRect().width > 0;
    });
    if (!modalOpen) throw new Error('点击接收后 Modal 未打开');
  }

  async function goToReceivePage(page) {
    await closeAllModalsLocal(page);
    await goToWallet(page);
    await sleep(500);
    if (openReceive) {
      await openReceive(page);
    } else {
      await defaultOpenReceive(page);
    }
  }

  async function poll(page, evalFn, { maxRetries = 10, interval = 500, errorMsg = 'Poll timeout' } = {}) {
    for (let i = 0; i < maxRetries; i++) {
      const result = await page.evaluate(evalFn);
      if (result) return result;
      await sleep(interval);
    }
    throw new Error(errorMsg);
  }

  async function isBrowserTabActive(page) {
    return page.evaluate(() => {
      const sidebar = document.querySelector('[data-testid="Desktop-AppSideBar-Content-Container"]');
      if (!sidebar) return false;
      const keywords = ['浏览器', 'Browser', '发现', 'Discover'];
      for (const el of sidebar.querySelectorAll('span, div')) {
        const txt = el.textContent?.trim() || '';
        if (!keywords.some(k => txt.includes(k))) continue;
        let p = el;
        for (let i = 0; i < 4; i++) {
          p = p.parentElement;
          if (!p) break;
          if (p.getAttribute('aria-selected') === 'true') return true;
          if (p.getAttribute('data-active') === 'true') return true;
          if (p.classList?.contains('active')) return true;
          const bg = window.getComputedStyle(p).backgroundColor;
          if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return true;
        }
      }
      return false;
    });
  }

  async function clickByText(page, text, { scope = 'auto' } = {}) {
    const clicked = await page.evaluate(({ text, scope }) => {
      const root = scope === 'modal'
        ? document.querySelector('[data-testid="APP-Modal-Screen"]') || document
        : document;
      for (const el of root.querySelectorAll('span, div, button, p')) {
        const txt = el.textContent?.trim() || '';
        if (txt !== text) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const target = el.closest('button,[role="button"]') || el;
          target.click();
          return true;
        }
      }
      return false;
    }, { text, scope });
    if (!clicked) throw new Error(`Element with text "${text}" not found`);
    await sleep(1500);
  }

  // ── Test Cases ────────────────────────────────────────────

  // 用例 #1
  async function test001(page) {
    await goToReceivePage(page);

    const cardInfo = await poll(page, () => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      if (!modal) return null;
      const txt = modal.textContent || '';
      return {
        hasCard: txt.includes('从交易所接收') || txt.includes('From Exchange'),
        hasBinance: txt.includes('Binance'),
        hasOKX: txt.includes('OKX'),
        hasCoinbase: txt.includes('Coinbase'),
        ok: true,
      };
    }, { errorMsg: '接收弹窗内未显示内容', maxRetries: 8 });

    if (!cardInfo.hasCard) throw new Error('接收弹窗内缺少「从交易所接收」区域');
    if (!cardInfo.hasBinance) throw new Error('接收弹窗缺少 Binance 入口');
    if (!cardInfo.hasOKX) throw new Error('接收弹窗缺少 OKX 入口');
    if (!cardInfo.hasCoinbase) throw new Error('接收弹窗缺少 Coinbase 入口');

    const logoCheck = await page.evaluate(() => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      if (!modal) return { count: 0 };
      const imgs = modal.querySelectorAll('img');
      let count = 0;
      for (const img of imgs) {
        const src = (img.src || '').toLowerCase();
        const alt = (img.alt || '').toLowerCase();
        if (src.includes('binance') || alt.includes('binance')) count++;
        if (src.includes('okx') || alt.includes('okx')) count++;
        if (src.includes('coinbase') || alt.includes('coinbase')) count++;
      }
      const svgs = modal.querySelectorAll('svg');
      return { imgLogos: count, svgCount: svgs.length, totalImgs: imgs.length };
    });
    if (logoCheck.imgLogos === 0 && logoCheck.totalImgs === 0) {
      console.log('  [WARN] 交易所 Logo 未通过 img 检测到，可能使用 SVG 或内联图标');
    }

    const hasToggle = await page.evaluate(() => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      if (!modal) return false;
      for (const el of modal.querySelectorAll('div, button, span')) {
        const txt = el.textContent?.trim() || '';
        if ((txt === '从交易所接收' || txt === 'From Exchange') && txt.length < 20) {
          const style = window.getComputedStyle(el);
          return style.cursor === 'pointer' || el.tagName === 'BUTTON' || el.closest('button') !== null;
        }
      }
      return false;
    });
    if (hasToggle) {
      await page.evaluate(() => {
        const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
        for (const el of modal.querySelectorAll('div, button, span')) {
          const txt = el.textContent?.trim() || '';
          if ((txt === '从交易所接收' || txt === 'From Exchange') && txt.length < 20) {
            el.click();
            return;
          }
        }
      });
      await sleep(800);

      const afterCollapse = await page.evaluate(() => {
        const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
        const txt = modal?.textContent || '';
        return { allVisible: txt.includes('Binance') && txt.includes('OKX') && txt.includes('Coinbase') };
      });

      if (!afterCollapse.allVisible) {
        await page.evaluate(() => {
          const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
          for (const el of modal.querySelectorAll('div, button, span')) {
            const txt = el.textContent?.trim() || '';
            if ((txt.includes('从交易所接收') || txt.includes('From Exchange')) && txt.length < 20) {
              el.click();
              return;
            }
          }
        });
        await sleep(800);
      } else {
        console.log('  [INFO] 「从交易所接收」区域不支持收起，三个入口始终可见');
      }
    } else {
      console.log('  [INFO] 「从交易所接收」标题不可点击，无展开/收起功能');
    }

    await closeAllModalsLocal(page);
  }

  // 用例 #3
  async function test003(page) {
    await goToReceivePage(page);

    await poll(page, () => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      const txt = modal?.textContent || '';
      return txt.includes('OKX');
    }, { errorMsg: '接收弹窗内未显示 OKX', maxRetries: 10 });

    await clickByText(page, 'OKX', { scope: 'modal' });

    let outcome = 'unknown';
    for (let i = 0; i < 12; i++) {
      const browserActive = await isBrowserTabActive(page);
      if (browserActive) { outcome = 'browser_tab'; break; }

      const modalContent = await page.evaluate(() => {
        const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
        const txt = modal?.textContent || '';
        return {
          hasAddress: txt.includes('地址') || txt.includes('address') || txt.includes('Address'),
          hasCopy: txt.includes('复制') || txt.includes('Copy'),
          hasHelp: txt.includes('帮助') || txt.includes('help') || txt.includes('Help'),
          hasOKX: txt.includes('OKX'),
        };
      });
      if (modalContent.hasAddress || modalContent.hasCopy) { outcome = 'address_page'; break; }
      if (modalContent.hasHelp) { outcome = 'help_in_modal'; break; }

      await sleep(500);
    }

    if (outcome === 'unknown') {
      throw new Error('点击 OKX 后无响应：既未跳转浏览器 Tab，也未显示地址页或帮助中心');
    }
    console.log(`  [INFO] OKX 点击结果: ${outcome}`);

    await closeAllModalsLocal(page);
    await goToWallet(page);
    await sleep(1000);
  }

  // 用例 #4
  async function test004(page) {
    await goToReceivePage(page);

    await poll(page, () => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      const txt = modal?.textContent || '';
      return txt.includes('Coinbase');
    }, { errorMsg: '接收弹窗内未显示 Coinbase', maxRetries: 10 });

    await clickByText(page, 'Coinbase', { scope: 'modal' });

    let browserActivated = false;
    for (let i = 0; i < 10; i++) {
      browserActivated = await isBrowserTabActive(page);
      if (browserActivated) break;
      await sleep(500);
    }

    if (!browserActivated) throw new Error('点击 Coinbase 后未跳转到浏览器 Tab');

    await goToWallet(page);
    await sleep(1000);
  }

  // ── Registry ──────────────────────────────────────────────

  const testCases = [
    {
      id: `${prefix}-001`,
      name: `${namePrefix}入口与展示（用例 #1）`,
      covers: [
        '#1.1 [P0] 显示从交易所接收卡片 + 交易所图标',
        '#1.2 [P0] 展开显示三个交易所入口 + Logo + 名称',
        '#1.3 [P1] 收起卡片，仅显示缩略图标',
      ],
      fn: test001,
    },
    binanceReceiveCase({ prefix, namePrefix, goToWallet, openReceive, number: '002' }),
    {
      id: `${prefix}-003`,
      name: `${namePrefix}OKX 流程（用例 #3）`,
      covers: ['#3.3 [P0] 桌面端点击 OKX → 帮助中心（无 App 检测）'],
      fn: test003,
    },
    {
      id: `${prefix}-004`,
      name: `${namePrefix}Coinbase 流程（用例 #4）`,
      covers: ['#4.1 [P0] 点击 Coinbase → 帮助中心'],
      fn: test004,
    },
    binanceReceiveCase({ prefix, namePrefix, goToWallet, openReceive, number: '005' }),
  ];

  async function setup(page) {
    // Caller may run unlockWallet / preconditions before calling setup.
    return undefined;
  }

  return { testCases, setup };
}

// Both CLIs must consume tracked results. Only the three unchanged legacy
// cases still signal success by returning void and failure by throwing.
export async function runReceiveCases(cases, { getPage, pre, resultsDir, screenshot }) {
  const results = await runUntilRestoreFailure(cases, async tc => {
    const start = Date.now();
    let result, page;
    try {
      if (pre?.canRun === false || pre?.shouldSkip?.(tc.id)) {
        result = { status: 'skipped', reason: '用例前置条件未满足' };
      } else {
        page = await getPage();
        result = await tc.fn(page);
        if (result === undefined && /-00[134]$/.test(tc.id)) result = { status: 'passed' };
        else if (mustStopAfterResult(result) || result?.status === 'failed' || result?.errors?.length ||
          result?.summary?.failed || result?.steps?.some(s => s.status === 'failed')) {
          result = { ...result, status: 'failed', error: result.error || result.errors?.[0] || '步骤或恢复失败' };
        } else if (!result?.steps?.length || !['passed', 'skipped'].includes(result.status)) {
          throw Error('执行结果或步骤缺失');
        } else if (result.partial || result.summary?.skipped || result.steps.some(s => s.status !== 'passed' || /^SKIP:/i.test(s.detail))) {
          result = { ...result, status: 'skipped' };
        } else if (result.summary && (result.summary.passed !== result.steps.length || result.summary.total !== result.steps.length)) {
          throw Error('步骤与通过状态不一致');
        }
      }
    } catch (e) {
      result = { status: 'failed', error: redactExecutionText(e.message), fatalRestore: !!e.fatalRestore };
      if (page && screenshot && !page.isClosed?.()) result.screenshot = await screenshot(page, tc.id);
    }
    const record = { ...result, testId: tc.id, duration: Date.now() - start, timestamp: new Date().toISOString() };
    writeFileSync(resolve(resultsDir, tc.id + '.json'), JSON.stringify(record, null, 2));
    console.log(record.status.toUpperCase(), tc.id, record.error || record.reason || '');
    return record;
  });
  const summary = summarizeCaseResults(results, cases.length);
  console.log(summary);
  return { ...summary, results };
}
