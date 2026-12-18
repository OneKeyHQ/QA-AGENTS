// 每次执行都在脚本内重新随机抽一位助记词，不沿用上一次的位数。
// 导入该位数下公钥1 不是 N/A 的全部网络和派生规则。
// 范围是 BCH、DOGE、Neurai，以及 BTC、LTC 的每条派生规则。
// 导入页直接命名：多派生规则为「网络 派生规则」，例如 BTC Legacy；只有一条时用网络名称。
// 确认后按名称搜索。结果只保留一条且位于首位，在该行打开菜单，复制地址，再导出公钥。不滚动，不在导入后再重命名。
import { execSync } from 'node:child_process';
import {
  clickVisible, connectPage, escapeToHome, isVisible,
} from './common.mjs';
import { CHAINS, loadRows, matchPathOption } from './rows.mjs';

const UI_NAME = {
  BCH: 'Bitcoin Cash',
  BTC: 'Bitcoin',
  DOGE: 'Dogecoin',
  LTC: 'Litecoin',
  Neurai: 'Neurai',
};

function uiName(network) {
  return UI_NAME[network] || CHAINS[network]?.query?.[0] || network;
}

function withAccountNames(rows) {
  const counts = new Map();
  for (const row of rows) counts.set(row.network, (counts.get(row.network) || 0) + 1);
  return rows.map((row) => ({
    ...row,
    accountName: counts.get(row.network) > 1 && row.path && row.path !== 'N/A'
      ? `${row.network} ${row.path}`
      : row.network,
  }));
}

const LABELS = ['12', '15', '18', '21', '24'];

export function buildPubPlan(label = LABELS[Math.floor(Math.random() * LABELS.length)]) {
  if (!LABELS.includes(label)) throw new Error(`unknown mnemonic length ${label}`);
  const rows = loadRows(label)
    .filter((row) => row.pub !== 'N/A')
    .map((row) => ({ ...row, sourceLabel: label }));
  if (!rows.length) throw new Error(`no public key rows for ${label}`);
  return { label, rows: withAccountNames(rows) };
}

function pasted() {
  return execSync('pbpaste', { encoding: 'utf8' }).trim();
}

