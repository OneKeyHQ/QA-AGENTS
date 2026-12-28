// OK-27264 §12. Keep the real REST/WS merge and the portfolio calculation.
import { buildPerpPortfolioFillsStats } from '@onekeyhq/kit/src/views/Perp/components/Portfolio/portfolioStats';
import { historyService } from './trades';
test.each([true, false])('R06 OK-70487 · distinct positive fill IDs = %s', async (positive) => {
  jest.spyOn(Date, 'now').mockReturnValue(1700001000000);
  const fill = (i) => ({
    coin: '@' + i,
    hash: '0x' + '0'.repeat(64),
    oid: i * 3,
    tid: positive ? i : 0,
    time: 1700000000000 + 100 * i,
    dir: 'Spot Dust Conversion',
    sz: '0.001',
    px: '2',
    fee: '0',
    closedPnl: '0',
    side: 'A',
  });
  const { service, user, history, sdk } = historyService([]);
  sdk.mockResolvedValue([1, 2, 3, 3].map(fill));
  const snapshot = () => {
    const { fills } = history();
    const stats = buildPerpPortfolioFillsStats({ fills, timePeriod: 'allTime', pnlType: 'spot' });
    return {
      trades: fills.map(({ coin, time, oid }) => [coin, time, oid]),
      count: stats.totalTrades,
    };
  };
  await service.loadTradesHistory(user);
  const initial = snapshot();
  await service.appendTradesHistory([fill(4)], user);
  const added = snapshot();
  await service.appendTradesHistory([fill(4)], user);
  const repeated = snapshot();
  const first = [
    ['@3', 1700000000300, 9],
    ['@2', 1700000000200, 6],
    ['@1', 1700000000100, 3],
  ];
  const all = { trades: [['@4', 1700000000400, 12], ...first], count: 4 };
  expect({ initial, added, repeated }).toEqual({
    initial: { trades: first, count: 3 },
    added: all,
    repeated: all,
  });
});
