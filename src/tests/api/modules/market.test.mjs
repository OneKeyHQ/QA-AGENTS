import { createModuleCases } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = 'Market · 只读查询';
export const displayName = '行情、K 线、持仓与股票搜索';
export const testCases = createModuleCases('market');
