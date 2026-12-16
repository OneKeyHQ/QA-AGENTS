import { createModuleCases } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = 'Browser · 只读查询';
export const displayName = '浏览器与发现';
export const testCases = createModuleCases('browser');
