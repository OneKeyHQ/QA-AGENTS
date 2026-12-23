import { requireDisposable, testAddress } from './fixtures.mjs';

export function loadWatchAddressData(driver, chain = process.env.MOBILE_ONBOARD_WATCH_CHAIN ?? 'BTC') {
  requireDisposable(driver);
  if (!['BTC', 'ETH'].includes(chain)) {
    throw new Error('前置阻塞：MOBILE_ONBOARD_WATCH_CHAIN 仅支持 BTC 或 ETH');
  }
  const network = chain === 'BTC' ? 'Bitcoin' : 'Ethereum';
  const key = `WATCH_ADDRESS_${chain}`;
  const address = testAddress(process.env[`MOBILE_ONBOARD_${key}`] === undefined ? 'WATCH_ADDRESS' : key, network);
  return { network, address, walletName: `QA-Watch-${chain}`, expectedAddress: address };
}

export function buildWatchAddressCases() {
  if (process.env.MOBILE_ONBOARD_WATCH_ADDRESS_BTC || process.env.MOBILE_ONBOARD_WATCH_ADDRESS_ETH) {
    return ['BTC', 'ETH'].map((chain, index) => ({
      id: `MOBILE-ONBOARD-WATCH-00${index + 1}`, chain, name: `添加 ${chain} 观察地址并核对账户名称和地址`,
    }));
  }
  return [{ id: 'MOBILE-ONBOARD-WATCH-001', name: '添加观察地址并核对账户名称和地址' }];
}
