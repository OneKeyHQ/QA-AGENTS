import { MobilePage } from '../../../mobile-page.mjs';

// PasswordSetup 在新建流程是页面、在导入流程是弹层。只允许设置新密码，不解锁已有钱包。
export class SetPasswordPage extends MobilePage {
  async setPassword(password) {
    const { waitVisible } = await this.helpers();
    await waitVisible(this.driver, async () =>
      await this.find('password') ?? await this.find('password-btn') ?? await this.find('password-input'),
    '首次设置密码', { timeout: 15000 });
    if (await this.find('password-input')) throw new Error('前置阻塞：设备已设置密码');
    if (/^\d{6}$/.test(password)) {
      if (await this.find('password')) await this.tap('password-btn');
      try {
        // PassCodeInput fills the sixth cell and submits each stage automatically.
        await this.setValue('security.setup-pin', password);
        await this.setValue('security.confirm-pin', password);
        await this.driver.waitUntil(async () =>
          !await this.find('security.setup-pin') && !await this.find('security.confirm-pin'),
        { timeout: 15000, interval: 300 });
      } catch {
        throw Error('设置测试 PIN 失败：检查首次设置与再次确认页面');
      }
      return '两次输入后 PIN 设置页已关闭';
    }
    if (!await this.find('password')) await this.tap('password-btn');
    await this.waitFor('password');
    await this.waitFor('confirm-password');
    try {
      await this.setValue('password', password);
      await this.setValue('confirm-password', password);
      if (await this.platform() === 'android' && await this.driver.isKeyboardShown()) {
        await this.driver.hideKeyboard();
      }
      await this.tap('set-password');
      await this.driver.waitUntil(async () =>
        !await this.find('password') && !await this.find('confirm-password') && !await this.find('set-password'),
      { timeout: 15000, interval: 300 });
    } catch {
      // WDIO 的输入异常可能包含请求体，禁止透传到步骤日志、报告或 Dashboard。
      throw new Error('设置测试密码失败：检查输入、系统验证或设置页是否已关闭');
    }
    return '两次输入后密码设置页已关闭';
  }
}
