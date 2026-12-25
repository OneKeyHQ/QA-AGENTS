// 导出所选钱包第 1 个账户的全部私钥，和用例表私钥1比对。私钥1 为 N/A 的行跳过。
// 用法：node 05-replay-privkey.mjs 12
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  connectPage, evaluateCopiedValue, focusWallet, selectHomeNetwork, selectedCases,
  shouldSwitchToEthBeforeKeyExport,
} from './common.mjs';
import {
  chooseExportPath, closeKeyExportLayers, copyPrivateKey, openKeyExport, selectExportNetwork,
} from './key-export.mjs';
import { CHAINS, loadRows } from './rows.mjs';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/results/mnemonic-check');

function sameKey(copied, expected) {
  if (copied === expected) return true;
  const wrapped = copied.match(/^ed25519-priv-(0x[0-9a-f]+)$/i);
  return Boolean(wrapped && wrapped[1].toLowerCase() === expected.toLowerCase());
}

async function exportRow(page, row) {
  await openKeyExport(page, 'Account #1', 'private');
  const found = await selectExportNetwork(page, row);
  if (!found) {
    console.log(row.label, row.network, row.path, 'not-in-export-list');
    await closeKeyExportLayers(page);
    return {
      network: row.network,
      path: row.path,
      status: 'not-in-export-list',
    };
  }
  await chooseExportPath(page, row);
  let copy;
  try {
    copy = await copyPrivateKey(page, row);
  } finally {
    await closeKeyExportLayers(page).catch(() => {});
  }
  const { status } = evaluateCopiedValue(copy, row.priv, sameKey);
  return {
    network: row.network,
    path: row.path,
    status,
  };
}

export async function replayPrivateKeys(page, wallets, onRow, options = {}) {
  if (options.identityVerified !== true) {
    throw new Error('address and wallet identity must be verified before private key export');
  }
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    await focusWallet(page, wallet.name);
    if (shouldSwitchToEthBeforeKeyExport(wallet)) {
      await selectHomeNetwork(page, CHAINS.ETH);
    }
    const rows = wallet.rows || loadRows(wallet.label);
    for (const row of rows.filter((item) => item.priv !== 'N/A')) {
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
    missing: results.filter((item) => item.status === 'not-in-export-list').length,
    other: results.filter((item) => ![
      'match', 'MISMATCH', 'clipboard-unchanged', 'not-in-export-list',
    ].includes(item.status)).length,
  };
  writeFileSync(`${RESULT_DIR}/privkey-${wallets.map((item) => item.label).join('-')}.json`, JSON.stringify({ summary, results }, null, 2));
  console.log('PRIVKEY', JSON.stringify(summary));
  return summary;
}

if (process.argv[1]?.endsWith('05-replay-privkey.mjs')) {
  const wallets = selectedCases();
  const { page } = await connectPage();
  try {
    const { replayAddresses } = await import('./04-replay-copy.mjs');
    const addressSummary = await replayAddresses(page, wallets);
    if (!addressSummary.total || addressSummary.match !== addressSummary.total) {
      throw new Error(`address identity gate failed: match ${addressSummary.match}/${addressSummary.total}`);
    }
    await replayPrivateKeys(page, wallets, undefined, { identityVerified: true });
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
