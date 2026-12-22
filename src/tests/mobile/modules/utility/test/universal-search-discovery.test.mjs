import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { DISCOVERY_SEARCH_CASE } from '../data/universal-search-discovery.mjs';
import { UniversalSearchDiscoveryPage } from '../pages/universal-search-discovery.mjs';

export const platform = 'mobile';
export const displayName = '通用搜索';
export const categoryTitle = '通用';

const screenshotDir = resolve(import.meta.dirname, '../../../../../../shared/results/mobile/utility');

function addedTabs(before, after) {
  assert.ok(before.ids.every(id => after.ids.includes(id)), '原有标签有缺失，无法安全清理');
  return after.ids.filter(id => !before.ids.includes(id));
}

function assertNewActiveTab(before, after) {
  const added = addedTabs(before, after);
  assert.equal(added.length, 1, '搜索结果应新增一个标签');
  assert.equal(after.activeId, added[0], '新增标签未激活');
  return added[0];
}

export function assertNewWebsiteTab(before, after, url, expectedOrigin) {
  const tabId = assertNewActiveTab(before, after);
  const observed = URL.parse(url);
  assert.ok(observed?.protocol === 'https:' && !observed.username && !observed.password &&
    observed.origin === expectedOrigin, `新标签网站不符，期望 ${expectedOrigin}`);
  return tabId;
}

export const testCases = [{
  id: DISCOVERY_SEARCH_CASE.id,
  name: DISCOVERY_SEARCH_CASE.name,
  fn: async (driver) => {
    const t = createStepTracker(DISCOVERY_SEARCH_CASE.id);
    const page = new UniversalSearchDiscoveryPage(driver);
    const { query, website, origin } = DISCOVERY_SEARCH_CASE;
    const step = (name, fn) => safeStep(driver, t, name, fn, screenshotDir);
    let before;
    let openingAttempted = false;
    let discoveryEntered = false;
    let createdTabId;

    async function exercise() {
      if (!await step('前置：在发现浏览器记录已有标签并切到 DeFi', async () => {
        await page.enterDiscovery();
        discoveryEntered = true;
        await page.openBrowserDashboard();
        before = await page.captureBrowserTabs();
        // A pinned card marks selection only by border color in the native UI.
        assert.ok(before.activeId || before.pinnedIds.length === 0,
          '无法确认原有固定标签的活动状态，不能验证测试后的恢复');
        await page.openDefi();
        return `发现 DeFi 就绪，浏览器已有 ${before.ids.length} 个标签`;
      })) return;

      if (!await step('打开通用搜索并输入 uniswap，等待 dApps 的 Uniswap 项', async () => {
        await page.openUniversalSearch();
        assert.equal(await page.searchForWebsite(query, website), query, '通用搜索未保留查询词');
        return `dApps 结果显示 ${website}`;
      })) return;

      if (!await step('点击 Uniswap 网站项并进入发现浏览器网页', async () => {
        openingAttempted = true;
        await page.selectWebsite(website);
        await page.waitForWebsite();
        await page.waitForWebsiteView();
        return '发现浏览器工具栏和网页视图已显示';
      })) return;

      await step('验证唯一新增的活动标签所打开的网站', async () => {
        const after = await page.captureBrowserTabs({ website: true });
        const activeTabId = assertNewActiveTab(before, after);
        const url = await page.readWebsiteUrl(new URL(origin).hostname);
        const afterUrl = await page.captureBrowserTabs({ website: true });
        assert.equal(afterUrl.activeId, activeTabId, '读取地址期间活动标签发生变化');
        createdTabId = assertNewWebsiteTab(before, afterUrl, url, origin);
        return `新增活动标签 ${createdTabId}，地址栏站点为 ${origin}`;
      });
    }

    try {
      await exercise();
    } finally {
      let browserRestored = !openingAttempted;
      if (openingAttempted) {
        browserRestored = await step('恢复并读回原有浏览器标签', async () => {
          await page.closeSearchIfOpen();
          const websiteShown = await page.websiteVisible();
          if (!websiteShown) {
            await page.enterDiscovery();
            await page.openBrowserDashboard();
          }
          const current = await page.captureBrowserTabs({ website: websiteShown });
          const added = addedTabs(before, current);
          assert.ok(createdTabId || added.length === 0, '无法确认新增标签由本用例打开，原有标签恢复未验证');
          const shouldClose = added.includes(createdTabId);
          const closingActiveTab = shouldClose && current.activeId === createdTabId;
          if (shouldClose) {
            await page.closeAddedTab(createdTabId, {
              active: closingActiveTab,
              website: websiteShown,
            });
          }
          assert.ok(added.every(id => id === createdTabId), '发现其他新增标签，原有标签恢复未验证');
          if (!closingActiveTab) {
            assert.equal(current.activeId, before.activeId, '清理前活动标签已变化，原有标签恢复未验证');
          }
          if (await page.websiteVisible()) await page.minimizeWebsite();
          await page.openBrowserDashboard();
          if (closingActiveTab && before.activeId) {
            await page.restoreActiveTab(before.activeId);
          }
          const restored = await page.captureBrowserTabs();
          assert.deepEqual(restored.ids.toSorted(), before.ids.toSorted(), '浏览器标签未恢复');
          assert.deepEqual(restored.pinnedIds.toSorted(), before.pinnedIds.toSorted(), '固定标签未恢复');
          assert.equal(restored.activeId, before.activeId, '活动标签未恢复');
          return `读回 ${restored.ids.length} 个原有标签`;
        });
      }
      if (discoveryEntered && browserRestored) {
        await step('恢复发现 DeFi', async () => {
          await page.closeSearchIfOpen();
          if (await page.websiteVisible()) await page.minimizeWebsite();
          await page.openDefi();
          return '已返回发现 DeFi';
        });
      }
    }
    return t.result();
  },
}];

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

if (process.argv[1]) runAsMain(import.meta.url, run);
