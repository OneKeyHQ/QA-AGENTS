import { MobilePage } from '../../../mobile-page.mjs';
import { lookupTestId } from '../../../../shared/lookup-testid.mjs';

const LOCATOR = {
  defi: 'browser.discover.de-fi',
  defiPage: 'defi.earn-page',
  browser: 'browser.discover.browser',
  dashboard: 'browser.discovery-dashboard-page',
  dashboardReady: 'browser.history.button',
  searchTrigger: 'browser.discover.universal-search',
  search: 'global.universal-search-input',
  address: 'discover.search.trigger',
  addressInput: 'browser.address-search-input',
  expandChrome: 'browser.chrome.expand',
  options: 'browser.bar.options',
  minimize: 'browser.chrome.minimize',
  closeModal: 'global.nav.close',
  backModal: 'global.nav.back',
  grid: 'browser.tab-container',
  pinnedGrid: 'browser.tab-pined-container',
  tab: 'browser.tabs.item',
  pinnedTab: 'browser.tabs.pinned-item',
  activeTab: 'browser.tabs.active-item',
  closeTab: 'browser.tabs.close-item',
  done: 'browser.tabs.done',
  dashboardTabCount: 'browser.header.tabs',
  websiteTabCount: 'browser.bar.tabs',
};

const DISCOVER = ['Discover', '发现', '發現'];
const OPTIONS = ['Options', '选项', '選項'];
const ALL = ['All', '全部'];
const TAB_COUNT = /^(\d+)\s*(?:Tabs|个标签页|個標籤頁)$/u;
const MAX_SWIPES_PER_DIRECTION = 20;

export class UniversalSearchDiscoveryPage extends MobilePage {
  async ready(name, timeout = 10000) {
    await this.driver.waitUntil(() => this.isDisplayed(name), {
      timeout,
      timeoutMsg: `元素 ${name} 未显示`,
    });
    return this.waitFor(name);
  }

  async visibleText(labels) {
    for (const label of labels) {
      if (await this.isTextVisible(label)) return this.byText(label);
    }
    return null;
  }

  async enterDiscovery() {
    const entry = await this.visibleText(DISCOVER);
    if (!await this.isDisplayed(LOCATOR.browser) && entry) await entry.click();
    await this.driver.waitUntil(async () => (
      await this.isDisplayed(LOCATOR.browser) ||
      await this.websiteVisible()
    ), { timeout: 10000, timeoutMsg: '发现入口未就绪，请使用已解锁且提供发现入口的 OneKey 移动端' });
    if (await this.websiteVisible()) await this.minimizeWebsite();
  }

  async openDefi() {
    await (await this.ready(LOCATOR.defi)).click();
    await this.ready(LOCATOR.defiPage);
    await this.driver.waitUntil(async () => !await this.isDisplayed(LOCATOR.dashboardReady), {
      timeout: 10000, timeoutMsg: '发现页未切到 DeFi',
    });
  }

  async openBrowserDashboard() {
    await (await this.ready(LOCATOR.browser)).click();
    await this.ready(LOCATOR.dashboard);
    await this.ready(LOCATOR.dashboardReady);
  }

  async openUniversalSearch() {
    await (await this.ready(LOCATOR.searchTrigger)).click();
    await this.ready(LOCATOR.search);
  }

  async fieldValue(name) {
    const field = await this.ready(name);
    const attribute = await this.platform() === 'ios' ? 'value' : 'text';
    return (await field.getAttribute(attribute))?.trim() || '';
  }

  async searchForWebsite(query, website) {
    await this.setValue(LOCATOR.search, query);
    await this.selectDappsTab();
    await this.driver.waitUntil(() => this.isTextVisible(website), {
      timeout: 20000,
      timeoutMsg: `dApps 结果中未显示 ${website}`,
    });
    return this.fieldValue(LOCATOR.search);
  }

  async selectDappsTab() {
    let allTab;
    await this.driver.waitUntil(async () => {
      allTab = await this.visibleText(ALL);
      return Boolean(allTab);
    }, { timeout: 18000, timeoutMsg: '通用搜索未显示全部 Tab' });
    const { y, height } = await this.driver.getElementRect(allTab.elementId);
    const tabCenter = Math.round(y + height / 2);
    const { width } = await this.driver.getWindowRect();
    const left = Math.round(width * 0.2);
    const right = Math.round(width * 0.8);
    let dAppsTab;
    let attempts = 0;
    await this.driver.waitUntil(async () => {
      // Native TabBar's horizontal FlashList has no tab testID. Match the
      // label in the same row as All, excluding the section title in results.
      const labels = await this.driver.$$('//*[@text="dApps" or @label="dApps" or @content-desc="dApps"]');
      for (const label of labels) {
        if (!await label.isDisplayed()) continue;
        const rect = await this.driver.getElementRect(label.elementId);
        if (rect.x < width && rect.x + rect.width > 0 &&
            Math.abs(rect.y + rect.height / 2 - tabCenter) < height) {
          dAppsTab = label;
          return true;
        }
      }
      const [fromX, toX] = attempts++ % 4 < 2 ? [right, left] : [left, right];
      await this.driver.swipe({
        from: { x: fromX, y: tabCenter },
        to: { x: toX, y: tabCenter },
        duration: 350,
      });
      return false;
    }, { timeout: 20000, interval: 800, timeoutMsg: '通用搜索顶栏未显示 dApps Tab' });
    await dAppsTab.click();
  }

