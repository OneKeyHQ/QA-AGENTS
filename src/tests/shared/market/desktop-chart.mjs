// Desktop 6.9.0 Market 图表自动化。
// MARKET-CHART-001～006：docs/qa/testcases/cases/market/2026-07-16_Market-自研图表.md §1–6。
// MARKET-CHART-007：同文件 §8 跨资产专业图表。§7「前往日期 / 时间范围」尚未接入本脚本。
// MARKET-CHART-008～012：docs/qa/testcases/cases/market/2026-08-04_Market-图表设置.md §1–5。
// 不切换 TradingView。观察账户、空态、断网、重启留作人工。K-071、K-274、K-607。
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { assertNoSearchApproval, unlockSearchWalletIfNeeded } from '../utility/universal-search-platform.mjs';
import { guard, sidebar } from './desktop-home.mjs';
import { goHome, open, openDetail } from './desktop-home-actions.mjs';

const timeout = 12000;
const MAIN = ['MA', 'EMA', 'WMA', 'VWMA', 'BOLL', 'SAR', 'SUPERTREND', 'ENV', 'VWAP', 'DC'];
const SUB = ['VOL', 'MACD', 'KDJ', 'SKDJ', 'RSI', 'StochRSI', 'OBV', 'MFI', 'DMA', 'TRIX', 'VR', 'BRAR', 'EMV', 'WR', 'ROC', 'MTM', 'PSY', 'DMI', 'CCI', 'PVT', 'ATR', 'SMI', 'TSI', 'RVI', 'QQE', 'MASS', 'KST', 'BBP', 'NVI', 'PMO', 'RCI', 'SLOPE'];
const TOKEN_RANGES = [['1H', '1时'], ['1D', '1日'], ['1W', '1周'], ['1M', '1月'], ['1Y', '1年'], ['All', '全部']];
const STOCK_RANGES = [['1D', '1日'], ['1W', '1周'], ['1M', '1月'], ['1Y', '1年'], ['5Y', '5年']];
const INTERVALS = [['1', '1分'], ['5', '5分'], ['15', '15分'], ['30', '30分'], ['60', '1时'], ['240', '4时'], ['1D', '1日']];
const MORE = [['1W', '1周'], ['1M', '1月']];
const TYPES = ['蜡烛图', '平均 K 线', '美国线', '折线图', '面积图'];

async function hits(page, css) {
  return page.evaluate(selector => [...document.querySelectorAll(selector)].flatMap((el, i) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 1 && r.height > 1 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) return [];
    const top = document.elementFromPoint(r.x + Math.min(r.width / 2, 8), r.y + r.height / 2);
    return top && (el === top || el.contains(top) || top.contains(el)) ? [i] : [];
  }), css);
}

async function clickCss(page, css) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await hits(page, css);
    if (found.length) {
      await page.locator(css).nth(found[0]).click({ timeout: 4000 });
      return;
    }
    await delay(200);
  }
  throw new Error(`未找到可点击元素 ${css}`);
}

async function closeLayers(page) {
  for (let i = 0; i < 4; i += 1) {
    const open = await page.evaluate(() => {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')]
        .filter(el => el.getBoundingClientRect().width > 200);
      const chart = dialogs.find(el => {
        const text = el.innerText || '';
        return /图表设置|指標|指标/.test(text)
          || el.querySelector('[data-testid="trading-view-settings-section-candles"], [data-testid="trading-view-indicator-settings-dialog"], [data-testid="trading-view-indicator-settings-content"]');
      });
      const close = chart?.querySelector('[data-testid="dialog-header-close"]');
      if (close && close.getBoundingClientRect().width > 0) { close.click(); return true; }
      return false;
    });
    if (!open) break;
    await delay(250);
  }
}

async function ensureHome(page) {
  await unlockSearchWalletIfNeeded(page);
  await closeLayers(page);
  await guard(page);
  const path = new URL(page.url()).pathname;
  if (!/^\/market/.test(path)) {
    await sidebar(page, 'market').click({ timeout });
    await page.waitForURL(url => /^\/market/.test(url.pathname), { timeout, waitUntil: 'commit' });
  }
  if (!/^\/market\/?$/.test(new URL(page.url()).pathname)) await goHome(page);
  await assertNoSearchApproval(page);
}

async function openAsset(page, kind) {
  await ensureHome(page);
  if (kind === 'btc') {
    const state = await open(page, '主流币');
    const row = state.rows.find(item => item.key === 'asset:btc');
    assert.ok(row, '主流币列表没有 BTC');
    await openDetail(page, '主流币', row);
    return { kind, name: 'BTC' };
  }
  if (kind === 'stock') {
    const state = await open(page, '股票');
    const row = state.rows.find(item => item.key === 'stock:AAPL') || state.rows[0];
    assert.ok(row, '股票列表为空');
    await openDetail(page, '股票', row);
    return { kind, name: row.key };
  }
  const state = await open(page, '热门');
  assert.ok(state.rows.length, '热门列表为空');
  await openDetail(page, '热门', state.rows[0]);
  return { kind, name: state.rows[0].key };
}

async function modeButton(page, mode) {
  const ids = mode === 'simple'
    ? ['market-token-chart-mode-simple', 'stock-chart-mode-simple']
    : ['market-token-chart-mode-pro', 'stock-chart-mode-pro'];
  for (const id of ids) {
    if ((await hits(page, `[data-testid="${id}"]`)).length) return `[data-testid="${id}"]`;
  }
  throw new Error(`没有${mode === 'simple' ? '简易' : '专业'}入口`);
}

async function setMode(page, mode) {
  const css = await modeButton(page, mode);
  await clickCss(page, css);
  await delay(700);
  if (mode === 'simple') {
    await page.locator('[data-testid="stock-simple-chart-content"]').filter({ visible: true }).first()
      .waitFor({ state: 'visible', timeout });
  } else {
    await page.locator('[data-testid="trading-view-native-indicators-trigger"]').filter({ visible: true }).first()
      .waitFor({ state: 'visible', timeout });
    const engine = await page.locator('[data-testid="trading-view-chart-switch-trigger"]').filter({ visible: true }).first().innerText();
    assert.match(engine, /原生版/, `专业图表引擎为 ${engine}`);
  }
}

async function chartBox(page) {
  const drawingBox = () => {
    const canvases = [...document.querySelectorAll('canvas')].filter(el =>
      !el.closest('[aria-hidden="true"], [inert]') &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map(el => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, area: r.width * r.height };
    }).filter(item => item.w > 280 && item.h > 140 && item.y > 80 && item.x < 1200);
    canvases.sort((a, b) => b.area - a.area);
    return canvases[0] || null;
  };
  const ready = await page.waitForFunction(drawingBox, null, { timeout, polling: 150 }).catch(error => {
    if (error.name === 'TimeoutError') throw new Error('图表绘图区不可见', { cause: error });
    throw error;
  });
  try { return await ready.jsonValue(); } finally { await ready.dispose(); }
}

async function chartMark(page) {
  const box = await chartBox(page);
  const shot = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.w, height: box.h }, timeout: 5000 });
  let hash = 2166136261;
  for (let i = 0; i < shot.length; i += 17) hash = Math.imul(hash ^ shot[i], 16777619);
  return { hash: hash >>> 0, box, bytes: shot.length };
}

async function chartBaseline(page) {
  await closeLayers(page);
  return chartMark(page);
}

async function waitMarkChange(page, before, label) {
  const end = Date.now() + timeout;
  let last = before;
  while (Date.now() < end) {
    last = await chartMark(page);
    if (last.hash !== before.hash) return last;
    await delay(250);
  }
  throw new Error(`${label}后图表画面未变化`);
}

