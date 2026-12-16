import { createModuleCases, createQueryCase } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = '只读查询';
export const displayName = 'Borrow · Kamino 市场与储备';
export const apiModule = 'borrow';

export const marketChecks = [
  ['BORROW-01', 'Solana Kamino · 市场目录'],
  ['BORROW-03', 'Solana Kamino · 存入与借入储备目录'],
].map(([id, name]) => createQueryCase(id,name,apiModule));

export const testCases = [...marketChecks,...createModuleCases(apiModule)];
