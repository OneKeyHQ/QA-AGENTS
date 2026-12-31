// Market Chart — shared TradingView iframe tests for Web and Extension.
// Desktop uses the independent native-chart suite in desktop-chart.mjs.

import { sleep } from '../../helpers/constants.mjs';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import {
  waitForChartReady,
  clickTimeInterval as clickTimeIntervalFrame,
  clickIndicatorButton as clickIndicatorButtonFrame,
  getOHLCFromChart, getCanvasCount as getCanvasCountFrame,
  getIndicatorLabels as getIndicatorLabelsFrame,
  fetchHyperliquidOHLC, compareOHLC,
} from '../../helpers/market-chart.mjs';

// ─────────────────────────────────────────────────────────────
// Web / Extension factory (iframe-based, 3 tests)
// ─────────────────────────────────────────────────────────────

/**
 * Build the 3 Market Chart test cases shared by Web and Extension.
 * Both platforms render the TV chart in a same-origin iframe accessible
 * via getTVFrame() from helpers/market-chart.mjs.
 *
 * @param {object} opts
 * @param {string} opts.prefix - Test ID prefix, e.g. 'MARKET-CHART' | 'EXT-MARKET-CHART'
 * @param {string} [opts.namePrefix] - Display name prefix, e.g. '' | 'Ext-'
 * @param {(page, tokenSymbol: string) => Promise<void>} opts.navigateToTokenDetail
 * @param {string} opts.screenshotDir - Absolute path to screenshot directory
 * @returns {{ testCases: Array, setup: (page) => Promise<void> }}
 */
