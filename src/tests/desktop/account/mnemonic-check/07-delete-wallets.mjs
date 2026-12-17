// 回放删除钱包。按已确认录制移除 12、15、18、21、24，不移除其他钱包。
// 每个钱包：账户选择器 → wallet-item-edit-button-{名称} → 移除钱包 → 勾选「我已经写下了助记词」→ 移除。
// 录制没有密码步骤。只有密码框真正出现时才提交 App 密码。
// 用法：node 07-delete-wallets.mjs [12 15 18 21 24]
import { fileURLToPath } from 'node:url';
import {
  clickVisible, connectPage, escapeToHome, isVisible, walletPassword,
} from './common.mjs';

async function visibleLocator(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`);
  const count = await loc.count();
  for (let i = 0; i < count; i += 1) {
    const item = loc.nth(i);
    if (await item.isVisible().catch(() => false)) return item;
  }
  return null;
}

async function submitPasswordIfVisible(page) {
  const password = await visibleLocator(page, 'password-input');
  if (!password) return false;
  const box = await password.boundingBox();
  if (!box) throw new Error('password box missing');
  const secret = walletPassword();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await password.pressSequentially(secret, { delay: 40 });
  let typed = await password.inputValue().catch(() => '');
  if (typed.length !== secret.length) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await password.pressSequentially(secret, { delay: 40 });
    typed = await password.inputValue().catch(() => '');
  }
  if (typed.length !== secret.length) throw new Error('password not entered');
  await clickVisible(page, 'verifying-password');
  await page.waitForTimeout(700);
  if (await isVisible(page, 'password-input')) throw new Error('password dialog still open');
  console.log('password submitted');
  return true;
}

async function walletStillListed(page, label) {
  return page.evaluate((name) => {
    const edit = document.querySelector(`[data-testid="wallet-item-edit-button-${name}"]`);
    if (edit && edit.getBoundingClientRect().width > 0) return true;
    return [...document.querySelectorAll('[data-testid^="wallet-hd-"]')].some((el) => {
      const text = (el.innerText || '').trim().split('\n')[0].trim();
      const rect = el.getBoundingClientRect();
      return text === name && rect.width > 40 && rect.height > 0;
    });
  }, label);
}

async function openWalletList(page) {
  if (await isVisible(page, 'wallet-item-edit-button-12')
    || await isVisible(page, 'wallet-item-edit-button-15')
    || await isVisible(page, 'wallet-item-edit-button-18')
    || await isVisible(page, 'wallet-item-edit-button-21')
    || await isVisible(page, 'wallet-item-edit-button-24')) return;
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(500);
}

async function removeWallet(page, label) {
  await openWalletList(page);
  const editId = `wallet-item-edit-button-${label}`;
  if (!await isVisible(page, editId)) throw new Error(`wallet ${label} edit button not visible`);
  await clickVisible(page, editId);
  await page.waitForTimeout(300);
  await clickVisible(page, 'account-manager-wallet-remove-button');
  await page.waitForTimeout(400);
  await submitPasswordIfVisible(page);
  await clickVisible(page, 'account-manager-is-confirm-disabled-checkbox');
  await page.waitForTimeout(250);
  await submitPasswordIfVisible(page);
  await clickVisible(page, 'account-manager-wallet-remove-confirm');
  await page.waitForTimeout(500);
  await submitPasswordIfVisible(page);

  for (let i = 0; i < 16; i += 1) {
    if (!await walletStillListed(page, label)) {
      console.log('removed', label);
      return;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`wallet ${label} still listed after remove`);
}

async function replay(labels) {
  const { page } = await connectPage();
  await escapeToHome(page);
  await clickVisible(page, 'account-name');
  await page.waitForTimeout(500);
  for (const label of labels) {
    await removeWallet(page, label);
  }
  if (await isVisible(page, 'app-modal-stacks-backdrop')) {
    await clickVisible(page, 'app-modal-stacks-backdrop');
  }
  console.log('done', labels.join(','));
  process.exit(0);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const labels = process.argv.slice(2).filter((item) => /^\d+$/.test(item));
  const targets = labels.length ? labels : ['12', '15', '18', '21', '24'];
  replay(targets).catch((error) => {
    console.log('FATAL', error.message);
    process.exit(1);
  });
}
