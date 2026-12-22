// 添加公钥账户 — MOBILE-ONBOARD-XPUB-001
// K-134：只点击可见的表单确认按钮；Account-观察账户导入与校验 §1/2/4，步骤见 watch-steps。

import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { buildPublicKeyCases, loadPublicKeyData } from '../data/publickey.mjs';
import { runWatchSteps } from './watch-steps.mjs';

export const platform = 'mobile';
export const displayName = '添加公钥账户';

export const testCases = buildPublicKeyCases().map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const onboarding = new OnboardingPage(driver);
    let data;
    await strictStep(driver, t, '前置：一次性空实例、测试公钥和独立预期地址', async () => {
      data = loadPublicKeyData(driver);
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
