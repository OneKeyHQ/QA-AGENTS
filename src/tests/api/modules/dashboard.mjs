import { createReader } from '../daily.mjs';
import { cases, runCase } from './index.mjs';
import { walletFilters, seedWalletTestSubset } from './wallet-queries.mjs';

const cliQueries=new WeakMap();

// The generic CLI supplies a per-run Map. Only the confirmed dashboard path
// provides a dispatch function with access to production-only operations.
export function createQueryCase(id,name,apiModule,productionOnly=false) {
  return {
    id,name,apiModule,readOnly:true,productionOnly,
    async fn(execute) {
      if (typeof execute==='function') return execute(id);
      if (productionOnly || !(execute instanceof Map)) {
        const reason='需要在接口面板选择环境并确认后执行';
        return {status:'skipped',blocked:true,reason,steps:[{name,status:'skipped',detail:reason}]};
      }
      if (!cliQueries.has(execute)) {
        const {createDashboardQueries}=await import('../dashboard-queries.mjs');
        cliQueries.set(execute,createDashboardQueries({environment:'test',read:createReader(),stopped:execute}));
      }
      const result=await cliQueries.get(execute)(id);
      return result.status==='blocked' ? {...result,status:'skipped',blocked:true} : result;
    },
  };
}

export function createModuleCases(scope) {
  return cases.filter(tc => tc.module === scope).map(tc => ({
    id: tc.id,
    name: tc.name,
    apiModule: scope,
    ...(scope==='wallet' ? walletFilters(tc) : {}),
    readOnly: true,
    async fn(stopped = new Map(), read = createReader(globalThis.fetch, 'test',stopped)) {
      if (scope==='wallet') seedWalletTestSubset(stopped);
      const row = await runCase(tc, read, stopped,undefined,'test');
      const blocked = row.status === 'blocked';
      const status = blocked ? 'skipped' : row.status;
      const reason = (blocked ? '阻塞 · ' : '') + row.reason;
      return {
        status, blocked, reason,
        steps: [{ name: tc.name, status, detail: reason }],
        summary: {total: 1, passed: 0, failed: 0, skipped: 0, [status]: 1},
      };
    },
  }));
}
