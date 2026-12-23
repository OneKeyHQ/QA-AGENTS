// 创建软件钱包 — MOBILE-ONBOARD-001
// Account-钱包首页状态-未备份与余额态联动 §1；account-rules.md §3.1/3.4。
// 每条需独立空实例；涉及密码和引导过渡，全流程不截图。K-134：仅核对可见控件。

import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { SetPasswordPage } from '../pages/set-password.mjs';
import { WalletResultPage } from '../pages/wallet-result.mjs';
import { CREATE_WALLET_CASES, loadCreateWalletData } from '../data/create-wallet.mjs';

export const platform = 'mobile';
export const displayName = '创建钱包';

export const testCases = CREATE_WALLET_CASES.map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const onboarding = new OnboardingPage(driver);
    const setup = new SetPasswordPage(driver);
    const result = new WalletResultPage(driver);
    let data;

    await strictStep(driver, t, '前置：一次性空实例、测试密码和首次引导页', async () => {
      data = loadCreateWalletData(driver);
      return onboarding.waitForReady();
    }, null);
    await strictStep(driver, t, '创建新钱包并选择助记词钱包', () => onboarding.startCreation(), null);
    await strictStep(driver, t, '设置并确认测试密码', () => setup.setPassword(data.password), null);
    await strictStep(driver, t, '核对钱包就绪并进入首页', () => onboarding.enterReadyWallet(), null);
    await strictStep(driver, t, '核对未备份引导及操作限制', () => result.assertNewWallet(), null);
    await strictStep(driver, t, '确认账户列表包含新建首账户', () => result.assertFirstAccount(), null);

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

runAsMain(import.meta.url, run);
