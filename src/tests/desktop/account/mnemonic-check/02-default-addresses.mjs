import {
  ACCOUNTS, clickVisible, connectPage, escapeToHome, focusWallet, ignoreWordLengthToast,
  fillVerifiedInput, isVisible, selectHomeNetwork, selectedCases, submitAppPassword,
  waitForVisible, waitUntil, walletTitle,
} from './common.mjs';
import { CHAINS } from './rows.mjs';

const POLKADOT_FAMILY_PATTERN = /astar|kusama|polkadot/i;

export function isPolkadotFamilyNetwork(network) {
  return POLKADOT_FAMILY_PATTERN.test(String(network || '').replace(/\s+/g, ' ').trim());
}

async function currentHomeNetwork(page) {
  return page.locator('[data-testid="account-network-trigger-button-text"]')
    .locator('visible=true')
    .first()
    .innerText()
    .then((text) => text.replace(/\s+/g, ' ').trim())
    .catch(() => '');
}

async function listAccounts(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
    .filter((el) => el.getBoundingClientRect().width > 0)
    .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()));
}

async function openWalletList(page, label) {
  await escapeToHome(page);
  await clickVisible(page, 'account-name');
  await waitUntil(
    page,
    async () => await walletTitle(page, label)
      || await page.locator('[data-testid^="account-item-index-"]').locator('visible=true').count().catch(() => 0) > 0,
    4000,
  );
  if (!(await walletTitle(page, label))) throw new Error(`account list left wallet ${label}`);
}

async function accountsPresent(page, label) {
  await openWalletList(page, label);
  const names = await listAccounts(page);
  await page.keyboard.press('Escape');
  await waitUntil(page, async () => (
    await page.locator('[data-testid^="account-item-index-"]').locator('visible=true').count().catch(() => 0)
  ) === 0, 2000);
  return {
    has20: names.some((name) => name.includes('Account #20')),
    has50: names.some((name) => name.includes('Account #50')),
  };
}

