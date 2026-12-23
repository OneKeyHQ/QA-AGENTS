// 面板入口：对应手动用例 005，随机抽取一位助记词并导入其全部可用私钥。
// 可用 MNEMONIC_CHECK_SAMPLE=12|15|18|21|24 固定主样本。
// 主样本为 15/18/21 时，可用 MNEMONIC_CHECK_FALLBACK_SAMPLE=12|24 固定整轮递补样本。

import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { buildImportPlan, importPrivateRow } from './07-replay-priv-import.mjs';
import { createMnemonicModuleRunner } from './runner.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '私钥导入核对';

function selectedLabel() {
  const label = process.env.MNEMONIC_CHECK_SAMPLE;
  if (!label) return undefined;
  if (!['12', '15', '18', '21', '24'].includes(label)) {
    throw new Error(`unsupported MNEMONIC_CHECK_SAMPLE: ${label}`);
  }
  return label;
}

function selectedFallbackLabel() {
  const label = process.env.MNEMONIC_CHECK_FALLBACK_SAMPLE;
  if (!label) return undefined;
  if (!['12', '24'].includes(label)) {
    throw new Error(`unsupported MNEMONIC_CHECK_FALLBACK_SAMPLE: ${label}`);
  }
  return label;
}

export const testCases = [
  {
    id: 'MNEMONIC-CHECK-005',
    name: '导入一位助记词的全部私钥',
    fn: async (page) => {
      const t = createStepTracker('MNEMONIC-CHECK-005');
      const plan = buildImportPlan(selectedLabel(), selectedFallbackLabel());
      await safeStep(page, t, '抽取助记词位数', async () => {
        const fallback = plan.fallbackLabel ? `，递补 ${plan.fallbackLabel}` : '';
        return `主位数 ${plan.mainLabel}${fallback}，${plan.rows.length} 条`;
      }, null);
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
        }, null);
      }
      return t.result();
    },
  },
];

export const { setup, run } = createMnemonicModuleRunner(testCases);
