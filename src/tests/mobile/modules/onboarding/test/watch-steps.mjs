// Account-观察账户导入与校验 §1/2/4；account-rules.md §7.1/7.2/9.4。
// 地址与公钥的同一表单流程；仅 BTC 公钥分支需要切 Tab 并核验派生路径入口。
import { strictStep } from '../../../helpers/components.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { WatchAccountPage } from '../pages/watch-account.mjs';
import { WalletResultPage } from '../pages/wallet-result.mjs';

export async function runWatchSteps(driver, t, data) {
  const onboarding = new OnboardingPage(driver);
  const form = new WatchAccountPage(driver);
  const result = new WalletResultPage(driver);
  await strictStep(driver, t, '添加已有钱包', () => onboarding.goToAddExistingWallet(), null);
  await strictStep(driver, t, '进入观察地址表单', () => onboarding.tapWatchAddress(), null);
  await strictStep(driver, t, '选择并核对目标网络', () => form.selectNetwork(data.network), null);
  if (data.xpub) {
    await strictStep(driver, t, '切到公钥选项', () => form.tapPublicKeyTab(), null);
  }
  await strictStep(driver, t, '空输入时确认按钮不可用', async () => {
    if (await form.confirmEnabled() !== false) throw new Error('未确认空输入时按钮为禁用状态');
    return '确认按钮已禁用';
  }, null);
  await strictStep(driver, t, data.xpub ? '输入公钥并检查派生路径' : '输入并核对观察地址',
    () => form.enterWatchValue(data), null);
  await strictStep(driver, t, '设置并回读观察账户名称', () => form.setAccountName(data.walletName), null);
  await strictStep(driver, t, '等待确认可用并提交表单', () => form.confirm(), null);
  await strictStep(driver, t, '核对首页网络和观察账户警告', () => result.assertWatchWallet(data.network), null);
  await strictStep(driver, t, '核对当前账户名和列表同一行的地址', () => result.assertFirstAccount(data), null);
}
