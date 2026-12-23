// 兼容旧 CLI 路径；用例只在 modules/ 下维护。
import { runAsMain } from '../../run-mobile.mjs';
import { run } from '../../modules/ios/onboarding/test/onboarding-smoke.test.mjs';
export * from '../../modules/ios/onboarding/test/onboarding-smoke.test.mjs';

runAsMain(import.meta.url, run);