  async selectWebsite(website) {
    await (await this.byText(website)).click();
  }

  async waitForWebsite() {
    await this.driver.waitUntil(async () => (
      !await this.isDisplayed(LOCATOR.search) && await this.websiteVisible()
    ), { timeout: 20000, timeoutMsg: '未进入发现浏览器的网页视图' });
  }

  async webViewVisible() {
    const viewClass = await this.platform() === 'ios'
      ? 'XCUIElementTypeWebView'
      : 'android.webkit.WebView';
    const views = await this.driver.$$(`//${viewClass}`);
    for (const view of views) {
      if (await view.isDisplayed()) return true;
    }
    return false;
  }

  async websiteVisible() {
    return await this.isDisplayed(LOCATOR.expandChrome) ||
      await this.isDisplayed(LOCATOR.websiteTabCount) ||
      (await this.webViewVisible() && Boolean(await this.readTabCount({ website: true })));
  }

  async waitForWebsiteView() {
    await this.driver.waitUntil(() => this.webViewVisible(), {
      timeout: 20000, timeoutMsg: '发现浏览器未显示原生网页视图',
    });
  }

  async expandWebsiteChrome() {
    if (await this.isDisplayed(LOCATOR.expandChrome)) {
      await (await this.ready(LOCATOR.expandChrome)).click();
    }
  }

  async minimizeWebsite() {
    await this.expandWebsiteChrome();
    const options = await this.visibleText(OPTIONS) ?? await this.ready(LOCATOR.options);
    await options.click();
    await (await this.ready(LOCATOR.minimize)).click();
    await this.ready(LOCATOR.dashboardReady, 12000);
  }

  async closeSearchIfOpen() {
    if (!await this.isDisplayed(LOCATOR.search) &&
        !await this.isDisplayed(LOCATOR.addressInput)) return;
    const close = await this.isDisplayed(LOCATOR.closeModal) ? LOCATOR.closeModal : LOCATOR.backModal;
    await (await this.ready(close)).click();
    await this.driver.waitUntil(async () => (
      !await this.isDisplayed(LOCATOR.search) && !await this.isDisplayed(LOCATOR.addressInput)
    ), { timeout: 10000, timeoutMsg: '搜索弹窗未关闭' });
  }

  async readWebsiteUrl(hostname) {
    await this.expandWebsiteChrome();
    // The domain is the accessible wrapper for the browser address capsule.
    // Its child carries the registered testID on platforms exposing both.
    const address = await this.visibleText([hostname]) ?? await this.ready(LOCATOR.address);
    await address.click();
    try {
      return await this.fieldValue(LOCATOR.addressInput);
    } finally {
      await this.closeSearchIfOpen();
    }
  }

  async readTabCount({ website = false } = {}) {
    // Mobile ChromePressable owns the accessibility label. Its nested
    // browser-header-tabs / browser-bar-tabs testID may be flattened on iOS.
    const android = await this.platform() === 'android';
    const attribute = android ? 'content-desc' : 'label';
    const predicates = ['Tabs', '个标签页', '個標籤頁']
      .map(label => `contains(@${attribute}, "${label}")`).join(' or ');
    const elements = await this.driver.$$(`//*[${predicates}]`);
    const buttons = [];
    for (const element of elements) {
      const label = await element.getAttribute(attribute);
      const count = TAB_COUNT.exec(label?.trim() || '');
      if (count && await element.isDisplayed()) {
        const { y } = await this.driver.getElementRect(element.elementId);
        buttons.push({ count: Number(count[1]), element, y });
      }
    }
    // On tablets both the dashboard header and webpage toolbar can be visible.
    return buttons.sort((a, b) => website ? b.y - a.y : a.y - b.y)[0] ?? null;
  }

  async dynamicTabElements(name, id) {
    const platform = await this.platform();
    const { found, source_testid: prefix } = lookupTestId(name, platform);
    if (!found) throw new Error(`缺少移动端浏览器标签定位 ${name}`);
    const android = platform === 'android';
    const attrs = android ? ['resource-id', 'content-desc'] : ['name'];
    const nativeId = id === undefined ? prefix : `${prefix}${id}`;
    const forms = attrs.map(attr => id === undefined
      ? `starts-with(@${attr}, "${nativeId}")`
      : `@${attr}="${nativeId}"`);
    if (android) {
      const value = `":id/${nativeId}"`;
      forms.push(id === undefined
        ? `contains(@resource-id, ${value})`
        : `substring(@resource-id, string-length(@resource-id) - string-length(${value}) + 1)=${value}`);
    }
    const elements = await this.driver.$$(`//*[${forms.join(' or ')}]`);
    return { elements, attrs, prefix };
  }

