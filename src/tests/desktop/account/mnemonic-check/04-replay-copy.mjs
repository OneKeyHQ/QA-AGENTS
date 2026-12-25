// 核对所选钱包的全部网络地址。无地址先点加号。对不上只记录，不改判定为脚本失败。
// 用法：node 04-replay-copy.mjs 12
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  ACCOUNTS, clickVisible, connectPage, copyWithSentinel, escapeToHome, evaluateCopiedValue,
  focusWallet, ignoreWordLengthToast, isVisible, selectHomeNetwork, selectedCases,
  submitAppPassword, waitForVisible, waitUntil,
} from './common.mjs';
import { loadRows, matchPathOption } from './rows.mjs';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/results/mnemonic-check');

async function openDerivation(page) {
  if (await isVisible(page, 'select-item-account-derivation-network-evm--1')) return;
  await escapeToHome(page);
  await clickVisible(page, 'desktop-profile-menu-button');
  await waitForVisible(page, 'desktop-profile-menu-settings');
  await clickVisible(page, 'desktop-profile-menu-settings');
  await page.locator('[data-testid^="select-item-"]').filter({ hasText: '账户派生路径' }).locator('visible=true').last().click();
  const ready = await waitUntil(
    page,
    () => isVisible(page, 'select-item-account-derivation-network-evm--1'),
    5000,
  );
  if (!ready) throw new Error('account derivation page not ready');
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
  let option = null;
  let options = [];
  for (let attempt = 0; attempt < 3 && !option; attempt += 1) {
    await waitForVisible(page, row.chain.derivation, 3000);
    await clickVisible(page, row.chain.derivation, 3000);
    option = await waitUntil(page, async () => {
      options = await derivationPathOptions(page) || [];
      return matchPathOption(row.path, options) || false;
    }, 2500);
    if (!option) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(150);
    }
  }
  if (!option) throw new Error(`${row.network} path ${row.path} not found: ${options.map((item) => item.text).join(' / ')}`);
  await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').last().click({ force: true });
  await waitUntil(page, async () => !(await page.locator('[data-testid="APP-Modal-Screen"]').locator('visible=true').count().catch(() => 0)), 1500).catch(() => {});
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

async function copyMenuItemVisible(page) {
  return page.evaluate(() => {
    const pops = [...document.querySelectorAll('[data-testid="TMPopover-ScrollView"]')]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 40 && rect.height > 20;
      });
    return pops.some((pop) => [...pop.querySelectorAll('div, span, button')].some((el) => {
      const text = (el.innerText || '').trim();
      const rect = el.getBoundingClientRect();
      return text === '复制地址' && rect.width > 20 && rect.height > 8 && rect.height < 64;
    }));
  }).catch(() => false);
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
    await page.waitForTimeout(75);
  }
  return false;
}

export function shouldWaitForAddressSettle(wallet, row) {
  return !['12', '24'].includes(String(wallet?.label || ''))
    && /astar|kusama|polkadot/i.test(String(row?.network || ''));
}

