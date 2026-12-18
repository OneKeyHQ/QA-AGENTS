// 核对所选钱包的全部网络地址。无地址先点加号。对不上只记录，不改判定为脚本失败。
// 用法：node 04-replay-copy.mjs 12
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  ACCOUNTS, clickVisible, connectPage, escapeToHome, focusWallet, ignoreWordLengthToast, isVisible, selectedCases, waitUntil,
} from './common.mjs';
import { loadRows, matchPathOption } from './rows.mjs';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/results/mnemonic-check');

function pasted() {
  return execSync('pbpaste', { encoding: 'utf8' }).trim();
}

async function selectHomeNetwork(page, spec) {
  const current = await page.locator('[data-testid="account-network-trigger-button-text"]').locator('visible=true').first().innerText().catch(() => '');
  if (spec.chain.query.some((query) => current.replace(/\s+/g, ' ').trim() === query)) return;
  await escapeToHome(page);
  const single = page.locator('[data-testid="account-network-trigger-button"]').locator('visible=true').first();
  if (await single.isVisible().catch(() => false)) await single.click({ force: true });
  else await clickVisible(page, 'all-networks-manager-trigger');
  await page.waitForTimeout(400);
  await clickVisible(page, 'chain-selector-unified-single-network-tab');
  await page.waitForTimeout(250);
  const input = page.locator('[data-testid="nav-header-search-chain-selector-search-bar"]').locator('visible=true').first();
  for (const query of spec.chain.query) {
    await input.click();
    await input.evaluate((el) => el.select());
    await page.keyboard.press('Backspace');
    await input.pressSequentially(query, { delay: 25 });
    for (let i = 0; i < 8; i += 1) {
      const clicked = await page.evaluate((chain) => {
        const hit = [...document.querySelectorAll(`[data-testid="${chain}"]`)]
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
      }, spec.chain.chain);
      if (clicked) {
        await page.waitForTimeout(600);
        console.log('network', spec.network);
        return;
      }
      await page.waitForTimeout(250);
    }
  }
  throw new Error(`network ${spec.network} not in the list`);
}

async function openDerivation(page) {
  if (await page.getByText('账户派生路径', { exact: true }).locator('visible=true').count()) return;
  await escapeToHome(page);
  await clickVisible(page, 'desktop-profile-menu-button');
  await page.waitForTimeout(300);
  await clickVisible(page, 'desktop-profile-menu-settings');
  await page.waitForTimeout(550);
  await page.locator('[data-testid^="select-item-"]').filter({ hasText: '账户派生路径' }).locator('visible=true').last().click();
  await page.waitForTimeout(450);
}

async function derivationPathOptions(page) {
  const options = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="select-item-"]')]
    .filter((el) => el.closest('[data-onekey-overlay-layer="modal"]'))
    .filter((el) => el.getBoundingClientRect().width > 40 && (el.innerText || '').trim())
    .map((el) => ({ id: el.getAttribute('data-testid'), text: (el.innerText || '').replace(/\s+/g, ' ').trim() }))
    .filter((item) => item.id && !item.id.includes('account-derivation-network')));
  return options.length ? options : null;
}

async function chooseCasePath(page, row) {
  if (row.path === 'N/A') return;
  if (!row.chain.derivation) throw new Error(`${row.network} ${row.path} has no derivation row`);
  await openDerivation(page);
  await clickVisible(page, row.chain.derivation);
  await page.waitForTimeout(400);
  const options = await waitUntil(page, () => derivationPathOptions(page)) || [];
  const option = matchPathOption(row.path, options);
  if (!option) throw new Error(`${row.network} path ${row.path} not found: ${options.map((item) => item.text).join(' / ')}`);
  await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').last().click({ force: true });
  await page.waitForTimeout(500);
  await escapeToHome(page);
  console.log('path', row.network, row.path);
}

async function openAccountMenu(page, account, mode) {
  const opened = await page.evaluate(({ wanted, mode }) => {
    const inView = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 20 && r.height > 10 && r.top >= 0 && r.bottom <= window.innerHeight + 40 ? el : null;
    };
    const items = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
      .filter((el) => (el.innerText || '').includes(wanted));
    const target = items.find((el) => inView(el.querySelector(`[data-testid="account-item-edit-button-${wanted}"]`)))
      || items.find((el) => inView(el));
    const edit = inView(target?.querySelector(`[data-testid="account-item-edit-button-${wanted}"]`));
    if (!edit) return false;
    const rect = edit.getBoundingClientRect();
    const point = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    if (mode === 'click') {
      edit.click();
      return true;
    }
    const pointer = (type) => edit.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...point,
    }));
    const mouse = (type) => edit.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...point }));
    pointer('pointerdown');
    mouse('mousedown');
    pointer('pointerup');
    mouse('mouseup');
    edit.click();
    return true;
  }, { wanted: account, mode });
  if (!opened) throw new Error(`not visible account-item-edit-button-${account}`);
}

async function clickCopyItem(page) {
  return page.evaluate(() => {
    const pops = [...document.querySelectorAll('[data-testid="TMPopover-ScrollView"]')]
      .filter((el) => el.getBoundingClientRect().width > 40 && el.getBoundingClientRect().height > 20);
    const pop = pops.find((el) => (el.innerText || '').includes('复制地址')) || pops.at(-1);
    if (!pop) return 'no popover';
    const item = [...pop.querySelectorAll('div, span, button')].find((el) => {
      const text = (el.innerText || '').trim();
      const rect = el.getBoundingClientRect();
      return text === '复制地址' && rect.width > 20 && rect.height > 8 && rect.height < 64;
    });
    if (!item) return `no copy item: ${(pop.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40)}`;
    const fire = (type) => item.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }));
    fire('pointerdown');
    item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    fire('pointerup');
    item.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    item.click();
    return 'clicked';
  });
}

