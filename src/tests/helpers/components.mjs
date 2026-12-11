// Global component functions — shared across all test files
// Each function calls registry.resolve() internally
// Imports from constants.mjs (NOT index.mjs) to avoid circular dependency
import { registry } from './ui-registry.mjs';
import { sleep } from './constants.mjs';
import { getWalletPassword } from './runtime-config.mjs';
import { searchAndSelectChain } from './chain-selector.mjs';
import { redactExecutionText, redactExecutionValue } from './execution-policy.mjs';

// ── Step Tracker (moved from market-search.mjs + market-chart.mjs) ──

export function createStepTracker(testId) {
  const steps = [];
  const errors = [];
  return {
    testId, steps, errors,
    add(name, status, detail = '') {
      if (status === 'passed' && /^SKIP:/.test(detail)) status = 'skipped';
      steps.push({ name, status, detail, time: new Date().toISOString() });
      const icon = status === 'passed' ? 'OK' : status === 'skipped' ? 'SKIP' : 'FAIL';
      console.log(`  [${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
      if (status === 'failed') errors.push(`${name}: ${detail}`);
    },
    /** Mark a step as skipped with reason. */
    skip(name, reason) {
      this.add(name, 'skipped', reason);
    },
    result() {
      const passed = steps.filter(s => s.status === 'passed').length;
      const failed = steps.filter(s => s.status === 'failed').length;
      const skipped = steps.filter(s => s.status === 'skipped').length;
      return {
        status: failed ? 'failed' : skipped || !steps.length ? 'skipped' : 'passed',
        partial: passed > 0 && skipped > 0,
        steps, errors,
        summary: { passed, failed, skipped, total: steps.length },
      };
    },
  };
}

/**
 * Safe step wrapper — catches errors, logs result, takes screenshot on failure.
 * @param screenshotFnOrDir — accepts either:
 *   - a function (page, name) => void  (market-search.mjs style)
 *   - a directory string (market-chart.mjs style — auto-screenshots to that dir)
 */
export async function safeStep(page, t, name, fn, screenshotFnOrDir) {
  try {
    const detail = await fn();
    t.add(name, 'passed', detail || '');
    return true;
  } catch (e) {
    t.add(name, 'failed', redactExecutionText(e?.message || String(e)));
    const failure = t.steps?.at(-1);
    if (failure) {
      failure.stack = redactExecutionText(e?.stack);
      // An assertion failure is not automatically a product bug.
      failure.errorName = e?.name;
      failure.code = e?.code;
      failure.expected = redactExecutionValue(e?.expected);
      failure.actual = redactExecutionValue(e?.actual);
      failure.diagnostics = redactExecutionValue(e?.diagnostics);
      failure.failureCategory = e?.failureCategory;
    }
    const failName = `${t.testId || 'unknown'}-${name.replace(/\s+/g, '-').slice(0, 40)}-fail`;
    try {
      if (typeof screenshotFnOrDir === 'function') {
        await screenshotFnOrDir(page, failName);
      } else if (typeof screenshotFnOrDir === 'string') {
        const { mkdirSync } = await import('node:fs');
        mkdirSync(screenshotFnOrDir, { recursive: true });
        const path = `${screenshotFnOrDir}/${failName}.png`;
        await page.screenshot({ path, timeout: 5000 });
        if (failure) failure.screenshot = path;
      }
    } catch (evidenceError) {
      if (failure) failure.evidenceError = redactExecutionText(evidenceError?.message || String(evidenceError));
    }
    return false;
  }
}

// ── Page Navigation Helpers ─────────────────────────────────

/**
 * Scroll page and all large scrollable containers to top.
 * Call before interacting with header elements to ensure they're accessible.
 */
export async function scrollToTop(page) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('div')) {
      if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) {
        const r = el.getBoundingClientRect();
        if (r.width > 500 && r.height > 300) el.scrollTo(0, 0);
      }
    }
  });
  await sleep(300);
}

/**
 * If currently on a sub-page (nav-header-back button visible), click back
 * to return to the main page. Repeats until no back button or maxAttempts.
 * @returns {number} number of back clicks performed
 */
export async function goBackToMainPage(page, maxAttempts = 3) {
  let clicks = 0;
  for (let i = 0; i < maxAttempts; i++) {
    const hasBack = await page.evaluate(() => {
      const back = document.querySelector('[data-testid="nav-header-back"]');
      if (back && back.getBoundingClientRect().width > 0) {
        back.click();
        return true;
      }
      return false;
    });
    if (!hasBack) break;
    clicks++;
    await sleep(800);
  }
  return clicks;
}

/**
 * Ensure page is in a clean state before starting a test:
 * close modals/overlays, go back from sub-pages, scroll to top.
 */
export async function ensureCleanState(page) {
  await dismissOverlays(page);
  await closeAllModals(page);
  await goBackToMainPage(page);
  await scrollToTop(page);
}

// ── Modal Management ────────────────────────────────────────

export async function isModalVisible(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    if (!modal) return false;
    const r = modal.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

export async function waitForModal(page, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await isModalVisible(page)) return true;
    await sleep(200);
  }
  throw new Error('Modal did not appear within timeout');
}

export async function closeModal(page) {
  // Try nav-header-close first
  const closeLocator = await registry.resolveOrNull(page, 'navClose', { context: 'modal' });
  if (closeLocator) {
    try {
      await closeLocator.click();
      await sleep(500);
      return;
    } catch {}
  }
  // Fallback: Escape
  await page.keyboard.press('Escape');
  await sleep(500);
}

export async function closeAllModals(page) {
  await dismissOverlays(page);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await isModalVisible(page))) break;
    await closeModal(page);
  }
  await sleep(300);
}

async function isNotificationDrawerOpen(page) {
  return page.evaluate(() => {
    const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim();
    const text = normalize(document.body?.innerText || document.body?.textContent || '');
    return text.includes('通知') && text.includes('账户活动') && text.includes('系统');
  }).catch(() => null);
}

async function dismissNotificationDrawer(page) {
  if (!(await isNotificationDrawerOpen(page))) return;

  await page.keyboard.press('Escape').catch(() => {});
  await sleep(250);
  if (!(await isNotificationDrawerOpen(page))) return;

  const viewport = page.viewportSize?.() || { width: 1365, height: 768 };
  const x = Math.max(24, Math.min(240, Math.floor(viewport.width * 0.2)));
  const y = Math.max(80, Math.min(240, Math.floor(viewport.height * 0.3)));
  await page.mouse.click(x, y).catch(() => {});
  await sleep(250);
}

export async function dismissOverlays(page) {
  // Overlay popover (note: app has typo 'ovelay')
  const overlay = await registry.resolveOrNull(page, 'overlayPopover', { context: 'page', timeout: 500 });
  if (overlay) {
    try { await overlay.click(); await sleep(300); } catch {}
  }
  // Modal backdrop
  const backdrop = await registry.resolveOrNull(page, 'modalBackdrop', { context: 'page', timeout: 500 });
  if (backdrop) {
    try { await backdrop.click(); await sleep(300); } catch {}
  }
  await page.keyboard.press('Escape');
  await sleep(200);
  await dismissNotificationDrawer(page);

  // Wallet "more" menu on the bottom-left can also remain open and pollute subsequent steps.
  await page.evaluate(() => {
    const bodyText = document.body.textContent || '';
    const hasWalletMoreMenu =
      bodyText.includes('在浏览器中查看') ||
      bodyText.includes('复制地址') ||
      bodyText.includes('批量转账') ||
      bodyText.includes('签名与验证消息');
    if (!hasWalletMoreMenu) return;
    const moreBtn = document.querySelector('[data-testid="home-more-button"]');
    const r = moreBtn?.getBoundingClientRect();
    if (moreBtn && r && r.width > 0 && r.height > 0) {
      moreBtn.click();
      return;
    }
    document.body.click();
  }).catch(() => {});
  await sleep(200);

  await page.keyboard.press('Escape').catch(() => {});
  await sleep(150);
}

export async function dismissBackdrop(page) {
  const backdrop = await registry.resolveOrNull(page, 'modalBackdrop', { context: 'page', timeout: 500 });
  if (backdrop) {
    try { await backdrop.click(); await sleep(300); } catch {}
  }
}

// ── Search ──────────────────────────────────────────────────

export async function openSearchModal(page) {
  await page.bringToFront().catch(() => {});
  if (await isModalVisible(page)) {
    // Check if it's already the search modal
    const hasSearchInput = await page.evaluate(() => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      return !!modal?.querySelector('input[data-testid="nav-header-search"]');
    });
    if (hasSearchInput) return;
  }

  // Click the header search trigger — the input is covered by an overlay div
  // (UniversalSearchInput.tsx renders a pos-absolute div that intercepts pointer events)
  // So we use JS click on the overlay or the input directly to bypass Playwright's actionability check.
  const clicked = await page.evaluate(() => {
    // Strategy 1: click the overlay div that covers the search input
    const overlay = document.querySelector('[data-sentry-source-file*="UniversalSearchInput"] div[class*="_pos-absolute"]')
      || document.querySelector('[data-testid="nav-header-search"]')?.parentElement?.querySelector('div[class*="_pos-absolute"]');
    if (overlay) { overlay.click(); return 'overlay'; }
    // Strategy 2: directly click the input element via JS
    const input = document.querySelector('[data-testid="nav-header-search"]');
    if (input) { input.click(); return 'input'; }
    return null;
  });
  if (!clicked) {
    // Fallback: try registry resolve with force click
    const trigger = await registry.resolve(page, 'searchInput', { context: 'page' });
    await trigger.click({ force: true });
  }
  await sleep(800);

  // Verify modal opened; retry once with force click
  if (!(await isModalVisible(page))) {
    await page.evaluate(() => {
      const input = document.querySelector('[data-testid="nav-header-search"]');
      if (input) input.click();
    });
    await sleep(1000);
  }
}

export async function getSearchInput(page) {
  return registry.resolve(page, 'searchInput', { context: 'modal' });
}

export async function typeSearch(page, value) {
  await openSearchModal(page);
  const input = await getSearchInput(page);
  await input.click();
  await sleep(200);

  // Clear existing content
  await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    const inp = modal?.querySelector('input');
    if (inp) { inp.focus(); inp.select(); }
  });
  await page.keyboard.press('Backspace');
  await sleep(200);

  if (value) {
    try {
      await input.pressSequentially(value, { delay: 40 });
    } catch {
      await input.type(value, { delay: 40 });
    }
  }
  await sleep(1500);
}

export async function clearSearch(page) {
  // Use registry for clear button
  const clearBtn = await registry.resolveOrNull(page, 'searchClearButton', { context: 'modal', timeout: 800 });
  if (clearBtn) {
    try { await clearBtn.click(); await sleep(500); return; } catch {}
  }
  // Fallback: select + backspace inside modal
  await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    const input = modal?.querySelector('input');
    if (input) { input.focus(); input.select(); }
  });
  await page.keyboard.press('Backspace');
  await sleep(500);
}

export async function closeSearch(page) {
  const closedByDom = await page.evaluate(() => {
    const candidates = [
      '[data-testid="APP-Modal-Screen"] [data-testid="nav-header-close"]',
      '[data-testid="APP-Modal-Screen"] [data-testid="navClose"]',
      '[data-testid="APP-Modal-Screen"] button',
    ];
    for (const selector of candidates) {
      for (const node of document.querySelectorAll(selector)) {
        const r = node.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.y > 140) continue;
        if (selector.endsWith('button') && !node.querySelector('svg')) continue;
        node.click();
        return true;
      }
    }
    return false;
  }).catch(() => false);

  if (!closedByDom) {
    const closeBtn = await registry.resolveOrNull(page, 'navClose', { context: 'modal', timeout: 400 });
    if (closeBtn) {
      try {
        await closeBtn.click({ force: true });
      } catch {}
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
  }

  for (let i = 0; i < 10; i++) {
    const closed = await page.evaluate(() => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      if (modal) {
        const r = modal.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return false;
      }
      const visibleSearchInputs = [...document.querySelectorAll('input[data-testid="nav-header-search"]')]
        .filter((input) => {
          const r = input.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      return visibleSearchInputs.length <= 1;
    }).catch(() => true);
    if (closed) {
      await sleep(200);
      return;
    }
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(200);
  }

  await sleep(400);
}

// ── List / Dropdown Visual Assertion ────────────────────────
// Standard assertion for any visible item list: dropdown options, token rows,
// search results, settings menu items, etc.
// Checks: minimum count, non-zero size, no vertical overlap.

/**
 * Assert that a list of items renders correctly (visible, no overlap, min count).
 *
 * @param {import('playwright-core').Page} page
 * @param {object} opts
 * @param {string} [opts.testidPrefix]   — match elements whose data-testid starts with this
 * @param {string} [opts.selector]       — CSS selector to match list items (alternative to testidPrefix)
 * @param {string} [opts.scope]          — optional parent CSS selector to restrict search (e.g. '[data-testid="APP-Modal-Screen"]')
 * @param {number} [opts.minCount=2]     — minimum number of visible items expected
 * @param {number} [opts.overlapTolerance=2] — px tolerance for overlap detection
 * @param {string[]} [opts.excludeTestids] — exact testid values to skip (e.g. ['select-item-'])
 * @returns {{ count: number, items: Array<{text,y,h,w}>, errors: string[] }}
 */
export async function assertListRendered(page, opts = {}) {
  const result = await page.evaluate((o) => {
    const {
      testidPrefix, selector, scope,
      minCount = 2, overlapTolerance = 2,
      excludeTestids = [],
    } = o;

    // Collect candidate elements
    let els;
    const root = scope ? document.querySelector(scope) || document.body : document.body;

    if (testidPrefix) {
      els = root.querySelectorAll(`[data-testid^="${testidPrefix}"]`);
    } else if (selector) {
      els = root.querySelectorAll(selector);
    } else {
      return { count: 0, items: [], errors: ['assertListRendered: must provide testidPrefix or selector'] };
    }

    // Filter to visible items, exclude unwanted testids
    const items = [];
    for (const el of els) {
      const tid = el.getAttribute('data-testid') || '';
      if (excludeTestids.includes(tid)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        items.push({
          text: el.textContent?.trim().substring(0, 40) || '',
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }

    // Sort by y position
    items.sort((a, b) => a.y - b.y);

    const errors = [];

    // Check 1: minimum count
    if (items.length < minCount) {
      errors.push(`Expected ≥${minCount} visible items, found ${items.length}`);
    }

    // Check 2: no vertical overlap — each item's top must be ≥ previous item's bottom
    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1];
      const curr = items[i];
      const prevBottom = prev.y + prev.h;
      if (curr.y < prevBottom - overlapTolerance) {
        errors.push(
          `Overlap: "${prev.text}" (bottom=${prevBottom}) ↔ "${curr.text}" (top=${curr.y}), gap=${curr.y - prevBottom}px`
        );
      }
    }

    // Check 3: each item has reasonable size (not collapsed/invisible)
    for (const item of items) {
      if (item.w < 20 || item.h < 10) {
        errors.push(`"${item.text}" too small: ${item.w}×${item.h}px`);
      }
    }

    return { count: items.length, items, errors };
  }, opts);

  return result;
}

/**
 * Assert that a page/section has loaded successfully:
 *  - No loading spinner visible
 *  - Target content area has visible elements (not blank)
 *  - Optional: specific testid or text is present
 *
 * @param {import('playwright-core').Page} page
 * @param {object} opts
 * @param {string} [opts.scope]           — CSS selector for the content area to check (default: body)
 * @param {string} [opts.expectTestid]    — a data-testid that must be visible
 * @param {string} [opts.expectText]      — text that must appear in the content
 * @param {number} [opts.minVisibleEls=3] — minimum number of visible elements (non-blank page)
 * @param {number} [opts.timeout=8000]    — max ms to wait for loading to finish
 * @returns {{ loaded: boolean, hasSpinner: boolean, visibleCount: number, errors: string[] }}
 */
export async function assertPageLoaded(page, opts = {}) {
  const { scope, expectTestid, expectText, minVisibleEls = 3, timeout = 8000 } = opts;

  // Wait for spinners / skeleton to disappear
  const start = Date.now();
  let hasSpinner = true;
  while (Date.now() - start < timeout) {
    hasSpinner = await page.evaluate((s) => {
      const root = s ? document.querySelector(s) || document.body : document.body;
      // Common spinner / loading patterns
      const spinnerSelectors = [
        '[data-testid*="loading"]', '[data-testid*="Loading"]',
        '[data-testid*="spinner"]', '[data-testid*="Spinner"]',
        '[data-testid*="skeleton"]', '[data-testid*="Skeleton"]',
        '.loading', '.spinner', '[role="progressbar"]',
      ];
      for (const sel of spinnerSelectors) {
        const el = root.querySelector(sel);
        if (el && el.getBoundingClientRect().width > 0) return true;
      }
      return false;
    }, scope);
    if (!hasSpinner) break;
    await sleep(500);
  }

  // Collect page state
  const result = await page.evaluate((o) => {
    const root = o.scope ? document.querySelector(o.scope) || document.body : document.body;
    const errors = [];

    // Count visible elements with real content
    let visibleCount = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      const r = node.getBoundingClientRect();
      if (r.width > 20 && r.height > 10 && node.children.length === 0) {
        const text = node.textContent?.trim();
        if (text && text.length > 0) visibleCount++;
      }
    }

    if (visibleCount < o.minVisibleEls) {
      errors.push(`Page looks blank: only ${visibleCount} visible text elements (expected ≥${o.minVisibleEls})`);
    }

    // Check for expected testid
    if (o.expectTestid) {
      const el = root.querySelector(`[data-testid="${o.expectTestid}"]`);
      if (!el || el.getBoundingClientRect().width === 0) {
        errors.push(`Expected testid "${o.expectTestid}" not visible`);
      }
    }

    // Check for expected text
    if (o.expectText) {
      if (!root.textContent?.includes(o.expectText)) {
        errors.push(`Expected text "${o.expectText}" not found`);
      }
    }

    return { visibleCount, errors };
  }, { scope, expectTestid, expectText, minVisibleEls });

  return {
    loaded: !hasSpinner && result.errors.length === 0,
    hasSpinner,
    visibleCount: result.visibleCount,
    errors: hasSpinner ? [`Loading spinner still visible after ${timeout}ms`, ...result.errors] : result.errors,
  };
}

// ── Popover Helper ──────────────────────────────────────────
// IMPORTANT (K-024): Page has 8+ TMPopover-ScrollView instances, most hidden.
// ALWAYS use this helper instead of querySelector (which returns the first hidden one).

/**
 * JS snippet to find the visible TMPopover-ScrollView inside page.evaluate.
 * Usage: const pop = eval(FIND_VISIBLE_POPOVER_JS); if (!pop) ...
 * Returns the DOM element or null.
 */
export const FIND_VISIBLE_POPOVER_JS = `
  (() => {
    const pops = document.querySelectorAll('[data-testid="TMPopover-ScrollView"]');
    for (const p of pops) { if (p.getBoundingClientRect().width > 0) return p; }
    return null;
  })()
`;

/**
 * Check if any TMPopover-ScrollView is visible.
 */
export async function isPopoverVisible(page) {
  return page.evaluate(() => {
    const pops = document.querySelectorAll('[data-testid="TMPopover-ScrollView"]');
    for (const p of pops) { if (p.getBoundingClientRect().width > 0) return true; }
    return false;
  });
}

/**
 * Close visible popover by clicking the overlay backdrop.
 */
export async function dismissPopover(page) {
  await page.evaluate(() => {
    const overlay = document.querySelector('[data-testid="ovelay-popover"]');
    if (overlay) overlay.click();
  });
  await sleep(500);
}

/**
 * Open a button that uses React onPress (needs full PointerEvent sequence).
 * Works for buttons where el.click() or Playwright locator.click() may not trigger React handlers.
 * @param {import('playwright-core').Page} page
 * @param {string} selector — CSS selector for the button
 */
export async function clickWithPointerEvents(page, selector) {
  await page.evaluate((sel) => {
    const btn = document.querySelector(sel);
    if (!btn) throw new Error(`Button not found: ${sel}`);
    const r = btn.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0 };
    btn.dispatchEvent(new PointerEvent('pointerover', opts));
    btn.dispatchEvent(new PointerEvent('pointerenter', { ...opts, bubbles: false }));
    btn.dispatchEvent(new PointerEvent('pointerdown', opts));
    btn.dispatchEvent(new MouseEvent('mousedown', opts));
    btn.dispatchEvent(new PointerEvent('pointerup', opts));
    btn.dispatchEvent(new MouseEvent('mouseup', opts));
    btn.dispatchEvent(new MouseEvent('click', opts));
  }, selector);
  await sleep(800);
}

// ── Sidebar Navigation ──────────────────────────────────────

const SIDEBAR_TAB_MAP = {
  'Market': 'sidebarMarket', '市场': 'sidebarMarket', 'マーケット': 'sidebarMarket', 'Mercado': 'sidebarMarket',
  'Perps': 'sidebarPerps', '合约': 'sidebarPerps',
  'Wallet': 'sidebarWallet', '钱包': 'sidebarWallet', '錢包': 'sidebarWallet',
  'Home': 'sidebarHome', '首页': 'sidebarHome',
  'Swap': 'sidebarSwap', '交易': 'sidebarSwap',
  'DeFi': 'sidebarDeFi',
  'Discover': 'sidebarDiscover', '推荐': 'sidebarDiscover',
  'Browser': 'sidebarBrowser', '浏览器': 'sidebarBrowser',
  'Device': 'sidebarDevice', '设备': 'sidebarDevice',
  'Menu': 'sidebarMenu', '菜单': 'sidebarMenu',
};

/**
 * If on a sub/detail page (nav-header-back visible), click back to return
 * to the module list page. No-op if already on a top-level page.
 * Use in setup() before the first test case starts.
 */
export async function ensureOnListPage(page) {
  const clicked = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="nav-header-back"]');
    if (btn && btn.getBoundingClientRect().width > 0) { btn.click(); return true; }
    return false;
  });
  if (clicked) await sleep(1500);
  return clicked;
}

export async function clickSidebarTab(page, name) {
  // Try registry-based resolution first
  const elementName = SIDEBAR_TAB_MAP[name];
  if (elementName) {
    try {
      const locator = await registry.resolve(page, elementName, { context: 'page', timeout: 3000 });
      // Both Locator and ClickablePoint have .click()
      await locator.click();
      await sleep(2000);
      return;
    } catch {}
  }

  // Fallback: text-based sidebar search
  const labels = [name, ...Object.keys(SIDEBAR_TAB_MAP).filter(k => SIDEBAR_TAB_MAP[k] === elementName)];
  const clicked = await page.evaluate((labelsArr) => {
    const sidebar = document.querySelector('[data-testid="Desktop-AppSideBar-Content-Container"]');
    if (!sidebar) return false;
    for (const sp of sidebar.querySelectorAll('span')) {
      const txt = sp.textContent?.trim();
      if (!txt) continue;
      for (const label of labelsArr) {
        if (txt === label || txt.includes(label)) {
          const r = sp.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) { sp.click(); return true; }
        }
      }
    }
    return false;
  }, labels);

  if (!clicked) throw new Error(`Cannot find sidebar tab: ${name}`);
  await sleep(2000);
}

// ── Password / Unlock ───────────────────────────────────────

function rectCenter(rect) {
  return {
    x: Math.round(rect.x + (rect.w ?? rect.width) / 2),
    y: Math.round(rect.y + (rect.h ?? rect.height) / 2),
  };
}

function hasUsableRect(rect) {
  return !!rect && rect.x >= 0 && rect.y >= 0 && (rect.w ?? rect.width) > 0 && (rect.h ?? rect.height) > 0;
}

export function findVisiblePasswordInputSnapshot(inputs = []) {
  return inputs.find(item => item?.visible && hasUsableRect(item.rect)) || null;
}

export function choosePasswordSubmitPoint(input, controls = []) {
  const inputRect = input?.rect;
  if (!hasUsableRect(inputRect)) return null;

  const inputRight = inputRect.x + (inputRect.w ?? inputRect.width);
  const inputMidY = inputRect.y + (inputRect.h ?? inputRect.height) / 2;
  const candidates = controls
    .filter(item => item?.visible && item.testid === 'verifying-password' && hasUsableRect(item.rect))
    .map(item => {
      const center = rectCenter(item.rect);
      return { item, center, distance: Math.abs(center.y - inputMidY) + Math.max(0, center.x - inputRight) };
    })
    .filter(({ center }) => center.x >= inputRight - 4 && Math.abs(center.y - inputMidY) <= Math.max(36, (inputRect.h ?? inputRect.height)))
    .sort((a, b) => a.distance - b.distance);

  if (candidates[0]) {
    return { ...candidates[0].center, reason: 'visible verifying-password' };
  }

  return {
    x: Math.round(inputRect.x + (inputRect.w ?? inputRect.width) - 28),
    y: Math.round(inputMidY),
    reason: 'input arrow fallback',
  };
}

export function isLockScreenState(state = {}) {
  return Boolean(state.hasWelcome || state.visiblePasswordInputs > 0);
}

async function readPasswordDomState(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      const style = el ? getComputedStyle(el) : null;
      return !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
        style?.display !== 'none' && style?.visibility !== 'hidden';
    };
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const bodyText = document.body?.innerText || document.body?.textContent || '';
    const inputs = Array.from(document.querySelectorAll('[data-testid="password-input"], input[type="password"], input[placeholder*="密码"]'))
      .map((el, i) => ({
        i,
        visible: visible(el),
        testid: el.getAttribute('data-testid'),
        type: el.getAttribute('type'),
        placeholder: el.getAttribute('placeholder'),
        valueLength: el.value?.length ?? null,
        rect: rectOf(el),
      }));
    const controls = Array.from(document.querySelectorAll('button, [role="button"], [data-testid="verifying-password"], [data-testid="page-footer-confirm"]'))
      .map((el, i) => ({
        i,
        visible: visible(el),
        tag: el.tagName,
        testid: el.getAttribute('data-testid'),
        role: el.getAttribute('role'),
        text: (el.textContent || '').trim().slice(0, 80),
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        rect: rectOf(el),
      }));
    const visiblePasswordInputs = inputs.filter(item => item.visible).length;
    return {
      hasWelcome: /欢迎回来|歡迎回來|Welcome back|忘记密码|忘記密碼/.test(bodyText),
      hasPasswordError: /密码错误|密碼錯誤|Incorrect password|Wrong password/i.test(bodyText),
      visiblePasswordInputs,
      textSample: bodyText.replace(/\s+/g, ' ').slice(0, 500),
      inputs,
      controls,
    };
  });
}

export async function waitForPasswordStateToClear(page, { timeout = 12000, interval = 500 } = {}) {
  const start = Date.now();
  let lastState = null;
  while (Date.now() - start <= timeout) {
    lastState = await readPasswordDomState(page);
    if (!isLockScreenState(lastState) || lastState.hasPasswordError) return lastState;
    await sleep(interval);
  }
  return lastState;
}

async function typePasswordIntoVisibleInput(page, password) {
  const state = await readPasswordDomState(page);
  const input = findVisiblePasswordInputSnapshot(state.inputs);
  if (!input) throw new Error(`No visible password input found; state=${JSON.stringify(state)}`);

  const center = rectCenter(input.rect);
  await page.mouse.click(center.x, center.y);
  await sleep(100);
  await page.keyboard.press('Meta+A').catch(() => {});
  await page.keyboard.press('Backspace').catch(() => {});
  await page.keyboard.type(password, { delay: 35 });
  await sleep(250);

  const typedLength = await page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      const style = el ? getComputedStyle(el) : null;
      return !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
        style?.display !== 'none' && style?.visibility !== 'hidden';
    };
    const input = Array.from(document.querySelectorAll('[data-testid="password-input"], input[type="password"], input[placeholder*="密码"]'))
      .find(visible);
    return input?.value?.length ?? null;
  });
  if (typedLength !== password.length) {
    throw new Error(`Password input length mismatch: expected ${password.length}, got ${typedLength}`);
  }

  return { input, state };
}

async function clickPasswordSubmitControl(page, input) {
  const clickedByDom = await page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      const style = el ? getComputedStyle(el) : null;
      return !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 &&
        style?.display !== 'none' && style?.visibility !== 'hidden';
    };
    const target = Array.from(document.querySelectorAll('[data-testid="verifying-password"]'))
      .find(visible);
    if (!target || typeof target.click !== 'function') return false;
    target.click();
    return true;
  }).catch(() => false);
  if (clickedByDom) return 'verifying-password-dom';

  const state = await readPasswordDomState(page);
  const point = choosePasswordSubmitPoint(input, state.controls);
  if (point) {
    await page.mouse.click(point.x, point.y);
    return point.reason;
  }

  await page.keyboard.press('Enter');
  return 'enter-key';
}

async function submitVisiblePassword(page, input) {
  await clickPasswordSubmitControl(page, input);

  let after = await waitForPasswordStateToClear(page);
  if (isLockScreenState(after) && !after.hasPasswordError) {
    await page.keyboard.press('Enter');
    after = await waitForPasswordStateToClear(page);
  }
  return after;
}

async function enterVisiblePasswordAndVerify(page, { reason = 'password prompt' } = {}) {
  const password = getWalletPassword();
  let lastState = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { input } = await typePasswordIntoVisibleInput(page, password);
    lastState = await submitVisiblePassword(page, input);
    if (!isLockScreenState(lastState)) return { unlocked: true, attempts: attempt };
    if (lastState.hasPasswordError) break;
    await sleep(500);
  }
  throw new Error(`${reason} remains locked after password submit: ${JSON.stringify({
    hasWelcome: lastState?.hasWelcome,
    hasPasswordError: lastState?.hasPasswordError,
    visiblePasswordInputs: lastState?.visiblePasswordInputs,
    textSample: lastState?.textSample,
  })}`);
}

export async function unlockIfNeeded(page) {
  await sleep(1000);
  let state = await readPasswordDomState(page);
  if (!isLockScreenState(state)) return false;
  // Startup can expose lock text before the password field mounts, or while
  // a completed unlock is disappearing. Never focus/type through that layer.
  const inputDeadline = Date.now() + 12000;
  while (!state.visiblePasswordInputs && Date.now() < inputDeadline) {
    await sleep(200);
    state = await readPasswordDomState(page);
    if (!isLockScreenState(state)) return false;
  }
  if (!state.visiblePasswordInputs)
    throw new Error('Lock layer remained visible without a password input');

  console.log('  Wallet locked, unlocking...');
  await enterVisiblePasswordAndVerify(page, { reason: 'wallet lock screen' });
  await sleep(1500);

  const finalState = await readPasswordDomState(page);
  if (isLockScreenState(finalState)) {
    throw new Error(`Unlock verification failed: ${JSON.stringify(finalState)}`);
  }

  const hasWallet = await page.locator('[data-testid="AccountSelectorTriggerBase"]').isVisible({ timeout: 5000 }).catch(() => false);
  console.log(hasWallet ? '  Unlocked successfully.' : '  Unlock: lock screen cleared.');
  return true;
}

export async function handlePasswordPrompt(page) {
  // Lightweight check for password dialog inside a modal
  const detection = await page.evaluate(() => {
    const bodyText = document.body?.textContent || '';
    const hasLockText = bodyText.includes('欢迎回来') || bodyText.includes('忘记密码');
    const lockEl = document.querySelector('[data-sentry-source-file*="AppStateLock"]');
    if (hasLockText || (lockEl && lockEl.getBoundingClientRect().width > 0)) return { type: 'lock_screen' };

    const pwdInputs = [
      document.querySelector('[data-testid="password-input"]'),
      ...document.querySelectorAll('input[type="password"]'),
      ...document.querySelectorAll('input[placeholder*="密码"]'),
    ].filter(Boolean);
    for (const input of pwdInputs) {
      const r = input.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Check in modals, dialogs, or fixed-position full-screen forms (tx signing)
      const inModal = input.closest('[data-testid="APP-Modal-Screen"], [role="dialog"]');
      const inFixedForm = input.closest('form[style*="fixed"], form[style*="z-index"]');
      if (inModal || inFixedForm) return { type: 'password_dialog' };
    }
    return { type: null };
  });

  if (!detection.type) return { handled: false, type: null };
  if (detection.type === 'lock_screen') {
    await unlockIfNeeded(page);
    return { handled: true, type: 'lock_screen' };
  }

  // Password dialog (may be in modal OR fixed-position form for tx signing)
  console.log('    [adaptive] Password re-verification dialog detected...');

  await enterVisiblePasswordAndVerify(page, { reason: 'password dialog' });
  console.log('    [adaptive] Password dialog handled');
  return { handled: true, type: 'password_dialog' };
}

export async function enterPassword(page) {
  await enterVisiblePasswordAndVerify(page, { reason: 'enterPassword' });
  await sleep(1000);
}

// ── Network Selector ────────────────────────────────────────

export async function openNetworkSelector(page) {
  const btn = await registry.resolve(page, 'networkButton', { context: 'page' });
  await btn.click();
  await sleep(1000);
}

export async function selectNetwork(page, name) {
  await openNetworkSelector(page);
  await searchAndSelectChain(page, name);
  await sleep(1000);
}

// ── Account Switcher ────────────────────────────────────────

/**
 * Switch to a different account/wallet.
 * Flow: navigate to Wallet → open account selector → (optional) click wallet type → search → click result.
 *
 * @param {import('playwright-core').Page} page
 * @param {string} accountName — account name to search for (e.g., "hl-99", "Account #1")
 * @param {string} [walletType] — wallet type tab to click first (e.g., "观察钱包", "产品").
 *   If omitted, searches across the currently selected wallet type.
 *   The account selector modal shows wallet types as tabs on the left.
 */
export async function switchToAccount(page, accountName, walletType) {
  // Step 1: Navigate to wallet page (account selector is visible there)
  await clickSidebarTab(page, 'Wallet');
  await sleep(2000);

  // Step 2: Open account selector
  await page.evaluate(() => {
    document.querySelector('[data-testid="AccountSelectorTriggerBase"]')?.click();
  });
  await sleep(2000);

  // Step 3: If walletType specified, click the corresponding tab
  if (walletType) {
    await page.evaluate((type) => {
      const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
      if (!modal) return;
      for (const sp of modal.querySelectorAll('span')) {
        if (sp.textContent?.trim() === type && sp.children.length === 0 && sp.getBoundingClientRect().width > 0) {
          sp.click();
          return;
        }
      }
    }, walletType);
    await sleep(1500);
  }

  // Step 4: Search for account name
  // Use nativeInputValueSetter for React compatibility
  await page.evaluate((name) => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    if (!modal) throw new Error('Account selector modal not found');
    const input = modal.querySelector('input[placeholder*="搜索"]');
    if (!input) throw new Error('Account search input not found');
    input.focus();
    const nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (nativeSet) {
      nativeSet.call(input, name);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, accountName);
  await sleep(2000);

  // Step 5: Click the matching account
  const clicked = await page.evaluate((name) => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    if (!modal) return null;
    // Exact match first
    for (const el of modal.querySelectorAll('span')) {
      const text = el.textContent?.trim();
      const r = el.getBoundingClientRect();
      if (text === name && r.width > 0 && r.height > 10 && r.height < 35 && el.children.length === 0) {
        el.click();
        return text;
      }
    }
    // Fuzzy match
    for (const el of modal.querySelectorAll('span, div')) {
      const text = el.textContent?.trim();
      const r = el.getBoundingClientRect();
      if (text && text.includes(name) && r.width > 0 && r.height > 10 && r.height < 50 && el.children.length < 3) {
        el.click();
        return text;
      }
    }
    return null;
  }, accountName);

  if (!clicked) throw new Error(`Account "${accountName}" not found in selector${walletType ? ` (type: ${walletType})` : ''}`);
  await sleep(3000);

  // Verify account switched
  const currentAccount = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="AccountSelectorTriggerBase"]');
    return el?.textContent?.trim()?.slice(0, 40) || null;
  });

  if (currentAccount && !currentAccount.includes(accountName)) {
    throw new Error(`Account switch failed: expected "${accountName}", got "${currentAccount}"`);
  }

  return currentAccount;
}

/**
 * Get current account name.
 */
export async function getCurrentAccount(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="AccountSelectorTriggerBase"]');
    return el?.textContent?.trim()?.slice(0, 40) || null;
  });
}

// ── Watch Wallet Import ─────────────────────────────────────

/**
 * Import a watch-only wallet by address.
 *
 * Flow: Wallet page → Account selector → add-wallet → 导入现有钱包 → 观察钱包 → paste address → 确认
 *
 * @param {import('playwright-core').Page} page
 * @param {string} address — EVM address to import (e.g., "0xb308F51259aC794086C13d66e37fadeE8D8abf9a")
 * @param {object} [options]
 * @param {string} [options.name] — optional account name
 * @param {string} [options.network] — network to select (default: auto-detect from address format)
 * @returns {Promise<string>} — the account name shown after import
 */
export async function importWatchAddress(page, address, options = {}) {
  // Step 1: Navigate to wallet page (account selector is only visible there)
  await clickSidebarTab(page, 'Wallet');
  await sleep(2000);

  // Step 2: Open account selector
  await page.evaluate(() => {
    document.querySelector('[data-testid="AccountSelectorTriggerBase"]')?.click();
  });
  await sleep(2000);

  // Step 3: Click add-wallet button (+ at bottom of wallet type list)
  await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="APP-Modal-Screen"]');
    if (!modal) throw new Error('Account selector modal not found');
    const btn = modal.querySelector('[data-testid="add-wallet"]');
    if (!btn) throw new Error('add-wallet button not found');
    btn.scrollIntoView({ behavior: 'instant', block: 'center' });
    btn.click();
  });
  await sleep(2500);

  // Step 4: Click "导入现有钱包" on the onboarding screen
  const clickedImport = await page.evaluate(() => {
    for (const el of document.querySelectorAll('div')) {
      const t = el.textContent?.trim();
      const r = el.getBoundingClientRect();
      if (t === '导入现有钱包了解更多' && r.width > 200 && r.height > 60 && r.height < 120) {
        el.click();
        return true;
      }
    }
    return false;
  });
  if (!clickedImport) throw new Error('Could not find "导入现有钱包" option');
  await sleep(2000);

  // Step 5: Click "观察地址" option
  const clickedWatch = await page.evaluate(() => {
    for (const el of document.querySelectorAll('span')) {
      const t = el.textContent?.trim();
      const r = el.getBoundingClientRect();
      if (t === '观察地址' && r.width > 0 && r.y > 100) {
        el.click();
        return true;
      }
    }
    return false;
  });
  if (!clickedWatch) throw new Error('Could not find "观察地址" option');
  await sleep(2500);

  // Step 6: Enter address via textarea[data-testid="import-address-input"]
  const addrInput = page.locator('[data-testid="import-address-input"]');
  await addrInput.click();
  await addrInput.pressSequentially(address, { delay: 5 });
  await sleep(1000);

  // Step 6b: Set optional name if provided
  if (options.name) {
    const nameInput = page.locator('input[placeholder="账户名称"]');
    await nameInput.click();
    await nameInput.pressSequentially(options.name, { delay: 30 });
    await sleep(500);
  }

  // Step 7: Click confirm
  const confirmed = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="page-footer-confirm"]');
    if (btn && !btn.disabled) { btn.click(); return true; }
    return false;
  });
  if (!confirmed) throw new Error('Confirm button not found or disabled');
  await sleep(3000);

  // Verify: check current account
  const accountName = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="AccountSelectorTriggerBase"]');
    return el?.textContent?.trim()?.slice(0, 40) || null;
  });

  console.log(`  [OK] Imported watch address → account: ${accountName}`);
  return accountName;
}
