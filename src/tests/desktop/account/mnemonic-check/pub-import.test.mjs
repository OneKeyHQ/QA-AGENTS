// 面板入口：按 08 的当前规则当场随机抽一位助记词并导入公钥观察账户。

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { buildPubPlan, importPublicRow } from './08-replay-pub-import.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '公钥导入核对';

const SCREENSHOT_DIR = resolve(import.meta.dirname, '../../../../../shared/results/mnemonic-check');

export const testCases = [
  {
    id: 'PUB-IMPORT-RANDOM',
    name: '所有网络',
    fn: async (page) => {
      const t = createStepTracker('PUB-IMPORT-RANDOM');
      const plan = buildPubPlan();
      await safeStep(page, t, '抽取助记词位数', async () => {
        return `${plan.label} 位，${plan.rows.length} 条`;
      }, SCREENSHOT_DIR);
      for (const row of plan.rows) {
        const name = row.accountName;
        await safeStep(page, t, name, async () => {
          const result = await importPublicRow(page, row);
          if (result.status === 'failed') throw new Error(result.detail);
          return result.detail;
        }, SCREENSHOT_DIR);
      }
      return t.result();
    },
  },
];

export async function setup() {
  return { shouldSkip: () => false };
}
