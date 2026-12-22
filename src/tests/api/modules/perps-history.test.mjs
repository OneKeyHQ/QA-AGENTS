import { perpsActions, scheduledChecks } from '../perps-deposit.mjs';
import { createQueryCase } from './dashboard.mjs';

export const platform = 'api';
export const categoryTitle = 'Perps · 仅生产';
export const displayName = '合约账户历史与充值';
export const apiModule = 'perps';

export const testCases = [
  ...scheduledChecks.map(({id,name})=>createQueryCase(id,name,apiModule,true)),
  ...perpsActions.map(({id,name})=>({
    ...createQueryCase(id,name,apiModule,true), readOnly:false, perpsAction:true,
  })),
];
