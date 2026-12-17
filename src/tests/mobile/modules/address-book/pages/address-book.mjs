import { MobilePage } from '../../../mobile-page.mjs';

const BOOK = ['地址簿', 'Address book'];
const SAVE = 'address-book-form-save-btn';
const SEARCH = 'address-book.network.search';
const FIELDS = {
  name: { id: 'address-form-name', hints: ['必需', 'Required'] },
  address: { id: 'address-form-address', hints: ['地址', 'Address'] },
};
const ERRORS = {
  required: ['名称不能为空。', 'Name cannot be empty.'],
  tooLong: ['最大长度为24个字符。', 'The maximum length is 24 characters.'],
  invalid: ['输入地址无效，请检查并重新输入', '地址无效。请检查并重新输入。', 'Invalid address. Please check and re-enter.'],
  duplicate: ['该名称已存在。', 'The name already exists.', '该地址已存在。', 'The address already exists.'],
};

/** 钱包「更多」→ 地址簿 → 新增。写入仅由独立测试机的保存用例触发。 */
export class AddressBookPage extends MobilePage {
  async openFromMore(home, kind) {
    if (kind === 'profile') {
      // ProfileDrawer 没有地址簿直达项，进入设置里的「钱包」分类。
      await home.openSettings();
      await this.tap(await this.scrollToText(['钱包', 'Wallet']));
      await this.tap('setting-address-book');
    } else {
      // 旧版操作中心的 wallet-address-book 是 trackID，不是 testID。
      await this.tap(await this.scrollToText(BOOK));
    }
    await this.waitFor('address-book-safe-notification-btn');
    return '已进入地址簿列表';
  }

  async openAddForm() {
    // ListItem 根据屏宽而非是否有联系人选择底部按钮或顶部图标。
    const { waitVisible } = await this.helpers();
    const add = await waitVisible(this.driver, async () =>
      await this.find('address-book-add-footer-btn') ?? await this.find('address-book-add-icon'), '添加地址');
    await this.tap(add);
    await this.waitFor(SAVE);
    await this.waitForText(['添加地址', 'Add address']);
    return '已进入新增表单';
  }

  async dismissKeyboard() {
    if (!await this.driver.isKeyboardShown()) return;
    if (await this.platform() === 'android') {
      await this.driver.hideKeyboard();
    } else {
      // 不按多行地址框的回车键；点击非交互的字段标题收起键盘。
      await this.tapText(['名称', 'Name']);
    }
  }

  async selectNetwork(network) {
    await this.selectFormNetwork(network, SAVE);
    return `已选择 ${network}`;
  }

  async assertNetwork(expected, memo) {
    const ios = await this.platform() === 'ios';
    await this.driver.waitUntil(async () => {
      if (await this.find(SEARCH)) return false;
      const text = await this.find('network-selector-input-text');
      const selector = text ?? await this.find('network-selector-input');
      const name = await selector?.getAttribute(ios ? 'label' : text ? 'text' : 'content-desc');
      return name === expected;
    }, { timeout: 10000, timeoutMsg: `表单未显示网络 ${expected}` });
    if (memo !== undefined) {
      await this.driver.waitUntil(async () =>
        Boolean(await this.find('address-book-form-memo-input')) === memo,
      { timeout: 8000, timeoutMsg: `${expected} Memo/Tag 应${memo ? '显示' : '隐藏'}` });
    }
    return memo === undefined ? expected : `${expected}，Memo/Tag ${memo ? '可见' : '隐藏'}`;
  }

  async readField(field) {
    const { id, hints } = FIELDS[field];
    const el = await this.waitFor(id);
    const value = await el.getAttribute(await this.platform() === 'ios' ? 'value' : 'text');
    // XCUITest / UiAutomator2 在空输入框上可能返回 placeholder。
    return value == null || hints.includes(value) ? '' : value;
  }

  async fill(field, value) {
    const { id } = FIELDS[field];
    if (value === '') await (await this.waitFor(id)).clearValue();
    else await this.setValue(id, value);
    await this.dismissKeyboard();
    return this.readField(field);
  }

  async canDelete() {
    return Boolean(await this.find('address-form-remove'));
  }

  async assertValidation({ enabled, error }) {
    if (error) await this.waitForText(ERRORS[error], { timeout: 15000 });
    await this.driver.waitUntil(async () => {
      const save = await this.find(SAVE);
      if (!save || await save.isEnabled() !== enabled) return false;
      if (error) return Boolean(await this.findText(ERRORS[error]));
      return !await this.findText(Object.values(ERRORS).flat());
    }, { timeout: 15000, interval: 350, timeoutMsg: `未达到预期：保存${enabled ? '可用' : '禁用'}，提示=${error ?? '无'}` });
    return `保存${enabled ? '可用' : '禁用'}，提示=${error ?? '无'}`;
  }

  async returnToWallet(home, kind) {
    if (await this.find(SEARCH)) {
      if (await this.platform() === 'android') await this.dismissKeyboard();
      await this.goBack();
      await this.waitFor(SAVE);
    }
    if (await this.find(SAVE)) {
      if (await this.platform() === 'android') await this.dismissKeyboard();
      await this.goBack();
      await this.waitFor('address-book-safe-notification-btn');
    }
    if (await this.find('address-book-safe-notification-btn')) {
      await this.goBack();
      await this.waitFor(kind === 'profile' ? 'setting-address-book' : 'global.action-center-page-body');
    }
    if (kind === 'profile') {
      if (await this.find('setting-address-book')) {
        await this.goBack();
        await this.waitFor('setting-page');
      }
      if (await this.find('setting-page')) {
        await this.goBack();
        await this.driver.waitUntil(async () => !await this.find('setting-page'),
          { timeout: 8000, timeoutMsg: '设置首页仍可见' });
      }
    }
    if (await this.find('global.action-center-page-body')) await home.closeMenu('more');
    if (await this.find('wallet.profile.notifications')) await home.closeMenu('profile');
    await home.ensureHome();
    return '已退出地址簿并返回钱包';
  }
}
