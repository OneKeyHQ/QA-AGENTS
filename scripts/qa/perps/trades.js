import Service from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquid';
import { hyperLiquidApiClients } from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients';
import {
  perpsActiveAccountAtom,
  perpsTradesHistoryDataAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';

jest.mock('p-timeout', () => ({ __esModule: true, default: (p) => p }));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: { infoClient: { userFillsByTime: jest.fn() } },
}));
jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (t) => t,
  backgroundMethod: () => (t, k, d) => d,
  backgroundMethodForDev: () => (t, k, d) => d,
  toastIfError: () => (t, k, d) => d,
}));
export const account = '0x' + '1'.repeat(40);
afterEach(() => jest.restoreAllMocks());

export function historyService(fills) {
  // Only skip service boot (subscriptions). Keep its real cache and request coalescing.
  jest.spyOn(Service.prototype, 'init').mockResolvedValue(undefined);
  const service = new Service({ backgroundApi: {} });
  const sdk = hyperLiquidApiClients.infoClient.userFillsByTime.mockReset();
  let state = { fills, isLoaded: fills.length > 0, accountAddress: account };
  jest.spyOn(perpsTradesHistoryDataAtom, 'get').mockImplementation(async () => state);
  jest.spyOn(perpsTradesHistoryDataAtom, 'set').mockImplementation(async (value) => {
    state = typeof value === 'function' ? value(state) : value;
  });
  const active = perpsActiveAccountAtom.atom();
  const read = jotaiDefaultStore.get.bind(jotaiDefaultStore);
  jest
    .spyOn(jotaiDefaultStore, 'get')
    .mockImplementation((a) => (a === active ? { accountAddress: account } : read(a)));
  return { service, user: account, history: () => state, sdk };
}
