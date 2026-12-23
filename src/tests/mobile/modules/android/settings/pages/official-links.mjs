import { InformationPage } from '../../../settings/pages/information.mjs';
import { firstVisible, waitVisible } from '../../../../helpers/index.mjs';
import { CHANNELS } from '../../../settings/data/information.mjs';

// Only Chrome native resource IDs here. OneKey rows always use the shared registry.
const chrome = 'com.android.chrome';

export class OfficialLinksPage extends InformationPage {
  chromeControl(id) {
    return firstVisible(this.driver, `id=${chrome}:id/${id}`);
  }

  async openExternal(row) {
    const target = await this.row(row);
    this.source = await this.driver.getCurrentPackage();
    await this.tap(target);
    await this.driver.waitUntil(async () => {
      const pkg = await this.driver.getCurrentPackage();
      return pkg && pkg !== this.source;
    }, { timeout: 12000, interval: 300, timeoutMsg: '点击后未切换到外部应用' });
    return '已离开 OneKey';
  }

  async destination(row) {
    const pkg = await this.driver.getCurrentPackage();
    if (pkg !== chrome) {
      if (!row.app || pkg !== row.app) throw Error('不是预期的官方应用或 Chrome，请检查系统选择器');
      const labels = row.host === 'x.com'
        ? [row.handle, `你想关注 ${row.handle}吗？`, `Do you want to follow ${row.handle}?`]
        : [row.handle];
      const target = await this.waitForText(labels, { timeout: 15000 });
      if (await this.driver.getCurrentPackage() !== pkg) throw Error('核对账号时外部应用已切换');
      const fields = [await target.getText(), await target.getAttribute('content-desc')];
      const label = labels.find(value => fields.includes(value));
      if (!label) throw Error('未核实官方账号');
      return { app: pkg, handle: row.handle, followPrompt: label !== row.handle };
    }

    const control = id => waitVisible(this.driver, () => this.chromeControl(id), `Chrome ${id}`);
    const bar = await control('url_bar');
    if (!(await this.driver.getCurrentActivity()).includes('CustomTabActivity')) {
      // X can use a regular Chrome tab. Do not read suggestions or browser history.
      return { url: await bar.getText() };
    }
    // Custom Tabs hide the path. Expand site info, never infer the account from the domain.
    await this.tap(bar);
    try {
      const field = await waitVisible(this.driver, async () =>
        await this.chromeControl('page_info_truncated_url') ?? await this.chromeControl('page_info_url'),
      'Chrome 站点信息地址');
      if ((await field.getAttribute('resource-id')).endsWith('truncated_url')) await this.tap(field);
      return { url: await (await control('page_info_url')).getText() };
    } finally {
      if (await this.chromeControl('page_info_wrapper')) await this.goBack();
    }
  }

  async returnToChannels() {
    const pkg = await this.driver.getCurrentPackage();
    if (pkg === chrome && (await this.driver.getCurrentActivity()).includes('CustomTabActivity')) {
      const close = await waitVisible(this.driver, () => this.chromeControl('close_button'), 'Chrome 关闭标签');
      await this.tap(close);
    } else if (pkg !== this.source) {
      await this.driver.activateApp(this.source);
    }
    await this.driver.waitUntil(async () => {
      const current = await this.driver.getCurrentPackage();
      if (current === this.source) return true;
      // Permission prompts in a third-party app must not be accepted or dismissed.
      if (current?.endsWith('.permissioncontroller')) await this.driver.activateApp(this.source);
      return false;
    }, { timeout: 10000, interval: 1000, timeoutMsg: '未切回 OneKey，请检查系统权限弹窗' });
    await this.waitFor(CHANNELS[0].key, { timeout: 15000 });
    await this.waitForText(['官方渠道', 'Official channels']);
    return '已返回官方渠道';
  }
}