async function rangeState(page, stock) {
  const prefix = stock ? 'stock-chart-range-' : 'market-token-chart-range-';
  return page.evaluate(({ start, container }) => [...document.querySelectorAll(`[data-testid^="${start}"]`)]
    .filter(el => el.dataset.testid !== container && el.getBoundingClientRect().width > 0 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    .map(el => ({ id: el.dataset.testid.slice(start.length), text: el.innerText.trim() })),
  { start: prefix, container: stock ? 'stock-chart-range-selector' : '' });
}

async function selectedRange(page, stock) {
  const prefix = stock ? 'stock-chart-range-' : 'market-token-chart-range-';
  const allowed = (stock ? STOCK_RANGES : TOKEN_RANGES).map(([id]) => id);
  return page.evaluate(({ start, ids }) => {
    const alpha = color => {
      const match = color.match(/rgba?\(([^)]+)\)/);
      if (!match) return 0;
      const parts = match[1].split(',').map(part => Number(part.trim()));
      return parts.length === 4 ? parts[3] : 1;
    };
    const items = [...document.querySelectorAll(`[data-testid^="${start}"]`)]
      .filter(el => el.getBoundingClientRect().width > 0 && ids.includes(el.dataset.testid.slice(start.length)))
      .map(el => ({ id: el.dataset.testid.slice(start.length), alpha: alpha(getComputedStyle(el).backgroundColor) }));
    items.sort((a, b) => b.alpha - a.alpha);
    return items[0]?.alpha > 0 ? items[0].id : '';
  }, { start: prefix, ids: allowed });
}

async function clickRange(page, stock, id) {
  const prefix = stock ? 'stock-chart-range-' : 'market-token-chart-range-';
  const before = await chartMark(page);
  await clickCss(page, `[data-testid="${prefix}${id}"]`);
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await selectedRange(page, stock) === id) break;
    await delay(200);
  }
  assert.equal(await selectedRange(page, stock), id, `范围 ${id} 未选中`);
  await chartMark(page);
}

const indicatorDialog = page => page.locator('[role="dialog"][data-testid="trading-view-indicator-settings-dialog"]').filter({ visible: true });

async function openIndicators(page) {
  await closeLayers(page);
  await clickCss(page, '[data-testid="trading-view-native-indicators-trigger"]');
  await indicatorDialog(page).waitFor({ state: 'visible', timeout });
}

async function indicatorOn(page, id) {
  const toggle = indicatorDialog(page).getByTestId(`trading-view-indicator-sidebar-toggle-${id}`).filter({ visible: true });
  const checked = await toggle.locator('[aria-checked]').getAttribute('aria-checked', { timeout });
  assert.match(checked ?? '', /^(true|false)$/, `${id} 缺少可读的勾选状态`);
  return checked === 'true';
}

async function selectIndicatorScope(page, scope, witness) {
  const dialog = indicatorDialog(page);
  const row = dialog.getByTestId(`trading-view-indicator-sidebar-${witness}`).filter({ visible: true });
  if (!await row.count()) await dialog.getByTestId(`trading-view-indicator-scope-${scope}`).click({ timeout });
  await row.waitFor({ state: 'visible', timeout });
}

async function setIndicator(page, id, on) {
  const scope = MAIN.includes(id) ? 'trading-view-indicator-scope-main' : 'trading-view-indicator-scope-sub';
  const row = page.locator(`[data-testid="trading-view-indicator-sidebar-${id}"]`).filter({ visible: true }).first();
  if (!await row.count()) {
    await clickCss(page, `[data-testid="${scope}"]`);
    await delay(200);
  }
  await row.scrollIntoViewIfNeeded();
  if (await indicatorOn(page, id) !== on) {
    await clickCss(page, `[data-testid="trading-view-indicator-sidebar-toggle-${id}"]`);
    await delay(150);
  }
  assert.equal(await indicatorOn(page, id), on, `${id} 勾选未变为 ${on}`);
}

async function confirmIndicators(page) {
  await clickCss(page, '[data-testid="trading-view-indicator-settings-mock-confirm"]');
  await page.locator('[data-testid="trading-view-indicator-settings-dialog"]').filter({ visible: true }).first()
    .waitFor({ state: 'hidden', timeout });
  await delay(400);
}

async function readIndicators(page) {
  await openIndicators(page);
  const dialog = indicatorDialog(page);
  try {
    const state = {};
    for (const [scope, ids] of [['main', MAIN], ['sub', SUB]]) {
      await selectIndicatorScope(page, scope, ids[0]);
      for (const id of ids) state[id] = await indicatorOn(page, id);
      const extras = await dialog.locator('[data-testid^="trading-view-indicator-sidebar-toggle-"]').filter({ visible: true }).evaluateAll(els =>
        els.map(el => el.dataset.testid.replace('trading-view-indicator-sidebar-toggle-', '')).filter(id => id.includes('#')));
      for (const id of extras) state[id] = await indicatorOn(page, id);
      if (scope === 'main') {
        await dialog.getByTestId('trading-view-indicator-sidebar-EMA').click({ timeout });
        state.emaPeriod = await dialog.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input"]')
          .filter({ visible: true }).first().inputValue({ timeout });
        assert.ok(state.emaPeriod, 'EMA 周期不可为空');
      }
    }
    return state;
  } finally {
    await closeLayers(page);
    await dialog.waitFor({ state: 'hidden', timeout });
  }
}

async function restoreIndicators(page, baseline) {
  await openIndicators(page);
  for (const id of MAIN) await setIndicator(page, id, Boolean(baseline[id]));
  await clickCss(page, '[data-testid="trading-view-indicator-scope-sub"]');
  const extras = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="trading-view-indicator-sidebar-"]')]
    .map(el => el.dataset.testid.replace('trading-view-indicator-sidebar-', ''))
    .filter(id => id.includes('#') && !id.startsWith('toggle-') && !id.startsWith('add-') && !id.startsWith('remove-')));
  for (const id of extras) {
    if (Object.hasOwn(baseline, id)) {
      if (await indicatorOn(page, id) !== Boolean(baseline[id])) {
        await clickCss(page, `[data-testid="trading-view-indicator-sidebar-toggle-${id}"]`);
      }
      continue;
    }
    await page.locator(`[data-testid="trading-view-indicator-sidebar-${id}"]`).filter({ visible: true }).first().hover();
    await delay(150);
    await clickCss(page, `[data-testid="trading-view-indicator-sidebar-remove-${id}"]`);
  }
  for (const id of SUB) await setIndicator(page, id, Boolean(baseline[id]));
  if (baseline.emaPeriod) {
    await selectIndicatorScope(page, 'main', 'EMA');
    await clickCss(page, '[data-testid="trading-view-indicator-sidebar-EMA"]');
    const input = page.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input"]')
      .filter({ visible: true }).first();
    if (await input.inputValue() !== baseline.emaPeriod) {
      await input.selectText();
      await input.press('Backspace');
      await input.pressSequentially(String(baseline.emaPeriod), { delay: 40 });
    }
    assert.equal(await input.inputValue(), String(baseline.emaPeriod), 'EMA 周期未恢复');
  }
  await confirmIndicators(page);
}

function paneVisible(page, id) {
  return page.evaluate(key => [...document.querySelectorAll(`[data-testid="indicator-pane-resize-${key}"], [data-testid="market-detail-chart-indicator-price-axis-${key}"]`)]
    .some(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().x < 1200), id);
}

async function openSettings(page) {
  await closeLayers(page);
  await clickCss(page, '[data-testid="trading-view-native-chart-settings-trigger"]');
  await page.locator('[data-testid="trading-view-settings-section-candles"]').filter({ visible: true }).first()
    .waitFor({ state: 'visible', timeout });
}

async function settingsText(page) {
  return page.evaluate(() => {
    const roots = [...document.querySelectorAll('[role="dialog"]')]
      .filter(el => el.getBoundingClientRect().width > 200 && (el.innerText || '').includes('图表设置'));
    return (roots.at(-1)?.innerText || '').replace(/\s+/g, ' ').trim();
  });
}

