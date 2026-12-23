import { AddressBookPage } from '../../../address-book/pages/address-book.mjs';
import { firstVisible, MissingTestIdError, waitVisible } from '../../../../helpers/index.mjs';
import { lookupTestId } from '../../../../../shared/lookup-testid.mjs';

function prefix(key) {
  const hit = lookupTestId(key, 'android');
  if (!hit.found) throw new MissingTestIdError(key, hit.suggestions);
  return hit.source_testid.split('{')[0];
}

function matchId(key, { address, group }) {
  if (/["\r\n]/.test(address)) throw Error('样本地址包含非法字符');
  const id = prefix(key) + address;
  return group === 'EVM'
    ? `translate(@resource-id,"ABCDEF","abcdef")="${id.toLowerCase()}"`
    : `@resource-id="${id}"`;
}

// Only a successful add in this Page instance can authorize cleanup.
export class SaveContactPage extends AddressBookPage {
  #created;

  requireTestDevice() {
    const caps = this.driver.capabilities;
    const actual = caps.deviceUDID ?? caps['appium:deviceUDID'] ?? caps['appium:udid'];
    if (!actual || !process.env.MOBILE_ADDRESS_BOOK_UDID?.split(',').some(id => id.trim() === actual)) {
      throw Error('前置阻塞：用 MOBILE_ADDRESS_BOOK_UDID 明确指定专用测试机');
    }
  }

  async fillContact({ name, address, memo, network }) {
    if (network !== 'Bitcoin') await this.selectNetwork(network);
    await this.assertNetwork(network);
    const field = network === 'Algorand' ? 'address-book-form-note-input' : 'address-book-form-memo-input';
    if (await this.fill('name', name) !== name || await this.fill('address', address) !== address) {
      throw Error('联系人名称或地址输入回显不符');
    }
    if (memo) {
      await this.setValue(field, memo);
      await this.dismissKeyboard();
      if (await (await this.waitFor(field)).getText() !== memo) throw Error('Memo/Tag 输入不符');
    }
    return this.assertValidation({ enabled: true });
  }

  async assertAbsent(row) {
    await this.waitFor('address-book-safe-notification-btn');
    const empty = ['您还没有添加任何地址', 'No addresses added'];
    const search = 'address-book.contact-search';
    if (await this.findText(empty)) return '已确认地址簿空状态';
    if (await firstVisible(this.driver, `//*[${matchId('address-book.contact', row)}]`) ||
        await firstVisible(this.driver, `//*[contains(@content-desc,"${row.name}") or @text="${row.name}"]`)) {
      throw Error('列表仍有同地址或同名记录，拒绝继续写入');
    }
    // Off-screen and folded rows are not proof of absence. Search the full list.
    const field = await this.waitFor(search);
    try {
      await this.setValue(field, row.address);
      await this.dismissKeyboard();
      if (await field.getText() !== row.address) throw Error('未确认完整搜索条件');
      await waitVisible(this.driver, async () => await this.find('address-book-search-empty') ??
        await this.findText([...empty, '未找到结果', 'No Results Found']), '地址簿无匹配记录');
    } finally {
      await (await this.waitFor(search)).clearValue();
      await this.dismissKeyboard();
    }
    return '完整地址搜索无匹配结果';
  }

  async saveNew(row) {
    this.requireTestDevice();
    if (this.#created || !/^QA-[\da-f]{12}-\d+$/.test(row.name) || await this.canDelete()) {
      throw Error('当前非独立新增表单，拒绝覆盖已有联系人');
    }
    await this.waitForText(['添加地址', 'Add address']);
    // Register before the tap result is known so a stop or timeout still cleans up.
    this.#created = Object.freeze({ ...row });
    await this.tap('address-book-form-save-btn');
    await this.waitFor('address-book-safe-notification-btn', { timeout: 15000 });
    return `已返回列表，本轮测试记录 ${row.name}`;
  }

  get hasCreated() {
    return Boolean(this.#created);
  }

  async removeCreated() {
    const row = this.#created;
    if (!row) throw Error('没有本轮已保存记录，拒绝删除');
    try {
      return await this.#remove(row);
    } catch (e) {
      throw Error(`无法确认并清理本轮联系人 ${row.name}，请在测试机地址簿人工核对并删除：${e.message}`, { cause: e });
    }
  }

  async #remove(row) {
    this.requireTestDevice();
    await this.waitFor('address-book-safe-notification-btn');
    const unique = async key => {
      const matches = await this.driver.$$(`//*[${matchId(key, row)}]`);
      return matches.length === 1 && await matches[0].isDisplayed() ? matches[0] : null;
    };
    await this.tap(await waitVisible(this.driver, () => unique('address-book.contact-menu'), '唯一联系人菜单'));
    await this.tap(await waitVisible(this.driver, () => unique('address-book.contact-edit'), '目标联系人编辑入口'));
    await this.waitFor('address-form-remove');
    await this.assertNetwork(row.network);
    const normalize = v => row.group === 'EVM' ? v.toLowerCase() : v;
    const memo = await this.find(row.network === 'Algorand' ? 'address-book-form-note-input' : 'address-book-form-memo-input');
    const value = memo ? await memo.getText() : '';
    const actualMemo = !row.memo && value && (await memo.getAttribute('hint')) === value ? '' : value;
    if (await this.readField('name') !== row.name ||
        normalize(await this.readField('address')) !== normalize(row.address) ||
        actualMemo !== row.memo) {
      throw Error('编辑页数据与本轮写入不一致，拒绝删除');
    }
    await this.tap('address-form-remove');
    await this.waitForText(['删除联系人', 'Delete Contact']);
    await this.waitForText(['请确认是否要从地址簿中删除此联系人。', 'Please confirm whether to delete this contact from the address book.']);
    await this.tap('address-book.delete-confirm');
    await this.waitFor('address-book-safe-notification-btn');
    await this.assertAbsent(row);
    this.#created = undefined;
    return '仅删除本轮新增记录，已返回列表';
  }

  async returnToWallet(home, kind) {
    if (await this.find('address-book.delete-cancel')) await this.tap('address-book.delete-cancel');
    return super.returnToWallet(home, kind);
  }

  async readContact(rowData) {
    const groupPrefix = prefix('address-book.group');
    const contact = prefix('address-book.contact');
    const match = matchId('address-book.contact', rowData);
    // UiAutomator2 XPath 2 crashes on preceding::. Read headers and the exact
    // contact in display order, retaining the current section across scrolls.
    let group;
    const row = await this.scrollTo(async () => {
      const nodes = await this.driver.$$(`//*[starts-with(@resource-id,"${groupPrefix}") or ${match}]`);
      for (const node of nodes) {
        if (!await node.isDisplayed()) continue;
        const id = await node.getAttribute('resource-id');
        if (id.startsWith(contact)) return node;
        group = id.endsWith('-unfold') ? id.slice(groupPrefix.length, -'-unfold'.length) : undefined;
      }
      return null;
    }, '已保存联系人', { maxSwipes: 15 });
    // K-557: Android 6.9.0 puts the merged label on the enclosing pressable.
    const target = await firstVisible(this.driver,
      `//*[${match}]/ancestor::*[string-length(@content-desc)>0][1]`) ?? row;
    const labels = [await target.getAttribute('content-desc'), await target.getText()];
    for (const child of await target.$$('.//android.widget.TextView')) labels.push(await child.getText());
    return { group, fields: labels.filter(Boolean).flatMap(s => s.split(/, |\n/)).map(s => s.trim()) };
  }
}
