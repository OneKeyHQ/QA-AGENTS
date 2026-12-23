import { spawn } from 'node:child_process';
import {
  clearClipboard, clickVisible, connectPage, escapeToHome, isVisible, selectedCases,
  typeIntoVisible, walletPassword,
} from './common.mjs';

function pbcopy(text) {
  return new Promise((resolve, reject) => {
    const child = spawn('pbcopy');
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pbcopy ${code}`))));
    child.stdin.end(text);
  });
}

async function unlockIfNeeded(page, sleep) {
  const text = await page.locator('body').innerText().catch(() => '');
  if (!text.includes('欢迎回来') && !text.includes('忘记密码')) return;
  const input = page.locator('[data-testid="password-input"], input[type="password"]').locator('visible=true').first();
  await typeIntoVisible(page, input, walletPassword());
  if (await isVisible(page, 'verifying-password')) await clickVisible(page, 'verifying-password');
  else await page.keyboard.press('Enter');
  await sleep(1200);
  console.log('unlocked');
}

async function phraseBoxCount(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid^="phrase-input-index"]')]
    .filter((el) => el.getBoundingClientRect().width > 0).length);
}

async function ensureLength(page, sleep, n) {
  if (await phraseBoxCount(page) === n) return;
  const selectId = await isVisible(page, 'onboarding-handle-change-phrase-length-select')
    ? 'onboarding-handle-change-phrase-length-select'
    : 'phrase-length';
  await clickVisible(page, selectId);
  await sleep(400);
  await page.getByText(`${n} 个单词`, { exact: false }).locator('visible=true').last().click();
  console.log('length', n);
  await sleep(400);
}

async function fillPhrase(page, sleep, phrase) {
  const words = phrase.split(' ');
  await ensureLength(page, sleep, words.length);
  const clear = page.getByText('清除', { exact: true }).locator('visible=true').first();
  if (await clear.isVisible().catch(() => false)) {
    await clear.click();
    await sleep(300);
  }
  await pbcopy(phrase);
  const first = page.locator('[data-testid="phrase-input-index0"]').locator('visible=true').first();
  try {
    await first.click();
    await page.keyboard.press('Meta+v');
  } finally {
    clearClipboard();
  }
  await sleep(800);
  for (let i = 0; i < words.length; i += 1) {
    const el = page.locator(`[data-testid="phrase-input-index${i}"]`).first();
    await el.click();
    await sleep(40);
    const value = await el.inputValue();
    if (value !== words[i]) throw new Error(`phrase mismatch at ${i + 1} for ${words.length}`);
  }
  console.log('phraseMatch', words.length);
}

async function passPasswordIfPresent(page, sleep) {
  const pwd = page.locator('[data-testid="password"]').locator('visible=true').first();
  if (!(await pwd.isVisible().catch(() => false))) return;
  const password = walletPassword();
  await typeIntoVisible(page, pwd, password);
  const confirm = page.locator('[data-testid="confirm-password"]').locator('visible=true').first();
  await typeIntoVisible(page, confirm, password);
  await clickVisible(page, 'set-password');
  await sleep(800);
  console.log('password set');
}

async function openImport(page, sleep) {
  if (await isVisible(page, 'phrase-input-index0')) return;
  if (await isVisible(page, 'empty-wallet-create-button')) {
    await clickVisible(page, 'empty-wallet-create-button');
    await sleep(700);
  }
  if (await isVisible(page, 'onboarding-import-wallet-button') && !(await isVisible(page, 'add-wallet'))) {
    await clickVisible(page, 'onboarding-import-wallet-button');
  } else {
    if (!(await isVisible(page, 'add-wallet'))) {
      const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
      await clickVisible(page, trigger);
      await sleep(500);
    }
    await clickVisible(page, 'add-wallet');
    await sleep(500);
    await clickVisible(page, 'onboarding-import-wallet-button');
  }
  await sleep(500);
  await clickVisible(page, 'onboarding-create-or-import-wallet-option-phraseOrPrivateKey-btn');
  await sleep(600);
  await passPasswordIfPresent(page, sleep);
  if (!(await isVisible(page, 'phrase-input-index0'))) throw new Error('phrase page did not open');
}

async function waitForEnterWallet(page, sleep) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')) return 'enter';
    if (await isVisible(page, 'onboarding-finalize-setup-retry-btn')) return 'retry';
    if (await isVisible(page, 'onboarding-check-and-update-skip-step-btn')) return 'skip-step';
    const text = await page.locator('body').innerText().catch(() => '');
    if (/已存在|已经导入|重复/.test(text) && !/正在生成/.test(text)) return 'exists';
    if (/无效|不正确|格式错误/.test(text)) return 'invalid';
    if (text.includes('跳过') && /邀请|推荐码/.test(text)) return 'invite';
    await sleep(500);
  }
  return 'timeout';
}

async function skipInvite(page, sleep) {
  const invite = page.getByText('跳过', { exact: true }).locator('visible=true').first();
  if (!(await invite.isVisible().catch(() => false))) return;
  await invite.click();
  console.log('skipped invite');
  await sleep(500);
}

async function renameWallet(page, sleep, label) {
  await clickVisible(page, 'account-name');
  await sleep(500);
  await clickVisible(page, 'account-manager-wallet-rename-button');
  await sleep(400);
  const input = page.locator('[data-testid="account-manager-wallet-rename-input"]').locator('visible=true').first();
  await input.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await input.pressSequentially(label, { delay: 40 });
  await clickVisible(page, 'account-manager-wallet-rename-confirm');
  await sleep(600);
  await escapeToHome(page);
}

async function walletNameVisible(page, sleep, label) {
  if (!(await isVisible(page, 'account-name')) && !(await isVisible(page, 'AccountSelectorTriggerBase'))) return false;
  const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
  await clickVisible(page, trigger);
  await sleep(500);
  const found = await page.evaluate((name) => [...document.querySelectorAll('div, span')].some((el) => {
    const text = (el.innerText || '').trim();
    const r = el.getBoundingClientRect();
    return text === name && r.x < 420 && r.width > 8 && r.width < 160 && r.height > 0 && r.height < 48;
  }), label);
  await page.keyboard.press('Escape');
  await sleep(300);
  return found;
}

export async function runImport(page, cases) {
  const sleep = (ms) => page.waitForTimeout(ms);
  await escapeToHome(page);
  await unlockIfNeeded(page, sleep);
  const results = [];
  for (const item of cases) {
    if (await walletNameVisible(page, sleep, item.name)) {
      console.log('skip import', item.label, 'name-exists');
      results.push({ label: item.label, status: 'name-exists', identityVerified: false });
      continue;
    }
    console.log('start import', item.label);
    await openImport(page, sleep);
    await fillPhrase(page, sleep, item.phrase);
    await clickVisible(page, 'onboarding-import-phrase-confirm-btn');
    let state = await waitForEnterWallet(page, sleep);
    console.log('afterConfirm', item.label, state);
    if (state === 'retry') {
      await clickVisible(page, 'onboarding-finalize-setup-retry-btn');
      state = await waitForEnterWallet(page, sleep);
    }
    if (state === 'skip-step') {
      await clickVisible(page, 'onboarding-check-and-update-skip-step-btn');
      state = await waitForEnterWallet(page, sleep);
    }
    if (state === 'invite') {
      await skipInvite(page, sleep);
      state = await waitForEnterWallet(page, sleep);
    }
    if (state !== 'enter') {
      results.push({ label: item.label, status: state });
      await page.keyboard.press('Escape');
      await sleep(400);
      continue;
    }
    await clickVisible(page, 'onboarding-finalize-setup-enter-wallet-btn');
    const entered = Date.now() + 15000;
    while (Date.now() < entered && await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')) {
      await clickVisible(page, 'onboarding-finalize-setup-enter-wallet-btn');
      await sleep(600);
    }
    await skipInvite(page, sleep);
    await renameWallet(page, sleep, item.name);
    results.push({ label: item.label, status: 'imported', identityVerified: true });
    console.log('imported', item.label);
  }
  return results;
}

if (process.argv[1]?.endsWith('01-import.mjs')) {
  const { page } = await connectPage();
  try {
    const results = await runImport(page, selectedCases());
    console.log('RESULT', JSON.stringify(results));
  } catch (error) {
    console.log('FATAL', error.stack || error.message);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}
