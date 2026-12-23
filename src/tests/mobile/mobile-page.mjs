// 移动端 Page Object 基类 — 封装 WDIO driver 与通用操作 helper。
// Page 只负责导航和元素交互，不做测试断言。

export class MobilePage {
  constructor(driver) {
    this.driver = driver;
    this._helpersPromise = null;
  }

  /** 懒加载 helpers/index.mjs（tap / waitFor / setValue 等） */
  helpers() {
    if (!this._helpersPromise) {
      this._helpersPromise = import('./helpers/index.mjs');
    }
    return this._helpersPromise;
  }

  /** 按 data-testid 点击元素 */
  async tap(testId) {
    const { tap } = await this.helpers();
    return tap(this.driver, testId);
  }

  /** 等待指定 testid 元素出现 */
  async waitFor(testId, opts = {}) {
    const { waitFor } = await this.helpers();
    return waitFor(this.driver, testId, opts);
  }

  async find(testId) {
    const { findByTestId } = await this.helpers();
    return findByTestId(this.driver, testId);
  }

  /** 判断 testid 元素是否可见 */
  async isDisplayed(testId) {
    const { isDisplayed } = await this.helpers();
    return isDisplayed(this.driver, testId);
  }

  /** 向 testid 对应输入框写入文本 */
  async setValue(testId, value) {
    const { setValue } = await this.helpers();
    return setValue(this.driver, testId, value);
  }

  // 地址簿和观察地址共用 ChainSelector。行名称可能合并到无障碍标签。
  async selectFormNetwork(network, formMarker) {
    const rows = {
      Ethereum: 'address-book.network.ethereum',
      Solana: 'address-book.network.solana',
      Cosmos: 'address-book.network.cosmos',
      'XRP Ledger': 'address-book.network.xrp',
    };
    await this.tap('network-selector-input');
    await this.setValue('address-book.network.search', network);
    if (rows[network]) await this.tap(rows[network]);
    else await this.tapText(network);
    await this.waitFor(formMarker, { timeout: 15000 });
    if (await this.platform() === 'android') {
      if (await this.driver.isKeyboardShown()) await this.driver.hideKeyboard();
      await this.driver.waitUntil(async () => !await this.driver.isKeyboardShown(), {
        timeout: 5000, interval: 250, timeoutMsg: '切链后搜索键盘仍遮挡表单',
      });
    }
  }

  /** 按可见文案定位元素（无障碍文本 / label） */
  async byText(text) {
    const { byText } = await this.helpers();
    return byText(this.driver, text);
  }

  async findText(labels) {
    const { findByText } = await this.helpers();
    return findByText(this.driver, labels);
  }

  async waitForText(labels, opts = {}) {
    const { waitVisible } = await this.helpers();
    return waitVisible(this.driver, () => this.findText(labels), String(labels), opts);
  }

  async tapText(labels, opts = {}) {
    const { clickEnabled } = await this.helpers();
    await clickEnabled(await this.waitForText(labels, opts), String(labels));
    return String(labels);
  }

  // Scroll the current native list only. Never tap at fixed coordinates.
  async scrollTo(find, description, { maxSwipes = 4, direction = 'down', reverse = false } = {}) {
    const limit = reverse ? maxSwipes * 2 : maxSwipes;
    for (let i = 0; i <= limit; i++) {
      const el = await find();
      if (el) return el;
      if (i === limit) break;
      const down = i < maxSwipes ? direction === 'down' : direction !== 'down';
      const { width, height } = await this.driver.getWindowSize();
      const x = Math.round(width / 2);
      const top = Math.round(height * 0.3);
      const bottom = Math.round(height * 0.75);
      await this.driver.action('pointer', { parameters: { pointerType: 'touch' } })
        .move({ x, y: down ? bottom : top, duration: 0 })
        .down().move({ x, y: down ? top : bottom, duration: 500 })
        .up().perform();
    }
    throw new Error(`滚动后未找到：${description}`);
  }

  scrollToText(labels, opts) {
    return this.scrollTo(() => this.findText(labels), String(labels), opts);
  }

  async goBack() {
    if (await this.platform() === 'android') {
      await this.driver.back();
    } else {
      const { waitVisible, clickEnabled } = await this.helpers();
      const button = await waitVisible(this.driver, async () =>
        await this.find('nav-header-back') ?? await this.findText(['返回', 'Back']) ??
        await this.find('nav-header-close') ?? await this.find('global.page-close-trigger') ??
        await this.findText(['关闭', 'Close']), '返回或关闭');
      await clickEnabled(button, '返回或关闭');
    }
    return '已请求返回';
  }

  /** 判断可见文案是否出现在屏幕上 */
  async isTextVisible(text) {
    const { isTextVisible } = await this.helpers();
    return isTextVisible(this.driver, text);
  }

  /** 返回当前平台：'ios' | 'android' */
  async platform() {
    const { platformOf } = await this.helpers();
    return platformOf(this.driver);
  }

  /** 保存当前屏幕截图到指定路径 */
  async screenshot(filePath) {
    const { mkdirSync } = await import('node:fs');
    const { dirname } = await import('node:path');
    mkdirSync(dirname(filePath), { recursive: true });
    await this.driver.saveScreenshot(filePath);
    return filePath;
  }
}
