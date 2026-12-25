import { spawn } from 'node:child_process';
import {
  clearClipboard, clickVisible, connectPage, escapeToHome, fillVerifiedInput, isVisible,
  selectedCases, typeIntoVisible, waitForGone, waitForVisible, waitUntil, walletPassword,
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
  await waitUntil(page, async () => {
    const current = await page.locator('body').innerText().catch(() => '');
    return !current.includes('欢迎回来') && !current.includes('忘记密码');
  }, 4000);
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
  await waitForVisible(page, selectId);
  await waitUntil(
    page,
    () => page.getByText(`${n} 个单词`, { exact: false }).locator('visible=true').count(),
    2000,
  );
  await page.getByText(`${n} 个单词`, { exact: false }).locator('visible=true').last().click();
  console.log('length', n);
  await waitUntil(page, async () => await phraseBoxCount(page) === n, 4000);
}

async function fillPhrase(page, sleep, phrase) {
  const words = phrase.split(' ');
  await ensureLength(page, sleep, words.length);
  const clear = page.getByText('清除', { exact: true }).locator('visible=true').first();
  if (await clear.isVisible().catch(() => false)) {
    await clear.click();
    await waitUntil(page, async () => {
      const count = await phraseBoxCount(page);
      const values = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="phrase-input-index"]')]
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => el.value || ''));
      return count === words.length && values.every((value) => !value);
    }, 2000).catch(() => {});
  }
  await pbcopy(phrase);
  const first = page.locator('[data-testid="phrase-input-index0"]').locator('visible=true').first();
  try {
    await first.click();
    await page.keyboard.press('Meta+v');
  } finally {
    clearClipboard();
  }
  const pasted = await waitUntil(page, () => page.evaluate((expected) => {
    const inputs = [...document.querySelectorAll('[data-testid^="phrase-input-index"]')].filter((el) => el.getBoundingClientRect().width > 0);
    return inputs.length === expected.length && inputs.every((el) => Boolean(el.value));
  }, words), 4000);
  if (!pasted) throw new Error(`phrase did not populate for ${words.length}`);
  for (let i = 0; i < words.length; i += 1) {
    const el = page.locator(`[data-testid="phrase-input-index${i}"]`).first();
    await el.click();
    const matched = await waitUntil(
      page,
      () => el.inputValue().then((value) => value === words[i]).catch(() => false),
      750,
    );
    if (!matched) throw new Error(`phrase mismatch at ${i + 1} for ${words.length}`);
  }
  console.log('phraseMatch', words.length);
}

async function passPasswordIfPresent(page, sleep) {
  const pwd = page.locator('[data-testid="password"]').locator('visible=true').first();
  if (!(await pwd.isVisible().catch(() => false))) return;

  const touchId = page.locator('[data-testid="biology-auth-switch"]').locator('visible=true').first();
  if (await touchId.count().catch(() => 0)
    && await touchId.getAttribute('aria-checked').catch(() => null) === 'true') {
    await touchId.click({ force: true });
    const disabled = await waitUntil(
      page,
      async () => await touchId.getAttribute('aria-checked').catch(() => null) !== 'true',
      2000,
    );
    if (!disabled) throw new Error('touch id switch stayed enabled');
    console.log('touch id disabled');
  }

  const password = walletPassword();
  await typeIntoVisible(page, pwd, password);
  const confirm = page.locator('[data-testid="confirm-password"]').locator('visible=true').first();
  await typeIntoVisible(page, confirm, password);
  await clickVisible(page, 'set-password');
  await waitForGone(page, 'password', 3000).catch(() => {});
  const opened = await waitUntil(page, () => isVisible(page, 'phrase-input-index0'), 10000);
  if (!opened) throw new Error('phrase page did not open after setting password');
  console.log('password set');
}

