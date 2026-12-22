// 设置 → 客服 / 官方渠道 / 关于 OneKey。docs/qa/rules/utility-rules.md §2
// K-134：只认当前可见行；K-168：导入用例不会创建 Appium 会话。
import { resolve } from 'node:path';
import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { ABOUT_ROWS, CHANNELS, INFORMATION_CASES } from '../data/information.mjs';
import { InformationPage } from '../pages/information.mjs';

export const platform = 'mobile';
export const displayName = '客服、官方渠道与关于 OneKey';
const screenshotDir = resolve(import.meta.dirname, '../../../../../../shared/results/mobile/settings');

export const testCases = INFORMATION_CASES.map(({ id, name, kind }) => ({
  id, name,
  fn: async (driver) => {
    const t = createStepTracker(id);
    const page = new InformationPage(driver);
    // 客服页面可能展示既有对话，失败也不截屏。
    const step = (label, fn) => strictStep(driver, t, label, fn, kind === 'support' ? null : screenshotDir);
    await strictStep(driver, t, '前置：进入设置首页', () => page.enterSettings(), null);
    try {
      if (kind === 'about') {
        await step('核对设置页底部 App 版本', async () => {
          const version = await page.readVersion();
          const expected = process.env.MOBILE_EXPECTED_APP_VERSION;
          if (expected && version !== expected) throw new Error(`预期 ${expected}，实际 ${version}`);
          return version;
        });
      }
      await step('从设置列表进入目标页面并核对落点', () => page.open(kind));
      if (kind === 'support') {
        await step('识别客服初始落点，核对首页加载完成且无重试提示', () => page.ensureSupportHome());
        await step('切换至客服历史，不打开会话', () => page.viewHistory());
        await step('切回客服首页', () => page.returnToSupportHome());
      } else {
        for (const row of kind === 'channels' ? CHANNELS : ABOUT_ROWS) {
          await step(`核对${row.labels[0]}${row.labels.length > 2 ? '或更新提示' : ''}`, async () => {
            await page.row(row);
            return '名称匹配且可用';
          });
        }
      }
    } finally {
      await step('返回设置并恢复入口页面', () => page.restore());
    }
    return t.result();
  },
}));

export const { run, setup } = createMobileRunner({ testCases });
runAsMain(import.meta.url, run);
