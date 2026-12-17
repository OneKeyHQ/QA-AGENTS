/** 钱包主页冒烟 — 元素与 Tab 标签数据 */

export const BOTTOM_TAB_LABELS = [
  ['钱包', 'Wallet'],
  ['交易', 'Trade'],
  ['合约', 'Perps'],
  ['发现', 'Discover'],
];

export const HOME_SMOKE_CASES = [
  { id: 'MOBILE-SMOKE-001', name: '钱包账户和通知入口', kind: 'header' },
  { id: 'MOBILE-SMOKE-002', name: '首页搜索与个人菜单往返', kind: 'topBar' },
  { id: 'MOBILE-SMOKE-003', name: '底部钱包、交易、合约、发现可用', kind: 'bottomTabs' },
];
