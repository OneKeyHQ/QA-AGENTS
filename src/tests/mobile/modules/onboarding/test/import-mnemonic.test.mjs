// 导入助记词 — MOBILE-ONBOARD-IMPORT-001
// Account-钱包首页状态-未备份与余额态联动 §4；account-rules.md §2.2/3.2/3.3。
// 每条需独立空实例；引导及敏感页面全流程不截图。K-134：仅核对可见控件。

import { createStepTracker, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { SetPasswordPage } from '../pages/set-password.mjs';
import { WalletResultPage } from '../pages/wallet-result.mjs';
import { buildImportMnemonicCases, loadImportMnemonicData } from '../data/import-mnemonic.mjs';

export const platform = 'mobile';
export const displayName = '导入助记词';

export const testCases = buildImportMnemonicCases().map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const onboarding = new OnboardingPage(driver);
    const setup = new SetPasswordPage(driver);
    const result = new WalletResultPage(driver);
    let data;

    await strictStep(driver, t, '前置：一次性空实例、专用测试数据和首次引导页', async () => {
      data = loadImportMnemonicData(driver);
      return onboarding.waitForReady();
    }, null);
    await strictStep(driver, t, '添加已有钱包', () => onboarding.goToAddExistingWallet(), null);
    await strictStep(driver, t, '选择导入助记词或私钥', () => onboarding.tapImportMnemonic(), null);
    await strictStep(driver, t, '导入前设置并确认测试密码', () => setup.setPassword(data.password), null);
    await strictStep(driver, t, '输入测试助记词并提交', () => onboarding.enterMnemonic(data.mnemonic), null);
    await strictStep(driver, t, '核对钱包就绪并进入首页', () => onboarding.enterReadyWallet(), null);
    await strictStep(driver, t, '核对资产操作且无未备份提示', () => result.assertImportedWallet(), null);
    await strictStep(driver, t, '核对首账户与预期 Ethereum 地址', () =>
      result.assertEthereumAccount(data.expectedAddress), null);

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });

runAsMain(import.meta.url, run);