export async function clickMissingAddressPlus(page, account) {
  // NativeList V2 dispatches row actions from its own click pipeline; a real
  // pointer click on the trailing accessory is required to trigger create-address.
  const plus = page.locator('[data-testid^="account-item-index-"]')
    .filter({ hasText: account })
    .locator('visible=true')
    .first()
    .locator('[data-testid="account-manager-plus-button-icon-btn"]');
  if (!await plus.count().catch(() => 0)) return false;
  try {
    await plus.click({ force: true, timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function copyAccounts(page, row, wallet) {
  if (!await isVisible(page, 'account-name')) await escapeToHome(page);
  const expected = {
    'Account #1': row.address1,
    'Account #20': row.address20,
    'Account #50': row.address50,
  };
  const copied = [];
  for (const account of ACCOUNTS) {
    const accountRowOpen = () => page.locator('[data-testid^="account-item-index-"]')
      .filter({ hasText: account })
      .locator('visible=true')
      .count()
      .then((count) => count > 0)
      .catch(() => false);
    if (!await accountRowOpen()) {
      await escapeToHome(page);
      await clickVisible(page, 'account-name');
      if (!await waitUntil(page, accountRowOpen, 5000)) {
        throw new Error(`account row not visible ${account}`);
      }
    }
    if (!await revealAccount(page, account)) {
      copied.push({ account, status: 'missing-row' });
      continue;
    }
    if (shouldWaitForAddressSettle(wallet, row)) {
      // Only the unsupported 15/18/21-word Polkadot rows need the transient
      // "无地址" state to settle before deciding whether to create an address.
      await waitUntil(page, () => page.evaluate((wanted) => {
        const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
          .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
        if (!item) return false;
        const plus = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
        return !(item.innerText || '').includes('无地址') || !plus;
      }, account), 8000);
    }
    const rowText = await page.evaluate((wanted) => {
      const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
      return item ? (item.innerText || '').replace(/\s+/g, ' ').trim() : '';
    }, account);
    if (rowText.includes('无地址')) {
      const deadline = Date.now() + 60000;
      let lastTrigger = Date.now();
      let ready = false;
      await clickMissingAddressPlus(page, account);
      while (Date.now() < deadline) {
        if (await ignoreWordLengthToast(page)) continue;
        if (await isVisible(page, 'password-input')) {
          await submitAppPassword(page);
          lastTrigger = Date.now();
          continue;
        }
        ready = await page.evaluate((wanted) => {
          const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
            .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
          if (!item) return false;
          const button = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
          const plus = button && button.getBoundingClientRect().width > 0;
          return !(item.innerText || '').includes('无地址') || !plus;
        }, account);
        if (ready) break;
        if (Date.now() - lastTrigger >= 5000) {
          await clickMissingAddressPlus(page, account);
          lastTrigger = Date.now();
        }
        await page.waitForTimeout(75);
      }
      if (!ready) {
        const pending = await page.evaluate((wanted) => {
          const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
            .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
          if (!item) return 'row-missing';
          const box = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
          const spinner = item.querySelector('[role="progressbar"], .ok-native-list-spinner');
          const text = (item.innerText || '').replace(/\s+/g, ' ').trim();
          const toasts = [...document.querySelectorAll('[data-onekey-overlay-layer="toast"]')]
            .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .slice(0, 2)
            .join(' / ');
          return `plus=${Boolean(box)} spinner=${Boolean(spinner)} row=${text} toast=${toasts}`;
        }, account).catch(() => 'probe-failed');
        console.log('missing address still pending', row.network, row.path, account, pending);
        copied.push({ account, status: '无地址' });
        continue;
      }
    }
    const copy = await copyWithSentinel(page, async () => {
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          if (attempt > 0) await escapeToHome(page);
          if (!await accountRowOpen()) {
            await escapeToHome(page);
            await clickVisible(page, 'account-name');
            if (!await waitUntil(page, accountRowOpen, 5000)) {
              throw new Error(`account row not visible ${account}`);
            }
          }
          if (!await revealAccount(page, account)) {
            throw new Error(`not visible account-item-edit-button-${account}`);
          }
          await openAccountMenu(page, account, 'full');
          if (!await waitUntil(page, () => copyMenuItemVisible(page), 4000)) {
            throw new Error(`copy menu not visible for ${account}`);
          }
          const result = await clickCopyItem(page);
          if (result === 'clicked') return true;
          lastError = new Error(`copy menu click failed for ${account}: ${result}`);
        } catch (error) {
          lastError = error;
        }
        if (attempt === 0) {
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(150);
        }
      }
      throw lastError || new Error(`copy menu failed for ${account}`);
    });
    const { status } = evaluateCopiedValue(copy, expected[account]);
    console.log(row.label, row.network, row.path, account, status);
    copied.push({ account, status });
    if (await page.locator('[data-testid="TMPopover-ScrollView"]').locator('visible=true').count()) {
      await page.keyboard.press('Escape');
      await waitUntil(
        page,
        async () => await page.locator('[data-testid="TMPopover-ScrollView"]').locator('visible=true').count().catch(() => 0) === 0,
        1500,
      ).catch(() => {});
    }
  }
  await escapeToHome(page);
  return copied;
}

export async function replayAddresses(page, wallets, onRow) {
  const results = [];
  mkdirSync(RESULT_DIR, { recursive: true });
  for (const wallet of wallets) {
    const rows = wallet.rows || loadRows(wallet.label);
    await focusWallet(page, wallet.name);
    let network = '';
    let path = '';
    for (const row of rows) {
      if (row.network !== network) {
        await selectHomeNetwork(page, row.chain);
        network = row.network;
        path = '';
      }
      if (row.path !== 'N/A' && row.path !== path) {
        await chooseCasePath(page, row);
        path = row.path;
      }
      const copies = await copyAccounts(page, row, wallet);
      const item = { label: row.label, network: row.network, path: row.path, copies };
      results.push(item);
      if (onRow) await onRow(item);
    }
  }
  const copies = results.flatMap((item) => item.copies);
  const summary = {
    rows: results.length,
    total: copies.length,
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
