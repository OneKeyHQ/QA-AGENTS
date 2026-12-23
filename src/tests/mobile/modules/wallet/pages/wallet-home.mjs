import { MobilePage } from '../../../mobile-page.mjs';
import { clickEnabled, waitVisible } from '../../../helpers/index.mjs';

// 手机新版：home-profile-avatar → 个人抽屉；旧版：moreActions → 操作中心。
export class WalletHomePage extends MobilePage {
  async waitForReady(opts = {}) {
    await this.waitFor('wallet.home.header', { timeout: opts.timeout ?? 15000 });
    await this.waitFor('wallet.account.selector.trigger');
    return '钱包页头和账户选择器可见';
  }

  async ensureHome() {
    if (!await this.find('wallet.home.header')) {
      const tab = await this.findTab(['钱包', 'Wallet']);
      if (tab) await clickEnabled(tab, '钱包 Tab');
    }
    return this.waitForReady();
  }

  async findTab(labels) {
    const { height } = await this.driver.getWindowSize();
    const { findByText } = await this.helpers();
    // Exclude matching action buttons in the wallet body (e.g. Trade).
    return findByText(this.driver, labels, async element =>
      (await element.getLocation()).y >= height * 0.75);
  }

  async assertTab(labels) {
    const tab = await waitVisible(this.driver, () => this.findTab(labels), `底部 ${labels[0]}`);
    if (!await tab.isEnabled()) throw new Error(`${labels[0]} Tab 不可用`);
    return `${labels[0]} 位于底部且可用`;
  }

  async assertElementVisible(testId) {
    const el = await this.waitFor(testId);
    if (!await el.isEnabled()) throw new Error(`${testId} 不可用`);
    return `${testId} 可见且可用`;
  }

  async menuTrigger() {
    return waitVisible(this.driver, async () => {
      if (await this.find('wallet.home.profile-avatar')) return 'wallet.home.profile-avatar';
      if (await this.find('wallet.home.more_actions')) return 'wallet.home.more_actions';
      return null;
    }, '个人头像或更多');
  }

  async assertSearch() {
    const search = await waitVisible(this.driver, async () =>
      await this.find('global.home-header-search-btn') ?? await this.find('wallet.home.search'), '首页搜索');
    if (!await search.isEnabled()) throw new Error('首页搜索不可用');
    return '搜索可见且可用';
  }

  async assertNotifications() {
    if (await this.menuTrigger() === 'wallet.home.more_actions') {
      return this.assertElementVisible('global.header.notification');
    }
    const kind = await this.openMore();
    try {
      return await this.assertElementVisible('wallet.profile.notifications');
    } finally {
      await this.closeMenu(kind);
    }
  }

  settingsEntry(kind) {
    return kind === 'profile'
      ? this.scrollTo(() => this.find('wallet.profile.settings'), '抽屉设置')
      : this.scrollToText(['设置', 'Settings']);
  }

  async openMore() {
    if (await this.find('wallet.profile.notifications')) return 'profile';
    if (await this.find('global.action-center-page-body')) return 'more';
    await this.ensureHome();
    const trigger = await this.menuTrigger();
    await this.tap(trigger);
    const profile = trigger === 'wallet.home.profile-avatar';
    await this.waitFor(profile ? 'wallet.profile.notifications' : 'global.action-center-page-body');
    return profile ? 'profile' : 'more';
  }

  async openSettings() {
    if (!await this.find('setting-page')) {
      const entry = await this.settingsEntry(await this.openMore());
      await clickEnabled(entry, '设置');
    }
    await this.waitFor('setting-page');
    await this.waitForText(['设置', 'Settings']);
    return '设置首页';
  }

  async closeMenu(kind) {
    const profile = kind === 'profile';
    const marker = profile ? 'wallet.profile.notifications' : 'global.action-center-page-body';
    if (profile && await this.platform() === 'ios') {
      await this.driver.execute('mobile: swipe', { direction: 'left' });
    } else {
      await this.goBack();
    }
    await this.driver.waitUntil(async () => !await this.find(marker), {
      timeout: 8000, timeoutMsg: '个人菜单未关闭',
    });
    return this.waitForReady();
  }
}
