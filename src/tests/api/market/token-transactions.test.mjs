import { createMarketTestModule } from './create-market-module.mjs';
import { GROUPS } from './data/groups.mjs';

const mod = createMarketTestModule(GROUPS.find((g) => g.key === 'token-transactions'));
export const platform = mod.platform;
export const categoryTitle = mod.categoryTitle;
export const displayName = mod.displayName;
export const testCases = mod.testCases;