async function gotoPage(page, pageNo) {
  await clickVisible(page, 'batch-create-account-preview-page-number');
  const input = page.locator('[data-testid="batch-create-account-preview-page-number-input"]').locator('visible=true').first();
  const opened = await input.waitFor({ state: 'visible', timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (!opened) {
    const trigger = page.locator('[data-testid="batch-create-account-preview-page-number"]').locator('visible=true').first();
    await trigger.click({ force: true, timeout: 5000 });
    await input.waitFor({ state: 'visible', timeout: 5000 });
  }
  await fillVerifiedInput(page, input, String(pageNo), { label: 'batch page number' });
  await clickVisible(page, 'batch-create-account-preview-page-number-confirm-button');
  await waitUntil(page, () => page.locator('[data-testid="batch-create-account-preview-page-number-input"]').locator('visible=true').count().then((count) => count === 0), 2500).catch(() => {});
}

async function checkIndex(page, num) {
  const id = `batch-create-account-checkbox-${Number(num) - 1}`;
  const loc = page.locator(`[data-testid="${id}"]`).locator('visible=true').first();
  await loc.waitFor({ timeout: 5000 });
  const already = await loc.evaluate((el) => !el.innerHTML.includes('iconInverse'));
  if (!already) await loc.click({ position: { x: 10, y: 20 }, force: true });
  if (!already) {
    await waitUntil(page, () => loc.evaluate((el) => !el.innerHTML.includes('iconInverse')).catch(() => false), 2000);
  }
  console.log('checked index', num, already ? 'already' : 'now');
}

async function createMissingAccountsAttempt(page, label, present) {
  await openWalletList(page, label);
  await clickVisible(page, 'account-search-bar-add-button');
  await waitForVisible(page, 'batch-create-account-button-trigger');
  await clickVisible(page, 'batch-create-account-button-trigger');
  await waitUntil(
    page,
    () => page.locator('[data-testid^="batch-create-account-preview"]').locator('visible=true').count().catch(() => 0) > 0,
    5000,
  );
  if (!present.has20) {
    await gotoPage(page, 2);
    await checkIndex(page, 20);
  }
  if (!present.has50) {
    await gotoPage(page, 5);
    await checkIndex(page, 50);
  }
  const confirm = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
  await confirm.click({ force: true, timeout: 8000 });
  const created = Date.now() + 20000;
  let finished = false;
  while (Date.now() < created) {
    if (await ignoreWordLengthToast(page)) {
      throw new Error(`wallet ${label} cannot create accounts on ${await currentHomeNetwork(page)}`);
    }
    const added = await page.getByText('个地址已添加', { exact: false }).locator('visible=true').count().catch(() => 0);
    const done = page.locator('[data-testid="process-dialog-confirm-button"]').locator('visible=true').last();
    const footer = page.locator('[data-testid="page-footer-confirm"]').locator('visible=true').last();
    const footerText = await footer.innerText().catch(() => '');
    if (added && await done.count() && !footerText.includes('确认')) {
      await done.evaluate((el) => el.click());
      finished = true;
      break;
    }
    await page.waitForTimeout(75);
  }
  if (!finished && await isVisible(page, 'account-name')) finished = true;
  if (!finished) throw new Error(`${label} batch confirm did not finish`);
  console.log(label, 'confirmed missing accounts');
  await escapeToHome(page);
  const deadline = Date.now() + 20000;
  let ready = { has20: false, has50: false };
  while (Date.now() < deadline) {
    ready = await accountsPresent(page, label);
    if (ready.has20 && ready.has50) break;
    await page.waitForTimeout(75);
  }
  if (!ready.has20 || !ready.has50) throw new Error(`wallet ${label} still missing account 20 or 50`);
}

async function createMissingAccounts(page, label) {
  let present = await accountsPresent(page, label);
  if (present.has20 && present.has50) {
    console.log(label, 'accounts 20 and 50 already exist');
    return;
  }
  const selectedNetwork = await currentHomeNetwork(page);
  try {
    await createMissingAccountsAttempt(page, label, present);
  } catch (error) {
    if (!isPolkadotFamilyNetwork(selectedNetwork)) throw error;
    console.log(label, `batch account creation failed on ${selectedNetwork}; switching to ETH for initialization`);
    await escapeToHome(page);
    await ignoreWordLengthToast(page).catch(() => false);
    await selectHomeNetwork(page, CHAINS.ETH);
    const initNetwork = await currentHomeNetwork(page);
    if (!/ethereum|\beth\b/i.test(initNetwork)) {
      throw new Error(`ETH initialization network not selected: ${initNetwork || 'empty'}`);
    }
    present = await accountsPresent(page, label);
    if (present.has20 && present.has50) return;
    try {
      await createMissingAccountsAttempt(page, label, present);
    } catch (retryError) {
      throw new Error(
        `ETH initialization failed after ${selectedNetwork}: ${retryError.message || retryError}; `
        + `original: ${error.message || error}`,
      );
    }
  }
}

async function selectAccount(page, label, account) {
  await openWalletList(page, label);
  const point = await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
      .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: r.x + 90, y: r.y + r.height / 2 };
  }, account);
  if (!point) throw new Error(`${account} missing on wallet ${label}`);
  await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
      .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
    item?.scrollIntoView({ block: 'center' });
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
  }, account);
  const selected = await waitUntil(page, async () => {
    const header = await page.locator('[data-testid="account-name"]')
      .locator('visible=true')
      .first()
      .innerText()
      .catch(() => '');
    return header.includes(account) ? header : false;
  }, 3000);
  if (!selected) {
    const header = await page.locator('[data-testid="account-name"]')
      .locator('visible=true')
      .first()
      .innerText()
      .catch(() => '');
    throw new Error(`header stayed ${header.replace(/\s+/g, ' ').trim()}`);
  }
}

async function clearDoneDialog(page) {
  const done = page.locator('[data-testid="process-dialog-confirm-button"]').locator('visible=true').last();
  if (await done.count()) await done.evaluate((el) => el.click());
}

async function hasCreateAddressButton(page) {
  return page.evaluate(() => [...document.querySelectorAll('button, [role="button"], [data-testid="page-footer-confirm"]')]
    .some((el) => {
      const r = el.getBoundingClientRect();
      return /创建地址/.test((el.innerText || '').replace(/\s+/g, ' ').trim())
        && r.width > 40 && r.height > 20;
    }));
}

async function waitForAllNetworksReady(page) {
  return waitUntil(
    page,
    async () => await isVisible(page, 'chain-selector-all-networks-toggle-all-btn')
      || await hasCreateAddressButton(page),
    3000,
  );
}

