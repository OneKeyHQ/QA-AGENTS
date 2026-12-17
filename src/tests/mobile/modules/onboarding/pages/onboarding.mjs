import { MobilePage } from '../../../mobile-page.mjs';

// Onboardingv2/GetStarted：三个首屏按钮互相独立，添加已有钱包才进入 CreateOrImportWallet。
const actions = {
  create: 'onboarding-create-wallet-button',
  existing: 'onboarding-import-wallet-button',
  hardware: 'onboarding-connect-hardware-button',
};

export class OnboardingPage extends MobilePage {
  async waitForReady() {
    if (await this.platform() === 'android') {
      const caps = this.driver.capabilities;
      const selected = process.env.APPIUM_ANDROID_UDID?.trim();
      const actual = caps.deviceUDID ?? caps['appium:deviceUDID'] ?? caps['appium:udid'];
      if (!selected || actual !== selected) {
        throw new Error('前置阻塞：当前会话与指定的 Android 一次性实例不匹配');
      }
    }
    if (await this.find('AccountSelectorTriggerBase') || await this.find('password-input')) {
      throw new Error('前置阻塞：已存在钱包或锁屏，请换用空实例');
    }
    await this.waitFor('onboarding-get-started-page', { timeout: 30000 });
    await this.waitFor(actions.create);
    await this.waitFor(actions.existing);
    if (await this.find('Wallet-Tab-Header') || await this.find('AccountSelectorTriggerBase')) {
      throw new Error('前置阻塞：检测到钱包首页，拒绝从已有钱包执行首次引导');
    }
    return '首次引导页的创建和添加入口均可见';
  }

  async readAction(key) {
    const button = await this.waitFor(actions[key]);
    return { enabled: await button.isEnabled(), label: (await button.getAttribute('label'))?.trim() };
  }

  async startCreation() {
    await this.tap(actions.create);
    await this.tap(await this.waitFor('onboarding-create-new-wallet-seed-phrase-btn', { timeout: 30000 }));
    await this.waitFor('onboarding-create-passcode-page');
    return '已进入助记词钱包密码设置页';
  }

  async goToAddExistingWallet() {
    await this.tap(actions.existing);
    await this.waitFor('onboarding.import-phrase-or-key');
    return '已进入添加已有钱包选项页';
  }

  async tapImportMnemonic() {
    await this.tap('onboarding.import-phrase-or-key');
    return '已选择导入助记词或私钥';
  }

  async tapWatchAddress() {
    await this.scrollTo(() => this.find('onboarding.import-watch-only'), '观察地址入口');
    await this.tap('onboarding.import-watch-only');
    await this.waitFor('import-address-input');
    return '观察账户导入表单可见';
  }

  // 原生 PhaseInputArea 支持首格一次输入多词后自动分发，不操作系统剪贴板或读取明文。
  async enterMnemonic(mnemonic) {
    await this.waitFor('onboarding-import-phrase-page');
    await this.waitFor('onboarding.first-phrase-word');
    const count = mnemonic.split(' ').length;
    try {
      await this.setValue('onboarding.first-phrase-word', mnemonic);
      await this.waitFor('clear-all');
      await this.waitForText([`${count} 个单词`, `${count} words`]);
      await this.tap('onboarding-import-phrase-confirm-btn');
      await this.waitFor('onboarding-finalize-setup-page', { timeout: 20000 });
    } catch {
      throw new Error('测试助记词未完成输入、词数匹配或提交校验');
    }
    return '词数与测试数据一致，已进入钱包设置结果页';
  }

  async enterReadyWallet() {
    await this.waitFor('onboarding-finalize-setup-page', { timeout: 20000 });
    // 进入钱包按钮在生成过程中也会挂载，必须同时看到 Ready 状态。
    await this.waitForText(['您的钱包已准备就绪', 'Your wallet is ready'], { timeout: 60000 });
    await this.tap('onboarding-finalize-setup-enter-wallet-btn');
    const { waitVisible } = await this.helpers();
    await waitVisible(this.driver, async () =>
      await this.find('onboarding.skip-invite') ?? await this.find('Wallet-Tab-Header'),
    '邀请码或钱包首页', { timeout: 30000 });
    if (await this.find('onboarding.skip-invite')) await this.tap('onboarding.skip-invite');
    await this.waitFor('Wallet-Tab-Header', { timeout: 20000 });
    return '钱包就绪，已进入首页';
  }
}
