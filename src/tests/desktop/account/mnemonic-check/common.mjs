import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from 'playwright-core';
import { loadSamples } from './rows.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../');

const { chromium } = pkg;
const DEFAULT_POLL_MS = 75;

// label 是助记词位数，也是侧栏上必须精确点击的钱包名称。
export const CASES = loadSamples().map((sample) => ({
  id: sample.id,
  label: String(sample.wordCount),
  name: String(sample.wordCount),
  phrase: sample.mnemonic,
}));

const SYSTEM_CLIPBOARD = {
  read() {
    return execFileSync('pbpaste', { encoding: 'utf8' }).trim();
  },
  write(value) {
    execFileSync('pbcopy', [], { input: value });
  },
  clear() {
    execFileSync('pbcopy', [], { input: '' });
  },
};

export function clearClipboard() {
  SYSTEM_CLIPBOARD.clear();
}

// 复制前写入随机哨兵，只有本次操作改变剪贴板才返回内容；内容只留在内存供比较。
export async function copyWithSentinel(page, action, options = {}) {
  const config = typeof options === 'number' ? { timeout: options } : options;
  const timeout = config.timeout ?? 2500;
  const clipboard = config.clipboard ?? SYSTEM_CLIPBOARD;
  const wait = config.wait ?? ((ms) => page.waitForTimeout(ms));
  const sentinel = `onekey-qa-${randomUUID()}`;
  try {
    clipboard.write(sentinel);
  } catch {
    return { ok: false, status: 'clipboard-unavailable', value: '' };
  }
  try {
    let clipboardError = null;
    const changedValue = () => {
      try {
        const value = clipboard.read();
        return value && value !== sentinel ? value : '';
      } catch (error) {
        clipboardError = error;
        return '';
      }
    };
    const actionResult = await action({ changedValue });
    if (actionResult === false) {
      return { ok: false, status: 'copy-action-failed', value: '' };
    }
    const deadline = Date.now() + timeout;
    while (true) {
      const value = changedValue();
      if (clipboardError) {
        return { ok: false, status: 'clipboard-unavailable', value: '' };
      }
      if (value) {
        return { ok: true, status: 'copied', value };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await wait(Math.min(200, remaining));
    }
    return { ok: false, status: 'clipboard-unchanged', value: '' };
  } finally {
    try {
      clipboard.clear();
    } catch {
      // Best effort cleanup; never keep a copied key in the system clipboard.
    }
  }
}

export function evaluateCopiedValue(copy, expected, comparator = (left, right) => left === right) {
  if (copy?.ok !== true || typeof copy.value !== 'string' || !copy.value) {
    return { ok: false, status: copy?.status || 'copy-action-failed' };
  }
  const match = comparator(copy.value, expected);
  return { ok: match, status: match ? 'match' : 'MISMATCH' };
}

export const ACCOUNTS = ['Account #1', 'Account #20', 'Account #50'];
const DIRECT_POLKADOT_KEY_EXPORT_LABELS = new Set(['12', '24']);

export function shouldSwitchToEthBeforeKeyExport(wallet) {
  return !DIRECT_POLKADOT_KEY_EXPORT_LABELS.has(String(wallet?.label));
}

export const NETWORKS = [
  { key: 'EVM', query: 'Ethereum', chain: 'evm--1', row: 'select-item-account-derivation-network-evm--1' },
  { key: 'Bitcoin', query: 'Bitcoin', chain: 'btc--0', row: 'select-item-account-derivation-network-btc--0' },
  { key: 'Litecoin', query: 'Litecoin', chain: 'ltc--0', row: 'select-item-account-derivation-network-ltc--0' },
  { key: 'Solana', query: 'Solana', chain: 'sol--101', row: 'select-item-account-derivation-network-sol--101' },
  { key: 'Kaspa', query: 'Kaspa', chain: 'kaspa--kaspa', row: 'select-item-account-derivation-network-kaspa--kaspa' },
  { key: 'Starknet', query: 'Starknet', chain: 'starknet--mainnet', row: 'select-item-account-derivation-network-starknet--mainnet' },
  { key: 'Monero', query: 'Monero', chain: 'xmr--0', row: 'select-item-account-derivation-network-xmr--0' },
];

export async function fillVerifiedInput(page, locator, value, options = {}) {
  const expected = String(value);
  const {
    delay = 10,
    label = 'input',
    preferTyping = false,
    timeout = 5000,
    retry = true,
  } = options;
  await locator.waitFor({ state: 'visible', timeout }).catch(() => {});
  const editableDeadline = Date.now() + timeout;
  while (Date.now() < editableDeadline) {
    if (await locator.isVisible().catch(() => false)
      && await locator.isEditable().catch(() => false)) break;
    await page.waitForTimeout(100);
  }
  if (!await locator.isEditable().catch(() => false)) {
    throw new Error(`${label} input not editable`);
  }
  let box = await locator.boundingBox({ timeout: 1000 }).catch(() => null);
  if (!box) throw new Error(`${label} box missing`);
  const click = (currentBox) => page.mouse.click(
    currentBox.x + Math.min(24, currentBox.width / 2),
    currentBox.y + currentBox.height / 2,
  );
  const clear = async () => {
    const cleared = await locator.evaluate((node) => {
      node.focus();
      node.select();
      return true;
    }, undefined, { timeout: Math.min(1000, timeout) }).catch(() => false);
    if (!cleared) return false;
    await page.keyboard.press('Backspace');
    return true;
  };
  const read = () => locator.inputValue({ timeout: 1000 }).catch(() => '');
  const matchesExpected = (actual) => actual === expected || (
    expected.length > 0
    && actual.length === expected.length
    && /^[•*]+$/.test(actual)
  );

  await click(box);
  if (!await clear()) {
    throw new Error(`${label} input detached`);
  }
  if (!preferTyping) {
    await locator.fill(expected, { timeout: 2000 }).catch(() => {});
    let typed = await read();
    if (matchesExpected(typed)) return true;
  }

  for (let attempt = 0; attempt < (retry ? 2 : 1); attempt += 1) {
    if (attempt > 0) {
      box = await locator.boundingBox({ timeout: 1000 }).catch(() => null);
      if (!box) throw new Error(`${label} box missing`);
    }
    await click(box);
    if (!await clear()) throw new Error(`${label} input detached`);
    await locator.pressSequentially(
      expected,
      { delay: attempt === 0 ? delay : Math.max(20, delay * 2), timeout: 10000 },
    );
    const typed = await read();
    if (matchesExpected(typed)) return true;
  }
  const finalValue = await read();
  throw new Error(`${label} value mismatch: length ${finalValue.length}, expected ${expected.length}`);
}

export async function typeIntoVisible(page, locator, secret) {
  return fillVerifiedInput(page, locator, secret, { label: 'password' });
}

export async function findVisiblePasswordInput(page) {
  const loc = page.locator('[data-testid="password-input"]');
  const count = await loc.count();
  for (let i = 0; i < count; i += 1) {
    if (await loc.nth(i).isVisible().catch(() => false)) return loc.nth(i);
  }
  const fallback = page.locator('input[placeholder="输入密码"], input[type="password"]').locator('visible=true').first();
  return await fallback.isVisible().catch(() => false) ? fallback : null;
}

export async function isPasswordPromptVisible(page) {
  return Boolean(await findVisiblePasswordInput(page));
}

export async function submitAppPassword(page) {
  const password = await findVisiblePasswordInput(page);
  if (!password) return false;
  await typeIntoVisible(page, password, walletPassword());
  if (await isVisible(page, 'verifying-password')) await clickVisible(page, 'verifying-password');
  else await page.keyboard.press('Enter');
  const closed = await waitUntil(
    page,
    async () => !(await isPasswordPromptVisible(page)),
    10000,
  );
  if (!closed) throw new Error('password dialog still open');
  console.log('password submitted');
  return true;
}

export function walletPassword() {
  try {
    const cfg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'shared/runtime-config.json'), 'utf8'));
    if (cfg.walletPassword) return cfg.walletPassword;
  } catch {
    // fall through to env or the local default
  }
  return process.env.WALLET_PASSWORD || '1234567890-=';
}

