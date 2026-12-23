// 导出所选钱包第 1 个账户的全部公钥，和用例表公钥1比对。公钥1 为 N/A 的行跳过。
// 用法：node 06-replay-pubkey.mjs 12
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  connectPage, evaluateCopiedValue, focusWallet, selectHomeNetwork, selectedCases,
  shouldSwitchToEthBeforeKeyExport,
} from './common.mjs';
import {
  chooseExportPath, closeKeyExportLayers, copyPublicKey, openKeyExport, selectExportNetwork,
} from './key-export.mjs';
import { CHAINS, loadRows } from './rows.mjs';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/results/mnemonic-check');

async function exportRow(page, row) {
  await openKeyExport(page, 'Account #1', 'public');
  await selectExportNetwork(page, row);
  await chooseExportPath(page, row);
  let copy;
  try {
    copy = await copyPublicKey(page, row);
  } finally {
    await closeKeyExportLayers(page).catch(() => {});
  }
  const { status } = evaluateCopiedValue(copy, row.pub);
  return {
    network: row.network,
    path: row.path,
    status,
  };
}

export async function replayPublicKeys(page, wallets, onRow, options = {}) {
  if (options.identityVerified !== true) {
    throw new Error('address and wallet identity must be verified before public key export');
  }
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    await focusWallet(page, wallet.name);
    if (shouldSwitchToEthBeforeKeyExport(wallet)) {
      await selectHomeNetwork(page, CHAINS.ETH);
    }
    const rows = wallet.rows || loadRows(wallet.label);
    for (const row of rows.filter((item) => item.pub !== 'N/A')) {
      const item = { label: wallet.label, ...await exportRow(page, row) };
      results.push(item);
      if (onRow) await onRow(item);
    }
  }
  const summary = {
    rows: results.length,
    total: results.length,
    match: results.filter((item) => item.status === 'match').length,
    mismatch: results.filter((item) => item.status === 'MISMATCH').length,
    unchanged: results.filter((item) => item.status === 'clipboard-unchanged').length,
    other: results.filter((item) => !['match', 'MISMATCH', 'clipboard-unchanged'].includes(item.status)).length,
  };
  writeFileSync(`${RESULT_DIR}/pubkey-${wallets.map((item) => item.label).join('-')}.json`, JSON.stringify({ summary, results }, null, 2));
  console.log('PUBKEY', JSON.stringify(summary));
  return summary;
}

if (process.argv[1]?.endsWith('06-replay-pubkey.mjs')) {
  const wallets = selectedCases();
  const { page } = await connectPage();
  try {
    const { replayAddresses } = await import('./04-replay-copy.mjs');
    const addressSummary = await replayAddresses(page, wallets);
    if (!addressSummary.total || addressSummary.match !== addressSummary.total) {
      throw new Error(`address identity gate failed: match ${addressSummary.match}/${addressSummary.total}`);
    }
    await replayPublicKeys(page, wallets, undefined, { identityVerified: true });
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
