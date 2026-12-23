import { WalletHomePage } from '../../wallet/pages/wallet-home.mjs';

const watchWarning = ['这是观察账户，请勿转入资产。', 'This is a watch-only account. Do not send assets to it.'];
const backupActions = ['onboarding.backup-now', 'onboarding.more-backup-options'];
const walletActions = ['home-send-button', 'home-receive-button', 'home-buy-button', 'home-swap-button', 'onboarding.add-money'];

// AccountSelectorAccountListItem 展示前 6 后 4。只匹配独立字段，BTC 区分大小写。
function matchesAccount(fields, name, address) {
  const parts = fields.flatMap(value => value.split(/[,\n]/).map(part => part.trim()));
  if (!parts.some(part => part === name || part.startsWith(`${name} `))) return false;
  if (!address) return true;
  const short = `${address.slice(0, 6)}...${address.slice(-4)}`;
  const normalize = value => /^0x/i.test(address) ? value.toLowerCase() : value;
  return parts.flatMap(part => part.split(/\s+/)).some(value =>
    normalize(value) === normalize(short) || normalize(value) === normalize(address));
}

// 首页、网络按钮和账户选择器首行。Android/iOS 可能将子文本合并到父节点的无障碍标签。
export class WalletResultPage extends WalletHomePage {
  async label(element) {
    const attr = await this.platform() === 'ios' ? 'label' : 'content-desc';
    const label = (await element.getAttribute(attr))?.trim();
    if (label && label !== 'null') return label;
    return (await element.getText() || '').trim();
  }

  async assertAbsent(ids) {
    for (const id of ids) {
      if (await this.find(id)) throw new Error(`首页不应显示 ${id}`);
    }
  }

  async assertHome() {
    await this.waitForReady({ timeout: 20000 });
    await this.assertAbsent([
      'onboarding-get-started-page', 'onboarding-finalize-setup-page', 'onboarding.skip-invite',
      'import-address-input', 'onboarding-import-phrase-page', 'password-input',
    ]);
  }

  async assertNewWallet() {
    await this.assertHome();
    await this.waitForText(['备份您的钱包', 'Backup your wallet']);
    for (const action of backupActions) await this.assertElementVisible(action);
    // The overview may stay mounted; the unbacked-wallet rule hides actions and Banner.
    await this.assertAbsent([...walletActions, 'wallet.home.banner-top']);
    if (await this.findText(watchWarning)) throw new Error('新建钱包误显示观察账户警告');
    return '未备份引导和两种备份入口可见，无交易操作、充值入口或首页横幅';
  }

  async assertImportedWallet() {
    await this.assertHome();
    const { waitVisible } = await this.helpers();
    await waitVisible(
      this.driver,
      async () => await this.find('onboarding.add-money') ?? await this.find('home-send-button'),
      '导入后充值或发送入口',
      { timeout: 30000 },
    );
    await this.assertAbsent(backupActions);
    if (await this.findText(watchWarning)) throw new Error('导入钱包误显示观察账户警告');
    return '导入钱包已显示资产操作，无未备份入口或观察警告';
  }

  async assertNetwork(network) {
    await this.driver.waitUntil(async () => {
      const trigger = await this.find('account-network-trigger-button');
      return trigger && await this.label(trigger) === network;
    }, { timeout: 12000, interval: 300, timeoutMsg: `首页当前网络不是 ${network}` });
  }

  async selectEthereum() {
    const trigger = await this.waitFor('account-network-trigger-button');
    const current = await this.label(trigger);
    if (current !== 'Ethereum') {
      await this.tap('account-network-trigger-button');
      // 所有网络默认展示组合编辑，不能在组合列表里点击 Ethereum 改动勾选状态。
      if (['所有网络', 'All networks'].includes(current)) {
        await this.tap('onboarding.single-network-tab');
      }
      await this.tapText('Ethereum');
      await this.assertNetwork('Ethereum');
    }
    return '已选中 Ethereum 单网络';
  }

  async assertEthereumAccount(expectedAddress) {
    if (!await this.find('onboarding.all-networks')) {
      await this.selectEthereum();
      return this.assertFirstAccount({ expectedAddress });
    }
    // 聚合首页不显示单链切换器。核实首账户后只读地址列表，不点击地址或改动网络组合。
    await this.assertFirstAccount();
    const name = await this.activeName();
    await this.tap('wallet.account-selector-copy-address-btn');
    await this.waitFor('onboarding.address-search');
    const short = `${expectedAddress.slice(0, 8)}...${expectedAddress.slice(-6)}`.toLowerCase();
    const { firstVisible, waitVisible } = await this.helpers();
    await waitVisible(this.driver, () => firstVisible(this.driver,
      '//*[starts-with(@content-desc,"Ethereum,") or starts-with(@label,"Ethereum,")]',
      async row => {
        const value = (await this.label(row)).split(',').map(part => part.trim());
        return value.length === 2 && value[0] === 'Ethereum' &&
          [short, expectedAddress.toLowerCase()].includes(value[1].toLowerCase());
      }), 'Ethereum 同行地址与独立预期一致', { timeout: 15000 });
    await this.goBack();
    await this.waitForReady();
    await this.assertAbsent(['onboarding.address-search']);
    if (await this.activeName() !== name) throw new Error('查看地址后当前账户发生变化');
    return '首账户与首页一致，Ethereum 同行地址首 8 尾 6 匹配，已返回首页';
  }

  async assertWatchWallet(network) {
    await this.assertHome();
    await this.waitForText(watchWarning);
    await this.assertNetwork(network);
    await this.assertAbsent(backupActions);
    return `${network} 观察账户警告文案匹配，无备份入口`;
  }

  async activeName() {
    const name = await this.find('account-name') ?? await this.waitFor('AccountSelectorTriggerBase');
    return this.label(name);
  }

  async assertFirstAccount({ walletName, expectedAddress } = {}) {
    const name = await this.activeName();
    if (walletName ? name !== walletName : !/^(?:Account|账户)\s*#?1$/.test(name)) {
      throw new Error('首页当前账户与预设名称或新钱包首账户不符');
    }
    await this.tap('AccountSelectorTriggerBase');
    const rowId = 'onboarding.first-account';
    // Cold starts on a freshly provisioned AVD can take more than the
    // default 8 seconds to mount the account selector. Do not tap twice.
    await this.waitFor(rowId, { timeout: 30000 });
    try {
      await this.driver.waitUntil(async () => {
        const row = await this.find(rowId);
        if (!row) return false;
        const fields = [await this.label(row)];
        // AccountAddress 无独立 testID；只读首行可见文本，不在整页搜索同名账户。
        for (const child of await row.$$('.//*[@text!="" or @label!=""]')) {
          if (await child.isDisplayed()) fields.push(await child.getText());
        }
        return matchesAccount(fields, name, expectedAddress);
      }, { timeout: 15000, interval: 300, timeoutMsg: '首行账户名称或地址与独立预期不一致' });
      await this.tap(rowId);
    } catch {
      throw new Error('未能在同一账户首行核实名称或预期地址并返回首页');
    }
    await this.driver.waitUntil(async () => !await this.find(rowId), {
      timeout: 8000, interval: 300, timeoutMsg: '账户列表未关闭',
    });
    await this.waitForReady();
    if (await this.activeName() !== name) throw new Error('返回首页后当前账户发生变化');
    return expectedAddress ? '首页与列表账户名一致，地址首 6 尾 4 匹配' : '首页与列表均为新钱包首账户';
  }
}
