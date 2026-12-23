// 兼容旧 CLI 路径；用例只在 modules/ 下维护。
import { runAsMain } from '../run-mobile.mjs';
import { run } from '../modules/address-book/test/add-multi-network.test.mjs';
export * from '../modules/address-book/test/add-multi-network.test.mjs';

runAsMain(import.meta.url, run);
