import { MobilePage } from '../../../mobile-page.mjs';
import { clickEnabled, firstVisible, waitVisible } from '../../../helpers/index.mjs';
import { WalletHomePage } from '../../wallet/pages/wallet-home.mjs';
import { CHANNELS, ENTRIES } from '../data/information.mjs';

// setting-page → 客服 / setting-official-channels / setting-about。
// 不点击抽屉的同名客服，不打开外链、发送消息、复制版本或导出日志。
export class InformationPage extends MobilePage {
  async enterSettings() {
    this.home = new WalletHomePage(this.driver);
    // Android noReset 会直接恢复上次的渠道页。仅在标题和渠道行都匹配时返回。
    if (await this.find(CHANNELS[0].key) && await this.findText(ENTRIES.channels.labels)) {
      await this.goBack();
      await this.waitFor('setting-page');
    }
    this.startedInSettings = Boolean(await this.find('setting-page'));
    return this.home.openSettings();
  }

  async labelsOf(row) {
    const ios = await this.platform() === 'ios';
    const labels = [await row.getText(), await row.getAttribute(ios ? 'label' : 'content-desc')];
    // RN may merge child text into the accessible row, or expose it separately.
    const children = await row.$$(ios ? './/XCUIElementTypeStaticText' : './/android.widget.TextView');
    for (const child of children) {
      if (await child.isDisplayed()) labels.push(await child.getText());
    }
    return labels.map(label => label?.trim()).filter(label => label && label !== 'null');
  }

  async androidRowTarget(row, name) {
    // On Android the testID belongs to the inner layout. Its enclosing pressable
    // owns the label and enabled state. UiAutomator2 scopes element XPath to the
    // subtree, so query from the driver, anchored to this exact visible layout.
    if (await row.getAttribute('clickable') === 'true') return row;
    const id = await row.getAttribute('resource-id');
    const bounds = await row.getAttribute('bounds');
    const anchor = `//*[@resource-id="${id}" and @bounds="${bounds}"]`;
    const target = await firstVisible(this.driver, `${anchor}/ancestor::*[@clickable="true"][1]`);
    if (!target || !await target.isEnabled()) throw new Error(`${name} 不可用`);
    return target;
  }

  async row({ key, labels }, scrollOptions) {
    const find = () => key ? this.find(key) : this.findText(labels);
    const row = await this.scrollTo(find, labels[0], scrollOptions);
    if (!await row.isEnabled()) throw new Error(`${labels[0]} 不可用`);
    if (key) {
      const target = await this.platform() === 'android' ? await this.androidRowTarget(row, labels[0]) : row;
      const observed = await this.labelsOf(target);
      const matched = labels.some(label => observed.some(text =>
        text === label || text.startsWith(`${label}, `) || text.startsWith(`${label}\n`)));
      if (!matched) throw new Error(`${key} 行名称不匹配，应为 ${labels.join(' / ')}`);
      return target;
    }
    return row;
  }

  async open(kind) {
    const entry = ENTRIES[kind];
    // Root may retain its previous offset; version checks leave it at the footer.
    const direction = kind === 'channels' ? 'down' : 'up';
    await clickEnabled(await this.row(entry, { direction, reverse: true }), entry.labels[0]);
    this.opened = kind;
    if (kind === 'support') {
      await this.waitFor('settings.support-close', { timeout: 15000 });
    } else {
      // An unchanged row title on the settings root is not a destination.
      if (kind === 'channels') await this.waitFor(CHANNELS[0].key);
      else await this.waitForText(['帮助中心', 'Help center']);
      await this.waitForText(entry.labels);
    }
    return entry.labels[0];
  }

  async readVersion() {
    const footer = await this.scrollTo(() => this.find('settings.setting-version'), '设置页版本号');
    const labels = await this.labelsOf(footer);
    for (const label of labels) {
      const match = label.match(/(?:版本|Version)\s*v?(\d+\.\d+\.\d+)(?![\d.])/i);
      if (match) return match[1];
    }
    throw new Error('设置页未显示有效的三段式 App 版本号');
  }

  async ensureSupportHome() {
    // 有未读消息时客服默认落在历史页；只切 Tab，不点开任何用户对话。
    const landing = await waitVisible(this.driver, async () => {
      if (await this.find('settings.support-home-header')) return 'home';
      if (await this.find('settings.support-messages-title')) return 'history';
      return null;
    }, '客服首页或历史页', { timeout: 20000 });
    if (landing === 'history') await this.tap('settings.support-home');
    await this.waitForSupportHome();
    return `落点 ${landing}，客服首页已加载`;
  }

  async waitForSupportHome() {
    await this.waitFor('settings.support-home-header');
    await this.driver.waitUntil(async () => !await this.find('settings.support-home-header-skeleton'), {
      timeout: 20000, interval: 400, timeoutMsg: '客服首页一直停留在加载占位态',
    });
    await this.assertNoRetry();
    await this.scrollTo(() => this.find('settings.support-new-conversation'), '客服新对话卡片');
    await this.waitFor('settings.support-message-history');
    return '客服页头、新对话卡片和历史入口可见';
  }

  async assertNoRetry() {
    if (await this.find('settings.support-retry')) throw new Error('客服显示加载失败，请检查服务或网络');
  }

  async viewHistory() {
    await this.tap('settings.support-message-history');
    const title = await this.waitFor('settings.support-messages-title');
    // messagesLabel 来自客服配置；不读取列表中的任何会话内容。
    const labels = await this.labelsOf(title);
    if (!labels.some(text => text && text !== 'support-messages-title')) {
      throw new Error('客服历史标题为空');
    }
    await this.waitFor('settings.support-conversation-list');
    await this.driver.waitUntil(async () => !await this.find('settings.support-conversation-list-skeleton'), {
      timeout: 20000, interval: 400, timeoutMsg: '客服历史列表一直停留在加载占位态',
    });
    await this.assertNoRetry();
    return '历史标题非空，列表已结束加载且无重试提示';
  }

  async returnToSupportHome() {
    await this.tap('settings.support-home');
    return this.waitForSupportHome();
  }

  async restore() {
    const kind = this.opened;
    const entry = ENTRIES[kind];
    if (kind === 'support' && await this.find('settings.support-close')) {
      await this.tap('settings.support-close');
    } else if (entry?.key && !await this.find('setting-page') && await this.findText(entry.labels)) {
      await this.goBack();
    }
    await this.waitFor('setting-page');
    await this.waitForText(['设置', 'Settings']);
    if (entry) await this.row(entry, { reverse: true });
    if (this.startedInSettings) return '已返回设置首页';
    await this.goBack();
    const target = await waitVisible(this.driver, async () => {
      if (await this.find('setting-page')) return null;
      if (await this.find('global.action-center-page-body')) return 'more';
      if (await this.find('wallet.profile.notifications')) return 'profile';
      if (await this.find('wallet.home.header')) return 'home';
      return null;
    }, '钱包或个人菜单');
    if (target !== 'home') await this.home.closeMenu(target);
    return this.home.waitForReady();
  }
}
