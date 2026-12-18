// 导出所选钱包第 1 个账户的全部私钥，和用例表私钥1比对。私钥1 为 N/A 的行跳过。
// 用法：node 05-replay-privkey.mjs 12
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

function sameKey(copied, expected) {
  if (copied === expected) return true;
  const wrapped = copied.match(/^ed25519-priv-(0x[0-9a-f]+)$/i);
  return Boolean(wrapped && wrapped[1].toLowerCase() === expected.toLowerCase());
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
      const clicked = await page.evaluate(({ chain, query }) => {
        const exact = [...document.querySelectorAll(`[data-testid="select-item-select-item-${chain}"], [data-testid="${chain}"]`)]
          .find((el) => el.getBoundingClientRect().width > 20 && el.getBoundingClientRect().height > 10);
        const named = [...document.querySelectorAll('[data-testid="chain-selector-handle-press-btn"]')]
          .find((el) => {
            const text = (el.innerText || '').trim().split('\n')[0].trim();
            return text === query && el.getBoundingClientRect().width > 20;
          });
        const hit = exact || named;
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
      }, { chain: row.chain.chain, query });
      if (clicked) {
        await page.waitForTimeout(500);
        return true;
      }
      await page.waitForTimeout(250);
    }
  }
  const missing = await page.evaluate(() => (document.body.innerText || '').includes('未找到结果'));
  if (missing) return false;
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

async function confirmCopy(page) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await isVisible(page, 'password-input')) {
      await submitAppPassword(page);
      continue;
    }
    if (await isVisible(page, 'private-key-copy-check')) {
      await clickVisible(page, 'private-key-copy-check');
      await page.waitForTimeout(200);
      if (await isVisible(page, 'password-input')) await submitAppPassword(page);
      await clickVisible(page, 'private-key-copy-confirm');
      await page.waitForTimeout(400);
      return;
    }
    await page.waitForTimeout(250);
  }
}

async function exportRow(page, row) {
  await escapeToHome(page);
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(400);
  await clickVisible(page, 'account-item-edit-button-Account #1');
  await page.waitForTimeout(350);
  await clickVisible(page, 'popover-export-private-key-Account #1');
  await page.waitForTimeout(700);
  const found = await selectExportNetwork(page, row);
  if (!found) {
    console.log(row.label, row.network, row.path, 'not-in-export-list');
    await closeLayers(page);
    return {
      network: row.network,
      path: row.path,
      status: 'not-in-export-list',
      length: 0,
      prefix: '',
      expectedLength: row.priv.length,
      expectedPrefix: row.priv.slice(0, 4),
    };
  }
  await chooseExportPath(page, row);
  const before = pasted();
  await clickVisible(page, 'account-key-copy-btn');
  await page.waitForTimeout(400);
  await confirmCopy(page);
  let copied = pasted();
  for (let i = 0; i < 8 && copied === before; i += 1) {
    await page.waitForTimeout(250);
    copied = pasted();
  }
  const status = sameKey(copied, row.priv) ? 'match' : copied === before ? 'clipboard unchanged' : 'MISMATCH';
  console.log(row.label, row.network, row.path, status, `length ${copied.length}`, `prefix ${copied.slice(0, 4)}`);
  await closeLayers(page);
  return {
    network: row.network,
    path: row.path,
    status,
    length: copied.length,
    prefix: copied.slice(0, 4),
    expectedLength: row.priv.length,
    expectedPrefix: row.priv.slice(0, 4),
  };
}

export async function replayPrivateKeys(page, wallets, onRow) {
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    await focusWallet(page, wallet.name);
    for (const row of loadRows(wallet.label).filter((item) => item.priv !== 'N/A')) {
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
    missing: results.filter((item) => item.status === 'not-in-export-list').length,
  };
  writeFileSync(`${RESULT_DIR}/privkey-${wallets.map((item) => item.label).join('-')}.json`, JSON.stringify({ summary, results }, null, 2));
  console.log('PRIVKEY', JSON.stringify(summary));
  return summary;
}

if (process.argv[1]?.endsWith('05-replay-privkey.mjs')) {
  const wallets = selectedCases();
  const { page } = await connectPage();
  try {
    await replayPrivateKeys(page, wallets);
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