async function mouseClickTestId(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`).locator('visible=true').last();
  await loc.waitFor({ timeout: 8000 });
  await loc.scrollIntoViewIfNeeded();
  await loc.click({ timeout: 5000 });
  await page.waitForTimeout(300);
}

async function clickExact(page, exact) {
  const target = page.getByText(exact, { exact: true }).locator('visible=true').last();
  if (await target.count()) {
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 5000 });
    await page.waitForTimeout(400);
    return;
  }
  const point = await page.evaluate((wanted) => {
    const hit = [...document.querySelectorAll('button, [role="button"], div, span')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text === wanted && rect.width > 20 && rect.width < 240 && rect.height > 12 && rect.height < 64;
    });
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' });
    const rect = hit.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, exact);
  if (!point) throw new Error(`text not visible ${exact}`);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(400);
}

async function clickMenuText(page, exact) {
  const clicked = await page.evaluate((wanted) => {
    const hit = [...document.querySelectorAll('button, [role="button"], div, span')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text === wanted && rect.width > 20 && rect.height > 16 && rect.height < 80 && rect.top >= 0 && rect.bottom <= window.innerHeight;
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
  }, exact);
  if (!clicked) throw new Error(`text not visible ${exact}`);
  await page.waitForTimeout(400);
}

async function replaceInput(page, locator, value) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('input box missing');
  await page.mouse.click(box.x + Math.min(24, box.width / 2), box.y + box.height / 2);
  await locator.evaluate((node) => {
    node.focus();
    node.select();
  });
  await page.keyboard.press('Backspace');
  await locator.pressSequentially(value, { delay: 12 });
  const typed = await locator.inputValue();
  if (typed !== value) throw new Error(`input length ${typed.length} expected ${value.length}`);
}

async function accountName(page) {
  const loc = page.locator('[data-testid="account-name"]').locator('visible=true').first();
  return (await loc.innerText()).replace(/\s+/g, ' ').trim();
}

async function waitForImportEntry(page) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await isVisible(page, 'onboarding-import-wallet-button')) return 'import';
    if (await isVisible(page, 'account-name')) return 'account';
    if (await isVisible(page, 'empty-wallet-create-button')) return 'empty';
    await page.waitForTimeout(300);
  }
  throw new Error('import entry missing');
}

async function openWatchImport(page) {
  await escapeToHome(page);
  if (await isVisible(page, 'account-selector-accountList')) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
  const entry = await waitForImportEntry(page);
  if (entry === 'account') {
    await clickVisible(page, 'account-name');
    await page.waitForTimeout(400);
    await clickVisible(page, 'add-wallet');
    await page.waitForTimeout(400);
  } else if (entry === 'empty') {
    await clickVisible(page, 'empty-wallet-create-button');
    await page.waitForTimeout(500);
  }
  await clickVisible(page, 'onboarding-import-wallet-button');
  await page.waitForTimeout(400);
  await clickVisible(page, 'select-item-onboarding-create-or-import-wallet-option-watch-btn');
  await page.waitForTimeout(500);
}

async function chooseNetwork(page, row) {
  const query = uiName(row.network);
  await clickVisible(page, 'network-selector-input-text');
  await page.waitForTimeout(400);
  const input = page.locator('[data-testid="nav-header-search-chain-selector-section-list-search-bar"]').locator('visible=true').first();
  await input.waitFor({ timeout: 8000 });
  await replaceInput(page, input, query.toLowerCase());
  await page.waitForTimeout(400);
  const chain = CHAINS[row.network]?.chain;
  const candidates = [`select-item-select-item-${chain}`, `select-item-${chain}`].filter(Boolean);
  let picked = false;
  for (const testid of candidates) {
    if (await isVisible(page, testid)) {
      await mouseClickTestId(page, testid);
      picked = true;
      break;
    }
  }
  if (!picked) await clickExact(page, query);
  const shown = await page.locator('[data-testid="network-selector-input-text"]').locator('visible=true').first().innerText();
  if (!shown.replace(/\s+/g, ' ').includes(query)) throw new Error(`network not applied: ${shown.trim()}`);
  console.log('network', shown.replace(/\s+/g, ' ').trim());
}

async function choosePath(page, path) {
  if (!path || path === 'N/A') return;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && !(await isVisible(page, 'derive-type-input'))) {
    await page.waitForTimeout(300);
  }
  if (!(await isVisible(page, 'derive-type-input'))) {
    const visible = await page.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 20 && rect.height > 12 && rect.top > 60 && rect.top < window.innerHeight;
    }).slice(0, 25).map((el) => el.getAttribute('data-testid')).join(','));
    throw new Error(`path selector missing for ${path}: ${visible}`);
  }
  await mouseClickTestId(page, 'derive-type-input');
  await page.waitForTimeout(300);
  const options = await page.evaluate(() => {
    const trigger = document.querySelector('[data-testid="derive-type-input"]');
    const pops = [...document.querySelectorAll('[data-testid="TMPopover-ScrollView"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 80 && rect.height > 40 && rect.top > 80;
    });
    const root = pops.sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0] || document.body;
    const seen = new Set();
    const out = [];
    for (const el of root.querySelectorAll('div, button, span')) {
      if (trigger && (el === trigger || trigger.contains(el))) continue;
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      if (!text || text.length > 90 || seen.has(text) || rect.width < 80 || rect.height < 16 || rect.height > 72) continue;
      if (rect.top < 80 || rect.bottom > window.innerHeight) continue;
      seen.add(text);
      out.push({ text, x: rect.x + Math.min(24, rect.width / 2), y: rect.y + rect.height / 2 });
    }
    return out;
  });
  const chosen = matchPathOption(path, options);
  if (!chosen) throw new Error(`path ${path} missing: ${options.map((item) => item.text).join(' | ')}`);
  await page.mouse.click(chosen.x, chosen.y);
  await page.waitForTimeout(300);
  console.log('path', path);
}

async function waitForNamedAccount(page, name, ui) {
  let last = '';
  let stable = 0;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const current = await accountName(page).catch(() => '');
    const networkText = await page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-testid="account-network-trigger-button-text"]')].find((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 20 && rect.top >= 0 && rect.top < 160;
      });
      return (el?.innerText || '').replace(/\s+/g, ' ').trim();
    });
    if (current === name && current === last && networkText === ui) {
      stable += 1;
      if (stable >= 2) return current;
    } else {
      stable = 0;
    }
    last = current;
    await page.waitForTimeout(300);
  }
  throw new Error(`imported account not settled for ${name}`);
}

async function showSingleSearchResult(page, name, address) {
  if (!(await isVisible(page, 'account-selector-accountList'))) {
    await clickVisible(page, 'account-name');
    await page.waitForTimeout(400);
  }
  const input = page.locator('[data-testid="account-selector-accountList"] input[placeholder="搜索"]').locator('visible=true').first();
  await input.waitFor({ timeout: 8000 });
  await replaceInput(page, input, name);
  await page.waitForTimeout(500);
  const tail = address.slice(-4);
  const result = await page.evaluate(({ wanted, addressTail }) => {
    const rows = [...document.querySelectorAll('[data-testid^="account-item-index-"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 100 && rect.height > 24 && rect.top >= 0 && rect.bottom <= window.innerHeight;
    }).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    const text = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
    const matched = rows.filter((el) => text(el).startsWith(wanted) && text(el).includes(addressTail));
    return {
      count: rows.length,
      matches: matched.length,
      first: Boolean(rows[0] && text(rows[0]).startsWith(wanted) && text(rows[0]).includes(addressTail)),
    };
  }, { wanted: name, addressTail: tail });
  if (result.count !== 1 || result.matches !== 1 || !result.first) {
    throw new Error(`search result rows ${result.count} matches ${result.matches} first ${result.first}`);
  }
  console.log('searched', name);
}

async function openNamedMenu(page, name, address) {
  await showSingleSearchResult(page, name, address);
  await clickVisible(page, `account-item-edit-button-${name}`);
  await page.waitForTimeout(300);
}

async function copyAddress(page, address) {
  const before = pasted();
  const name = await accountName(page);
  await openNamedMenu(page, name, address);
  await clickMenuText(page, '复制地址');
  let copied = pasted();
  for (let i = 0; i < 8 && copied === before; i += 1) {
    await page.waitForTimeout(200);
    copied = pasted();
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return copied;
}

async function exportPublicKey(page, address) {
  const before = pasted();
  const name = await accountName(page);
  await openNamedMenu(page, name, address);
  await clickVisible(page, `popover-export-public-key-${name}`);
  await page.waitForTimeout(400);
  await clickVisible(page, 'account-key-copy-btn');
  let copied = pasted();
  for (let i = 0; i < 10 && copied === before; i += 1) {
    await page.waitForTimeout(200);
    copied = pasted();
  }
  if (await isVisible(page, 'nav-header-close')) await clickVisible(page, 'nav-header-close');
  await page.waitForTimeout(300);
  return copied;
}

function report(kind, copied, expected) {
  const ok = copied === expected;
  console.log(kind, ok ? 'match' : 'MISMATCH', 'len', copied.length, 'prefix', copied.slice(0, 4));
  return ok;
}

function checkLine(label, copied, ok) {
  return `${label} ${ok ? 'match' : 'MISMATCH'} len ${copied.length} prefix ${String(copied).slice(0, 4)}`;
}

async function confirmWatch(page) {
  const button = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
  await button.waitFor({ timeout: 8000 });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if ((await button.getAttribute('aria-disabled')) !== 'true') break;
    await page.waitForTimeout(300);
  }
  if ((await button.getAttribute('aria-disabled')) === 'true') throw new Error('confirm stayed disabled');
  await button.click({ timeout: 5000 });
  await page.waitForTimeout(800);
}

async function importOne(page, row) {
  const ui = uiName(row.network);
  console.log('import', row.sourceLabel, row.accountName);
  await openWatchImport(page);
  await chooseNetwork(page, row);
  await clickVisible(page, 'import-address-publicKey');
  await page.waitForTimeout(300);
  const keyInput = page.locator('[data-testid="import-address-input"]').locator('visible=true').first();
  await keyInput.waitFor({ timeout: 8000 });
  await replaceInput(page, keyInput, row.pub);
  await choosePath(page, row.path);
  const nameInput = page.locator('[data-testid="onboarding-input"]').locator('visible=true').first();
  await nameInput.waitFor({ timeout: 8000 });
  await replaceInput(page, nameInput, row.accountName);
  await confirmWatch(page);
  await waitForNamedAccount(page, row.accountName, ui);
  const address = await copyAddress(page, row.address1);
  const addressOk = report('address', address, row.address1);
  const pub = await exportPublicKey(page, row.address1);
  const pubOk = report('public', pub, row.pub);
  return {
    ok: addressOk && pubOk,
    detail: [checkLine('地址', address, addressOk), checkLine('公钥', pub, pubOk)].join('；'),
  };
}

export async function importPublicRow(page, row) {
  try {
    const outcome = await importOne(page, row);
    return {
      status: outcome.ok ? 'passed' : 'failed',
      detail: outcome.detail,
    };
  } catch (error) {
    console.log('FAIL', row.sourceLabel, row.accountName, error.message);
    await escapeToHome(page).catch(() => {});
    return { status: 'failed', detail: error.message };
  }
}

const invokedDirectly = process.argv[1]?.endsWith('08-replay-pub-import.mjs');
if (invokedDirectly) {
const argv = process.argv.slice(2);
if (argv[0] === 'plan') {
  const label = /^\d+$/.test(argv[1] || '') ? argv[1] : undefined;
  const planPreview = buildPubPlan(label);
  console.log(`label ${planPreview.label}`);
  console.log(`rows ${planPreview.rows.length}`);
  for (const row of planPreview.rows) console.log(`${row.sourceLabel} | ${row.network} | ${row.path} | ${row.accountName}`);
  process.exit(0);
}

const single = argv[0] === 'one';
const plan = buildPubPlan(single && /^\d+$/.test(argv[2] || '') ? argv[2] : undefined);
const rows = single
  ? plan.rows.filter((row) => row.network === argv[1] && (!argv[3] || row.path === argv[3]))
  : plan.rows;
console.log(`label ${plan.label}`);
console.log(`rows ${rows.length}`);
for (const row of rows) console.log(`${row.sourceLabel} | ${row.network} | ${row.path} | ${row.accountName}`);
if (!rows.length) throw new Error(single ? `no row ${argv[1] || ''}` : 'no rows selected');

const { page } = await connectPage();
let failed = 0;
for (const row of rows) {
  const result = await importPublicRow(page, row);
  if (result.status === 'failed') failed += 1;
}
console.log(`done label=${plan.label} rows=${rows.length} failed=${failed}`);
process.exit(failed ? 1 : 0);
}
