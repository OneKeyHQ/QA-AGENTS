import { createModuleCases } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = 'Wallet · 只读查询';
export const displayName = '多网络账户、资产与交易历史';
export const testCases = createModuleCases('wallet');
