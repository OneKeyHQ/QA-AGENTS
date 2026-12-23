// 兼容旧 CLI 路径；用例只在 modules/ 下维护。
import { runAsMain } from '../run-mobile.mjs';
import { run } from '../modules/wallet/test/home-smoke.test.mjs';
export * from '../modules/wallet/test/home-smoke.test.mjs';

runAsMain(import.meta.url, run);
