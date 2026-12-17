import { InformationPage } from './information.mjs';
import { WalletHomePage } from '../../wallet/pages/wallet-home.mjs';
import { nativeId, waitForView } from '../../../helpers/native-view.mjs';
import { options, popular, titles } from '../data/preferences.mjs';

// Preferences rows, shared Select popover and the separate currency picker.
export function readPreferences(nodes, ids) {
  if (nodes.some(n => n.id === ids.close || n.id === ids.search)) return null;
  const result = {};
  for (const kind of ['language', 'currency', 'theme']) {
    const row = nodes.find(n => n.id === ids[kind]);
    if (!row) return null;
    const fields = row.fields.length >= 2 ? row.fields : (row.parent?.label || row.label).split(', ');
    const [title, value] = fields;
    if (!titles[kind].includes(title) || !value) return null;
    result[kind] = value;
    result[`${kind}Title`] = title;
  }
  return result;
}

export class PreferencesPage extends InformationPage {
  constructor(driver) {
    super(driver);
    this.ids = Object.fromEntries(Object.entries({
      language: 'setting-language', currency: 'setting-currency', theme: 'setting-theme',
      close: 'global.popover-btn-close', search: 'settings.currency-search', home: 'wallet.home.header',
    }).map(([key, name]) => [key, nativeId(driver, name)]));
  }

  async enter() {
    this.startedInPreferences = Boolean(await this.find('setting-language'));
    if (!this.startedInPreferences) {
      await this.enterSettings();
      await this.openPreferences();
    }
    return this.values();
  }

  async openPreferences() {
    await this.waitFor('setting-page');
    await this.tap(await this.row({ labels: titles.preferences }, { reverse: true }));
    await this.waitFor('setting-language');
  }

  values(accept = () => true, description = '偏好页三行名称与当前值') {
    return waitForView(this.driver, nodes => {
      const values = readPreferences(nodes, this.ids);
      return values && accept(values) && values;
    }, description);
  }

  async reopen() {
    await this.goBack();
    await this.openPreferences();
    return this.values();
  }

  async picker(kind) {
    await this.tap(await this.row({ key: `setting-${kind}`, labels: titles[kind] }));
    if (kind === 'currency') {
      await this.waitForText(titles.currency);
      await this.waitFor('settings.currency-search');
      await this.waitFor('page-footer-confirm');
    } else {
      await this.waitFor('global.popover-btn-close');
      for (const key of kind === 'theme' ? ['system', 'light', 'dark'] : ['system', 'en', 'zh']) {
        await this.waitFor(options[key].key);
      }
    }
    return '选择页及候选项已显示';
  }

  async currencyList(query, accept) {
    if (query) {
      await (await this.waitFor('settings.currency-search')).setValue(query);
      await this.hideKeyboard();
    }
    return waitForView(this.driver, nodes => {
      const input = nodes.find(n => n.id === this.ids.search);
      if (!input || (query && input.text !== query)) return null;
      const texts = nodes.filter(n => n.y >= input.bottom && n.text).map(n => n.text);
      return accept(texts) && texts;
    }, `默认货币列表：${query || '热门与加密货币'}`);
  }

  async hideKeyboard() {
    if (await this.platform() === 'android' && await this.driver.isKeyboardShown()) await this.driver.hideKeyboard();
  }

  async select(kind, target, cancel = false) {
    if (kind === 'currency') {
      const label = popular.find(item => item.startsWith(`${target} - `));
      if (!label) throw Error('未登记的货币');
      await this.tapText(label);
      if (cancel) await this.goBack();
      else {
        await this.tap('page-footer-confirm');
        await this.afterChange(kind, target);
      }
    } else {
      await this.tap(options[target].key);
      if (kind === 'language') await this.afterChange(kind, target);
    }
    return `已${cancel ? '取消' : '选择'} ${target}`;
  }

  async afterChange(kind, target) {
    // Android may recreate the activity. Wait for either the updated row or
    // the wallet home, never the previous language behind the closing sheet.
    const location = await waitForView(this.driver, nodes => {
      if (nodes.some(n => n.id === this.ids.home) && !nodes.some(n => n.id === this.ids.language)) return 'home';
      const values = readPreferences(nodes, this.ids);
      return values && (kind === 'currency' ? values.currency === target :
        options[target].label.test(values.language)) && 'preferences';
    }, '切换后返回钱包或更新偏好页', 35000);
    if (location === 'home') {
      await new WalletHomePage(this.driver).openSettings();
      await this.openPreferences();
    }
  }

  async brightness(mode) {
    const { default: sharp } = await import('sharp');
    let mean;
    await this.driver.waitUntil(async () => {
      // Measure the dominant background in memory. Never store a screen image.
      const pixels = await sharp(Buffer.from(await this.driver.takeScreenshot(), 'base64'))
        .resize(32, 64, { fit: 'fill' }).greyscale().raw().toBuffer();
      mean = Math.round(pixels.reduce((s, p) => s + p, 0) / pixels.length);
      return mode === 'light' ? mean > 175 : mean < 90;
    }, { timeout: 6000, interval: 300, timeoutMsg: `界面亮度未切换至 ${mode}` });
    return `屏幕平均亮度 ${mean}/255`;
  }

  async dismissPicker(kind) {
    if (!await this.find('setting-language') && await this.find('wallet.home.header')) {
      await new WalletHomePage(this.driver).openSettings();
    }
    if (kind === 'currency' && await this.find('settings.currency-search') && await this.findText(titles.currency)) {
      await this.hideKeyboard();
      await this.goBack();
    } else if (await this.find('global.popover-btn-close') && await this.find('settings.preference-system')) {
      await this.tap('global.popover-btn-close');
    }
    if (await this.find('setting-page') && !await this.find('setting-language')) await this.openPreferences();
  }

  async exit() {
    if (this.startedInPreferences) return '保留原偏好页';
    await this.goBack();
    return this.restore();
  }
}
