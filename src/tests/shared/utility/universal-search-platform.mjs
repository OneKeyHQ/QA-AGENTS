import { readFileSync } from 'node:fs';
import { assertTargetPage } from '../../helpers/platform-session.mjs';
import { getWalletPassword } from '../../helpers/runtime-config.mjs';

const elements = JSON.parse(readFileSync(new URL('../../../../shared/ui-semantic-map.json', import.meta.url), 'utf8')).elements;
const lockSelector = elements['global.unlock-screen'].primary;
const passwordSelector = elements['security.password.input'].primary;
const outsideLockPassword = `:is(${passwordSelector}, input[type="password"]):not(${lockSelector} *)`;
const approvalSelectors = [
  'wallet.sig-confirm-tx-page',
  'wallet.sig-confirm-msg-page',
  'wallet.sig-confirm-msg-dapp-page',
  'wallet.sig-confirm-loading',
  'wallet.sig-confirm-task-queue',
  'wallet.signature-confirm-btn',
  'browser.dapp-connection-request-layout',
  'global.one-key-auth-handle-confirm-btn',
].map(key => elements[key].primary).join(', ');
const approvalRoute = /(?:^|\/)(?:signature-?confirm(?:-?modal)?|dapp-?connection(?:-?modal)?|(?:batch-?)?tx-?confirm(?:-?from-?dapp)?|message-?confirm(?:-?from-?dapp)?)(?:\/|$)/i;

function blockedSearch(message) {
  return Object.assign(new Error(message), { fatalRestore: true });
}

export async function assertNoSearchApproval(page) {
  const url = new URL(page.url());
  const route = `${url.pathname}/${url.hash.slice(1).split('?')[0]}`;
  if (approvalRoute.test(decodeURIComponent(route))
    || await page.locator(approvalSelectors).filter({ visible: true }).count()) {
    throw blockedSearch('Universal Search blocked by a pending approval');
  }
  if (await page.locator(outsideLockPassword).filter({ visible: true }).count()) {
    throw blockedSearch('Universal Search blocked by a password prompt outside the wallet lock screen');
  }
}

export async function unlockSearchWalletIfNeeded(page, readPassword = getWalletPassword) {
  await assertNoSearchApproval(page);
  const lock = page.locator(lockSelector).filter({ visible: true });
  const lockCount = await lock.count();
  if (!lockCount) return false;
  if (lockCount !== 1) throw blockedSearch('Universal Search could not identify one wallet lock screen');

  const input = lock.locator(passwordSelector).filter({ visible: true });
  await input.waitFor({ state: 'visible', timeout: 5000 });
  await assertNoSearchApproval(page);
  try {
    await input.fill(readPassword(), { timeout: 5000 });
  } catch {
    throw blockedSearch('Universal Search could not fill the wallet lock screen password field');
  }
  await assertNoSearchApproval(page);
  const submit = lock.locator(elements['security.password.verifying'].primary).filter({ visible: true });
  await submit.click({ timeout: 5000 });
  await lock.waitFor({ state: 'hidden', timeout: 12000 });
  await assertNoSearchApproval(page);
  return true;
}

function visibleOutsideModal(page, key) {
  const selector = elements[key].primary;
  const modal = elements['global.modal.container'].primary;
  return page.locator(`${selector}:not(${modal} *)`).filter({ visible: true });
}

export async function openUniversalSearchTrigger(page, platform) {
  if (platform) assertTargetPage(page, platform);
  // The registered button covers both the compact icon and the input overlay.
  const button = visibleOutsideModal(page, 'global.home-header-search-btn');
  const input = visibleOutsideModal(page, 'wallet.home.search');
  await button.or(input).first().waitFor({ state: 'visible', timeout: 5000 });
  const trigger = await button.count() ? button : input;
  await assertNoSearchApproval(page);
  await trigger.click({ timeout: 5000 });
}

export async function resetUniversalSearchHome(page, platform) {
  assertTargetPage(page, platform);
  await assertNoSearchApproval(page);
  const url = new URL(page.url());
  if (platform === 'web') {
    if (!/^\/market\/?$/.test(url.pathname)) {
      await page.goto(new URL('/market', url).href, { waitUntil: 'domcontentloaded' });
    }
    assertTargetPage(page, platform);
    return;
  }

  if (await visibleOutsideModal(page, 'wallet.home-more-button').count()) return;
  if (platform === 'extension') {
    const home = new URL('/ui-expand-tab.html', url).href;
    if (url.href !== home) await page.goto(home, { waitUntil: 'domcontentloaded' });
  } else {
    const wallet = visibleOutsideModal(page, 'global.sidebar.home');
    await wallet.click({ timeout: 5000 });
  }
  assertTargetPage(page, platform);
}