async function revealAccount(page, account) {
  for (let i = 0; i < 12; i += 1) {
    const visible = await page.evaluate((wanted) => {
      const inView = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 20 && r.height > 10 && r.top >= 0 && r.bottom <= window.innerHeight + 40;
      };
      const items = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .filter((el) => (el.innerText || '').includes(wanted));
      const target = items.find((el) => inView(el.querySelector(`[data-testid="account-item-edit-button-${wanted}"]`) || el))
        || items.find((el) => el.getBoundingClientRect().height > 20)
        || items[0];
      if (!target) return false;
      const edit = target.querySelector(`[data-testid="account-item-edit-button-${wanted}"]`);
      if (!inView(edit || target)) (edit || target).scrollIntoView({ block: 'nearest' });
      return inView(edit || target);
    }, account);
    if (visible) return true;
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(200);
  }
  return false;
}

async function copyAccounts(page, row) {
  if (!await isVisible(page, 'account-name')) await escapeToHome(page);
  const expected = {
    'Account #1': row.address1,
    'Account #20': row.address20,
    'Account #50': row.address50,
  };
  const copied = [];
  for (const account of ACCOUNTS) {
    if (!await isVisible(page, `account-item-edit-button-${account}`)) {
      await escapeToHome(page);
      await clickVisible(page, 'account-name');
      await page.waitForTimeout(500);
    }
    if (!await revealAccount(page, account)) {
      copied.push({ account, status: 'missing-row', address: '', expected: expected[account] });
      continue;
    }
    const rowText = await page.evaluate((wanted) => {
      const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
      return item ? (item.innerText || '').replace(/\s+/g, ' ').trim() : '';
    }, account);
    if (rowText.includes('无地址')) {
      await page.evaluate((wanted) => {
        const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
          .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
        item?.querySelector('[data-testid="account-manager-plus-button-icon-btn"]')?.click();
      }, account);
      const deadline = Date.now() + 8000;
      let ready = false;
      while (Date.now() < deadline) {
        if (await ignoreWordLengthToast(page)) continue;
        ready = await page.evaluate((wanted) => {
          const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
            .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
          if (!item) return false;
          const button = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
          const plus = button && button.getBoundingClientRect().width > 0;
          return !(item.innerText || '').includes('无地址') || !plus;
        }, account);
        if (ready) break;
        await page.waitForTimeout(400);
      }
      if (!ready) {
        copied.push({ account, status: '无地址', address: '', expected: expected[account] });
        continue;
      }
    }
    const before = pasted();
    try {
      await openAccountMenu(page, account, 'full');
    } catch (error) {
      await escapeToHome(page);
      await clickVisible(page, 'account-name');
      await page.waitForTimeout(500);
      if (!await revealAccount(page, account)) throw error;
      await openAccountMenu(page, account, 'full');
    }
    await page.waitForTimeout(350);
    let result = await clickCopyItem(page);
    if (result !== 'clicked') {
      await openAccountMenu(page, account, 'click');
      await page.waitForTimeout(350);
      result = await clickCopyItem(page);
    }
    let address = pasted();
    for (let i = 0; i < 6 && result === 'clicked' && address === before; i += 1) {
      await page.waitForTimeout(200);
      address = pasted();
    }
    const status = result !== 'clicked' ? result : address === expected[account] ? 'match' : 'MISMATCH';
    console.log(row.label, row.network, row.path, account, status, status === 'match' ? '' : address);
    copied.push({ account, status, address, expected: expected[account] });
    if (await page.locator('[data-testid="TMPopover-ScrollView"]').locator('visible=true').count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }
  }
  await escapeToHome(page);
  return copied;
}

export async function replayAddresses(page, wallets, onRow) {
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    const rows = loadRows(wallet.label);
    await focusWallet(page, wallet.name);
    let network = '';
    let path = '';
    for (const row of rows) {
      if (row.network !== network) {
        await selectHomeNetwork(page, row);
        network = row.network;
        path = '';
      }
      if (row.path !== 'N/A' && row.path !== path) {
        await chooseCasePath(page, row);
        path = row.path;
      }
      const copies = await copyAccounts(page, row);
      const item = { label: row.label, network: row.network, path: row.path, copies };
      results.push(item);
      if (onRow) await onRow(item);
    }
  }
  const copies = results.flatMap((item) => item.copies);
  const summary = {
    rows: results.length,
    match: copies.filter((item) => item.status === 'match').length,
    mismatch: copies.filter((item) => item.status === 'MISMATCH').length,
    empty: copies.filter((item) => item.status === '无地址').length,
    other: copies.filter((item) => !['match', 'MISMATCH', '无地址'].includes(item.status)).length,
  };
  writeFileSync(`${RESULT_DIR}/address-${wallets.map((item) => item.label).join('-')}.json`, JSON.stringify({ summary, results }, null, 2));
  console.log('ADDRESS', JSON.stringify(summary));
  return summary;
}

if (process.argv[1]?.endsWith('04-replay-copy.mjs')) {
  const wallets = selectedCases();
  const { page } = await connectPage();
  try {
    await replayAddresses(page, wallets);
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
