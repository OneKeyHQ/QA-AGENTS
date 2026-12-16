import { createModuleCases } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = 'Perps · 只读查询';
export const displayName = '合约配置、分类行情与充值查询';
export const testCases = createModuleCases('perps');
