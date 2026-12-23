// 派生路径阶段只点击已有账户上的加号。不打开管理账户，不创建第 20 或第 50 个账户。
// 每条路径只切换一次，然后给本次钱包（12/15/18/21/24）的第 1、第 20、第 50 个账户创建地址。
import {
  ACCOUNTS, NETWORKS, clickVisible, connectPage, escapeToHome, focusWallet, modalOpen,
  ruleName, selectedCases, waitUntil, walletTitle,
} from './common.mjs';

async function selectNetwork(page, spec) {
  const current = await page.locator('[data-testid="account-network-trigger-button-text"]').locator('visible=true').first().innerText().catch(() => '');
  if (current.replace(/\s+/g, ' ').trim() === spec.query) return;
  await escapeToHome(page);
  const single = page.locator('[data-testid="account-network-trigger-button"]').locator('visible=true').first();
  if (await single.isVisible().catch(() => false)) await single.click({ force: true });
  else await clickVisible(page, 'all-networks-manager-trigger');
  await page.waitForTimeout(400);
  await clickVisible(page, 'chain-selector-unified-single-network-tab');
  await page.waitForTimeout(250);
  const input = page.locator('[data-testid="nav-header-search-chain-selector-search-bar"]').locator('visible=true').first();
  await input.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await input.pressSequentially(spec.query, { delay: 25 });
  await page.waitForTimeout(600);
  await page.locator(`[data-testid="${spec.chain}"]`).locator('visible=true').first().click();
  await page.waitForTimeout(600);
  console.log('network', spec.key);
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

async function readPathOptions(page) {
  const options = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="select-item-"]')]
    .filter((el) => el.closest('[data-onekey-overlay-layer="modal"]'))
    .filter((el) => el.getBoundingClientRect().width > 40 && (el.innerText || '').trim())
    .map((el) => ({ id: el.getAttribute('data-testid'), text: (el.innerText || '').replace(/\s+/g, ' ').trim() }))
    .filter((item) => item.id && !item.id.includes('account-derivation-network')));
  return options.length ? options : null;
}

async function pathOptions(page, row) {
  await openDerivation(page);
  await clickVisible(page, row);
  await page.waitForTimeout(400);
  const options = await waitUntil(page, () => readPathOptions(page));
  if (!options) throw new Error('path menu empty');
  return options;
}

async function choosePath(page, row, option) {
  const open = await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').count().catch(() => 0);
  if (!open) {
    await openDerivation(page);
    await clickVisible(page, row);
    await page.waitForTimeout(300);
  }
  await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').last().click({ force: true });
  await page.waitForTimeout(700);
}

async function fillPlus(page, label) {
  await escapeToHome(page);
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(500);
  if (!(await walletTitle(page, label))) throw new Error(`path stage left wallet ${label}`);
  const clicked = [];
  const clear = [];
  const missing = [];
  for (const account of ACCOUNTS) {
    const point = await page.evaluate((wanted) => {
      const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
      if (!item) return { kind: 'missing' };
      const text = (item.innerText || '').replace(/\s+/g, ' ');
      const button = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
      if (!text.includes('无地址') || !button || button.getBoundingClientRect().width === 0) return { kind: 'clear' };
      const r = button.getBoundingClientRect();
      return { kind: 'plus', x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, account);
    if (point.kind === 'missing') {
      missing.push(account);
      continue;
    }
    if (point.kind === 'clear') {
      clear.push(account);
      continue;
    }
    await page.evaluate((wanted) => {
      const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
      const button = item?.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
      button?.click();
    }, account);
    const gone = await page.waitForFunction((wanted) => {
      const item = [...document.querySelectorAll('[data-testid^="account-item-index-"]')]
        .find((el) => (el.innerText || '').includes(wanted) && el.getBoundingClientRect().width > 0);
      if (!item) return false;
      const button = item.querySelector('[data-testid="account-manager-plus-button-icon-btn"]');
      const visible = button && button.getBoundingClientRect().width > 0;
      return !(item.innerText || '').includes('无地址') || !visible;
    }, account, { timeout: 8000 }).then(() => true).catch(() => false);
    clicked.push(gone ? account : `${account}仍有加号`);
    await page.waitForTimeout(400);
  }
  if (await modalOpen(page)) await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return { clicked, clear, missing };
}

export async function runPaths(page, cases) {
  const results = [];
  console.log('path wallets', cases.map((item) => item.label).join(','));
  for (const spec of NETWORKS) {
    await selectNetwork(page, spec);
    const options = await pathOptions(page, spec.row);
    console.log('paths', spec.key, options.map((option) => ruleName(option.text)).join(' / '));
    for (const option of options) {
      const rule = ruleName(option.text);
      try {
        await choosePath(page, spec.row, option);
      } catch (error) {
        console.log('FAIL', spec.key, rule, error.message);
        results.push({ network: spec.key, path: rule, error: error.message });
        await escapeToHome(page);
        continue;
      }
      for (const item of cases) {
        try {
          await focusWallet(page, item.name);
          const filled = await fillPlus(page, item.label);
          console.log('done', item.label, spec.key, rule,
            `点击 ${filled.clicked.join(',') || '无'}；无加号 ${filled.clear.join(',') || '无'}；缺行 ${filled.missing.join(',') || '无'}`);
          results.push({ label: item.label, network: spec.key, path: rule, ...filled });
        } catch (error) {
          console.log('FAIL', item.label, spec.key, rule, error.message);
          results.push({ label: item.label, network: spec.key, path: rule, error: error.message });
          await escapeToHome(page);
        }
      }
    }
  }
  const last = cases.at(-1);
  if (last) {
    await focusWallet(page, last.name);
    console.log('paths left on', last.label, 'Account #1');
  }
  return results;
}

if (process.argv[1]?.endsWith('03-path-addresses.mjs')) {
  const { page } = await connectPage();
  try {
    const results = await runPaths(page, selectedCases());
    console.log('RESULT', JSON.stringify(results, null, 2));
    if (results.some((item) => item.error)) process.exitCode = 1;
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
