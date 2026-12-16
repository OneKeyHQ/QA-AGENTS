// Offline inventory only. Never load an exported collection as code or feed
// its requests into the runner. Associations describe scope, not test results.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cases } from './modules/index.mjs';
import { walletChain, walletSkipReason } from './modules/wallet-queries.mjs';
import { depositCases, perpsActions, receiptCases, scheduledChecks } from './perps-deposit.mjs';
import { loadPanelPlan } from './daily-panel.mjs';
import { dashboardCatalog } from './dashboard-catalog.mjs';

const exportsDir = fileURLToPath(new URL('../../../docs/skills/apifox-testcase-generator/output/', import.meta.url));
const snapshot = new URL('./modules/scenarios.json', import.meta.url);
const pilots = [
  { id: 'swap', name: 'Swap 仅询价（0x、1inch、OKX）', sourceIds: [6662959, 6662960, 6662967] },
  { id: 'borrow', name: 'Borrow 仅市场和储备目录', sourceIds: [7878493] },
];

// Use fixed labels and depth-first request numbers. Request and folder names
// inside a collection can contain fixture values or entire URLs.
const labels = [
  ['5.18.0-', 'multi', '5.18.0 改版'],
  ['5.19.0-Borrow-', 'borrow', 'Borrow'],
  ['Host-Security-', 'host-security', 'Host-Security 域名安全'],
  ['Pendle-', 'pendle', 'Pendle'],
  ['Prime-', 'prime', 'Prime 用户权益'],
  ['Rebate-', 'rebate', '返佣'],
  ['Transaction-Parse-', 'transaction-parse', '交易解析'],
  ['最近转账-', 'recent-transfer', '最近转账'],
];
const restricted = {
  'prime': '涉及登录、会话或账户权益',
  'rebate': '返佣集合依赖登录与账户授权',
  'host-security': '涉及管理权限或外部域名检测',
  'transaction-parse': '依赖交易报文与解析样本',
  'recent-transfer': '涉及账户与收款记录',
};
const readPaths = new Set([
  '/wallet/v1/health', '/wallet/v1/network/list', '/utility/v1/health',
  '/utility/v2/market/token/list', '/swap/v1/health', '/earn/v1/borrow/markets',
  '/earn/v1/apy/history', '/earn/v2/available-assets',
]);