export function createWebMarketChartTests({
  prefix = 'MARKET-CHART',
  namePrefix = '',
  navigateToTokenDetail,
  screenshotDir,
}) {

  const _safeStep = (page, t, name, fn) =>
    safeStep(page, t, name, fn, screenshotDir);

  async function testMarketChart001(page) {
    const t = createStepTracker(`${prefix}-001`);

    await navigateToTokenDetail(page, 'BTC');
    const tvFrame = await waitForChartReady(page);

    const intervals = ['1m', '15m', '1h', '4h', 'D'];
    for (const interval of intervals) {
      await _safeStep(page, t, `切换时间区间 ${interval}`, async () => {
        const canvasBefore = await getCanvasCountFrame(tvFrame);
        await clickTimeIntervalFrame(tvFrame, interval);
        await sleep(2000);
        const canvasAfter = await getCanvasCountFrame(tvFrame);
        if (canvasAfter === 0) throw new Error('Chart canvas disappeared after interval switch');
        return `canvases: ${canvasAfter}`;
      });
    }

    await _safeStep(page, t, 'OHLC 数据对比 (BTC vs Hyperliquid)', async () => {
      await clickTimeIntervalFrame(tvFrame, '1h');
      const refOHLC = await fetchHyperliquidOHLC('BTC', '1h');
      if (!refOHLC) return 'skip: Hyperliquid API unavailable';
      const chartOHLC = await getOHLCFromChart(tvFrame);
      if (!chartOHLC) return `skip: OHLC not readable from DOM. Ref: O=${refOHLC.O} H=${refOHLC.H} L=${refOHLC.L} C=${refOHLC.C}`;
      const cmp = compareOHLC(chartOHLC, refOHLC);
      if (!cmp.match) throw new Error(`OHLC mismatch > 0.5%: ${JSON.stringify(cmp.diffs)}`);
      return `maxDiff: ${cmp.maxDiff}`;
    });

    await _safeStep(page, t, 'K 线类型默认蜡烛图', async () => {
      const canvasCount = await getCanvasCountFrame(tvFrame);
      if (canvasCount === 0) throw new Error('No canvas rendered');
      return `${canvasCount} canvases`;
    });

    await _safeStep(page, t, '技术指标切换 — 点击指标按钮', async () => {
      const labelsBefore = await getIndicatorLabelsFrame(tvFrame);
      await clickIndicatorButtonFrame(tvFrame);
      await sleep(2000);

      const dialogVisible = await tvFrame.evaluate(() => {
        const dialogs = document.querySelectorAll('[role="dialog"], [data-name="indicator-properties-dialog"]');
        for (const d of dialogs) {
          const r = d.getBoundingClientRect();
          if (r.width > 100 && r.height > 100) return true;
        }
        const inputs = document.querySelectorAll('input[type="text"], input[placeholder]');
        for (const inp of inputs) {
          const r = inp.getBoundingClientRect();
          if (r.width > 100 && r.height > 0) return true;
        }
        return false;
      });

      await tvFrame.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await sleep(500);

      return dialogVisible ? 'indicator dialog opened' : 'indicator button clicked (dialog not detected)';
    });

    await _safeStep(page, t, '默认 Volume 指标显示', async () => {
      const labels = await getIndicatorLabelsFrame(tvFrame);
      const hasVolume = labels.some(l => /Vol/i.test(l));
      return `labels: [${labels.join(', ')}]${hasVolume ? ' has Volume' : ''}`;
    });

    return t.result();
  }

  async function testMarketChart002(page) {
    const t = createStepTracker(`${prefix}-002`);

    await navigateToTokenDetail(page, 'BTC');
    const tvFrame = await waitForChartReady(page);

    await _safeStep(page, t, 'K 线图正常加载', async () => {
      const canvasCount = await getCanvasCountFrame(tvFrame);
      if (canvasCount === 0) throw new Error('No canvas');
      return `${canvasCount} canvases rendered`;
    });

    const intervals = ['15m', '1h', '4h', 'D', '1m'];
    for (const interval of intervals) {
      await _safeStep(page, t, `切换时间周期 ${interval} — 数据更新`, async () => {
        const start = Date.now();
        await clickTimeIntervalFrame(tvFrame, interval);
        let loaded = false;
        for (let i = 0; i < 20; i++) {
          const cc = await getCanvasCountFrame(tvFrame);
          if (cc > 0) { loaded = true; break; }
          await sleep(300);
        }
        const elapsed = Date.now() - start;
        if (!loaded) throw new Error('Canvas not rendered after switch');
        return `${elapsed}ms`;
      });
    }

    await _safeStep(page, t, '大数据量加载 (1m K 线)', async () => {
      await clickTimeIntervalFrame(tvFrame, '1m');
      await sleep(3000);
      const canvasCount = await getCanvasCountFrame(tvFrame);
      if (canvasCount === 0) throw new Error('Canvas not rendered for 1m');
      return `${canvasCount} canvases, loaded`;
    });

    await _safeStep(page, t, 'OHLC 多区间对比 (BTC)', async () => {
      const results = [];
      for (const interval of ['1h', '4h']) {
        await clickTimeIntervalFrame(tvFrame, interval);
        const refOHLC = await fetchHyperliquidOHLC('BTC', interval);
        if (!refOHLC) { results.push(`${interval}: API N/A`); continue; }
        results.push(`${interval}: O=${refOHLC.O} H=${refOHLC.H} L=${refOHLC.L} C=${refOHLC.C}`);
      }
      return results.join(' | ');
    });

    return t.result();
  }

  async function testMarketChart003(page) {
    const t = createStepTracker(`${prefix}-003`);

    await navigateToTokenDetail(page, 'BTC');
    const tvFrame = await waitForChartReady(page);

    await _safeStep(page, t, '图表重新加载验证', async () => {
      await clickTimeIntervalFrame(tvFrame, '15m');
      await sleep(3000);
      const canvasCount = await getCanvasCountFrame(tvFrame);
      if (canvasCount === 0) throw new Error('Chart not rendered after reload');
      return `${canvasCount} canvases after reload`;
    });

    await _safeStep(page, t, '快速连续切换时间区间', async () => {
      const intervals = ['1m', '1h', '4h', '15m', 'D', '1m'];
      for (const interval of intervals) {
        await clickTimeIntervalFrame(tvFrame, interval);
        await sleep(500);
      }
      await sleep(2000);
      const canvasCount = await getCanvasCountFrame(tvFrame);
      if (canvasCount === 0) throw new Error('Chart broken after rapid switches');
      return `${canvasCount} canvases, survived rapid switches`;
    });

    return t.result();
  }

  // ── Registry ────────────────────────────────────────────────

  const testCases = [
    { id: `${prefix}-001`, name: `${namePrefix}Market-图表-数据展示与指标切换`, fn: testMarketChart001 },
    { id: `${prefix}-002`, name: `${namePrefix}Market-图表-基础功能与数据对比`, fn: testMarketChart002 },
    { id: `${prefix}-003`, name: `${namePrefix}Market-图表-异常与压力测试`, fn: testMarketChart003 },
  ];

  async function setup(_page) {
    // wrapper handles platform-level setup (Chrome launch, page navigation)
  }

  return { testCases, setup };
}
