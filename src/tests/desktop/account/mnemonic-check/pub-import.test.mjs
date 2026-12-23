// 面板入口：对应手动用例 006，随机抽取一位助记词并导入其全部可用公钥。
// 可用 MNEMONIC_CHECK_SAMPLE=12|15|18|21|24 固定样本。

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { buildPubPlan, importPublicRow } from './08-replay-pub-import.mjs';
import { createMnemonicModuleRunner } from './runner.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '公钥导入核对';

const SCREENSHOT_DIR = resolve(import.meta.dirname, '../../../../../shared/results/mnemonic-check');

function selectedLabel() {
  const label = process.env.MNEMONIC_CHECK_SAMPLE;
  if (!label) return undefined;
  if (!['12', '15', '18', '21', '24'].includes(label)) {
    throw new Error(`unsupported MNEMONIC_CHECK_SAMPLE: ${label}`);
  }
  return label;
}

export const testCases = [
  {
    id: 'MNEMONIC-CHECK-006',
    name: '导入一位助记词的全部公钥',
    fn: async (page) => {
      const t = createStepTracker('MNEMONIC-CHECK-006');
      const plan = buildPubPlan(selectedLabel());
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

export const { setup, run } = createMnemonicModuleRunner(testCases);