async function checkboxOn(page, id) {
  const row = page.getByTestId(`trading-view-settings-checkbox-${id}`).filter({ visible: true });
  const states = await row.evaluateAll(nodes => nodes.map(node =>
    (node.matches('[aria-checked]') ? node : node.querySelector('[aria-checked]'))?.getAttribute('aria-checked')));
  assert.equal(states.length, 1, `${id} 未定位到唯一设置开关`);
  assert.ok(states[0] === 'true' || states[0] === 'false', `${id} 缺少设置开关状态`);
  return states[0] === 'true';
}

async function confirmSettings(page) {
  await clickCss(page, '[data-testid="trading-view-settings-mock-confirm"]');
  await page.locator('[data-testid="trading-view-settings-section-candles"]').filter({ visible: true }).first()
    .waitFor({ state: 'hidden', timeout });
  await delay(350);
}

async function fieldValue(page, testId) {
  const input = page.locator(`[data-testid="${testId}"]`).filter({ visible: true }).first();
  return ((await input.inputValue().catch(() => '')) || (await input.getAttribute('aria-label')) || '').trim();
}

async function dismissColorPalette(page) {
  const open = await page.locator('[role="radio"][aria-label^="#"]').filter({ visible: true }).count();
  if (!open) return;
  await page.keyboard.press('Escape');
  await delay(200);
}

async function snapshotColors(page) {
  const pickers = page.locator('[role="dialog"] [aria-label^="Color picker"]').filter({ visible: true });
  const count = await pickers.count();
  const saved = [];
  for (let i = 0; i < count; i += 1) saved.push(await pickers.nth(i).getAttribute('aria-label'));
  return saved;
}

async function restoreColors(page, saved) {
  const pickers = page.locator('[role="dialog"] [aria-label^="Color picker"]').filter({ visible: true });
  const count = Math.min(await pickers.count(), saved.length);
  for (let i = 0; i < count; i += 1) {
    const picker = pickers.nth(i);
    const want = saved[i] || '';
    if ((await picker.getAttribute('aria-label')) === want) continue;
    const hex = want.replace(/^Color picker,\s*/, '');
    if (!hex.startsWith('#')) continue;
    assert.notEqual(await picker.getAttribute('aria-disabled'), 'true', '颜色选择器仍禁用，无法恢复');
    await picker.click({ force: true });
    await page.locator('[role="radio"][aria-label^="#"]').filter({ visible: true }).first()
      .waitFor({ state: 'visible', timeout: 4000 });
    const swatch = page.getByRole('radio', { name: new RegExp(`^${hex}$`, 'i') }).filter({ visible: true });
    assert.equal(await swatch.count(), 1, `颜色面板没有唯一的 ${hex}`);
    await swatch.click({ timeout });
    await delay(150);
    await dismissColorPalette(page);
  }
}

async function applySettingsBaseline(page, baseline) {
  const groups = {
    candles: ['body', 'border', 'wick'],
    coordinates: ['yAxis', 'priceChange', 'latest-price'],
    layout: ['navigation-buttons', 'crosshair'],
  };
  for (const [section, ids] of Object.entries(groups)) {
    await clickCss(page, `[data-testid="trading-view-settings-section-${section}"]`);
    await delay(150);
    for (const id of ids) {
      if (await checkboxOn(page, id) !== baseline.checks[id]) {
        await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
      }
    }
    for (const [id, value] of Object.entries(baseline.selects || {})) {
      if (!await page.locator(`[data-testid="${id}"]`).filter({ visible: true }).count()) continue;
      if (await fieldValue(page, id) !== value) await pickSelect(page, id, value);
    }
    if (baseline.colors?.[section]) await restoreColors(page, baseline.colors[section]);
  }
  if (baseline.panel) {
    await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
    await delay(150);
    if (!await checkboxOn(page, 'crosshair')) {
      await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
      await delay(150);
    }
    const panel = page.locator(`[data-testid="trading-view-settings-data-panel-${baseline.panel}"]`).filter({ visible: true }).first();
    await panel.scrollIntoViewIfNeeded();
    if (await panel.getAttribute('aria-checked') !== 'true') await panel.click({ force: true });
    if (baseline.checks.crosshair === false && await checkboxOn(page, 'crosshair')) {
      await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
    }
  }
}

function candleColorPair(page, id) {
  return page.getByTestId(`trading-view-settings-checkbox-${id}`).filter({ visible: true })
    .locator('xpath=ancestor::div[.//*[starts-with(@aria-label, "Color picker,")]][1]')
    .getByRole('button', { name: /^Color picker,/ }).filter({ visible: true });
}

async function changePickerColors(page, pickers) {
  const changes = [];
  for (const picker of pickers) {
    const before = await picker.getAttribute('aria-label');
    assert.match(before ?? '', /^Color picker, /, '颜色入口缺少当前值');
    await picker.click({ timeout });
    const radios = page.locator('[role="radio"][aria-label^="#"]').filter({ visible: true });
    await radios.first().waitFor({ state: 'visible', timeout });
    const hex = before.replace(/^Color picker,\s*/, '').toUpperCase();
    const choices = await radios.evaluateAll(elements => elements.map(el => el.getAttribute('aria-label')));
    // Theme defaults may not be palette options; never commit a color that cannot be restored by this UI.
    if (!choices.some(value => value.toUpperCase() === hex)) {
      await dismissColorPalette(page);
      await closeLayers(page); // discard any color edits made in this draft
      return null;
    }
    const picked = choices.find(value => value.toUpperCase() !== hex);
    assert.ok(picked, '颜色面板没有其他颜色');
    await radios.and(page.getByRole('radio', { name: picked, exact: true })).click({ timeout });
    await dismissColorPalette(page);
    const after = await picker.getAttribute('aria-label');
    assert.equal(after?.toUpperCase(), `Color picker, ${picked}`.toUpperCase(), '颜色入口未回显所选色号');
    changes.push({ before, after });
  }
  return changes;
}

async function readSettings(page) {
  await openSettings(page);
  const snap = { checks: {}, selects: {}, colors: {}, panel: '' };
  const groups = {
    candles: ['body', 'border', 'wick'],
    coordinates: ['yAxis', 'priceChange', 'latest-price'],
    layout: ['navigation-buttons', 'crosshair'],
  };
  const selects = {
    candles: ['trading-view-settings-select-price-change-colors-input', 'trading-view-settings-select-chart-type-input'],
    coordinates: [],
    layout: [
      'trading-view-settings-select-background-style-input',
      'trading-view-settings-select-grid-lines-input',
      'trading-view-settings-select-crosshair-line-style-input',
    ],
  };
  for (const [section, ids] of Object.entries(groups)) {
    await clickCss(page, `[data-testid="trading-view-settings-section-${section}"]`);
    await delay(200);
    for (const id of ids) snap.checks[id] = await checkboxOn(page, id);
    for (const id of selects[section]) {
      if (await page.locator(`[data-testid="${id}"]`).filter({ visible: true }).count()) {
        snap.selects[id] = await fieldValue(page, id);
      }
    }
    snap.colors[section] = await snapshotColors(page);
  }
  await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
  await delay(200);
  snap.panel = await page.evaluate(() => ['top', 'window', 'none'].find(id =>
    document.querySelector(`[data-testid="trading-view-settings-data-panel-${id}"]`)?.getAttribute('aria-checked') === 'true') || '');
  await closeLayers(page);
  return snap;
}

async function restoreSettings(page, baseline) {
  await openSettings(page);
  await applySettingsBaseline(page, baseline);
  await confirmSettings(page);
  assert.deepEqual(await readSettings(page), baseline, '图表设置未恢复到初始快照');
}

