import {
  clickVisible, copyWithSentinel, escapeToHome, fillVerifiedInput, isPasswordPromptVisible,
  isVisible, submitAppPassword, waitForVisible, waitUntil,
} from './common.mjs';
import { matchPathOption } from './rows.mjs';

async function visibleChainSearch(page) {
  const search = page.locator('[data-testid="nav-header-search-chain-selector-section-list-search-bar"]');
  const count = await search.count();
  for (let i = 0; i < count; i += 1) {
    if (await search.nth(i).isVisible().catch(() => false)) return search.nth(i);
  }
  return null;
}

export async function closeKeyExportLayers(page) {
  for (let i = 0; i < 4; i += 1) {
    if (await isVisible(page, 'nav-header-close')) {
      await clickVisible(page, 'nav-header-close');
      await waitUntil(page, async () => !(await isVisible(page, 'nav-header-close')), 1500);
      continue;
    }
    if (!(await isVisible(page, 'APP-Modal-Screen'))) return;
    await page.keyboard.press('Escape');
    await waitUntil(page, async () => !(await isVisible(page, 'APP-Modal-Screen')), 1500);
  }
}

export async function selectExportNetwork(page, row) {
  await clickVisible(page, 'network-selector-input-text');
  const input = await waitUntil(page, () => visibleChainSearch(page), 5000);
  if (!input) throw new Error('chain search box not visible');
  for (const query of row.chain.query) {
    await fillVerifiedInput(page, input, query, { label: 'export network search' });
    const clicked = await waitUntil(page, () => page.evaluate(({ chain, query: label }) => {
      const exact = [...document.querySelectorAll(`[data-testid="select-item-select-item-${chain}"], [data-testid="${chain}"]`)]
        .find((el) => el.getBoundingClientRect().width > 20 && el.getBoundingClientRect().height > 10);
      const named = [...document.querySelectorAll('[data-testid="chain-selector-handle-press-btn"]')]
        .find((el) => {
          const text = (el.innerText || '').trim().split('\n')[0].trim();
          return text === label && el.getBoundingClientRect().width > 20;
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
    }, { chain: row.chain.chain, query }), 1800);
    if (clicked) {
      const selectorClosed = await waitUntil(
        page,
        async () => !(await visibleChainSearch(page)),
        3000,
      );
      if (!selectorClosed) throw new Error('export network selector did not close');
      const selected = await waitUntil(page, async () => {
        const text = await page.locator('[data-testid="network-selector-input-text"]')
          .locator('visible=true')
          .first()
          .innerText()
          .then((value) => value.replace(/\s+/g, ' ').trim())
          .catch(() => '');
        const display = text.toLowerCase();
        return row.chain.query.some((item) => display.includes(item.toLowerCase()));
      }, 3000);
      if (!selected) throw new Error(`export network did not switch to ${row.network}`);
      return true;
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

export async function chooseExportPath(page, row) {
  if (row.path === 'N/A') return;
  await clickVisible(page, 'select-trigger');
  const option = await waitUntil(page, async () => {
    const options = await exportPathOptions(page);
    return options ? matchPathOption(row.path, options) : null;
  }, 3000);
  if (!option) {
    const options = await exportPathOptions(page) || [];
    throw new Error(`${row.network} export path ${row.path} not found: ${options.map((item) => item.text).join(' / ')}`);
  }
  await page.locator(`[data-testid="${option.id}"]`).locator('visible=true').last().click({ force: true });
  const closed = await waitUntil(page, async () => {
    const options = await exportPathOptions(page);
    return !options || !matchPathOption(row.path, options);
  }, 3000);
  if (!closed) throw new Error(`${row.network} export path menu did not close`);
}

export async function openAccountMenu(page, accountName) {
  const editId = `account-item-edit-button-${accountName}`;
  await escapeToHome(page);
  const trigger = page.locator('[data-testid="account-name"]').locator('visible=true').first();
  await trigger.click({ timeout: 5000 });
  const edit = await waitForVisible(page, editId, 5000);
  await edit.scrollIntoViewIfNeeded();
  await edit.click({ timeout: 5000 });
  await waitForVisible(page, 'TMPopover-ScrollView', 3000);
}

export async function openKeyExport(page, accountName, kind) {
  await openAccountMenu(page, accountName);
  const popoverId = `popover-export-${kind}-key-${accountName}`;
  await clickVisible(page, popoverId, 5000);
  await waitForVisible(page, 'network-selector-input-text', 5000);
}

async function confirmPrivateKeyCopy(page) {
  const ready = await waitUntil(page, async () => {
    if (await isPasswordPromptVisible(page)) return 'password';
    if (await isVisible(page, 'private-key-copy-check')) return 'check';
    return false;
  }, 8000);
  if (ready === 'password') {
    await submitAppPassword(page);
    const checked = await waitUntil(page, () => isVisible(page, 'private-key-copy-check'), 5000);
    if (!checked) throw new Error('private key copy confirmation missing');
  } else if (!ready) {
    throw new Error('private key copy confirmation missing');
  }
  await clickVisible(page, 'private-key-copy-check');
  if (await isPasswordPromptVisible(page)) await submitAppPassword(page);
  await clickVisible(page, 'private-key-copy-confirm');
  await waitUntil(
    page,
    async () => !(await isVisible(page, 'private-key-copy-confirm')),
    3000,
  ).catch(() => {});
  return true;
}

export async function copyPrivateKey(page, row, options = {}) {
  const summary = options.summary !== false;
  const copy = await copyWithSentinel(page, async () => {
    await clickVisible(page, 'account-key-copy-btn');
    return confirmPrivateKeyCopy(page);
  }, 5000);
  if (summary) console.log(row.label, row.network, row.path, copy.status);
  return copy;
}

export async function copyPublicKey(page, row, options = {}) {
  const summary = options.summary !== false;
  const copy = await copyWithSentinel(page, async () => {
    await clickVisible(page, 'account-key-copy-btn');
    const prompted = await waitUntil(page, () => isPasswordPromptVisible(page), 4000);
    if (!prompted) throw new Error(`${row.network} public key copy did not ask for the app password`);
    if (!await submitAppPassword(page)) throw new Error('public key password dialog missing');
    return true;
  }, 5000);
  if (summary) console.log(row.label, row.network, row.path, copy.status);
  return copy;
}