export function selectedCases(argv = process.argv.slice(2)) {
  const wanted = argv.filter((item) => /^\d+$/.test(item));
  if (!wanted.length) return CASES;
  return CASES.filter((item) => wanted.includes(item.label));
}

function normalizedNetworkText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function networkMatches(current, spec) {
  const actual = normalizedNetworkText(current).toLowerCase();
  if (!actual) return false;
  return [spec.network, ...(spec.query || [])].some((candidate) => {
    const expected = normalizedNetworkText(candidate).toLowerCase();
    return Boolean(expected) && (
      actual === expected
      || actual.startsWith(expected)
      || expected.startsWith(actual)
    );
  });
}

export async function selectHomeNetwork(page, spec) {
  const currentHomeNetwork = () => page.locator('[data-testid="account-network-trigger-button-text"]')
    .locator('visible=true')
    .first()
    .innerText()
    .then(normalizedNetworkText)
    .catch(() => '');
  const current = await currentHomeNetwork();
  if (networkMatches(current, spec)) return current || spec.network;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await escapeToHome(page);
    await ignoreWordLengthToast(page).catch(() => false);
    const single = page.locator('[data-testid="account-network-trigger-button"]').locator('visible=true').first();
    if (await single.isVisible().catch(() => false)) await single.click({ force: true });
    else await clickVisible(page, 'all-networks-manager-trigger');
    await waitForVisible(page, 'chain-selector-unified-single-network-tab');
    await clickVisible(page, 'chain-selector-unified-single-network-tab');
    const input = await waitForVisible(page, 'nav-header-search-chain-selector-search-bar');
    for (const query of spec.query) {
      await fillVerifiedInput(page, input, query, { label: 'network search' });
      for (let i = 0; i < 8; i += 1) {
        const clicked = await page.evaluate((chain) => {
          const hit = [...document.querySelectorAll(`[data-testid="${chain}"]`)]
            .find((el) => {
              const rect = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              return rect.width > 20
                && rect.height > 10
                && rect.bottom > 0
                && rect.top < window.innerHeight
                && style.display !== 'none'
                && style.visibility !== 'hidden'
                && Number(style.opacity) > 0;
            });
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
        }, spec.chain);
        if (clicked) {
          const switched = await waitUntil(
            page,
            async () => networkMatches(await currentHomeNetwork(), spec),
            2000,
          );
          if (switched) {
            console.log('network', spec.network);
            return spec.network;
          }
        }
        await page.waitForTimeout(100);
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
  throw new Error(`network ${spec.network} not selected: ${await currentHomeNetwork() || 'empty'}`);
}

export async function connectPage() {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const page = browser.contexts()[0].pages().find((p) => p.url().startsWith('file:')) || browser.contexts()[0].pages()[0];
  if (!page) throw new Error('no OneKey page');
  const sleep = (ms) => page.waitForTimeout(ms);
  return { page, sleep };
}

export async function isEmptyWallet(page) {
  if (await isVisible(page, 'empty-wallet-create-button')) return true;
  return isVisible(page, 'Wallet-No-Wallet-Empty');
}

export async function isVisible(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`);
  const n = await loc.count();
  for (let i = 0; i < n; i += 1) {
    if (await loc.nth(i).isVisible().catch(() => false)) return true;
  }
  return false;
}

export async function waitUntil(page, probe, timeout = 5000, interval = DEFAULT_POLL_MS) {
  const deadline = Date.now() + timeout;
  let value = await probe();
  while (!value && Date.now() < deadline) {
    await page.waitForTimeout(Math.min(interval, Math.max(0, deadline - Date.now())));
    value = await probe();
  }
  return value;
}

export async function waitForVisible(page, target, timeout = 5000, interval = DEFAULT_POLL_MS) {
  const locator = typeof target === 'string'
    ? page.locator(`[data-testid="${target}"]`).locator('visible=true').first()
    : target;
  const visible = await waitUntil(page, () => locator.isVisible().catch(() => false), timeout, interval);
  if (!visible) {
    const name = typeof target === 'string' ? target : 'locator';
    throw new Error(`not visible ${name}`);
  }
  return locator;
}

export async function waitForGone(page, testid, timeout = 5000, interval = DEFAULT_POLL_MS) {
  const hidden = await waitUntil(page, async () => !(await isVisible(page, testid)), timeout, interval);
  if (!hidden) throw new Error(`still visible ${testid}`);
  return true;
}

export async function waitForCount(page, testid, expected, timeout = 5000, interval = DEFAULT_POLL_MS) {
  const matches = (count) => (
    typeof expected === 'function' ? expected(count) : count === expected
  );
  const matched = await waitUntil(
    page,
    async () => matches(await page.locator(`[data-testid="${testid}"]`).count()),
    timeout,
    interval,
  );
  if (!matched) throw new Error(`count mismatch ${testid}`);
  return true;
}

export async function clickVisible(page, testid, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const clicked = await page.evaluate((wanted) => {
      const nodes = [...document.querySelectorAll(`[data-testid="${CSS.escape(wanted)}"]`)];
      const node = nodes.find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        const style = getComputedStyle(candidate);
        return rect.width > 0
          && rect.height > 0
          && style.display !== 'none'
          && style.visibility !== 'hidden'
          && Number(style.opacity) > 0;
      });
      if (!node) return false;
      const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }));
      fire('pointerdown');
      node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      fire('pointerup');
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      node.click();
      return true;
    }, testid).catch(() => false);
    if (clicked) return;
    await page.waitForTimeout(DEFAULT_POLL_MS);
  }
  throw new Error(`not visible ${testid}`);
}

export async function clickPopoverText(page, exact, timeout = 4000) {
  const locate = () => page.locator('[data-testid="TMPopover-ScrollView"]')
    .locator('visible=true')
    .getByText(exact, { exact: true })
    .last();
  const appeared = await waitUntil(
    page,
    async () => (await locate().count().catch(() => 0)) > 0,
    timeout,
  );
  if (!appeared) throw new Error(`text not visible ${exact}`);
  try {
    await locate().click({ timeout: 1500 });
    return;
  } catch (error) {
    // A remount can detach the node after the browser has already dispatched
    // the menu action. The caller still verifies the copied or renamed result.
    if (!await locate().count().catch(() => 0)) return;
    // The account popover can remount while it opens; click the live node
    // instead of waiting for Playwright's stability check to settle.
    const clicked = await waitUntil(page, async () => {
      const retry = locate();
      if (!await retry.count().catch(() => 0)) return false;
      return retry.evaluate((node) => {
        const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
        }));
        fire('pointerdown');
        node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        fire('pointerup');
        node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        node.click();
        return true;
      }, { timeout: 1000 }).catch(() => false);
    }, 3000);
    if (clicked) return;
    if (!await locate().count().catch(() => 0)) return;
    throw error;
  }
}

export async function copyAddressFromPopover(page, openMenu, options = {}) {
  const {
    attempts = 2,
    closeMenu,
    copyOptions = {},
    retryDelay = 150,
    timeout = 4000,
  } = options;
  let copy = { ok: false, status: 'copy-action-failed', value: '' };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await openMenu();
      copy = await copyWithSentinel(page, async () => {
        await clickPopoverText(page, '复制地址');
        return true;
      }, { ...copyOptions, timeout });
    } finally {
      await closeMenu?.().catch(() => {});
    }
    if (copy?.ok || copy?.status !== 'clipboard-unchanged') return copy;
    if (attempt + 1 < attempts && retryDelay > 0) await page.waitForTimeout(retryDelay);
  }
  return copy;
}

export async function modalOpen(page) {
  return page.locator('[data-testid="APP-Modal-Screen"]').locator('visible=true').count().then((n) => n > 0);
}

export async function dismissAddressAddedDialog(page) {
  const message = page.getByText('个地址已添加', { exact: false }).locator('visible=true');
  if (!await message.count().catch(() => 0)) return false;
  const done = page.locator('[data-testid="process-dialog-confirm-button"]')
    .locator('visible=true')
    .last();
  if (!await done.count().catch(() => 0)) return false;
  await done.evaluate((el) => el.click(), { timeout: 1000 });
  const closed = await waitUntil(
    page,
    async () => !await message.count().catch(() => 0),
    3000,
  );
  if (!closed) throw new Error('address added dialog still open');
  return true;
}

export async function escapeToHome(page) {
  for (let i = 0; i < 6; i += 1) {
    if (await dismissAddressAddedDialog(page)) continue;
    if (await isVisible(page, 'dialog-cancel-btn')) {
      await clickVisible(page, 'dialog-cancel-btn', 3000);
      await waitUntil(page, async () => !(await isVisible(page, 'dialog-cancel-btn')), 2000);
      continue;
    }
    const modal = await modalOpen(page);
    const overlay = await page.locator('[data-onekey-overlay-layer="modal"]').locator('visible=true').count().catch(() => 0);
    const accountsOpen = await page.getByText('添加账户', { exact: true }).locator('visible=true').count().catch(() => 0);
    const batch = await isVisible(page, 'batch-create-account-preview-page-number');
    if (!modal && !overlay && !accountsOpen && !batch) return;
    await page.keyboard.press('Escape');
    await waitUntil(
      page,
      async () => {
        if (await modalOpen(page)) return false;
        if (await page.locator('[data-onekey-overlay-layer="modal"]').locator('visible=true').count().catch(() => 0)) return false;
        if (await page.getByText('添加账户', { exact: true }).locator('visible=true').count().catch(() => 0)) return false;
        return !(await isVisible(page, 'batch-create-account-preview-page-number'));
      },
      500,
    );
  }
}

export async function walletTitle(page, label) {
  return page.evaluate((name) => [...document.querySelectorAll('[data-testid="account-manager-wallet-rename-button"]')].some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0
      && r.height > 0
      && (el.innerText || el.textContent || '').trim() === name;
  }), label);
}

export async function accountPoint(page, label) {
  return page.evaluate((wanted) => {
    const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
      .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
    if (!item) return null;
    const r = item.getBoundingClientRect();
    const text = (item.innerText || '').replace(/\s+/g, ' ');
    const button = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
    const plus = button ? button.getBoundingClientRect() : null;
    return {
      x: r.x + 90,
      y: r.y + r.height / 2,
      text,
      plus: plus && plus.width > 0 ? { x: plus.x + plus.width / 2, y: plus.y + plus.height / 2 } : null,
    };
  }, label);
}

async function pressPoint(page, x, y) {
  await page.evaluate(({ x, y }) => {
    const node = document.elementFromPoint(x, y);
    if (!node) return;
    const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y,
    }));
    fire('pointerdown');
    node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    fire('pointerup');
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    node.click();
  }, { x, y });
}

async function clickAccountLeft(page, label, expectedAccount) {
  const clicked = await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
      .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
    if (!item) return false;
    item.scrollIntoView({ block: 'center' });
    const name = [...item.querySelectorAll('div, span')].find((el) => (el.innerText || '').trim() === wanted);
    const node = name || item;
    const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }));
    fire('pointerdown');
    node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    fire('pointerup');
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    node.click();
    return true;
  }, label);
  if (clicked && expectedAccount) {
    await waitUntil(page, async () => {
      const header = await page.locator('[data-testid="account-name"]')
        .locator('visible=true')
        .first()
        .innerText()
        .catch(() => '');
      return header.includes(expectedAccount);
    }, 3000);
  } else if (clicked) {
    await page.waitForTimeout(DEFAULT_POLL_MS);
  }
  return clicked;
}

export async function focusWallet(page, label, options = {}) {
  await escapeToHome(page);
  if (await isEmptyWallet(page)) throw new Error('没有钱包，无法核对');
  const accountListOpen = () => page.locator('[data-testid^="account-item-index-"]')
    .locator('visible=true')
    .count()
    .then((count) => count > 0)
    .catch(() => false);
  const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
  await clickVisible(page, trigger);
  await waitUntil(page, async () => (
    await walletTitle(page, label)
    || await page.locator('[data-testid^="wallet-hd-"]').locator('visible=true').count().catch(() => 0) > 0
  ), 3000);
  if (!(await walletTitle(page, label))) {
    const switched = await page.evaluate((name) => {
      const hit = [...document.querySelectorAll('[data-testid^="wallet-hd-"]')].find((el) => {
        const text = (el.innerText || '').trim().split('\n')[0].trim();
        const r = el.getBoundingClientRect();
        return text === name && r.width > 40 && r.width < 160 && r.height > 0;
      });
      if (!hit) return false;
      const fire = (type) => hit.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }));
      fire('pointerdown');
      hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      fire('pointerup');
      hit.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      hit.click();
      return true;
    }, label);
    if (!switched) throw new Error(`wallet ${label} not in the rail`);
    const titled = await waitUntil(page, () => walletTitle(page, label), 3000);
    if (!titled) throw new Error(`right pane title is not ${label}`);
  }
  if (!(await clickAccountLeft(page, 'Account #1', 'Account #1'))) throw new Error(`Account #1 missing on wallet ${label}`);
  const header = await page.locator('[data-testid="account-name"]').locator('visible=true').first().innerText();
  if (!header.includes('Account #1')) throw new Error(`header stayed ${header.replace(/\s+/g, ' ').trim()}`);
  if (options.leaveListOpen) {
    await escapeToHome(page);
    await clickVisible(page, 'account-name');
    if (!await waitUntil(page, accountListOpen, 3000)) {
      throw new Error(`account list not visible on wallet ${label}`);
    }
  } else if (!(await accountListOpen())) {
    await clickVisible(page, 'account-name');
    if (!await waitUntil(page, accountListOpen, 3000)) {
      throw new Error(`account list not visible on wallet ${label}`);
    }
  }
  if (!await waitUntil(page, () => walletTitle(page, label), 3000)) {
    throw new Error(`wallet snapped away from ${label}`);
  }
  if (!options.leaveListOpen) {
    await page.keyboard.press('Escape');
    await waitUntil(
      page,
      async () => !(await accountListOpen()),
      2000,
    );
  }
  console.log('wallet', label, 'selected Account #1');
}

export async function ignoreWordLengthToast(page) {
  const toast = await page.getByText('只有 12/24 个助记词的钱包才能为此网络创建地址。', { exact: false }).locator('visible=true').count().catch(() => 0);
  if (!toast) return false;
  const skip = page.getByRole('button', { name: /知道了|确认|关闭|跳过/ }).locator('visible=true');
  if (await skip.count()) await skip.first().click();
  else await page.keyboard.press('Escape');
  console.log('ignored 12/24 toast');
  await waitUntil(page, async () => (
    await page.getByText('只有 12/24 个助记词的钱包才能为此网络创建地址。', { exact: false })
      .locator('visible=true')
      .count()
      .catch(() => 0) === 0
  ), 1500);
  return true;
}

export function ruleName(text) {
  const name = text.replace(/\s+/g, ' ').trim();
  if (name.startsWith('BIP44')) return 'BIP44 标准';
  if (name.startsWith('Ledger Live')) return 'Ledger Live';
  if (name.startsWith('Ledger Legacy')) return 'Ledger Legacy';
  if (name.startsWith('Taproot')) return 'Taproot';
  if (name.startsWith('Nested')) return 'Nested SegWit';
  if (name.startsWith('Native')) return 'Native SegWit';
  if (name.startsWith('Legacy')) return 'Legacy';
  if (name.startsWith('OneKey')) return 'OneKey Extended';
  if (name.startsWith('Kaspa Official')) return 'Kaspa Official';
  if (name.startsWith('Cake')) return 'Cake Wallet';
  if (name.startsWith('Argent')) return 'Argent';
  if (name.startsWith('OpenZeppelin') || name.startsWith('Open Zeppelin')) return 'OpenZeppelin';
  return name.split(' ').slice(0, 3).join(' ');
}
