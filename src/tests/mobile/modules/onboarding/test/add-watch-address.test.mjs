// 添加观察地址 — MOBILE-ONBOARD-WATCH-001
// K-134：只点击可见的表单确认按钮；Account-观察账户导入与校验 §1/2/4，步骤见 watch-steps。

import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { buildWatchAddressCases, loadWatchAddressData } from '../data/watch-address.mjs';
import { runWatchSteps } from './watch-steps.mjs';

export const platform = 'mobile';
export const displayName = '添加观察地址';

export const testCases = buildWatchAddressCases().map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const onboarding = new OnboardingPage(driver);
    let data;
    await strictStep(driver, t, '前置：一次性空实例、测试地址和首次引导页', async () => {
      data = loadWatchAddressData(driver, caseDef.chain);
      return onboarding.waitForReady();
    }, null);
    await runWatchSteps(driver, t, data);

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

runAsMain(import.meta.url, run);
