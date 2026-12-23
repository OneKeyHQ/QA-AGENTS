// 面板入口：对应手动用例 001-004，准备钱包后依次核对地址、私钥和公钥。
// 执行范围由 MNEMONIC_CHECK_SCOPE=random|standard|all 控制，默认 random；
// 001 固定本轮样本，002-004 复用同一计划；15/18/21 位另固定一个 12/24 位递补样本。

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { runImport } from './01-import.mjs';
import { runDefault } from './02-default-addresses.mjs';
import { runPaths } from './03-path-addresses.mjs';
import { replayAddresses } from './04-replay-copy.mjs';
import { replayPrivateKeys } from './05-replay-privkey.mjs';
import { replayPublicKeys } from './06-replay-pubkey.mjs';
import { createMnemonicModuleRunner } from './runner.mjs';
import {
  clearAddressVerificationGate, requireAddressVerificationGate, writeAddressVerificationGate,
} from './address-verification-gate.mjs';
import {
  buildVerificationWallets, loadOrCreateVerificationPlan, verificationPlanSummary,
} from './verification-plan.mjs';

export const categoryTitle = '地址/公钥/私钥核对';
export const displayName = '助记词导入核对';

const SCREENSHOT_DIR = resolve(import.meta.dirname, '../../../../../shared/results/mnemonic-check');

function assertSummary(summary) {
  if (!summary.rows || !summary.total || summary.match !== summary.total) {
    throw new Error(`match ${summary.match || 0}/${summary.total || 0}`);
  }
  return `match ${summary.match}/${summary.total}`;
}

function networkTitle(row) {
  return row.path && row.path !== 'N/A' ? `${row.network} ${row.path}` : row.network;
}

function addressDetail(row) {
  return row.copies.map((copy) => `${copy.account} ${copy.status}`).join('；');
}

function keyDetail(row) {
  return row.status;
}

async function prepareWallets(page, t, bundle) {
  const imported = await safeStep(page, t, '导入助记词', async () => {
    const results = await runImport(page, bundle.wallets);
    const detail = results.map((item) => `${item.label} ${item.status}`).join('、');
    const bad = results.filter((item) => !['imported', 'name-exists'].includes(item.status));
    if (bad.length || results.length !== bundle.wallets.length) throw new Error(detail || '导入没有结果');
    return detail;
  }, null);
  if (!imported) return false;

  const defaults = await safeStep(page, t, '默认地址', async () => {
    const results = await runDefault(page, bundle.wallets);
    const detail = results.map((item) => `${item.label} ${item.status}`).join('、');
    if (results.length !== bundle.wallets.length) throw new Error(detail || '默认地址没有结果');
    return detail;
  }, SCREENSHOT_DIR);
  if (!defaults) return false;

  return safeStep(page, t, '派生路径', async () => {
    const results = await runPaths(page, bundle.mainWallets);
    const failed = results.filter((item) => item.error);
    if (failed.length) {
      const sample = failed.slice(0, 3).map((item) => `${item.label} ${item.network} ${item.path}`).join('、');
      throw new Error(failed.length > 3 ? `${sample} 等 ${failed.length} 条` : sample);
    }
    return `${results.length} 条`;
  }, SCREENSHOT_DIR);
}

async function verifyAddresses(page, t, wallets) {
  let allPassed = true;
  const summaries = [];
  for (const wallet of wallets) {
    const label = wallet.stepLabel || `${wallet.label} 位`;
    const passed = await safeStep(page, t, `${label} 地址`, async () => {
      const summary = await replayAddresses(page, [wallet], (row) => {
        const failed = row.copies.some((copy) => copy.status !== 'match');
        t.add(`${label} ${networkTitle(row)} 地址`, failed ? 'failed' : 'passed', addressDetail(row));
      });
      summaries.push({ label: wallet.label, summary });
      return assertSummary(summary);
    }, SCREENSHOT_DIR);
    if (!passed) allPassed = false;
  }
  return { passed: allPassed, summaries };
}

