import { fixture, requireDisposable, testAddress } from './fixtures.mjs';

export function loadPublicKeyData(driver) {
  requireDisposable(driver);
  // Keep the oracle independent of the app. An xpub alone does not imply Legacy.
  const expectedAddress = testAddress('EXPECTED_BTC_ADDRESS', 'Bitcoin');
  const deriveLabel = [
    ['bc1p', 'Taproot'], ['bc1q', 'Native SegWit'],
    ['3', 'Nested SegWit'], ['1', 'Legacy'],
  ].find(([prefix]) => expectedAddress.startsWith(prefix))?.[1];
  if (!deriveLabel) throw new Error('前置阻塞：BTC 首地址不属于支持的四种派生类型');
  return {
    network: 'Bitcoin',
    walletName: 'QA-Watch-Xpub',
    xpub: fixture('TEST_XPUB', value => /^xpub[1-9A-HJ-NP-Za-km-z]{107}$/.test(value)),
    deriveLabel,
    expectedAddress,
  };
}

export function buildPublicKeyCases() {
  return [{ id: 'MOBILE-ONBOARD-XPUB-001', name: '导入 Bitcoin xpub 并核对观察账户派生地址' }];
}