async function openImport(page, sleep) {
  if (await isVisible(page, 'phrase-input-index0')) return;
  if (await isVisible(page, 'empty-wallet-create-button')) {
    await clickVisible(page, 'empty-wallet-create-button');
  }
  await waitUntil(
    page,
    async () => await isVisible(page, 'onboarding-import-wallet-button')
      || await isVisible(page, 'add-wallet')
      || await isVisible(page, 'account-name'),
    5000,
  );
  if (await isVisible(page, 'onboarding-import-wallet-button') && !(await isVisible(page, 'add-wallet'))) {
    await clickVisible(page, 'onboarding-import-wallet-button');
  } else {
    if (!(await isVisible(page, 'add-wallet'))) {
      const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
      await clickVisible(page, trigger);
      await waitForVisible(page, 'add-wallet');
    }
    await clickVisible(page, 'add-wallet');
    await waitForVisible(page, 'onboarding-import-wallet-button');
    await clickVisible(page, 'onboarding-import-wallet-button');
  }
  await waitForVisible(page, 'onboarding-create-or-import-wallet-option-phraseOrPrivateKey-btn');
  await clickVisible(page, 'onboarding-create-or-import-wallet-option-phraseOrPrivateKey-btn');
  await waitUntil(
    page,
    async () => await isVisible(page, 'phrase-input-index0') || await isVisible(page, 'password'),
    5000,
  );
  await passPasswordIfPresent(page, sleep);
  if (!(await isVisible(page, 'phrase-input-index0'))) throw new Error('phrase page did not open');
}

async function waitForEnterWallet(page, sleep) {
  const state = await waitUntil(page, async () => {
    if (await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')) return 'enter';
    if (await isVisible(page, 'onboarding-finalize-setup-retry-btn')) return 'retry';
    if (await isVisible(page, 'onboarding-check-and-update-skip-step-btn')) return 'skip-step';
    const text = await page.locator('body').innerText().catch(() => '');
    if (/已存在|已经导入|重复/.test(text) && !/正在生成/.test(text)) return 'exists';
    if (/无效|不正确|格式错误/.test(text)) return 'invalid';
    if (text.includes('跳过') && /邀请|推荐码/.test(text)) return 'invite';
    return false;
  }, 60000);
  return state || 'timeout';
}

async function skipInvite(page, sleep) {
  const invite = page.getByText('跳过', { exact: true }).locator('visible=true').first();
  if (!(await invite.isVisible().catch(() => false))) return;
  await invite.click();
  console.log('skipped invite');
  await waitUntil(page, async () => !(await invite.isVisible().catch(() => false)), 2000).catch(() => {});
}

async function renameWallet(page, sleep, label) {
  await clickVisible(page, 'account-name');
  await waitForVisible(page, 'account-manager-wallet-rename-button');
  await clickVisible(page, 'account-manager-wallet-rename-button');
  const input = await waitForVisible(page, 'account-manager-wallet-rename-input');
  await fillVerifiedInput(page, input, label, { label: 'wallet name' });
  await clickVisible(page, 'account-manager-wallet-rename-confirm');
  await waitUntil(page, async () => {
    const trigger = await page.locator('[data-testid="account-name"]').locator('visible=true').first().innerText().catch(() => '');
    return trigger.includes(label);
  }, 3000).catch(() => {});
  await escapeToHome(page);
}

async function walletNameVisible(page, sleep, label) {
  if (!(await isVisible(page, 'account-name')) && !(await isVisible(page, 'AccountSelectorTriggerBase'))) return false;
  const trigger = await isVisible(page, 'account-name') ? 'account-name' : 'AccountSelectorTriggerBase';
  await clickVisible(page, trigger);
  const found = await waitUntil(page, () => page.evaluate((name) => [...document.querySelectorAll('div, span')].some((el) => {
    const text = (el.innerText || '').trim();
    const r = el.getBoundingClientRect();
    return text === name && r.x < 420 && r.width > 8 && r.width < 160 && r.height > 0 && r.height < 48;
  }), label), 2500);
  await page.keyboard.press('Escape');
  await waitUntil(page, async () => !(await page.getByText(label, { exact: true }).locator('visible=true').count().catch(() => 0)), 1500).catch(() => {});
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
      await waitUntil(page, async () => !(await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')), 1500).catch(() => {});
      continue;
    }
    await clickVisible(page, 'onboarding-finalize-setup-enter-wallet-btn');
    const entered = Date.now() + 15000;
    while (Date.now() < entered && await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')) {
      await clickVisible(page, 'onboarding-finalize-setup-enter-wallet-btn');
      const gone = await waitUntil(
        page,
        async () => !(await isVisible(page, 'onboarding-finalize-setup-enter-wallet-btn')),
        1200,
      );
      if (gone) break;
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
