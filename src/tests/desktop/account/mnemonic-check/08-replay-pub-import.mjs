// 每次执行都在脚本内重新随机抽一位助记词，不沿用上一次的位数。
// 导入该位数下公钥1 不是 N/A 的全部网络和派生规则。
// 范围是 BCH、DOGE、Neurai，以及 BTC、LTC 的每条派生规则。
// 导入页直接命名：多派生规则为「网络 派生规则」，例如 BTC Legacy；只有一条时用网络名称。
// 确认后按名称搜索。结果只保留一条且位于首位，在该行打开菜单，复制地址，再导出公钥。不滚动，不在导入后再重命名。
import {
  clickVisible, connectPage, copyWithSentinel, escapeToHome, evaluateCopiedValue,
  fillVerifiedInput, isVisible, waitForVisible, waitUntil,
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

async function mouseClickTestId(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`).locator('visible=true').last();
  await loc.waitFor({ timeout: 8000 });
  await loc.scrollIntoViewIfNeeded();
  await loc.click({ timeout: 5000 });
}

async function clickExact(page, exact) {
  const target = page.getByText(exact, { exact: true }).locator('visible=true').last();
  if (await target.count()) {
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 5000 });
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
}

async function clickMenuText(page, exact) {
  const popover = page.locator('[data-testid="TMPopover-ScrollView"]').locator('visible=true').last();
  const target = popover.getByText(exact, { exact: true }).last();
  if (!await target.count()) throw new Error(`text not visible ${exact}`);
  await target.click({ timeout: 5000 });
}

async function replaceInput(page, locator, value, options = {}) {
  return fillVerifiedInput(page, locator, value, { label: 'input', ...options });
}

async function accountName(page) {
  const loc = page.locator('[data-testid="account-name"]').locator('visible=true').first();
  return (await loc.innerText()).replace(/\s+/g, ' ').trim();
}

async function waitForImportEntry(page) {
  const entry = await waitUntil(page, async () => {
    if (await isVisible(page, 'onboarding-import-wallet-button')) return 'import';
    if (await isVisible(page, 'account-name')) return 'account';
    if (await isVisible(page, 'empty-wallet-create-button')) return 'empty';
    return false;
  }, 15000);
  if (!entry) throw new Error('import entry missing');
  return entry;
}

async function openWatchImport(page) {
  await escapeToHome(page);
  if (await isVisible(page, 'account-selector-accountList')) {
    await page.keyboard.press('Escape');
    await waitUntil(page, async () => !(await isVisible(page, 'account-selector-accountList')), 2000);
  }
  const entry = await waitForImportEntry(page);
  if (entry === 'account') {
    await clickVisible(page, 'account-name');
    await waitForVisible(page, 'add-wallet');
    await clickVisible(page, 'add-wallet');
  } else if (entry === 'empty') {
    await clickVisible(page, 'empty-wallet-create-button');
  }
  await waitForVisible(page, 'onboarding-import-wallet-button');
  await clickVisible(page, 'onboarding-import-wallet-button');
  await waitForVisible(page, 'select-item-onboarding-create-or-import-wallet-option-watch-btn');
  await clickVisible(page, 'select-item-onboarding-create-or-import-wallet-option-watch-btn');
  await waitForVisible(page, 'network-selector-input-text');
}

async function chooseNetwork(page, row) {
  const query = uiName(row.network);
  const networkTrigger = await waitForVisible(page, 'network-selector-input-text', 5000);
  await networkTrigger.click({ timeout: 5000 });
  const input = await waitForVisible(page, 'nav-header-search-chain-selector-section-list-search-bar', 8000);
  await replaceInput(page, input, query.toLowerCase());
  const chain = CHAINS[row.network]?.chain;
  const candidates = [`select-item-select-item-${chain}`, `select-item-${chain}`].filter(Boolean);
  let picked = false;
  for (const testid of candidates) {
    if (await waitUntil(page, () => isVisible(page, testid), 1200)) {
      await mouseClickTestId(page, testid);
      picked = true;
      break;
    }
  }
  if (!picked) await clickExact(page, query);
  const selectorClosed = await waitUntil(
    page,
    async () => !(await isVisible(page, 'nav-header-search-chain-selector-section-list-search-bar')),
    4000,
  );
  if (!selectorClosed) throw new Error('network selector did not close');
  const shown = await waitUntil(page, async () => {
    const text = await page.locator('[data-testid="network-selector-input-text"]')
      .locator('visible=true')
      .first()
      .innerText()
      .catch(() => '');
    const normalized = text.replace(/\s+/g, ' ').trim();
    return normalized.includes(query) ? normalized : false;
  }, 3000);
  if (!shown) {
    const actual = await page.locator('[data-testid="network-selector-input-text"]')
      .locator('visible=true')
      .first()
      .innerText()
      .catch(() => '');
    throw new Error(`network not applied: ${actual.trim()}`);
  }
  console.log('network', shown);
}

async function choosePath(page, path) {
  if (!path || path === 'N/A') return;
  const triggerVisible = await waitUntil(page, () => isVisible(page, 'derive-type-input'), 8000);
  if (!triggerVisible) {
    const visible = await page.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 20 && rect.height > 12 && rect.top > 60 && rect.top < window.innerHeight;
    }).slice(0, 25).map((el) => el.getAttribute('data-testid')).join(','));
    throw new Error(`path selector missing for ${path}: ${visible}`);
  }
  await mouseClickTestId(page, 'derive-type-input');
  const readOptions = () => page.evaluate(() => {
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
  const options = await waitUntil(
    page,
    () => readOptions().then((items) => (items.length ? items : null)),
    3000,
  ) || [];
  const chosen = matchPathOption(path, options);
  if (!chosen) throw new Error(`path ${path} missing: ${options.map((item) => item.text).join(' | ')}`);
  await page.mouse.click(chosen.x, chosen.y);
  console.log('path', path);
}

async function waitForNamedAccount(page, name, ui) {
  let last = '';
  let lastNetwork = '';
  let stable = 0;
  const settled = await waitUntil(page, async () => {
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
      if (stable >= 3) return current;
    } else {
      stable = 0;
    }
    last = current;
    lastNetwork = networkText;
    return false;
  }, 10000);
  return {
    settled,
    last: last || 'none',
    lastNetwork: lastNetwork || 'none',
  };
}

async function showSingleSearchResult(page, name, address) {
  await escapeToHome(page);
  const trigger = page.locator('[data-testid="account-name"]').locator('visible=true').first();
  await trigger.click({ timeout: 5000 });
  const input = await waitForVisible(
    page,
    page.locator('[data-testid="account-selector-accountList"] input[placeholder="搜索"]').locator('visible=true').first(),
    8000,
  );
  await replaceInput(page, input, name);
  const tail = address.slice(-4);
  let last = null;
  const result = await waitUntil(page, async () => {
    last = await page.evaluate(({ wanted, addressTail }) => {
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
    return last.count === 1 && last.matches === 1 && last.first ? last : false;
  }, 4000);
  if (!result) {
    throw new Error(`search result rows ${last?.count ?? 0} matches ${last?.matches ?? 0} first ${last?.first ?? false}`);
  }
  console.log('searched', name);
}

async function selectExistingAccount(page, name, address, ui) {
  await showSingleSearchResult(page, name, address);
  const tail = address.slice(-4);
  const point = await page.evaluate(({ wanted, addressTail }) => {
    const row = [...document.querySelectorAll('[data-testid^="account-item-index-"]')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return rect.width > 100
        && rect.height > 24
        && rect.top >= 0
        && rect.bottom <= window.innerHeight
        && text.startsWith(wanted)
        && text.includes(addressTail);
    });
    if (!row) return null;
    const rect = row.getBoundingClientRect();
    return { x: rect.x + 48, y: rect.y + rect.height / 2 };
  }, { wanted: name, addressTail: tail });
  if (!point) throw new Error(`existing account row missing for ${name}`);
  await page.mouse.click(point.x, point.y);
  const selected = await waitUntil(page, async () => {
    const current = await accountName(page).catch(() => '');
    const networkText = await page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-testid="account-network-trigger-button-text"]')].find((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 20 && rect.top >= 0 && rect.top < 160;
      });
      return (el?.innerText || '').replace(/\s+/g, ' ').trim();
    });
    return current === name && networkText === ui;
  }, 4000);
  if (!selected) throw new Error(`existing account did not open for ${name}`);
}

async function openNamedMenu(page, name, address) {
  await showSingleSearchResult(page, name, address);
  const edit = await waitForVisible(page, `account-item-edit-button-${name}`, 5000);
  await edit.scrollIntoViewIfNeeded();
  await edit.click({ timeout: 5000 });
  await waitForVisible(page, 'TMPopover-ScrollView', 3000);
}

async function copyAddress(page, address) {
  const name = await accountName(page);
  await openNamedMenu(page, name, address);
  let copy;
  try {
    copy = await copyWithSentinel(page, async () => {
      await clickMenuText(page, '复制地址');
      return true;
    }, 4000);
  } finally {
    if (await isVisible(page, 'TMPopover-ScrollView')) {
      await page.keyboard.press('Escape');
      await waitUntil(page, async () => !(await isVisible(page, 'TMPopover-ScrollView')), 1000);
    }
  }
  return copy;
}

async function exportPublicKey(page, address) {
  const name = await accountName(page);
  await openNamedMenu(page, name, address);
  const popover = await waitForVisible(page, `popover-export-public-key-${name}`, 5000);
  await popover.click({ timeout: 5000 });
  await waitForVisible(page, 'account-key-copy-btn');
  let copy;
  try {
    copy = await copyWithSentinel(page, async () => {
      await clickVisible(page, 'account-key-copy-btn');
      return true;
    }, 4000);
  } finally {
    if (await isVisible(page, 'nav-header-close')) {
      await clickVisible(page, 'nav-header-close').catch(() => {});
      await waitUntil(page, async () => !(await isVisible(page, 'nav-header-close')), 1500).catch(() => {});
    }
  }
  return copy;
}

function report(kind, result) {
  console.log(kind, result.status);
  return result.ok;
}

function checkLine(label, result) {
  return `${label} ${result.status}`;
}

async function confirmWatch(page) {
  await waitUntil(
    page,
    async () => await page.locator('[data-onekey-overlay-layer="toast"]')
      .locator('visible=true')
      .count()
      .then((count) => count === 0)
      .catch(() => true),
    8000,
  );
  const enabled = await waitUntil(
    page,
    async () => {
      if (!(await isVisible(page, 'page-footer-confirm'))) return false;
      const button = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
      const ariaDisabled = await button
        .getAttribute('aria-disabled', { timeout: 1000 })
        .catch(() => 'true');
      return ariaDisabled === 'false';
    },
    8000,
  );
  if (!enabled) throw new Error('confirm stayed disabled');
  const button = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
  await button.click({ timeout: 5000 });
}

async function waitForKeyReady(page) {
  const ready = await waitUntil(page, async () => {
    if (!(await isVisible(page, 'page-footer-confirm'))) return false;
    const button = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
    return button
      .getAttribute('aria-disabled', { timeout: 1000 })
      .then((value) => value === 'false')
      .catch(() => false);
  }, 8000);
  if (!ready) throw new Error('public key did not finish deriving');
}

async function importOne(page, row) {
  const ui = uiName(row.network);
  console.log('import', row.sourceLabel, row.accountName);
  await openWatchImport(page);
  await chooseNetwork(page, row);
  const publicTab = await waitForVisible(page, 'import-address-publicKey', 5000);
  await publicTab.click({ timeout: 5000 });
  const keyInput = await waitForVisible(page, 'import-address-input', 8000);
  await replaceInput(page, keyInput, row.pub, { preferTyping: true });
  await waitForKeyReady(page);
  await choosePath(page, row.path);
  await waitForKeyReady(page);
  const nameInput = await waitForVisible(page, 'onboarding-input', 8000);
  await replaceInput(page, nameInput, row.accountName, { preferTyping: true });
  let confirmError = null;
  try {
    await confirmWatch(page);
  } catch (error) {
    confirmError = error;
  }
  const settled = confirmError
    ? { settled: null, last: 'not-submitted', lastNetwork: 'not-submitted' }
    : await waitForNamedAccount(page, row.accountName, ui);
  if (!settled.settled) {
    await escapeToHome(page);
    try {
      await selectExistingAccount(page, row.accountName, row.address1, ui);
    } catch (error) {
      if (confirmError) throw confirmError;
      throw new Error(
        `imported account not settled for ${row.accountName}; `
        + `last ${settled.last} / ${settled.lastNetwork}; ${error.message}`,
      );
    }
  }
  const addressResult = evaluateCopiedValue(await copyAddress(page, row.address1), row.address1);
  const addressOk = report('address', addressResult);
  if (!addressOk) return { ok: false, detail: checkLine('地址', addressResult) };
  const pubResult = evaluateCopiedValue(await exportPublicKey(page, row.address1), row.pub);
  const pubOk = report('public', pubResult);
  return {
    ok: addressOk && pubOk,
    detail: [checkLine('地址', addressResult), checkLine('公钥', pubResult)].join('；'),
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
const plan = buildPubPlan(
  single && /^\d+$/.test(argv[2] || '')
    ? argv[2]
    : /^\d+$/.test(argv[0] || '')
      ? argv[0]
      : process.env.MNEMONIC_CHECK_SAMPLE,
);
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