function restriction(module, request, method, inherited) {
  const raw = typeof request.url === 'string' ? request.url : request.url?.raw;
  const path = typeof raw === 'string'
    ? raw.split(/[?#]/, 1)[0].replace(/^(?:https?:\/\/[^/]+|\{\{baseUrl\}\})/, '') : '';
  if (path.endsWith('/reset-cache')) return '清理缓存会改变服务状态';
  if (Object.hasOwn(restricted, module)) return restricted[module];
  if (method !== 'GET') return '非 GET 请求，涉及构建或其他待审核操作';
  if (inherited) return inherited;
  if (request.url?.path && (!Array.isArray(request.url.path) || '/' + request.url.path.join('/') !== path)) {
    return '请求路径的两种定义不一致';
  }
  if (request.auth || request.body || request.header?.some(h => /auth|cookie|token|api[-_]?key/i.test(h.key))) {
    return '含认证配置或请求体';
  }
  const sensitive = /account|userAddress|signature|token$|walletAddress|api[-_]?key|password|secret|cookie|auth/i;
  const keys = new URLSearchParams(raw?.split('?')[1]);
  if ([...keys.keys()].some(k => sensitive.test(k)) ||
      request.url?.query?.some(q => sensitive.test(q.key))) {
    return '涉及账户、签名或授权参数';
  }
  if (!readPaths.has(path)) return '尚未核实只读范围或依赖条件';
}

export function inspectCollection(file, document) {
  const channel = /^Swap-([a-z0-9]{1,20})-.*TestCases\.json$/i.exec(file)?.[1];
  const [, module, name] = labels.find(([prefix]) => file.startsWith(prefix)) ??
    (channel ? ['', 'swap', 'Swap ' + channel] : ['', 'other', '其他集合']);
  const requests = [];
  function visit(node, inherited) {
    let limitation = inherited;
    if (node.auth) limitation = '集合或目录含认证配置';
    if (/sendRequest|runRequest/.test(JSON.stringify(node.event ?? []))) limitation = '集合脚本包含额外请求';
    if (node.request) {
      const method = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'].includes(node.request.method)
        ? node.request.method : 'UNKNOWN';
      const reason = restriction(module, node.request, method, limitation);
      requests.push({
        ordinal: requests.length + 1, method, access: reason ? 'restricted' : 'read-only',
        reason: reason ?? '只读查询候选，需另核对环境与参数',
      });
    }
    for (const child of node.item ?? []) visit(child, limitation);
  }
  visit(document);
  return { module, name, requests };
}

const count = (rows, test) => rows.filter(test).length;
function cloudStats(rows) {
  return {
    total: rows.length,
    empty: count(rows, s => s.stepState === 'empty'),
    allDisabled: count(rows, s => s.stepState === 'all-disabled'),
    withEnabledSteps: count(rows, s => s.stepState === 'has-enabled'),
    related: count(rows, s => s.relatedIds.length > 0),
    unlinked: count(rows, s => !s.relatedIds.length),
  };
}

// Preserve reviewed exclusions by scenario ID, even if a folder is renamed.
function scenarioReason(id, state, relatedIds) {
  if (state === 'empty') return '场景无步骤';
  if (state === 'all-disabled') return '步骤全部禁用';
  if (relatedIds.length) return '仅关联本地部分查询，未回放原场景';
  if ([8667360, 7642511].includes(id)) return '充值流程，超出只读范围';
  if ([7647825, 7661044].includes(id)) return '涉及签名或交易构建';
  if ([4339428, 4339506, 6864179].includes(id)) return '涉及代理或外部域名，需核实目标';
  if ([7879755, 7211247].includes(id)) return '返佣或奖励业务涉及账户，仅检查公开服务可用性';
  if ([6916478, 7590462].includes(id)) return '需核实交易解析样本与请求方式';
  if (id === 7560828) return '个人持仓需单独核实账户范围';
  return '尚未核对该场景全部请求、参数与断言';
}

export async function buildCatalog() {
  const [raw, files, plan] = await Promise.all([
    readFile(snapshot, 'utf8'), readdir(exportsDir, {withFileTypes:true}), loadPanelPlan(),
  ]);
  const swapPanel = plan.map(({id, channel, provider, network, pair, amount, mode, skipBuild}) =>
    ({id, channel, provider, network, pair, amount, mode, skipBuild}));
  const { project, date, scenarios: cloud } = JSON.parse(raw);
  const localCases = cases.map(({ id, module, name, path, sourceIds, method = 'GET' }) =>
    ({ id, module, name, method, path, sourceIds }));
  const marketPanel = cases.filter(tc=>tc.module==='market' && tc.panelRefs)
    .map(({id,name,path,panelRefs})=>({id,name,path,panelRefs}));
  const links = new Map(cloud.map(s => [s.id, []]));
  if (project !== 3790406 || links.size !== cloud.length) throw new Error('项目错误或场景编号重复');
  for (const tc of [...localCases, ...pilots]) {
    for (const id of tc.sourceIds) {
      if (!links.has(id)) throw new Error('本地引用的场景不在快照中');
      links.get(id).push(tc.id);
    }
  }
  const scenarios = cloud.map(({ id, folder, name, environment, steps, disabled }) => {
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(steps) ||
        !Number.isSafeInteger(disabled) || disabled < 0 || disabled > steps) {
      throw new Error('场景步骤数异常');
    }
    const stepState = !steps ? 'empty' : disabled === steps ? 'all-disabled' : 'has-enabled';
    const relatedIds = links.get(id);
    return { id, folder, name, environment, steps, disabled, stepState, relatedIds,
      reason: scenarioReason(id, stepState, relatedIds) };
  });
  const folders = [...new Set(scenarios.map(s => s.folder))].map(folder => ({
    folder, ...cloudStats(scenarios.filter(s => s.folder === folder)),
  }));
  const names = files.filter(f => f.isFile() && f.name.endsWith('TestCases.json')).map(f => f.name).sort();
  const collections = await Promise.all(names.map(async file =>
    inspectCollection(file, JSON.parse(await readFile(join(exportsDir, file), 'utf8')))));
  const requests = collections.flatMap(c => c.requests);
  const readOnly = count(requests, r => r.access === 'read-only');
  const summary = {
    panelCases: swapPanel.length, conditionalBuilds: count(swapPanel, c => !c.skipBuild),
    channels: new Set(swapPanel.map(c => c.channel)).size,
    ...cloudStats(scenarios), localCases: localCases.length, pilots: pilots.length,
    collections: collections.length, requests: requests.length, readOnly, restricted: requests.length - readOnly,
  };
  const describe = ({id,name,path,method='GET'})=>({id,name,path,method});
  const perpsDeposit = depositCases.map(describe);
  const perpsReceipts = receiptCases.map(describe);
  const dailyMarketPerps = [...cases.filter(c=>c.module==='market'), ...cases.filter(c=>c.module==='perps'),
    ...scheduledChecks, ...perpsActions].map(describe);
  const {regular,options}=dashboardCatalog(plan);
  const dailyIds = new Set(options.dailyIds);
  const wallet = cases.filter(c=>c.module==='wallet' && dailyIds.has(c.id));
  const defi = cases.filter(c=>c.module==='defi' && dailyIds.has(c.id));
  const dashboard = { regular: regular.length, test: regular.filter(c=>!c.productionOnly).length,
    readOnly:regular.length-plan.length-perpsActions.length, daily:options.dailyIds.length,
    perpsActions:perpsActions.map(c=>c.id), dailyIds:options.dailyIds,
    dailyWallet:{registered:wallet.length,policySkips:count(wallet,c=>walletSkipReason(walletChain(c)))},
    dailyDefi:{registered:defi.length,earn:count(defi,c=>c.path.startsWith('/earn/')),
      portfolio:count(defi,c=>c.path.startsWith('/wallet/v1/portfolio/'))} };
  return { project, date, summary, folders, scenarios, swapPanel, localCases, pilots, collections, dashboard,
    marketPanel, dailyMarketPerps, perpsDeposit, perpsReceipts };
}

function overview({ project, date, summary: s, folders, localCases, pilots, collections, marketPanel, dailyMarketPerps, perpsDeposit, perpsReceipts, dashboard }) {
  const refs = marketPanel.flatMap(r=>r.panelRefs);
  const lines = [
    `接口离线清单 · 项目 ${project} · 云端快照 ${date}`,
    `每日生产 Swap 按面板展开 ${s.channels} 个渠道、${s.panelCases} 条用例，${s.conditionalBuilds} 条按条件构建，${s.panelCases-s.conditionalBuilds} 条仅询价。Borrow 只查目录。`,
    `每日 Market 与 Perps 共 ${dailyMarketPerps.length} 项，含 Perps 地址申请和充值询价与构建。两项各自按上海日期防重，禁止重试。`,
    `每日 Wallet 登记 ${dashboard.dailyWallet.registered} 项只读检查，其中 ${dashboard.dailyWallet.policySkips} 项按规则跳过。`,
    `每日 DeFi 登记 ${dashboard.dailyDefi.registered} 项只读检查，包括 Earn ${dashboard.dailyDefi.earn} 项和钱包持仓 ${dashboard.dailyDefi.portfolio} 项。`,
    `Market 共 ${localCases.filter(c=>c.module==='market').length} 项。主分支 #155 的 ${new Set(refs.map(s=>s.split('#')[0])).size} 条用例展开为 ${refs.length} 个输入，去重后 ${marketPanel.length} 项。--json 的 marketPanel 可查对应编号。`,
    `面板常规 ${dashboard.regular} 项（其中只读 ${dashboard.readOnly} 项，测试环境可执行 ${dashboard.test} 项）。每日巡检 ${dashboard.daily} 个编号。原只读分组包括 ${pilots.map(p => p.name).join('、')}。`,
    `云端 ${s.total} 个场景，与只读分组相关 ${s.related}，未关联 ${s.unlinked}。仅标注相关范围，未执行，不计完整迁移。`,
    `空场景 ${s.empty}，全部禁用 ${s.allDisabled}。含启用步骤的 ${s.withEnabledSteps} 个场景仍需核实执行条件。`,
    '', '云端目录 | 场景 | 相关 | 未关联 | 空 | 全禁用',
    ...folders.map(f => [f.folder || '根目录', f.total, f.related, f.unlinked, f.empty, f.allDisabled].join(' | ')),
    '', '本地独立用例（无云端关联）',
    ...localCases.filter(c => !c.sourceIds.length).map(c => `${c.id} ${c.name}`),
    '', `本地导入集合 ${s.collections} 份，共 ${s.requests} 个主请求。只读候选 ${s.readOnly}，受限 ${s.restricted}。未运行集合或脚本。`,
    ...collections.map(c => `${c.name} · ${c.requests.length} 个请求，受限 ${count(c.requests, r => r.access === 'restricted')}`),
    '使用 --json 查看场景编号、关联用例和各请求的限制原因。',
  ];
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--json')) {
    console.error('用法  node src/tests/api/catalog.mjs [--json]');
    process.exitCode = 2;
  } else {
    try {
      const catalog = await buildCatalog();
      console.log(args.length ? JSON.stringify(catalog, null, 2) : overview(catalog));
    } catch {
      console.error('离线清单生成失败，请检查场景快照、用例关联和集合格式');
      process.exitCode = 1;
    }
  }
}
