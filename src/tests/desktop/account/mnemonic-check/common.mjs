import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from 'playwright-core';
import { loadSamples } from './rows.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../');

const { chromium } = pkg;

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

export async function typeIntoVisible(page, locator, secret) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('input box missing');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await locator.pressSequentially(secret, { delay: 40 });
  let typed = await locator.inputValue().catch(() => '');
  if (typed.length !== secret.length) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await locator.pressSequentially(secret, { delay: 40 });
    typed = await locator.inputValue().catch(() => '');
  }
  if (typed.length !== secret.length) throw new Error('password not entered');
}

export async function submitAppPassword(page) {
  const loc = page.locator('[data-testid="password-input"]');
  let password = null;
  const count = await loc.count();
  for (let i = 0; i < count; i += 1) {
    if (await loc.nth(i).isVisible().catch(() => false)) {
      password = loc.nth(i);
      break;
    }
  }
  if (!password) {
    const fallback = page.locator('input[placeholder="输入密码"], input[type="password"]').locator('visible=true').first();
    if (await fallback.isVisible().catch(() => false)) password = fallback;
  }
  if (!password) return false;
  await typeIntoVisible(page, password, walletPassword());
  if (await isVisible(page, 'verifying-password')) await clickVisible(page, 'verifying-password');
  else await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  if (await isVisible(page, 'password-input')) throw new Error('password dialog still open');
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

export async function selectHomeNetwork(page, spec) {
  const current = await page.locator('[data-testid="account-network-trigger-button-text"]')
    .locator('visible=true')
    .first()
    .innerText()
    .catch(() => '');
  if (spec.query.some((query) => current.replace(/\s+/g, ' ').trim() === query)) return current;
  await escapeToHome(page);
  const single = page.locator('[data-testid="account-network-trigger-button"]').locator('visible=true').first();
  if (await single.isVisible().catch(() => false)) await single.click({ force: true });
  else await clickVisible(page, 'all-networks-manager-trigger');
  await page.waitForTimeout(400);
  await clickVisible(page, 'chain-selector-unified-single-network-tab');
  await page.waitForTimeout(250);
  const input = page.locator('[data-testid="nav-header-search-chain-selector-search-bar"]').locator('visible=true').first();
  for (const query of spec.query) {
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
      }, spec.chain);
      if (clicked) {
        await page.waitForTimeout(600);
        console.log('network', spec.network);
        return spec.network;
      }
      await page.waitForTimeout(250);
    }
  }
  throw new Error(`network ${spec.network} not in the list`);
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

export async function waitUntil(page, probe, timeout = 5000) {
  const deadline = Date.now() + timeout;
  let value = await probe();
  while (!value && Date.now() < deadline) {
    await page.waitForTimeout(Math.min(200, Math.max(0, deadline - Date.now())));
    value = await probe();
  }
  return value;
}

export async function clickVisible(page, testid, timeout = 8000) {
  const loc = page.locator(`[data-testid="${testid}"]`);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const n = await loc.count();
    for (let i = 0; i < n; i += 1) {
      const el = loc.nth(i);
      if (await el.isVisible().catch(() => false)) {
        await el.evaluate((node) => {
          const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
          }));
          fire('pointerdown');
          node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          fire('pointerup');
          node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          node.click();
        });
        return;
      }
    }
    await page.waitForTimeout(200);
  }
  throw new Error(`not visible ${testid}`);
}

export async function modalOpen(page) {
  return page.locator('[data-testid="APP-Modal-Screen"]').locator('visible=true').count().then((n) => n > 0);
}

export async function escapeToHome(page) {
  for (let i = 0; i < 6; i += 1) {
    const modal = await modalOpen(page);
    const overlay = await page.locator('[data-onekey-overlay-layer="modal"]').locator('visible=true').count().catch(() => 0);
    const accountsOpen = await page.getByText('添加账户', { exact: true }).locator('visible=true').count().catch(() => 0);
    const batch = await isVisible(page, 'batch-create-account-preview-page-number');
    if (!modal && !overlay && !accountsOpen && !batch) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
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

async function clickAccountLeft(page, label) {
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
  await page.waitForTimeout(700);
  return clicked;
}

export async function focusWallet(page, label) {
  await escapeToHome(page);
  if (await isEmptyWallet(page)) throw new Error('没有钱包，无法核对');
  const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
  await clickVisible(page, trigger);
  await page.waitForTimeout(600);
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
    await page.waitForTimeout(700);
    if (!(await walletTitle(page, label))) throw new Error(`right pane title is not ${label}`);
  }
  if (!(await clickAccountLeft(page, 'Account #1'))) throw new Error(`Account #1 missing on wallet ${label}`);
  const header = await page.locator('[data-testid="account-name"]').locator('visible=true').first().innerText();
  if (!header.includes('Account #1')) throw new Error(`header stayed ${header.replace(/\s+/g, ' ').trim()}`);
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(400);
  if (!(await walletTitle(page, label))) throw new Error(`wallet snapped away from ${label}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  console.log('wallet', label, 'selected Account #1');
}

export async function ignoreWordLengthToast(page) {
  const toast = await page.getByText('只有 12/24 个助记词的钱包才能为此网络创建地址。', { exact: false }).locator('visible=true').count().catch(() => 0);
  if (!toast) return false;
  const skip = page.getByRole('button', { name: /知道了|确认|关闭|跳过/ }).locator('visible=true');
  if (await skip.count()) await skip.first().click();
  else await page.keyboard.press('Escape');
  console.log('ignored 12/24 toast');
  await page.waitForTimeout(400);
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
