import { loadCreateWalletData } from './create-wallet.mjs';
import { fixture, testAddress } from './fixtures.mjs';

export function loadImportMnemonicData(driver) {
  const { password } = loadCreateWalletData(driver);
  const mnemonic = fixture('TEST_MNEMONIC', value =>
    /^[a-z]+(?:\s+[a-z]+)*$/.test(value) && [12, 15, 18, 21, 24].includes(value.split(/\s+/).length),
  ).replace(/\s+/g, ' ');
  // 独立给出测试 HD 钱包首个 Ethereum 地址，不从 App 实际结果反推预期。
  return { password, mnemonic, expectedAddress: testAddress('EXPECTED_ETH_ADDRESS', 'Ethereum') };
}

export function buildImportMnemonicCases() {
  return [{ id: 'MOBILE-ONBOARD-IMPORT-001', name: '导入测试助记词并核对首个 Ethereum 地址' }];
}
