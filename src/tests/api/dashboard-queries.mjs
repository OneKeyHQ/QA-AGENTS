// The runner owns the environment, transports, lock and authorization. This
// adapter dispatches only the two Borrow checks and the dedicated Perps IDs.
import { createMarketChecks } from './borrow/daily-markets.mjs';
import { createScheduledPerps, depositCases, runDeposit, scheduledChecks } from './perps-deposit.mjs';

const historyIds = new Set(scheduledChecks.map(tc => tc.id));
const [address, quote] = ['API-PERPS-020', 'API-PERPS-021'];
const caseNames = new Map([...depositCases,...scheduledChecks].map(tc => [tc.id,tc.name]));
const blocked = (id, reason) => ({ id, status: 'blocked', reason, attempts: 0 });
const step = ({ id, status, reason, firstReason }) => ({
  name: caseNames.has(id) ? id + ' · ' + caseNames.get(id) : id,
  status, detail: firstReason ? '首次查询' + firstReason + '，复查' + reason : reason,
});

export function createDashboardQueries(context) {
  const { environment, manualId, approvalId, read, pins, shouldStop } = context;
  const selected = new Set(context.selectedIds);
  const stopped = context.stopped ?? new Map();
  const borrow = createMarketChecks(read, pins, { stopped, shouldStop });
  const perps = createScheduledPerps(context, stopped);
  let consumed = false;

  async function runBorrow(id) {
    const directory = await borrow.markets();
    if (id === 'BORROW-01') return { ...directory, steps: [step(directory)] };
    const children = await borrow.reserves();
    const checks = [directory, ...children];
    const problem = checks.find(row => row.status === 'failed') ??
      checks.find(row => row.status !== 'passed');
    const reason = problem ? (directory.status === 'passed' ? problem.reason : '市场前置不可用，' + directory.reason)
      : '已核对 ' + children.length + ' 个市场的存入和借入储备目录';
    return {
      id, status: problem?.status ?? 'passed', reason,
      attempts: children.reduce((total, row) => total + row.attempts, 0),
      steps: checks.map(step),
    };
  }

  return async (id,segmentApprovalId) => {
    if (shouldStop?.()) return blocked(id,'本轮已停止');
    if (manualId !== undefined && (id !== manualId || (id !== address && id !== quote))) {
      return blocked(id,'专项确认与执行编号不符');
    }
    if (id === 'BORROW-01' || id === 'BORROW-03') {
      if (!['test','production'].includes(environment)) return blocked(id,'环境无效');
      return runBorrow(id);
    }
    if (environment !== 'production') return blocked(id,'仅支持生产环境');
    if (historyIds.has(id)) {
      const { row, source } = await perps(id);
      const steps = source ? [step(source),step(row)] : [step(row)];
      // An implicit ledger check has no result of its own in this queue.
      if (source?.status === 'failed' && !selected.has(source.id) && row.status !== 'failed') {
        return { ...row, sourceId: source.id, status: 'failed', reason: source.reason, steps };
      }
      return { ...row, steps };
    }
    if (context.perpsQueue && selected.has(id) && (id===address || id===quote)) {
      const rows=await context.perpsQueue.action(id,segmentApprovalId);
      const prerequisiteIds=rows.slice(0,-1).filter(r=>r.status!=='passed').map(r=>r.id);
      return {...rows.at(-1),steps:rows.map(step),prerequisiteIds};
    }
    if ((id !== address && id !== quote) || manualId !== id || consumed ||
        typeof approvalId !== 'string' || !/^[a-z0-9-]{1,48}$/.test(approvalId)) {
      return blocked(id,'缺少本次独立确认或确认已使用');
    }
    consumed = true;
    const rows = await runDeposit({
      ...context, stopped, ordersOnly: false,
      deposit: { approvalId, requestAddress: id === address, quote: id === quote },
    });
    const row = rows.find(result => result.id === id);
    return { ...row, steps: rows.map(step) };
  };
}
