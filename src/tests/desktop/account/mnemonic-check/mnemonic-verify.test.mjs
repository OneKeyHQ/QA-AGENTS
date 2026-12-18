// 面板入口：先导入所选助记词，再补默认地址和派生路径，然后核对地址、私钥、公钥。
// 随机一套从五套里抽一套。随机12/24 只在 12 和 24 里抽。全部五套按 12、15、18、21、24 连续执行。

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { CASES } from './common.mjs';
import { runImport } from './01-import.mjs';
import { runDefault } from './02-default-addresses.mjs';
import { runPaths } from './03-path-addresses.mjs';
import { replayAddresses } from './04-replay-copy.mjs';
import { replayPrivateKeys } from './05-replay-privkey.mjs';
import { replayPublicKeys } from './06-replay-pubkey.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '助记词导入核对';

const SCREENSHOT_DIR = resolve(import.meta.dirname, '../../../../../shared/results/mnemonic-check');

function pickWallets(mode) {
  if (mode === 'all') return CASES;
  const pool = mode === 'standard'
    ? CASES.filter((item) => item.label === '12' || item.label === '24')
    : CASES;
  return [pool[Math.floor(Math.random() * pool.length)]];
}

function drawTitle(mode) {
  if (mode === 'all') return '全部五套';
  if (mode === 'standard') return '随机12/24';
  return '随机一套';
}

function assertSummary(summary, problems) {
  const failed = problems.reduce((sum, key) => sum + (summary[key] || 0), 0);
  if (!summary.rows || failed) {
    throw new Error(`match ${summary.match || 0}，未通过 ${failed}`);
  }
  return `match ${summary.match}`;
}

function networkTitle(row) {
  return row.path && row.path !== 'N/A' ? `${row.network} ${row.path}` : row.network;
}

function addressDetail(row) {
  return row.copies.map((copy) => {
    if (copy.status === 'match') return `${copy.account} match`;
    const value = copy.address || '';
    return `${copy.account} ${copy.status} len ${value.length} prefix ${value.slice(0, 4)}`;
  }).join('；');
}

function keyDetail(row) {
  return `${row.status} len ${row.length} prefix ${row.prefix}`;
}

async function verifyWallets(page, t, wallets) {
  for (const wallet of wallets) {
    const label = `${wallet.label} 位`;
    await safeStep(page, t, `${label} 地址`, async () => {
      const summary = await replayAddresses(page, [wallet], (row) => {
        const failed = row.copies.some((copy) => copy.status !== 'match');
        t.add(`${label} ${networkTitle(row)} 地址`, failed ? 'failed' : 'passed', addressDetail(row));
      });
      return assertSummary(summary, ['mismatch', 'empty', 'other']);
    }, SCREENSHOT_DIR);
    await safeStep(page, t, `${label} 私钥`, async () => {
      const summary = await replayPrivateKeys(page, [wallet], (row) => {
        t.add(`${label} ${networkTitle(row)} 私钥`, row.status === 'match' ? 'passed' : 'failed', keyDetail(row));
      });
      return assertSummary(summary, ['mismatch', 'unchanged', 'missing']);
    }, SCREENSHOT_DIR);
    await safeStep(page, t, `${label} 公钥`, async () => {
      const summary = await replayPublicKeys(page, [wallet], (row) => {
        t.add(`${label} ${networkTitle(row)} 公钥`, row.status === 'match' ? 'passed' : 'failed', keyDetail(row));
      });
      return assertSummary(summary, ['mismatch', 'unchanged']);
    }, SCREENSHOT_DIR);
  }
}

async function prepareWallets(page, t, wallets) {
  const imported = await safeStep(page, t, '导入助记词', async () => {
    const results = await runImport(page, wallets);
    const detail = results.map((item) => `${item.label} ${item.status}`).join('、');
    const bad = results.filter((item) => !['imported', 'exists'].includes(item.status));
    if (bad.length || results.length !== wallets.length) throw new Error(detail || '导入没有结果');
    return detail;
  }, SCREENSHOT_DIR);
  if (!imported) return false;

  const defaults = await safeStep(page, t, '默认地址', async () => {
    const results = await runDefault(page, wallets);
    const detail = results.map((item) => `${item.label} ${item.status}`).join('、');
    if (results.length !== wallets.length) throw new Error(detail || '默认地址没有结果');
    return detail;
  }, SCREENSHOT_DIR);
  if (!defaults) return false;

  const paths = await safeStep(page, t, '派生路径', async () => {
    const results = await runPaths(page, wallets);
    const failed = results.filter((item) => item.error);
    if (failed.length) {
      const sample = failed.slice(0, 3).map((item) => `${item.label} ${item.network} ${item.path}`).join('、');
      throw new Error(failed.length > 3 ? `${sample} 等 ${failed.length} 条` : sample);
    }
    return `${results.length} 条`;
  }, SCREENSHOT_DIR);
  return paths;
}

function verifyCase(id, name, mode) {
  return {
    id,
    name,
    fn: async (page) => {
      const t = createStepTracker(id);
      const wallets = pickWallets(mode);
      await safeStep(page, t, drawTitle(mode), async () => {
        return wallets.map((item) => `${item.label} 位`).join('、');
      }, SCREENSHOT_DIR);
      const ready = await prepareWallets(page, t, wallets);
      if (!ready) return t.result();
      await verifyWallets(page, t, wallets);
      return t.result();
    },
  };
}

export const testCases = [
  verifyCase('MNEMONIC-CHECK-RANDOM', '随机一套', 'random'),
  verifyCase('MNEMONIC-CHECK-12-24', '随机12/24', 'standard'),
  verifyCase('MNEMONIC-CHECK-ALL', '全部五套', 'all'),
];

export async function setup() {
  return { shouldSkip: () => false };
}
