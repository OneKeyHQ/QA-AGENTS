import { onboardingGrant } from '../../../helpers/onboarding-grant.mjs';

// 只在 case 运行时取专用测试参数。禁止复用工作钱包变量或在模块扫描时加载输入。
// 每个写入用例单独提供一次性新安装实例；选择首屏入口会接受条款，不自动清除设备。
// 授权绑定到当前会话的平台和设备：Android 用 MOBILE_ONBOARD_DISPOSABLE=1 + APPIUM_ANDROID_UDID
// 或面板的临时模拟器，iOS 需另设 MOBILE_IOS_ONBOARD_UDID。
export function requireDisposable(driver) {
  if (!onboardingGrant(driver)) {
    throw new Error('前置阻塞：当前会话未绑定一次性空实例。Android 设置 MOBILE_ONBOARD_DISPOSABLE=1 与 ' +
      'APPIUM_ANDROID_UDID，iOS 另设 MOBILE_IOS_ONBOARD_UDID');
  }
  if (process.env.APPIUM_VERBOSE) {
    throw new Error('前置阻塞：请关闭 Appium 请求明文日志并取消 APPIUM_VERBOSE');
  }
}

export function fixture(key, valid) {
  const name = `MOBILE_ONBOARD_${key}`;
  const value = process.env[name];
  if (!value || !valid(value)) throw new Error(`前置阻塞：缺少或无效的测试参数 ${name}`);
  return value;
}

export function testAddress(key, network) {
  const format = network === 'Ethereum'
    ? /^0x[0-9a-f]{40}$/i
    : /^(?:bc1[ac-hj-np-z02-9]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
  return fixture(key, value => format.test(value));
}
