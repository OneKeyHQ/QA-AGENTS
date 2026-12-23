import { fixture, requireDisposable } from './fixtures.mjs';

export function loadCreateWalletData(driver) {
  requireDisposable(driver);
  return { password: fixture('TEST_PASSWORD', value => /^(?:\d{6}|[!-~]{8,128})$/.test(value)) };
}

export const CREATE_WALLET_CASES = [
  { id: 'MOBILE-ONBOARD-001', name: '创建软件钱包并核对未备份状态' },
];