async function verifyPrivateKeys(page, t, wallets) {
  let allPassed = true;
  for (const wallet of wallets) {
    const label = wallet.stepLabel || `${wallet.label} 位`;
    const passed = await safeStep(page, t, `${label} 私钥`, async () => {
      const summary = await replayPrivateKeys(page, [wallet], (row) => {
        t.add(`${label} ${networkTitle(row)} 私钥`, row.status === 'match' ? 'passed' : 'failed', keyDetail(row));
      }, { identityVerified: true });
      return assertSummary(summary);
    }, null);
    if (!passed) allPassed = false;
  }
  return allPassed;
}

async function verifyPublicKeys(page, t, wallets) {
  let allPassed = true;
  for (const wallet of wallets) {
    const label = wallet.stepLabel || `${wallet.label} 位`;
    const passed = await safeStep(page, t, `${label} 公钥`, async () => {
      const summary = await replayPublicKeys(page, [wallet], (row) => {
        t.add(`${label} ${networkTitle(row)} 公钥`, row.status === 'match' ? 'passed' : 'failed', keyDetail(row));
      }, { identityVerified: true });
      return assertSummary(summary);
    }, SCREENSHOT_DIR);
    if (!passed) allPassed = false;
  }
  return allPassed;
}

export async function runIdentityGatedKeyChecks({
  checkAddressGate,
  checkPrivateKeys = null,
  checkPublicKeys = null,
}) {
  if (!await checkAddressGate()) return false;
  if (checkPrivateKeys && !await checkPrivateKeys()) return false;
  if (checkPublicKeys && !await checkPublicKeys()) return false;
  return true;
}

function createVerificationCase(id, name, verify) {
  return {
    id,
    name,
    fn: async (page) => {
      const t = createStepTracker(id);
      if (id === 'MNEMONIC-CHECK-001' || id === 'MNEMONIC-CHECK-002') {
        clearAddressVerificationGate();
      }
      let bundle;
      let plan;
      const planned = await safeStep(page, t, '固定样本计划', async () => {
        plan = loadOrCreateVerificationPlan({ refresh: id === 'MNEMONIC-CHECK-001' });
        bundle = buildVerificationWallets(plan);
        return verificationPlanSummary(plan);
      }, null);
      if (!planned || !bundle) return t.result();

      if (id === 'MNEMONIC-CHECK-001') {
        const ready = await prepareWallets(page, t, bundle);
        if (!ready) return t.result();
      }
      await verify(page, t, bundle, plan);
      return t.result();
    },
  };
}

export const testCases = [
  createVerificationCase('MNEMONIC-CHECK-001', '准备助记词钱包和地址', async () => {}),
  createVerificationCase('MNEMONIC-CHECK-002', '核对全部地址', async (page, t, bundle, plan) => {
    const addresses = await verifyAddresses(page, t, bundle.wallets);
    if (!addresses.passed) return;
    await safeStep(page, t, '固定本轮地址核对结果', async () => {
      const gate = writeAddressVerificationGate({
        plan,
        bundle,
        summaries: addresses.summaries,
      });
      return `match ${gate.match}/${gate.total}`;
    }, null);
  }),
  createVerificationCase('MNEMONIC-CHECK-003', '核对全部私钥', async (page, t, bundle, plan) => {
    await runIdentityGatedKeyChecks({
      checkAddressGate: () => safeStep(page, t, '门禁：复用本轮地址核对结果', async () => (
        requireAddressVerificationGate({ plan, bundle })
      ), null),
      checkPrivateKeys: () => verifyPrivateKeys(page, t, bundle.wallets),
    });
  }),
  createVerificationCase('MNEMONIC-CHECK-004', '核对全部公钥', async (page, t, bundle, plan) => {
    await runIdentityGatedKeyChecks({
      checkAddressGate: () => safeStep(page, t, '门禁：复用本轮地址核对结果', async () => (
        requireAddressVerificationGate({ plan, bundle })
      ), null),
      checkPublicKeys: () => verifyPublicKeys(page, t, bundle.mainWallets),
    });
  }),
];

export const { setup, run } = createMnemonicModuleRunner(testCases);