  async visibleTabIds(name) {
    const { elements, attrs, prefix } = await this.dynamicTabElements(name);
    const ids = [];
    for (const element of elements) {
      if (!await element.isDisplayed()) continue;
      for (const attr of attrs) {
        const nativeId = (await element.getAttribute(attr))?.split(':id/').at(-1);
        if (nativeId?.startsWith(prefix)) {
          const id = nativeId.slice(prefix.length);
          if (/^[A-Za-z0-9_-]+$/u.test(id)) ids.push(id);
          break;
        }
      }
    }
    return ids;
  }

  async openTabGrid({ website = false } = {}) {
    if (website) await this.expandWebsiteChrome();
    const button = await this.readTabCount({ website });
    if (!button) {
      if (website || await this.isDisplayed(LOCATOR.dashboardTabCount)) {
        throw new Error('浏览器标签计数不可读，请使用中文或英文界面');
      }
      await this.ready(LOCATOR.dashboardReady);
      return 0; // The dashboard omits the count button when all tabs are closed.
    }
    await button.element.click();
    await this.ready(LOCATOR.done);
    return button.count;
  }

  async readTabGrid(count) {
    if (count === 0) return { ids: [], activeId: null, pinnedIds: [] };
    await this.ready(LOCATOR.grid);
    const ids = new Set();
    const activeIds = new Set();
    const pinnedIds = new Set();
    const readVisible = async () => {
      const pinned = await this.visibleTabIds(LOCATOR.pinnedTab);
      const currentIds = [...await this.visibleTabIds(LOCATOR.tab), ...pinned];
      for (const id of pinned) pinnedIds.add(id);
      for (const id of currentIds) ids.add(id);
      for (const id of await this.visibleTabIds(LOCATOR.activeTab)) activeIds.add(id);
      return currentIds.toSorted().join(',');
    };
    let visible = await readVisible();
    // The list initially scrolls around the active card. Walk both directions
    // in each list when its virtualized rows do not cover the count yet.
    for (const [container, directions] of [
      [LOCATOR.grid, ['up', 'down']],
      [LOCATOR.pinnedGrid, ['left', 'right']],
    ]) {
      if (ids.size >= count || !await this.isDisplayed(container)) continue;
      const element = await this.ready(container);
      for (const direction of directions) {
        for (let i = 0; i < MAX_SWIPES_PER_DIRECTION && ids.size < count; i++) {
          await this.driver.swipe({ direction, scrollableElement: element, percent: 0.6, duration: 350 });
          const previous = visible;
          visible = await readVisible();
          if (i > 0 && previous === visible) break;
        }
      }
    }
    if (ids.size !== count || activeIds.size > 1) {
      throw new Error(`浏览器标签快照不完整：计数 ${count}，读取 ${ids.size}，高亮 ${activeIds.size}`);
    }
    return { ids: [...ids], activeId: [...activeIds][0] ?? null, pinnedIds: [...pinnedIds] };
  }

  async closeTabGridIfOpen() {
    if (await this.isDisplayed(LOCATOR.done)) {
      await (await this.ready(LOCATOR.done)).click();
      await this.waitForTabGridClosed();
    }
  }

  async waitForTabGridClosed() {
    await this.driver.waitUntil(async () => !await this.isDisplayed(LOCATOR.done), {
      timeout: 10000,
      timeoutMsg: '浏览器标签列表未关闭',
    });
  }

  async captureBrowserTabs(options = {}) {
    try {
      return await this.readTabGrid(await this.openTabGrid(options));
    } finally {
      await this.closeTabGridIfOpen();
    }
  }

  async tabControl(name, id) {
    const visibleControl = async () => {
      const { elements } = await this.dynamicTabElements(name, id);
      for (const element of elements) {
        if (await element.isDisplayed()) return element;
      }
      return null;
    };
    const initial = await visibleControl();
    if (initial) return initial;

    const grid = await this.ready(LOCATOR.grid);
    for (const direction of ['up', 'down']) {
      let previous = '';
      for (let i = 0; i < MAX_SWIPES_PER_DIRECTION; i++) {
        await this.driver.swipe({ direction, scrollableElement: grid, percent: 0.6, duration: 350 });
        const control = await visibleControl();
        if (control) return control;
        const visible = (await this.visibleTabIds(LOCATOR.tab)).join(',');
        if (i > 0 && visible === previous) break;
        previous = visible;
      }
    }
    throw new Error(`找不到标签 ${id} 的 ${name} 控件`);
  }

  async closeAddedTab(id, { website, active }) {
    try {
      await this.openTabGrid({ website });
      await (await this.tabControl(LOCATOR.closeTab, id)).click();
      if (active) await this.waitForTabGridClosed();
    } finally {
      await this.closeTabGridIfOpen();
    }
  }

  async restoreActiveTab(id) {
    try {
      await this.openTabGrid();
      await (await this.tabControl(LOCATOR.tab, id)).click();
      await this.waitForTabGridClosed();
      await this.waitForWebsite();
      await this.minimizeWebsite();
    } finally {
      await this.closeTabGridIfOpen();
    }
  }
}
