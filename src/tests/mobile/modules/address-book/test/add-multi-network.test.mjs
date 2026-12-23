// MOBILE-ADDR-MULTI-001：通用-地址簿-添加地址 §1、§3 → 默认值、五链切换；
// 输入校验 §1–4 → 名称边界、地址跨链、保存状态与 Memo 显隐，不提交。
// K-134：弹层切换后重新获取可见元素，不复用上个页面的按钮。

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { AddressBookPage } from '../pages/address-book.mjs';
import { WalletHomePage } from '../../wallet/pages/wallet-home.mjs';
import {
  ADD_MULTI_NETWORK_CASES,
  EVM_ADDRESS,
  INVALID_NAMES,
  MULTI_NETWORK_ENTRIES,
  VALID_NAME,
} from '../data/add-multi-network.mjs';

export const platform = 'mobile';
export const displayName = '通讯录多链';
export const categoryTitle = '通讯录';

const screenshotDir = resolve(import.meta.dirname, '../../../../../../shared/results/mobile/address-book');

export const testCases = ADD_MULTI_NETWORK_CASES.map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const home = new WalletHomePage(driver);
    const book = new AddressBookPage(driver);
    const step = (name, fn) => strictStep(driver, t, name, fn, screenshotDir);
    const fill = async (field, value) => {
      assert.equal(await book.fill(field, value), value, `${field} 回显不一致`);
    };

    let menu;
    await strictStep(driver, t, '前置：返回钱包首页', () => home.ensureHome(), null);
    try {
      await step('打开钱包个人抽屉或更多菜单', async () => {
        menu = await home.openMore();
        return menu;
      });
      await step('打开地址簿列表', () => book.openFromMore(home, menu));
      await step('进入新增地址表单', () => book.openAddForm());
      await step('新增默认名称和地址为空，无删除入口，保存禁用', async () => {
        assert.equal(await book.readField('name'), '');
        assert.equal(await book.readField('address'), '');
        assert.equal(await book.canDelete(), false);
        return book.assertValidation({ enabled: false });
      });

      for (const { network, memo, invalid } of MULTI_NETWORK_ENTRIES) {
        await step(`${network === 'Bitcoin' ? '默认网络' : '切换到'} ${network} 并核对表单`, async () => {
          if (network !== 'Bitcoin') await book.selectNetwork(network);
          return book.assertNetwork(network, memo);
        });
        if (network === 'Bitcoin') {
          await step('仅输入 24 字符名称，无报错且保存禁用', async () => {
            await fill('name', VALID_NAME);
            return book.assertValidation({ enabled: false });
          });
        }
        if (network === 'Ethereum') {
          await step('切链后地址仅可清空或保留；合法 EVM 地址可保存', async () => {
            const current = await book.readField('address');
            assert.ok(current === '' || current === EVM_ADDRESS, '切链后地址变为其他内容');
            await fill('address', EVM_ADDRESS.toLowerCase());
            assert.equal(await book.readField('name'), VALID_NAME);
            return book.assertValidation({ enabled: true });
          });
        }
        if (invalid) {
          await step(`${network} 拒绝${network === 'Bitcoin' ? '跨链 EVM 地址' : invalid}`, async () => {
            await fill('address', invalid);
            return book.assertValidation({ error: 'invalid', enabled: false });
          });
        }
        if (network !== 'Ethereum') continue;
        await step('改回合法地址，错误消失且保存恢复可用', async () => {
          await fill('address', EVM_ADDRESS.toLowerCase());
          return book.assertValidation({ enabled: true });
        });
        for (const { label, value, error } of INVALID_NAMES) {
          await step(`名称${label}：显示对应错误且保存禁用`, async () => {
            await fill('name', value);
            return book.assertValidation({ error, enabled: false });
          });
          await step(`名称${label}后恢复 24 字符，保存可用`, async () => {
            await fill('name', VALID_NAME);
            return book.assertValidation({ enabled: true });
          });
        }
      }
    } finally {
      await step('不保存退出，确认返回钱包首页', () => book.returnToWallet(home, menu));
    }

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

runAsMain(import.meta.url, run);
