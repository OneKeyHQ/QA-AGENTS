import { cases, requestFor } from './modules/index.mjs';
import { marketChecks as borrowCases } from './modules/borrow.test.mjs';
import { recipientAddress } from './modules/perps-recipient.mjs';
import { quoteQuery } from './modules/perps-wallet-deposit.mjs';
import { perpsActions, scheduledChecks } from './perps-deposit.mjs';
import { quoteIds } from './daily-quotes.mjs';
import { loadPanelPlan } from './daily-panel.mjs';

// Independent of the UI filters. The same live full-mode registration supplies
// daily order, fixture metadata and the set of allowable Swap operations.
export function dashboardCatalog(swap) {
  const borrow = borrowCases.map(({id})=>({id,module:'borrow'}));
  const base = cases.map(tc=>{
    const {id,module}=tc;
    if (!/^[a-z][a-z0-9-]*$/.test(module) || ['all','manual','swap','constructor'].includes(module) ||
        !/^API-[\w.-]{1,92}$/.test(id) || typeof tc.check!=='function' || tc.readOnly===false ||
        !requestFor(id)) throw new Error('只读用例缺少已核实的请求或断言 '+id);
    return {id,module};
  });
  const history = scheduledChecks.map(({id})=>({id,module:'perps',productionOnly:true}));
  const actions = perpsActions.map(({id})=>({id,module:'perps',productionOnly:true,perpsAction:true}));
  const regular = [...borrow, ...swap.map(c=>({...c,module:'swap'})), ...base, ...history, ...actions];
  if (new Set(regular.map(c=>c.id)).size!==regular.length) throw new Error('接口用例编号重复');
  // Each module keeps its own directory check before individual requests.
  // DeFi uses both Earn and Wallet but is registered only under DeFi.
  const dailyIds = [...borrow,...base.filter(c=>c.module==='borrow'),...swap,...base.filter(c=>c.module==='market'),
    ...base.filter(c=>c.module==='perps'),...history,...actions,...base.filter(c=>c.module==='wallet'),
    ...base.filter(c=>c.module==='defi')].map(c=>c.id);
  const account = recipientAddress.slice(0,6)+'…'+recipientAddress.slice(-4);
  // Older previews use these two descriptions. Both IDs belong to the Perps list.
  const manual = perpsActions
    .map(({id,name})=>({id,name,description:id==='API-PERPS-020'
      ? '为 '+account+' 按当前账户模式申请一次真实充值地址，核对支持代币和网络。'
      : 'Ethereum · '+quoteQuery().fromTokenAmount+' USDC → '+account+'，本次询价与构建可能生成真实待支付订单。'}));
  return {regular,options:{manual,dailyIds,quoteIds}};
}

export async function loadDashboardCatalog() {
  return dashboardCatalog(await loadPanelPlan());
}
