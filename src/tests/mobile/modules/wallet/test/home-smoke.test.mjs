// 钱包主页冒烟 — MOBILE-SMOKE-001 ~ 003
// docs/qa/rules/wallet-rules.md §2；K-134：排除隐藏副本，菜单检查后回到首页。

import { resolve } from 'node:path';
import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { WalletHomePage } from '../pages/wallet-home.mjs';
import { BOTTOM_TAB_LABELS, HOME_SMOKE_CASES } from '../data/home-smoke.mjs';

export const platform = 'mobile';
export const displayName = '主页冒烟';

const screenshotDir = resolve(import.meta.dirname, '../../../../../../shared/results/mobile/wallet');

export const testCases = HOME_SMOKE_CASES.map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const home = new WalletHomePage(driver);
    const step = (name, fn) => strictStep(driver, t, name, fn, screenshotDir);
    await strictStep(driver, t, '前置：钱包页头和账户选择器就绪', () => home.ensureHome(), null);

    if (caseDef.kind === 'header') {
      await step('账户选择器可用', () => home.assertElementVisible('wallet.account.selector.trigger'));
      await step('验证当前布局的通知入口，不打开通知', () => home.assertNotifications());
    } else if (caseDef.kind === 'topBar') {
      await step('搜索入口可见且可用', () => home.assertSearch());
      let menu;
      await step('从头像或更多打开个人菜单', async () => {
        menu = await home.openMore();
        return menu;
      });
      try {
        await step('菜单内设置可用', async () => {
          if (!await (await home.settingsEntry(menu)).isEnabled()) throw new Error('设置不可用');
          return '设置可用';
        });
      } finally {
        await step('关闭菜单并核对钱包页头', () => home.closeMenu(menu));
      }
    } else if (caseDef.kind === 'bottomTabs') {
      for (const labels of BOTTOM_TAB_LABELS) {
        await step(`检查底部 Tab「${labels[0]}」`, () => home.assertTab(labels));
      }
    } else {
      throw new Error(`未知首页场景：${caseDef.kind}`);
    }

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

runAsMain(import.meta.url, run);
