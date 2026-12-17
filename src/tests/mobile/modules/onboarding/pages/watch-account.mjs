import { MobilePage } from '../../../mobile-page.mjs';

// CreateOrImportWallet 的 watch 入口使用 V1 ImportAddressCore。
// 先选网络才决定是否有公钥 Tab；地址、公钥共用 import-address-input。
export class WatchAccountPage extends MobilePage {
  async selectNetwork(network) {
    const current = await this.waitFor('network-selector-input-text');
    if (await current.getText() !== network) {
      await this.selectFormNetwork(network, 'import-address-input');
    }
    await this.driver.waitUntil(async () => {
      const label = await this.find('network-selector-input-text');
      return label && await label.getText() === network;
    }, { timeout: 10000, interval: 300, timeoutMsg: '观察账户导入网络未切换到目标链' });
    return `表单网络为 ${network}`;
  }

  async tapPublicKeyTab() {
    await this.tap('onboarding.public-key-tab');
    await this.waitFor('import-address-input');
    return '已选择公钥输入';
  }

  async confirmEnabled() {
    return (await this.waitFor('page-footer-confirm')).isEnabled();
  }

  async fillAndCheck(field, value) {
    try {
      await this.setValue(field, value);
      await this.driver.waitUntil(async () => {
        const input = await this.find(field);
        if (!input) return false;
        const text = await this.platform() === 'ios' ? await input.getAttribute('value') : await input.getText();
        return text === value;
      }, { timeout: 6000, interval: 300 });
      if (await this.platform() === 'android' && await this.driver.isKeyboardShown()) {
        await this.driver.hideKeyboard();
      }
    } catch {
      throw new Error('观察账户字段输入失败或回读不一致');
    }
  }

  async enterWatchValue({ address, xpub, deriveLabel }) {
    await this.fillAndCheck('import-address-input', xpub ?? address);
    if (xpub) {
      const trigger = await this.waitFor('derive-type-input', { timeout: 15000 });
      if (!await this.hasDerivation(trigger, deriveLabel)) {
        await this.tap(trigger);
        await this.tapText(deriveLabel);
      }
      await this.driver.waitUntil(async () => {
        const field = await this.find('derive-type-input');
        return field && await this.hasDerivation(field, deriveLabel);
      }, { timeout: 12000, interval: 300, timeoutMsg: `未在公钥表单核实 ${deriveLabel} 派生类型` });
      return `公钥回读一致，派生类型为 ${deriveLabel}`;
    }
    return '观察地址回读一致';
  }

  async hasDerivation(field, label) {
    const ios = await this.platform() === 'ios';
    const values = [await field.getText(), await field.getAttribute(ios ? 'label' : 'content-desc')];
    for (const child of await field.$$(ios ? './/XCUIElementTypeStaticText' : './/android.widget.TextView')) {
      if (await child.isDisplayed()) values.push(await child.getText());
    }
    return values.some(v => v?.split(/, |\n/).includes(label));
  }

  async setAccountName(name) {
    await this.scrollTo(() => this.find('onboarding-input'), '观察账户名称');
    await this.fillAndCheck('onboarding-input', name);
    return '预设账户名称回读一致';
  }

  async confirm() {
    await this.driver.waitUntil(async () => {
      const button = await this.find('page-footer-confirm');
      return button && await button.isEnabled();
    }, { timeout: 15000, interval: 300, timeoutMsg: '观察账户输入未通过校验，确认按钮仍不可用' });
    await this.tap('page-footer-confirm');
    await this.waitFor('Wallet-Tab-Header', { timeout: 20000 });
    return '校验通过，提交后已进入钱包首页';
  }
}