async function openAllNetworks(page) {
  await clearDoneDialog(page);
  const trigger = page.locator('[data-testid="all-networks-manager-trigger"]').locator('visible=true').first();
  if (await trigger.count()) {
    const triggerText = (await trigger.innerText()).replace(/\s+/g, ' ').trim();
    if (!triggerText.startsWith('+')) return triggerText || 'present';
    await trigger.evaluate((node) => {
      const fire = (type) => node.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }));
      fire('pointerdown');
      node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      fire('pointerup');
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      node.click();
    });
    await waitForAllNetworksReady(page);
    return 'opened';
  }
  await clickVisible(page, 'account-network-trigger-button');
  const tab = await waitUntil(page, () => page.evaluate(() => {
    const hit = [...document.querySelectorAll('span, div, button')].find((el) => {
      const text = (el.innerText || '').trim();
      const r = el.getBoundingClientRect();
      return text === '所有网络'
        && r.width > 0
        && r.width <= 140
        && r.height < 48
        && r.y >= 40
        && r.y + r.height <= window.innerHeight - 40;
    });
    if (!hit) return null;
    const r = hit.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }), 3000);
  if (!tab) throw new Error('所有网络 tab missing');
  await page.mouse.click(tab.x, tab.y);
  await waitForAllNetworksReady(page);
  return 'opened';
}

async function createDefaultAddresses(page, label, account) {
  await selectAccount(page, label, account);
  const opened = await openAllNetworks(page);
  if (opened !== 'opened') {
    console.log(label, account, 'all-networks create entry not shown', opened);
    return;
  }
  let clicked = await clickByText(page, /创建地址/);
  if (!clicked) {
    const toggle = page.locator('[data-testid="chain-selector-all-networks-toggle-all-btn"]').locator('visible=true').first();
    const toggleText = (await toggle.innerText().catch(() => '')).trim();
    if (toggleText === '全选') await toggle.click({ force: true });
    else if (toggleText === '取消全选') {
      await toggle.click({ force: true });
      await waitUntil(
        page,
        async () => (await toggle.innerText().catch(() => '')).trim() === '全选',
        1500,
      );
      if (((await toggle.innerText().catch(() => '')) || '').trim() === '全选') await toggle.click({ force: true });
    }
    await waitUntil(
      page,
      async () => (await toggle.innerText().catch(() => '')).trim() !== '全选',
      1500,
    ).catch(() => {});
    clicked = await clickByText(page, /创建地址/);
  }
  if (!clicked) {
    await escapeToHome(page);
    console.log(label, account, 'no supported default address left to create');
    return;
  }
  const deadline = Date.now() + 15000;
  let skipped = false;
  while (Date.now() < deadline) {
    if (await ignoreWordLengthToast(page)) continue;
    if (await isVisible(page, 'password-input')) {
      await submitAppPassword(page);
      continue;
    }
    const skip = page.getByText('跳过 Monero', { exact: true }).locator('visible=true');
    if (await skip.count()) {
      await skip.first().click({ force: true });
      skipped = true;
      break;
    }
    await page.waitForTimeout(75);
  }
  console.log(label, account, skipped ? 'clicked create, skipped Monero' : 'clicked create');
}

async function clickByText(page, pattern) {
  const clicked = await page.evaluate((source) => {
    const re = new RegExp(source);
    const hit = [...document.querySelectorAll('button, [role="button"], [data-testid="page-footer-confirm"]')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const r = el.getBoundingClientRect();
      return re.test(text) && r.width > 40 && r.height > 20;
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
  }, pattern.source);
  if (!clicked) return false;
  return true;
}

export async function runDefault(page, cases) {
  const results = [];
  for (const item of cases) {
    console.log('start default', item.label);
    await focusWallet(page, item.name);
    await createMissingAccounts(page, item.label);
    for (const account of ACCOUNTS) {
      await createDefaultAddresses(page, item.label, account);
    }
    results.push({ label: item.label, status: 'default-ready' });
    console.log('default ready', item.label);
  }
  return results;
}

export async function runAccountIndexes(page, cases) {
  const results = [];
  for (const item of cases) {
    console.log('start account indexes', item.label);
    await focusWallet(page, item.name);
    await createMissingAccounts(page, item.label);
    results.push({ label: item.label, status: 'accounts-ready' });
    console.log('account indexes ready', item.label);
  }
  return results;
}

if (process.argv[1]?.endsWith('02-default-addresses.mjs')) {
  const { page } = await connectPage();
  try {
    const results = await runDefault(page, selectedCases());
    console.log('RESULT', JSON.stringify(results));
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