async function pickSelect(page, testId, want = '') {
  const input = page.locator(`[data-testid="${testId}"]`).filter({ visible: true }).first();
  const before = await fieldValue(page, testId);
  if (want && before === want) return { before, picked: before };
  const openMenu = async () => {
    await input.locator('xpath=ancestor::*[@data-testid="select-trigger"][1]').click({ timeout: 4000, force: true });
    await delay(250);
  };
  const items = () => page.locator('[data-testid^="select-item-"]').filter({ visible: true });
  const ensureMenu = async () => {
    if (await items().count()) return;
    await openMenu();
  };
  await ensureMenu();
  const count = await items().count();
  for (let i = 0; i < count; i += 1) {
    await ensureMenu();
    const item = items().nth(i);
    const text = (await item.innerText({ timeout: 4000 })).trim();
    if (text && text === before) continue;
    await item.click({ force: true });
    await delay(200);
    const picked = await fieldValue(page, testId);
    if (picked && picked !== before && (!want || picked === want)) return { before, picked };
  }
  throw new Error(`${testId} 没有可切换选项，当前 ${before}${want ? `，目标 ${want}` : ''}`);
}

const intervalLabel = id => [...INTERVALS, ...MORE].find(([key]) => key === id)?.[1] || id;

async function intervalButtons(page) {
  return page.evaluate(labels => {
    const labelsAll = [...labels, '1周', '1月'];
    return [...document.querySelectorAll('div,button,[role=button]')].flatMap(el => {
      const text = (el.innerText || '').trim();
      const r = el.getBoundingClientRect();
      if (!labelsAll.includes(text) || r.width < 8 || r.height < 8 || r.x > 900 || r.y < 80 || r.y > 420) return [];
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!top || !(el === top || el.contains(top) || top.contains(el))) return [];
      const leaf = [...el.querySelectorAll('*')].find(node => !node.children.length && (node.innerText || '').trim() === text) || el;
      const color = getComputedStyle(leaf).color.match(/rgba?\(([^)]+)\)/);
      const parts = color ? color[1].split(',').map(part => Number(part.trim())) : [0, 0, 0, 0];
      return [{ text, alpha: parts.length === 4 ? parts[3] : 1, x: r.x, y: r.y }];
    });
  }, INTERVALS.map(([, label]) => label));
}

async function currentInterval(page) {
  const buttons = await intervalButtons(page);
  const on = buttons.filter(item => item.alpha >= 0.8).sort((a, b) => b.alpha - a.alpha)[0];
  return [...INTERVALS, ...MORE].find(([, label]) => label === on?.text)?.[0] || '';
}

async function clickIntervalLabel(page, label) {
  const clicked = await page.evaluate(want => {
    const nodes = [...document.querySelectorAll('div,button,[role=button]')].filter(el => {
      const r = el.getBoundingClientRect();
      if ((el.innerText || '').trim() !== want || r.width < 8 || r.x > 900 || r.y < 80 || r.y > 700) return false;
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top && (el === top || el.contains(top) || top.contains(el));
    });
    nodes.sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y);
    const target = nodes[0];
    if (!target) return false;
    target.click();
    return true;
  }, label);
  assert.ok(clicked, `未找到周期 ${label}`);
}

async function chooseInterval(page, id, more = false) {
  if (more) {
    await clickCss(page, '[data-testid="trading-view-native-interval-selector-more-select"]');
    await delay(250);
    const moreId = `[data-testid="trading-view-native-interval-all-${id}"]`;
    if ((await hits(page, moreId)).length) await clickCss(page, moreId);
    else await clickIntervalLabel(page, intervalLabel(id));
  } else {
    await clickIntervalLabel(page, intervalLabel(id));
  }
  await delay(500);
  await chartBox(page);
  assert.equal(await currentInterval(page), id, `周期 ${intervalLabel(id)} 未选中`);
}

async function dismissChartMenu(page) {
  for (let i = 0; i < 4; i += 1) {
    if (!await page.locator('[data-testid^="select-item-"]').filter({ visible: true }).count()) return;
    await page.keyboard.press('Escape').catch(() => {});
    await delay(150);
  }
}

async function currentType(page) {
  await dismissChartMenu(page);
  const icon = await page.locator('[data-testid="trading-view-native-chart-type-select-trigger"]').filter({ visible: true }).first()
    .evaluate(el => [...el.querySelectorAll('use')].map(item => item.getAttribute('href') || '').join(' '));
  const map = [
    ['TradingViewCandlesHlcOutline', '美国线'],
    ['TradingViewCandlesOutline', '蜡烛图'],
    ['TradingViewBarsOutline', '平均 K 线'],
    ['TradingViewLineOutline', '折线图'],
    ['ChartTrending2Outline', '面积图'],
  ];
  return map.find(([name]) => icon.includes(name))?.[1] || '';
}

async function chooseType(page, label) {
  await clickCss(page, '[data-testid="trading-view-native-chart-type-select-trigger"]');
  await delay(250);
  const clicked = await page.evaluate(want => {
    const item = [...document.querySelectorAll('[data-testid^="select-item-"], [role="option"], [role="menuitem"]')]
      .find(el => el.getBoundingClientRect().width > 0 && el.innerText.trim() === want);
    if (!item) return false;
    item.click();
    return true;
  }, label);
  assert.ok(clicked, `图表类型没有 ${label}`);
  await delay(400);
  assert.equal(await currentType(page), label, `图表类型未切到 ${label}`);
}

async function withRestore(page, t, run, scope = 'settings') {
  let baseline;
  try {
    if (scope === 'indicators') baseline = await readIndicators(page);
    if (scope === 'settings') baseline = await readSettings(page);
    if (scope === 'toolbar') {
      baseline = { interval: await currentInterval(page), type: await currentType(page) };
      assert.ok(baseline.interval && baseline.type, '无法读取初始专业周期和图表类型');
    }
  } catch (error) {
    await closeLayers(page);
    await dismissChartMenu(page);
    t.add('前置：读取初始图表状态', 'failed', error.message);
    return;
  }
  try {
    await run();
  } finally {
    try {
      await closeLayers(page);
      await dismissChartMenu(page);
      await setMode(page, 'pro');
      if (scope === 'indicators') {
        await restoreIndicators(page, baseline);
        assert.deepEqual(await readIndicators(page), baseline, '技术指标未恢复到初始快照');
      }
      if (scope === 'settings') await restoreSettings(page, baseline);
      if (scope === 'toolbar') {
        const { interval, type } = baseline;
        if (await currentInterval(page) !== interval) await chooseInterval(page, interval, MORE.some(([id]) => id === interval));
        if (await currentType(page) !== type) await chooseType(page, type);
      }
      await closeLayers(page);
    } catch (error) {
      t.add('恢复图表状态', 'failed', error.message);
      error.fatalRestore = true;
      error.caseResult = t.result();
      throw error;
    }
  }
}

