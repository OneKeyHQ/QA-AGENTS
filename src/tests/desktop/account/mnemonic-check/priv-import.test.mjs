// 面板入口：按 07 的当前规则当场随机抽一位助记词并导入私钥。
// 15、18、21 位时，Polkadot 兼容网络仍从 12 或 24 位递补。

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { buildImportPlan, importPrivateRow } from './07-replay-priv-import.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '私钥导入核对';

const SCREENSHOT_DIR = resolve(import.meta.dirname, '../../../../../shared/results/mnemonic-check');

export const testCases = [
  {
    id: 'PRIV-IMPORT-RANDOM',
    name: '所有网络',
    fn: async (page) => {
      const t = createStepTracker('PRIV-IMPORT-RANDOM');
      const plan = buildImportPlan();
      await safeStep(page, t, '抽取助记词位数', async () => {
        return `主位数 ${plan.mainLabel}，Polkadot ${plan.polkadotLabel}，${plan.rows.length} 条`;
      }, SCREENSHOT_DIR);
      for (const row of plan.rows) {
        const name = row.path && row.path !== 'N/A' ? `${row.network} ${row.path}` : row.network;
        const result = await importPrivateRow(page, row);
        if (result.status === 'skipped') {
          t.skip(name, result.detail);
          continue;
        }
        await safeStep(page, t, name, async () => {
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
