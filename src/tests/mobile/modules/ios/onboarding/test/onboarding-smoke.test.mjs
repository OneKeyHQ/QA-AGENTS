// iOS 引导页冒烟 — IOS-ONBOARD-001
// K-134：只核对首屏可见按钮，不点击会接受条款的入口。account-rules.md §9.1。

import { createStepTracker, strictStep } from '../../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../../run-mobile.mjs';
import { OnboardingPage } from '../../../onboarding/pages/onboarding.mjs';
import { IOS_ONBOARDING_SMOKE_CASES, IOS_ONBOARDING_ACTIONS } from '../data/onboarding-smoke.mjs';

export const platform = 'mobile';
export const displayName = 'iOS 引导页冒烟';

export const testCases = IOS_ONBOARDING_SMOKE_CASES.map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const onboarding = new OnboardingPage(driver);

    await strictStep(driver, t, '前置：iOS 首次引导页', async () => {
      const p = await onboarding.platform();
      if (p !== 'ios') throw new Error('前置阻塞：需要 iOS 实例');
      return onboarding.waitForReady();
    }, null);

    let locale;
    for (const { key, labels } of IOS_ONBOARDING_ACTIONS) {
      await strictStep(driver, t, `「${labels[0]}」可见、可用且标签匹配`, async () => {
        const { label, enabled } = await onboarding.readAction(key);
        locale ??= labels.indexOf(label);
        if (!enabled || locale < 0 || labels[locale] !== label) {
          throw new Error('入口未启用、标签与按钮不匹配或首屏语言不一致');
        }
        return `${labels[locale]} 可用`;
      }, null);
    }

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({
  testCases,
  setup,
  connectOptions: { platform: 'ios' },
});

runAsMain(import.meta.url, run);