export function desktopChart(screenshotDir) {
  const step = (page, t, name, fn) => safeStep(page, t, name, fn, screenshotDir);

  const cases = [];

  cases.push(['001', '入口与模式切换', async page => {
    const t = createStepTracker('MARKET-CHART-001');
    const ready = await step(page, t, '前置：打开 BTC 详情', async () => {
      const asset = await openAsset(page, 'btc');
      await chartBox(page);
      return asset.name;
    });
    if (!ready) return t.result();
    await step(page, t, 'BTC 显示简易和专业', async () => {
      await modeButton(page, 'simple');
      await modeButton(page, 'pro');
      const mark = await chartMark(page);
      return `绘图 ${mark.box.w.toFixed(0)}x${mark.box.h.toFixed(0)}`;
    });
    await step(page, t, 'BTC 在简易和专业之间切换', async () => {
      await setMode(page, 'simple');
      const ranges = await rangeState(page, false);
      assert.deepEqual(ranges.map(item => item.text), TOKEN_RANGES.map(([, label]) => label));
      assert.equal(await page.locator('[data-testid="trading-view-native-indicators-trigger"]').filter({ visible: true }).count(), 0);
      await setMode(page, 'pro');
      assert.ok(await page.locator('[data-testid="trading-view-chart-switch-trigger"]').filter({ visible: true }).count());
      return '简易显示范围，专业显示原生版';
    });
    for (const kind of ['token', 'stock']) {
      await step(page, t, `${kind === 'token' ? '普通代币' : '股票'}可切换简易和专业`, async () => {
        await openAsset(page, kind);
        await setMode(page, 'simple');
        await chartBox(page);
        await setMode(page, 'pro');
        await chartBox(page);
        return kind;
      });
    }
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return page.url();
    });
    return t.result();
  }]);

  cases.push(['002', '简易图表时间范围', async page => {
    const t = createStepTracker('MARKET-CHART-002');
    const jobs = [
      ['btc', false, TOKEN_RANGES, 'BTC'],
      ['token', false, TOKEN_RANGES, '普通代币'],
      ['stock', true, STOCK_RANGES, '股票'],
    ];
    for (const [kind, stock, ranges, label] of jobs) {
      const ready = await step(page, t, `前置：打开${label}简易图`, async () => {
        await openAsset(page, kind);
        await setMode(page, 'simple');
        return label;
      });
      if (!ready) return t.result();
      await step(page, t, `${label}范围列表`, async () => {
        const state = await rangeState(page, stock);
        assert.deepEqual(state.map(item => item.id), ranges.map(([id]) => id));
        assert.deepEqual(state.map(item => item.text), ranges.map(([, text]) => text));
        if (stock) {
          assert.equal(state.some(item => item.id === '1H' || item.id === 'All'), false, '股票简易图出现 1时或全部');
        }
        return state.map(item => item.text).join('、');
      });
      await step(page, t, `${label}逐项切换范围`, async () => {
        for (const [id, text] of ranges) {
          await clickRange(page, stock, id);
          await chartBox(page);
          assert.equal(await selectedRange(page, stock), id, `${label} ${text} 未选中`);
        }
        return ranges.map(([, text]) => text).join('、');
      });
    }
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['003', '专业周期与图表类型', async page => {
    const t = createStepTracker('MARKET-CHART-003');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    try {
    await withRestore(page, t, async () => {
      await step(page, t, '周期栏和原生版', async () => {
        await dismissChartMenu(page);
        const end = Date.now() + timeout;
        let labels = [];
        while (Date.now() < end) {
          labels = [...new Set((await intervalButtons(page)).map(item => item.text))];
          if (labels.length === INTERVALS.length) break;
          await delay(200);
        }
        assert.deepEqual(labels, INTERVALS.map(([, label]) => label));
        assert.ok(await page.locator('[data-testid="trading-view-native-interval-selector-more-select"]').filter({ visible: true }).count());
        const engine = await page.locator('[data-testid="trading-view-chart-switch-trigger"]').filter({ visible: true }).first().innerText();
        assert.match(engine, /原生版/);
        return labels.join('、');
      });
      await step(page, t, '切换常用周期和更多周期', async () => {
        for (const [id] of INTERVALS) await chooseInterval(page, id);
        for (const [id] of MORE) await chooseInterval(page, id, true);
        return '1分至1月';
      });
      await step(page, t, '切换五种图表类型', async () => {
        await clickCss(page, '[data-testid="trading-view-native-chart-type-select-trigger"]');
        await delay(250);
        const listed = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="select-item-"]')]
          .filter(el => el.getBoundingClientRect().width > 0).map(el => el.innerText.trim()));
        assert.deepEqual(listed, TYPES);
        await page.keyboard.press('Escape');
        for (const label of TYPES) {
          const before = await chartMark(page);
          await chooseType(page, label);
          assert.equal(await currentType(page), label, `图表类型未切到 ${label}`);
          if (label !== TYPES[0]) await waitMarkChange(page, before, label);
        }
        return TYPES.join('、');
      });
    }, 'toolbar');
    } catch (error) {
      if (error.fatalRestore) return t.result();
      throw error;
    }
    for (const kind of ['token', 'stock']) {
      await step(page, t, `${kind === 'token' ? '普通代币' : '股票'}专业周期可切换`, async () => {
        await openAsset(page, kind);
        await setMode(page, 'pro');
        await chooseInterval(page, '15');
        await clickCss(page, '[data-testid="trading-view-native-chart-type-select-trigger"]');
        await delay(300);
        const listed = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="select-item-"]')]
          .filter(el => el.getBoundingClientRect().width > 0).map(el => el.innerText.trim()));
        assert.ok(listed.includes('蜡烛图'), listed.join('、') || '图表类型列表为空');
        await page.keyboard.press('Escape');
        return listed.join('、');
      });
    }
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['004', '技术指标', async page => {
    const t = createStepTracker('MARKET-CHART-004');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await withRestore(page, t, async () => {
      await step(page, t, '指标列表', async () => {
        await openIndicators(page);
        await selectIndicatorScope(page, 'main', MAIN[0]);
        const main = await page.locator('[data-testid="trading-view-indicator-sidebar"]').filter({ visible: true }).first().innerText();
        for (const id of MAIN) assert.match(main, new RegExp(`(?:^|\\n)${id}(?:\\n|$)`));
        await clickCss(page, '[data-testid="trading-view-indicator-scope-sub"]');
        await delay(200);
        const sub = await page.locator('[data-testid="trading-view-indicator-sidebar"]').filter({ visible: true }).first().innerText();
        for (const id of SUB) assert.ok(sub.split('\n').some(line => line.trim() === id || line.trim().startsWith(id + ' ')), `副图缺少 ${id}`);
        const footer = await page.locator('[data-testid="trading-view-indicator-settings-footer"]').filter({ visible: true }).first().innerText();
        assert.match(footer, /重置/);
        assert.match(footer, /确认/);
        await closeLayers(page);
        return `主图 ${MAIN.length}，副图 ${SUB.length}`;
      });
      await step(page, t, '逐个开关主图指标', async () => {
        const done = [];
        for (const id of MAIN) {
          const before = await chartMark(page);
          await openIndicators(page);
          await selectIndicatorScope(page, 'main', id);
          const was = await indicatorOn(page, id);
          await setIndicator(page, id, !was);
          await confirmIndicators(page);
          await waitMarkChange(page, before, id);
          await openIndicators(page);
          await setIndicator(page, id, was);
          await confirmIndicators(page);
          done.push(id);
        }
        return done.join('、');
      });
      await step(page, t, '逐个开关副图指标', async () => {
        const done = [];
        for (const id of SUB) {
          await openIndicators(page);
          await clickCss(page, '[data-testid="trading-view-indicator-scope-sub"]');
          const was = await indicatorOn(page, id);
          if (!was) {
            await setIndicator(page, id, true);
            await confirmIndicators(page);
            assert.equal(await paneVisible(page, id), true, `${id} 副图未出现`);
            await openIndicators(page);
            await setIndicator(page, id, false);
            await confirmIndicators(page);
            assert.equal(await paneVisible(page, id), false, `${id} 副图未移除`);
          } else {
            await setIndicator(page, id, false);
            await confirmIndicators(page);
            assert.equal(await paneVisible(page, id), false, `${id} 关闭后副图仍在`);
            await openIndicators(page);
            await setIndicator(page, id, true);
            await confirmIndicators(page);
            assert.equal(await paneVisible(page, id), true, `${id} 重新打开后副图未出现`);
          }
          done.push(id);
        }
        return done.join('、');
      });
      await step(page, t, '修改 EMA 周期并回显', async () => {
        await openIndicators(page);
        await setIndicator(page, 'EMA', true);
        await clickCss(page, '[data-testid="trading-view-indicator-sidebar-EMA"]');
        const input = page.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input"]').filter({ visible: true }).first();
        const before = await input.inputValue();
        await page.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input-increment"]').filter({ visible: true }).first().click();
        const changed = await input.inputValue();
        assert.notEqual(changed, before, 'EMA 周期未改变');
        await confirmIndicators(page);
        await openIndicators(page);
        await clickCss(page, '[data-testid="trading-view-indicator-sidebar-EMA"]');
        const again = await page.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input"]').filter({ visible: true }).first().inputValue();
        assert.equal(again, changed);
        await page.locator('[data-testid="trading-view-indicator-settings-content"] [data-testid="trading-view-indicator-number-input-decrement"]').filter({ visible: true }).first().click();
        await confirmIndicators(page);
        return `${before}→${changed}`;
      });
      await step(page, t, 'MACD 增加并移除实例', async () => {
        await openIndicators(page);
        await clickCss(page, '[data-testid="trading-view-indicator-scope-sub"]');
        await setIndicator(page, 'MACD', true);
        await clickCss(page, '[data-testid="trading-view-indicator-sidebar-MACD"]');
        await delay(200);
        const countMacd = () => page.evaluate(() => [...document.querySelectorAll('[data-testid^="indicator-pane-resize-MACD"]')]
          .filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().x < 1200).length);
        const macdIds = () => page.evaluate(() => [...document.querySelectorAll('[data-testid^="trading-view-indicator-sidebar-MACD"]')]
          .map(el => el.dataset.testid.replace('trading-view-indicator-sidebar-', ''))
          .filter(id => id === 'MACD' || /^MACD#\d+$/.test(id)));
        const beforeCount = await countMacd();
        const beforeIds = await macdIds();
        await page.locator('[data-testid="trading-view-indicator-sidebar-MACD"]').filter({ visible: true }).first().hover();
        await delay(150);
        await clickCss(page, '[data-testid="trading-view-indicator-sidebar-add-MACD"]');
        await confirmIndicators(page);
        assert.equal(await countMacd(), beforeCount + 1, '新增 MACD 实例后副图数量未增加');
        await openIndicators(page);
        await clickCss(page, '[data-testid="trading-view-indicator-scope-sub"]');
        const extra = (await macdIds()).find(id => !beforeIds.includes(id));
        assert.ok(extra, '新增 MACD 实例没有出现在指标列表');
        await page.locator(`[data-testid="trading-view-indicator-sidebar-${extra}"]`).filter({ visible: true }).first().hover();
        await delay(150);
        await clickCss(page, `[data-testid="trading-view-indicator-sidebar-remove-${extra}"]`);
        await confirmIndicators(page);
        assert.equal(await countMacd(), beforeCount, '移除后 MACD 副图数量未恢复');
        return `MACD 实例 ${beforeCount}→${beforeCount + 1}→${beforeCount}`;
      });
      await step(page, t, '未确认的指标勾选不保留', async () => {
        await openIndicators(page);
        await selectIndicatorScope(page, 'main', 'BOLL');
        const was = await indicatorOn(page, 'BOLL');
        await setIndicator(page, 'BOLL', !was);
        await closeLayers(page);
        await openIndicators(page);
        await selectIndicatorScope(page, 'main', 'BOLL');
        assert.equal(await indicatorOn(page, 'BOLL'), was, '未确认的 BOLL 勾选被保留');
        await closeLayers(page);
        return `BOLL 保持 ${was}`;
      });
    }, 'indicators');
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['005', '十字光标与缩放', async page => {
    const t = createStepTracker('MARKET-CHART-005');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await step(page, t, '专业图移动指针', async () => {
      const box = await chartBox(page);
      const before = await chartMark(page);
      await page.mouse.move(box.x + box.w * 0.35, box.y + box.h * 0.4);
      await delay(200);
      await page.mouse.move(box.x + box.w * 0.62, box.y + box.h * 0.55);
      await waitMarkChange(page, before, '移动指针');
      return '指针移动后画面变化';
    });
    await step(page, t, '专业图缩放和平移', async () => {
      const box = await chartBox(page);
      const interval = await currentInterval(page);
      const before = await chartMark(page);
      await page.mouse.move(box.x + box.w * 0.5, box.y + box.h * 0.45);
      await page.mouse.wheel(0, -240);
      await delay(300);
      await page.mouse.down();
      await page.mouse.move(box.x + box.w * 0.35, box.y + box.h * 0.45);
      await page.mouse.up();
      await waitMarkChange(page, before, '缩放平移');
      assert.ok(interval, '缩放前没有读到当前周期');
      assert.equal(await currentInterval(page), interval);
      return `周期保持 ${intervalLabel(interval)}`;
    });
    await step(page, t, '简易图移动指针', async () => {
      await setMode(page, 'simple');
      const selected = await selectedRange(page, false);
      const box = await chartBox(page);
      await page.mouse.move(box.x + box.w * 0.4, box.y + box.h * 0.5);
      await chartBox(page);
      assert.equal(await selectedRange(page, false), selected);
      return selected;
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['006', '画图、全屏与布局', async page => {
    const t = createStepTracker('MARKET-CHART-006');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await step(page, t, '画图工具栏', async () => {
      const labels = await page.evaluate(() => {
        const bar = [...document.querySelectorAll('[data-testid="chart-drawing-toolbar"]')]
          .find(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().x < 400);
        return [...(bar?.querySelectorAll('[aria-label]') || [])].map(el => el.getAttribute('aria-label'));
      });
      for (const name of ['趋势线', '斐波那契', '矩形', '文字', '测量', '撤消', '重做']) {
        assert.ok(labels.some(label => label?.includes(name)), `画图工具缺少 ${name}：${labels.join('、')}`);
      }
      return labels.filter(Boolean).slice(0, 8).join('、');
    });
    await step(page, t, '趋势线绘制后撤销', async () => {
      const box = await chartBox(page);
      const before = await chartMark(page);
      await page.locator('[aria-label="趋势线"]').filter({ visible: true }).first().click();
      await page.mouse.click(box.x + box.w * 0.35, box.y + box.h * 0.4);
      await page.mouse.click(box.x + box.w * 0.55, box.y + box.h * 0.55);
      await waitMarkChange(page, before, '趋势线');
      const drawn = await chartMark(page);
      await page.locator('[aria-label^="撤消"], [aria-label^="撤销"]').filter({ visible: true }).first().click();
      await waitMarkChange(page, drawn, '撤销');
      await page.keyboard.press('Escape');
      return '趋势线已撤销';
    });
    await step(page, t, '全屏后退出', async () => {
      const before = await chartBox(page);
      const toggle = (await hits(page, '[data-testid="trading-view-native-fullscreen-toggle"]')).length
        ? '[data-testid="trading-view-native-fullscreen-toggle"]'
        : '[data-testid="stock-chart-fullscreen-toggle"]';
      await clickCss(page, toggle);
      await delay(500);
      const wide = await chartBox(page);
      assert.ok(wide.w > before.w + 20 || wide.h > before.h + 20, `全屏后尺寸 ${wide.w}x${wide.h}`);
      await clickCss(page, toggle);
      await delay(500);
      await setMode(page, 'pro');
      return `${before.w.toFixed(0)}→${wide.w.toFixed(0)}`;
    });
    await step(page, t, '打开布局菜单后关闭', async () => {
      const interval = await currentInterval(page);
      await clickCss(page, '[data-testid="trading-view-native-layouts-trigger"]');
      await delay(300);
      const text = await page.locator('[data-testid="trading-view-native-layouts-menu"]').filter({ visible: true }).first().innerText();
      for (const name of ['保存布局', '自动保存', '创建副本', '重命名', '新建布局', '导出图表数据', '打开布局']) {
        assert.ok(text.includes(name), `布局菜单缺少 ${name}`);
      }
      await page.keyboard.press('Escape');
      await delay(200);
      assert.equal(await currentInterval(page), interval);
      return interval || '布局菜单已关闭';
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['007', '跨资产专业图表', async page => {
    const t = createStepTracker('MARKET-CHART-007');
    for (const [kind, label] of [['btc', 'BTC'], ['token', '普通代币'], ['stock', '股票']]) {
      await step(page, t, `${label}专业图和指标列表`, async () => {
        await openAsset(page, kind);
        await setMode(page, 'pro');
        await chartBox(page);
        for (const id of ['trading-view-native-indicators-trigger', 'trading-view-native-chart-settings-trigger', 'trading-view-chart-switch-trigger']) {
          assert.ok((await hits(page, `[data-testid="${id}"]`)).length, `${label} 缺少 ${id}`);
        }
        await openIndicators(page);
        const main = await page.locator('[data-testid="trading-view-indicator-sidebar"]').filter({ visible: true }).first().innerText();
        assert.ok(MAIN.every(id => main.includes(id)), `${label} 主图指标不全`);
        await closeLayers(page);
        assert.match(page.url(), /\/market\/(token|stock)\//);
        return label;
      });
    }
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['008', '设置入口与弹窗', async page => {
    const t = createStepTracker('MARKET-CHART-008');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await step(page, t, '打开图表设置', async () => {
      await openSettings(page);
      const text = await settingsText(page);
      assert.match(text, /图表设置/);
      assert.match(text, /K线/);
      assert.match(text, /坐标/);
      assert.match(text, /版面/);
      assert.equal(text.includes('事件'), false, '设置弹窗仍显示事件页');
      assert.match(text, /重置/);
      assert.match(text, /确认/);
      return text.slice(0, 80);
    });
    await step(page, t, '切换三个页签', async () => {
      await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
      assert.match(await settingsText(page), /涨跌颜色/);
      assert.match(await settingsText(page), /主体/);
      await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
      assert.match(await settingsText(page), /Y 轴/);
      assert.match(await settingsText(page), /最新价格/);
      await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
      assert.match(await settingsText(page), /导航按钮/);
      assert.match(await settingsText(page), /K 线摘要/);
      return 'K线、坐标、版面';
    });
    await step(page, t, '关闭后未确认修改不保留', async () => {
      await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        const was = await checkboxOn(page, 'body');
        await clickCss(page, '[data-testid="trading-view-settings-checkbox-body"]');
        await closeLayers(page);
        await openSettings(page);
      assert.equal(await checkboxOn(page, 'body'), was, '关闭后主体勾选被保留');
      await closeLayers(page);
      return `主体保持 ${was}`;
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['009', 'K 线设置', async page => {
    const t = createStepTracker('MARKET-CHART-009');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await withRestore(page, t, async () => {
      await step(page, t, '切换涨跌颜色', async () => {
        const before = await chartBaseline(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        const choice = await pickSelect(page, 'trading-view-settings-select-price-change-colors-input');
        await confirmSettings(page);
        await waitMarkChange(page, before, '涨跌颜色');
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        assert.equal(await fieldValue(page, 'trading-view-settings-select-price-change-colors-input'), choice.picked);
        await closeLayers(page);
        return `${choice.before}→${choice.picked}`;
      });
      for (const id of ['body', 'border', 'wick']) {
        await step(page, t, `切换${id}`, async () => {
          const before = await chartBaseline(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
          const was = await checkboxOn(page, id);
          await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
          await confirmSettings(page);
          await waitMarkChange(page, before, id);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
          assert.equal(await checkboxOn(page, id), !was);
          await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
          await confirmSettings(page);
          return `${id} ${was}→${!was}`;
        });
      }
      await step(page, t, '更换主体涨跌颜色', async () => {
        let before = await chartBaseline(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        if (!await checkboxOn(page, 'body')) {
          await clickCss(page, '[data-testid="trading-view-settings-checkbox-body"]');
          await confirmSettings(page);
          before = await chartMark(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        }
        const pickers = candleColorPair(page, 'body');
        assert.equal(await pickers.count(), 2, '主体涨跌颜色入口不完整');
        const changes = await changePickerColors(page, [pickers.nth(0), pickers.nth(1)]);
        if (!changes) return 'SKIP: 主体原配色不在调色板中，未提交颜色变更';
        const [up, down] = changes;
        await confirmSettings(page);
        await waitMarkChange(page, before, '主体颜色');
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        assert.equal(await pickers.nth(0).getAttribute('aria-label'), up.after);
        assert.equal(await pickers.nth(1).getAttribute('aria-label'), down.after);
        await closeLayers(page);
        return `${up.before}/${down.before}→${up.after}/${down.after}`;
      });
      for (const [id, name] of [['border', '边框'], ['wick', '影线']]) {
        await step(page, t, `更换${name}涨跌颜色`, async () => {
          let before = await chartBaseline(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
          if (!await checkboxOn(page, id)) {
            await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
            await confirmSettings(page);
            before = await chartMark(page);
            await openSettings(page);
            await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
          }
          const pickers = candleColorPair(page, id);
          assert.equal(await pickers.count(), 2, `${name}涨跌颜色入口不完整`);
          const changes = await changePickerColors(page, [pickers.nth(0), pickers.nth(1)]);
          if (!changes) return `SKIP: ${name}原配色不在调色板中，未提交颜色变更`;
          const [up, down] = changes;
          await confirmSettings(page);
          await waitMarkChange(page, before, `${name}颜色`);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
          assert.equal(await pickers.nth(0).getAttribute('aria-label'), up.after);
          assert.equal(await pickers.nth(1).getAttribute('aria-label'), down.after);
          await closeLayers(page);
          return `${up.before}/${down.before}→${up.after}/${down.after}`;
        });
      }
      await step(page, t, '未确认勾选在切页后仍回显', async () => {
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        const was = await checkboxOn(page, 'wick');
        await clickCss(page, '[data-testid="trading-view-settings-checkbox-wick"]');
        await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
        await clickCss(page, '[data-testid="trading-view-settings-section-candles"]');
        assert.equal(await checkboxOn(page, 'wick'), !was);
        await closeLayers(page);
        return '影线草稿保留';
      });
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['010', '坐标设置', async page => {
    const t = createStepTracker('MARKET-CHART-010');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await withRestore(page, t, async () => {
      for (const id of ['yAxis', 'priceChange', 'latest-price']) {
        await step(page, t, `切换${id}`, async () => {
          const before = await chartBaseline(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
          const was = await checkboxOn(page, id);
          await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
          await confirmSettings(page);
          await waitMarkChange(page, before, id);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
          assert.equal(await checkboxOn(page, id), !was);
          await clickCss(page, `[data-testid="trading-view-settings-checkbox-${id}"]`);
          await confirmSettings(page);
          return `${id} 已切换并恢复`;
        });
      }
      await step(page, t, '更换最新价格颜色', async () => {
        let before = await chartBaseline(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
        if (!await checkboxOn(page, 'latest-price')) {
          await clickCss(page, '[data-testid="trading-view-settings-checkbox-latest-price"]');
          await confirmSettings(page);
          before = await chartMark(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
        }
        const pickers = ['up', 'down'].map(id => page.getByTestId(`latest-price-${id}-color-trigger`).filter({ visible: true }));
        for (const picker of pickers) assert.equal(await picker.count(), 1, '最新价格涨跌颜色入口不完整');
        const changes = await changePickerColors(page, pickers);
        if (!changes) return 'SKIP: 最新价格原配色不在调色板中，未提交颜色变更';
        await confirmSettings(page);
        await waitMarkChange(page, before, '最新价格颜色');
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-coordinates"]');
        for (const [index, picker] of pickers.entries()) assert.equal(await picker.getAttribute('aria-label'), changes[index].after);
        await closeLayers(page);
        return changes.map(change => change.after).join('/');
      });
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['011', '版面设置', async page => {
    const t = createStepTracker('MARKET-CHART-011');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await withRestore(page, t, async () => {
      await step(page, t, '切换导航按钮', async () => {
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        const was = await checkboxOn(page, 'navigation-buttons');
        await clickCss(page, '[data-testid="trading-view-settings-checkbox-navigation-buttons"]');
        await confirmSettings(page);
        await chartBox(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        assert.equal(await checkboxOn(page, 'navigation-buttons'), !was);
        await closeLayers(page);
        return `${was}→${!was}`;
      });
      for (const [id, name] of [['trading-view-settings-select-background-style-input', '背景'], ['trading-view-settings-select-grid-lines-input', '网格线'], ['trading-view-settings-select-crosshair-line-style-input', '十字线线型']]) {
        await step(page, t, `修改${name}`, async () => {
          const before = await chartBaseline(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
          const choice = await pickSelect(page, id);
          await confirmSettings(page);
          if (name !== '十字线线型') await waitMarkChange(page, before, name);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
          assert.equal(await fieldValue(page, id), choice.picked);
          await closeLayers(page);
          return `${choice.before}→${choice.picked}`;
        });
      }
      await step(page, t, '关闭十字线后图表仍可绘制', async () => {
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        if (await checkboxOn(page, 'crosshair')) await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
        await confirmSettings(page);
        await chartBox(page);
        const box = await chartBox(page);
        await page.mouse.move(box.x + 40, box.y + 40);
        await chartBox(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        const panel = page.locator('[data-testid="trading-view-settings-data-panel-top"]').filter({ visible: true }).first();
        await panel.scrollIntoViewIfNeeded();
        assert.equal(await panel.getAttribute('aria-disabled'), 'true', '十字线关闭后 K 线摘要仍可选择');
        const line = page.locator('[data-testid="trading-view-settings-select-crosshair-line-style-input"]').filter({ visible: true }).first();
        assert.equal(await line.isDisabled() || await line.getAttribute('aria-disabled') === 'true' || await line.evaluate(el => el.closest('[data-testid="select-trigger"]')?.getAttribute('aria-disabled') === 'true' || getComputedStyle(el).pointerEvents === 'none'), true, '十字线关闭后线型仍可选择');
        await closeLayers(page);
        return '十字线已关闭，摘要和线型禁用';
      });
      await step(page, t, '更换背景、网格和十字线颜色', async () => {
        let before = await chartBaseline(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        if (!await checkboxOn(page, 'crosshair')) {
          await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
          await confirmSettings(page);
          before = await chartMark(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        }
        const pickers = page.locator('[aria-label^="Color picker"][aria-disabled="false"]').filter({ visible: true });
        const count = await pickers.count();
        assert.ok(count >= 1, '版面颜色入口不可用');
        const changed = await changePickerColors(page, Array.from({ length: count }, (_, i) => pickers.nth(i)));
        if (!changed) return 'SKIP: 版面原配色不在调色板中，未提交颜色变更';
        await confirmSettings(page);
        await waitMarkChange(page, before, '版面颜色');
        return changed.map(change => change.after).join(',');
      });
      await step(page, t, '切换 K 线摘要样式', async () => {
        for (const id of ['top', 'window', 'none']) {
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
          if (!await checkboxOn(page, 'crosshair')) {
            await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
            await delay(150);
          }
          const panel = page.locator(`[data-testid="trading-view-settings-data-panel-${id}"]`).filter({ visible: true }).first();
          await panel.scrollIntoViewIfNeeded();
          assert.equal(await panel.getAttribute('aria-disabled'), 'false', `${id} 在十字线启用时仍不可选`);
          await panel.click({ force: true });
          await confirmSettings(page);
          await chartBox(page);
          await openSettings(page);
          await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
          const on = await page.locator(`[data-testid="trading-view-settings-data-panel-${id}"]`).filter({ visible: true }).first()
            .evaluate(el => el.getAttribute('aria-checked') || el.querySelector('[aria-checked]')?.getAttribute('aria-checked') || el.getAttribute('data-state'));
          assert.ok(on === 'true' || on === 'checked' || on === 'on', `${id} 未选中：${on}`);
          await closeLayers(page);
        }
        return '顶部浮层、悬浮窗、无';
      });
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  cases.push(['012', '设置确认、重置与跨资产', async page => {
    const t = createStepTracker('MARKET-CHART-012');
    const ready = await step(page, t, '前置：打开 BTC 专业图', async () => {
      await openAsset(page, 'btc');
      await setMode(page, 'pro');
      return 'BTC';
    });
    if (!ready) return t.result();
    await withRestore(page, t, async () => {
      await step(page, t, '确认后重新打开仍回显', async () => {
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        const was = await checkboxOn(page, 'navigation-buttons');
        await clickCss(page, '[data-testid="trading-view-settings-checkbox-navigation-buttons"]');
        await confirmSettings(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        assert.equal(await checkboxOn(page, 'navigation-buttons'), !was);
        await closeLayers(page);
        return `${!was}`;
      });
      await step(page, t, '重置后确认恢复默认回显', async () => {
        const before = await chartMark(page);
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-mock-reset"]');
        await page.locator('[data-testid="trading-view-settings-section-candles"]').filter({ visible: true }).first()
          .waitFor({ state: 'hidden', timeout });
        assert.equal(await page.locator('[data-testid="trading-view-settings-mock-confirm"]').filter({ visible: true }).count(), 0, '重置后设置弹窗未关闭');
        await waitMarkChange(page, before, '重置');
        const reset = await readSettings(page);
        // Independent defaults from createTradingViewNativeChartSettings(); screenshot checkbox states are not the oracle.
        const defaults = {
          body: true, border: true, wick: true,
          yAxis: true, priceChange: true, 'latest-price': true,
          'navigation-buttons': false, crosshair: true,
        };
        for (const [id, want] of Object.entries(defaults)) {
          assert.equal(reset.checks[id], want, `${id} 未恢复产品默认`);
        }
        const defaultSelects = {
          'trading-view-settings-select-price-change-colors-input': '绿涨红跌',
          'trading-view-settings-select-background-style-input': '实色',
          'trading-view-settings-select-grid-lines-input': '垂直和水平',
          'trading-view-settings-select-crosshair-line-style-input': '点线',
        };
        for (const [id, want] of Object.entries(defaultSelects)) {
          assert.equal(reset.selects[id], want, `${id} 未恢复产品默认`);
        }
        assert.ok(Object.values(reset.colors).some(list => list.length), '重置后缺少颜色选择器');
        return JSON.stringify({ checks: reset.checks, selects: reset.selects });
      });
      await step(page, t, '普通代币与 BTC 回显相同', async () => {
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        const was = await checkboxOn(page, 'crosshair');
        await clickCss(page, '[data-testid="trading-view-settings-checkbox-crosshair"]');
        await confirmSettings(page);
        await openAsset(page, 'token');
        await setMode(page, 'pro');
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        assert.equal(await checkboxOn(page, 'crosshair'), !was, '普通代币未回显 BTC 已确认的十字线设置');
        await closeLayers(page);
        await openAsset(page, 'btc');
        await setMode(page, 'pro');
        await openSettings(page);
        await clickCss(page, '[data-testid="trading-view-settings-section-layout"]');
        assert.equal(await checkboxOn(page, 'crosshair'), !was);
        await closeLayers(page);
        return `十字线 ${!was}`;
      });
    });
    await step(page, t, '恢复：回到 Market 首页', async () => {
      await ensureHome(page);
      return '首页';
    });
    return t.result();
  }]);

  return cases;
}
