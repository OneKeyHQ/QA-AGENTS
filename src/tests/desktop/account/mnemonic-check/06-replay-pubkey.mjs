// 导出所选钱包第 1 个账户的全部公钥，和用例表公钥1比对。公钥1 为 N/A 的行跳过。
// 用法：node 06-replay-pubkey.mjs 12
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  clickVisible, connectPage, escapeToHome, focusWallet, isVisible, modalOpen, selectedCases, submitAppPassword, waitUntil,
} from './common.mjs';
import { loadRows, matchPathOption } from './rows.mjs';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/results/mnemonic-check');

function pasted() {
  return execSync('pbpaste', { encoding: 'utf8' }).trim();
}

async function closeLayers(page) {
  for (let i = 0; i < 4; i += 1) {
    if (await isVisible(page, 'nav-header-close')) {
      await clickVisible(page, 'nav-header-close');
      await page.waitForTimeout(300);
      continue;
    }
    if (!(await modalOpen(page))) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
}

async function visibleChainSearch(page) {
  const search = page.locator('[data-testid="nav-header-search-chain-selector-section-list-search-bar"]');
  const count = await search.count();
  for (let i = 0; i < count; i += 1) {
    if (await search.nth(i).isVisible().catch(() => false)) return search.nth(i);
  }
  return null;
}

async function selectExportNetwork(page, row) {
  await clickVisible(page, 'network-selector-input-text');
  const input = await waitUntil(page, () => visibleChainSearch(page));
  if (!input) throw new Error('chain search box not visible');
  for (const query of row.chain.query) {
    await clickVisible(page, 'nav-header-search-chain-selector-section-list-search-bar');
    await input.evaluate((el) => el.select());
    await page.keyboard.press('Backspace');
    await input.pressSequentially(query, { delay: 30 });
    for (let i = 0; i < 10; i += 1) {
      const clicked = await page.evaluate((chain) => {
        const hit = [...document.querySelectorAll(`[data-testid="select-item-select-item-${chain}"]`)]
          .find((el) => el.getBoundingClientRect().width > 20 && el.getBoundingClientRect().height > 10);
        if (!hit) return false;
        hit.scrollIntoView({ block: 'center' });
        const fire = (type) => hit.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
        }));
        fire('pointerdown');
        hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        fire('pointerup');
        hit.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        hit.click();
        return true;
      }, row.chain.chain);
      if (clicked) {
        await page.waitForTimeout(500);
        return;
      }
      await page.waitForTimeout(250);
    }
  }
  throw new Error(`export network ${row.network} not in the list`);
}

async function exportPathOptions(page) {
  const options = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="select-item-"]')]
    .filter((el) => el.getBoundingClientRect().width > 40 && el.getBoundingClientRect().height > 10)
    .map((el) => ({ id: el.getAttribute('data-testid'), text: (el.innerText || '').replace(/\s+/g, ' ').trim() })));
  return options.length ? options : null;
}

async function chooseExportPath(page, row) {
  if (row.path === 'N/A') return;
  await clickVisible(page, 'select-trigger');
  await page.waitForTimeout(400);
  const options = await waitUntil(page, () => exportPathOptions(page)) || [];
  const option = matchPathOption(row.path, options);
  if (!option) throw new Error(`${row.network} export path ${row.path} not found: ${options.map((item) => item.text).join(' / ')}`);
  await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').last().click({ force: true });
  await page.waitForTimeout(400);
}

async function exportRow(page, row) {
  await escapeToHome(page);
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(400);
  await clickVisible(page, 'account-item-edit-button-Account #1');
  await page.waitForTimeout(350);
  await clickVisible(page, 'popover-export-public-key-Account #1');
  await page.waitForTimeout(700);
  await selectExportNetwork(page, row);
  await chooseExportPath(page, row);
  const before = pasted();
  await clickVisible(page, 'account-key-copy-btn');
  await page.waitForTimeout(400);
  await waitUntil(page, async () => {
    if (await isVisible(page, 'password-input')) return true;
    return page.locator('input[placeholder="输入密码"], input[type="password"]').locator('visible=true').first().isVisible().catch(() => false);
  });
  if (!await submitAppPassword(page)) throw new Error(`${row.network} public key copy did not ask for the app password`);
  let copied = pasted();
  for (let i = 0; i < 8 && copied === before; i += 1) {
    await page.waitForTimeout(250);
    copied = pasted();
  }
  const status = copied === row.pub ? 'match' : copied === before ? 'clipboard unchanged' : 'MISMATCH';
  console.log(row.label, row.network, row.path, status, `length ${copied.length}`, `prefix ${copied.slice(0, 4)}`);
  await closeLayers(page);
  return {
    network: row.network,
    path: row.path,
    status,
    length: copied.length,
    prefix: copied.slice(0, 4),
    expectedLength: row.pub.length,
    expectedPrefix: row.pub.slice(0, 4),
  };
}

export async function replayPublicKeys(page, wallets, onRow) {
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    await focusWallet(page, wallet.name);
    for (const row of loadRows(wallet.label).filter((item) => item.pub !== 'N/A')) {
      const item = { label: wallet.label, ...await exportRow(page, row) };
      results.push(item);
      if (onRow) await onRow(item);
    }
  }
  const summary = {
    rows: results.length,
    match: results.filter((item) => item.status === 'match').length,
    mismatch: results.filter((item) => item.status === 'MISMATCH').length,
    unchanged: results.filter((item) => item.status === 'clipboard unchanged').length,
  };
  writeFileSync(`${RESULT_DIR}/pubkey-${wallets.map((item) => item.label).join('-')}.json`, JSON.stringify({ summary, results }, null, 2));
  console.log('PUBKEY', JSON.stringify(summary));
  return summary;
}

if (process.argv[1]?.endsWith('06-replay-pubkey.mjs')) {
  const wallets = selectedCases();
  const { page } = await connectPage();
  try {
    await replayPublicKeys(page, wallets);
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
