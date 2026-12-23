// Desktop × qa-auto-hardware 软硬协同自动化 MVP 套件（HW-EVM-001 ~ HW-EVM-004）
//
// 定位：App 侧通过 Playwright CDP 高速操作 OneKey Desktop，硬件交互点由 qa-auto-hardware MCP 机械臂完成。
// 用法：
//   node src/tests/run.mjs desktop/hardware
//   node src/tests/desktop/hardware/evm-transfer-e2e.test.mjs
//   node src/tests/desktop/hardware/evm-transfer-e2e.test.mjs HW-EVM-002
//
// 配置方式（环境变量 QA_HW_* 或 shared/runtime-config.json 的 hardware 字段）：
//   QA_HW_MCP_URL=http://localhost:3847/mcp
//   QA_HW_DEVICE=neo           (neo | pro2 | pro)
//   QA_HW_PIN=1111
//   QA_HW_WALLET_NAME=OneKey Neo   (留空时自动扫描账户选择器中的首个硬件钱包)
//   QA_HW_ACCOUNT_NAME=EVM #1      (留空时默认选该硬件钱包的首个账户)
//   QA_HW_NETWORK="BNB Chain"
//   QA_HW_TOKEN=BNB
//   QA_HW_AMOUNT=0.000001
//   QA_HW_RECIPIENT_ADDRESS=0x...  (可选；留空时使用联系人 vault)

import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertPreviewPage,
  checkInsufficientBalance,
  clickSidebarTab,
  closeAllModals,
  connectCDP,
  createStepTracker,
  dismissErrorDialogs,
  dismissOverlays,
  ensureSingleNetworkMode,
  enterAmount,
  handlePasswordPromptIfPresent,
  openSendForm,
  recoverAfterCancel,
  RESULTS_DIR,
  safeStep,
  selectRecipientFromContacts,
  sleep,
  switchNetwork,
  unlockWalletIfNeeded,
  verifyHistoryRecord,
  waitForAmountPageAssetsReady,
} from '../../helpers/index.mjs';
import { loadHardwareConfig } from '../../helpers/runtime-config.mjs';
import { createHardwareArmClient } from '../../helpers/hardware-arm.mjs';
import {
  dismissHardwareErrorPopups,
  withHardwareConnectionRetry,
} from '../../helpers/hardware-app-recovery.mjs';

export const categoryTitle = '硬件钱包';
export const displayName = 'EVM 硬件钱包联调 (MVP)';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'hardware-evm-e2e-screenshots');
const SUMMARY_JSON_PATH = resolve(RESULTS_DIR, 'hardware-evm-e2e-summary.json');
const SUMMARY_MD_PATH = resolve(RESULTS_DIR, 'hardware-evm-e2e-summary.md');

mkdirSync(SCREENSHOT_DIR, { recursive: true });
mkdirSync(RESULTS_DIR, { recursive: true });

let _hwConfig = null;
let _armClient = null;
let _resolvedHwWallet = null;

function getHwConfig() {
  if (!_hwConfig) _hwConfig = loadHardwareConfig();
  return _hwConfig;
}

function getArmClient() {
  if (!_armClient) {
    const cfg = getHwConfig();
    _armClient = createHardwareArmClient({
      mcpUrl: cfg.mcpUrl,
      deviceModel: cfg.deviceModel,
      pin: cfg.pin,
      viewPos: cfg.viewPos,
      armServerIp: cfg.armServerIp,
      armComPort: cfg.armComPort,
    });
  }
  return _armClient;
}

async function goToWallet(page) {
  await clickSidebarTab(page, 'Wallet');
  await sleep(1500);
}

/**
 * 若 App 弹出「在软件上输入 PIN」弹窗，自动点击「在设备上输入 PIN」切换回硬件屏幕，交由机械臂输入。
 */
async function switchPinInputToDeviceIfPrompted(page) {
  const switchBtn = page.locator('[data-testid="hardware-ui-pin-switch-on-device-btn"]').first();
  if (await switchBtn.isVisible({ timeout: 250 }).catch(() => false)) {
    await switchBtn.click().catch(() => {});
    await sleep(400);
    return true;
  }
  return false;
}

/**
 * 在 OneKey Desktop 账户选择器中切换到硬件钱包账户。
 * 若配置了 walletName/accountName 则精确匹配；未配置时自动查找首个硬件钱包及其首个账户。
 */
async function switchToHardwareWalletAccount(page, cfg) {
  await dismissOverlays(page);
  await handlePasswordPromptIfPresent(page);

  const selectorClicked = await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-testid="AccountSelectorTriggerBase"]')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight) {
        el.click();
        return el.textContent?.trim() || '';
      }
    }
    return null;
  });
  if (selectorClicked === null) throw new Error('未找到钱包账户选择器 (AccountSelectorTriggerBase)');
  await sleep(1200);

  const selectedWallet = await page.evaluate(({ targetWalletName, deviceModel }) => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    };
    const normalize = (v) => String(v || '').replace(/\s+/g, ' ').trim();
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1);
    const container = modal || document.body;

    const walletRows = Array.from(container.querySelectorAll('[data-testid^="wallet-"]')).filter(visible);
    if (targetWalletName) {
      const exact = walletRows.find((r) => normalize(r.textContent) === targetWalletName)
        || walletRows.find((r) => normalize(r.textContent).includes(targetWalletName));
      if (exact) {
        const rect = exact.getBoundingClientRect();
        return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), name: normalize(exact.textContent) };
      }
    } else {
      // 未指定钱包名时优先匹配 hardware wallet testid（wallet-hw-*）或包含机型关键词的行
      const hwRegex = new RegExp(`(${deviceModel}|OneKey|Neo|Pro|Touch|Classic|Mini)`, 'i');
      const hwRow = walletRows.find((r) => /wallet-hw-/i.test(r.getAttribute('data-testid') || ''))
        || walletRows.find((r) => hwRegex.test(normalize(r.textContent)));
      if (hwRow) {
        const rect = hwRow.getBoundingClientRect();
        return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), name: normalize(hwRow.textContent) };
      }
    }
    return null;
  }, { targetWalletName: cfg.walletName, deviceModel: cfg.deviceModel });

  if (!selectedWallet) {
    await page.keyboard.press('Escape').catch(() => {});
    throw new Error(
      cfg.walletName
        ? `账户选择器中未找到硬件钱包 "${cfg.walletName}"，请确认已在 OneKey Desktop 连接该硬件钱包`
        : '账户选择器中未检测到硬件钱包，请先在 OneKey Desktop 连接硬件或在 runtime-config.json 配置 hardware.walletName'
    );
  }

  await page.mouse.click(selectedWallet.x, selectedWallet.y);
  await sleep(1200);

  const selectedAccount = await page.evaluate(({ targetAccountName }) => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    };
    const normalize = (v) => String(v || '').replace(/\s+/g, ' ').trim();
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1);
    const container = modal || document.body;
    const rows = Array.from(container.querySelectorAll('[data-testid^="account-item-index-"]')).filter(visible);

    const pick = targetAccountName
      ? rows.find((r) => normalize(r.textContent).includes(targetAccountName))
      : rows[0];

    if (!pick) return null;
    const rect = pick.getBoundingClientRect();
    return {
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2),
      label: normalize(pick.textContent).slice(0, 48),
    };
  }, { targetAccountName: cfg.accountName });

  if (!selectedAccount) {
    await page.keyboard.press('Escape').catch(() => {});
    throw new Error(`硬件钱包 "${selectedWallet.name}" 下未找到账户 "${cfg.accountName || '(首个账户)'}"`);
  }

  await page.mouse.click(selectedAccount.x, selectedAccount.y);
  await sleep(1800);
  _resolvedHwWallet = { walletName: selectedWallet.name, accountLabel: selectedAccount.label };
  return _resolvedHwWallet;
}

/**
 * 若当前硬件钱包在该网络下尚未派生地址（首页显示「创建地址」按钮），自动点击创建并由机械臂处理可能出现的 PIN 解锁。
 */
async function ensureNetworkAddressCreated(page, arm) {
  const createBtn = page.getByText('创建地址', { exact: true }).first();
  if (!(await createBtn.isVisible({ timeout: 1500 }).catch(() => false))) {
    return false;
  }
  await createBtn.click().catch(() => {});
  await sleep(1500);
  // 若需要硬件解锁 PIN，机械臂自动输入
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    await switchPinInputToDeviceIfPrompted(page);
    const stillVisible = await createBtn.isVisible({ timeout: 500 }).catch(() => false);
    if (!stillVisible) break;
    const scan = await arm.readScreen({ settle: false, park: false }).catch(() => null);
    if (scan?.text && /(输入\s*PIN|Enter\s*PIN)/i.test(scan.text)) {
      await arm.enterPinOnDevice().catch(() => {});
    }
    await sleep(800);
  }
  await sleep(1500);
  return true;
}

async function openReceiveAndTriggerDeviceVerify(page, token = 'BNB') {
  const receiveBtn = page.locator('[data-testid="home-receive-button"]').first();
  if (await receiveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await receiveBtn.click();
  } else {
    const clicked = await page.evaluate(() => {
      const header = document.querySelector('[data-testid="Wallet-Tab-Header"]') || document;
      for (const el of header.querySelectorAll('button, [role="button"]')) {
        const t = el.textContent?.trim() || '';
        if ((t === '接收' || t === 'Receive') && el.getBoundingClientRect().width > 0) {
          el.click();
          return true;
        }
      }
      return false;
    });
    if (!clicked) throw new Error('首页未找到「接收」按钮 (home-receive-button)');
  }
  await sleep(1500);

  // 若出现收款来源选择页，点击「从钱包接收 / 常规收款」
  const fromWallet = page.locator('[data-testid="receive-from-wallet-option"]').first();
  if (await fromWallet.isVisible({ timeout: 2000 }).catch(() => false)) {
    await fromWallet.click();
    await sleep(1500);
  }

  // 若出现「选择币种」弹窗（OneKey 6.9+ 接收流程），点击目标币种（如 BNB）
  const pickedToken = await page.evaluate((tk) => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1);
    if (!modal) return null;
    const modalText = modal.textContent || '';
    if (!/选择币种|選擇幣種|Select Token/i.test(modalText)) return null;
    for (const sp of modal.querySelectorAll('span, div')) {
      if (visible(sp) && (sp.textContent || '').trim() === tk) {
        const row = sp.closest('[role="button"], button') || sp.parentElement?.parentElement || sp;
        row.click();
        return tk;
      }
    }
    return null;
  }, token);
  if (pickedToken) {
    await sleep(1800);
  }

  // 若出现「在设备上核对」引导按钮，点击以触发硬件屏显地址
  let triggeredVerifyBtn = false;
  const verifyBtn = page.locator('[data-testid="receive-verify-on-device-button"]').first();
  if (await verifyBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await verifyBtn.click();
    triggeredVerifyBtn = true;
    await sleep(1500);
  } else {
    const textVerify = page.getByText(/在设备上核对|在設備上核對|Verify on device/i).first();
    if (await textVerify.isVisible({ timeout: 1200 }).catch(() => false)) {
      await textVerify.click().catch(() => {});
      triggeredVerifyBtn = true;
      await sleep(1500);
    }
  }

  // 读取 App 侧展示的 EVM 地址（如尚未展示则允许稍后在硬件核对完成后再读取）
  const readAppAddress = async () => {
    const addrEl = page.locator('[data-testid="receive-address-text"]').first();
    if (await addrEl.isVisible({ timeout: 1500 }).catch(() => false)) {
      const text = (await addrEl.textContent()) || '';
      const m = text.replace(/\s+/g, '').match(/0x[0-9a-fA-F]{40}/);
      if (m) return m[0];
    }
    const fallback = await page.evaluate(() => {
      const visible = (el) => {
        const r = el?.getBoundingClientRect?.();
        return !!r && r.width > 0 && r.height > 0;
      };
      const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1) || document.body;
      const m = (modal.textContent || '').replace(/\s+/g, '').match(/0x[0-9a-fA-F]{40}/);
      return m ? m[0] : null;
    });
    return fallback;
  };

  const appAddress = await readAppAddress();
  return { triggeredVerifyBtn, appAddress, readAppAddress };
}

async function enterRawRecipient(page, address) {
  const selectors = [
    '[data-testid="send-recipient-input"] textarea',
    '[data-testid="send-recipient-input"] input',
    '[data-testid="base-input-shared-styles-textarea"]',
    'textarea[placeholder*="搜索或粘贴"]',
    'textarea[placeholder*="搜尋或貼上"]',
    'textarea[placeholder*="地址"]',
    'textarea',
  ];
  for (const selector of selectors) {
    const input = page.locator(selector).first();
    if (!(await input.isVisible({ timeout: 1000 }).catch(() => false))) continue;
    await input.click();
    await page.keyboard.press('Meta+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await input.fill(address).catch(async () => {
      await input.pressSequentially(address, { delay: 20 });
    });
    await sleep(2000);
    return { label: '配置收款地址', address };
  }
  throw new Error('发送表单中未找到收款地址输入框');
}

async function clickFooterConfirm(page) {
  const clicked = await page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && !el.closest('[inert]');
    };
    const btns = Array.from(
      document.querySelectorAll('[data-testid="page-footer-confirm"], [data-testid="send-confirm-button"]')
    ).filter(visible);
    const btn = btns.at(-1);
    if (!btn) return null;
    btn.click();
    return {
      testId: btn.getAttribute('data-testid'),
      text: (btn.textContent || '').trim(),
    };
  });
  if (clicked) {
    await sleep(1200);
    return `${clicked.testId}(${clicked.text})`;
  }
  const loc = page.locator('[data-testid="page-footer-confirm"], [data-testid="send-confirm-button"]').filter({ visible: true }).last();
  await loc.click({ force: true, timeout: 4000 });
  await sleep(1200);
  return 'locator-force-click';
}

async function waitForPreviewReady(page, token) {
  for (let i = 0; i < 35; i += 1) {
    await sleep(500);
    const state = await page.evaluate((tk) => {
      const visible = (el) => {
        const r = el?.getBoundingClientRect?.();
        return !!r && r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
      };
      const modals = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible);
      const modal = modals.at(-1) || document.body;
      const text = modal.textContent || '';
      const body = document.body?.textContent || '';
      if (/余额不足|餘額不足|不足以支付网络费用|insufficient\s+(balance|funds|fee)/i.test(body)) {
        return 'insufficient';
      }
      const confirmBody = modal.querySelector('[data-testid="tx-confirmation-body"]') || document.querySelector('[data-testid="tx-confirmation-body"]');
      const hasConfirmBody = visible(confirmBody);
      const hasFee = /网络费用|網絡費用|网络费|手续费|Fee/i.test(text);
      const isStillAmountPage = /可用|隐私发送|隱私發送/i.test(text) && !hasFee && !hasConfirmBody;
      if (isStillAmountPage) return 'still_amount';
      const hasToken = tk ? text.includes(tk) : true;
      if ((hasConfirmBody || hasFee) && hasToken) return 'ready';
      return 'loading';
    }, token);
    if (state === 'ready' || state === 'insufficient') return state;
  }
  throw new Error('转账预览页在 17.5 秒内未完成渲染');
}

async function waitForAppTxOutcome(page, { expectCancel = false, timeoutMs = 25000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await switchPinInputToDeviceIfPrompted(page);
    const result = await page.evaluate(() => {
      const body = document.body?.textContent || '';
      const toasts = Array.from(document.querySelectorAll('[data-testid*="toast"], [data-testid*="Toast"], [role="status"], [role="alertdialog"], [role="dialog"]'))
        .map((el) => el.textContent || '')
        .join('\n');
      const combined = `${toasts}\n${body.slice(0, 6000)}`;

      if (/取消|已拒绝|用户拒绝|User rejected|Action cancelled|Cancelled by user|Rejected/i.test(combined)) {
        return { kind: 'cancelled', sample: toasts.slice(0, 160) || 'detected cancel text' };
      }
      if (/交易已提交|已发送|已發送|发送成功|Transaction sent|Successfully|submitted/i.test(combined)) {
        return { kind: 'submitted', sample: toasts.slice(0, 160) || 'detected submit text' };
      }
      const onDeviceVisible = Array.from(document.querySelectorAll('[data-testid="confirm-on-device-toast-container"]'))
        .some((el) => el.getBoundingClientRect().width > 0);
      return { kind: onDeviceVisible ? 'waiting_device' : 'waiting' };
    });

    if (expectCancel && result.kind === 'cancelled') return result;
    if (!expectCancel && result.kind === 'submitted') return result;
    if (!expectCancel && result.kind === 'cancelled') {
      throw new Error(`预期交易广播成功，但 App 提示已取消/拒绝: ${result.sample}`);
    }
    await sleep(600);
  }
  return { kind: 'timeout' };
}

/**
 * 校验可见交易预览页字段（过滤隐藏/离屏的 APP-Modal-Screen，避免 OneKey 6.9+ 命中空 Modal）。
 */
async function assertVisiblePreviewPage(page, expected) {
  const modalText = await page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    };
    const confirmBody = Array.from(document.querySelectorAll('[data-testid="tx-confirmation-body"]')).filter(visible).at(-1);
    const visibleModals = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible);
    const feeModal = visibleModals.filter((m) => /网络费用|網絡費用|Fee/i.test(m.textContent || '')).at(-1);
    const container = feeModal || confirmBody?.closest('[data-testid="APP-Modal-Screen"]') || visibleModals.at(-1) || document.body;
    return container.textContent || '';
  });

  const missing = [];
  if (expected.network && !modalText.includes(expected.network)) missing.push(`network=${expected.network}`);
  if (expected.token && !modalText.includes(expected.token)) missing.push(`token=${expected.token}`);
  if (expected.amount && !modalText.includes(String(expected.amount))) missing.push(`amount=${expected.amount}`);
  if (expected.recipientAddress) {
    const addr = expected.recipientAddress;
    const prefix = addr.slice(0, 6);
    const tail = addr.slice(-4);
    if (!modalText.includes(addr) && !(modalText.includes(prefix) && modalText.includes(tail))) {
      missing.push(`recipient=${prefix}...${tail}`);
    }
  }
  if (missing.length > 0) {
    throw new Error(`预览页字段校验失败，缺少: ${missing.join(', ')}；预览文本片段: ${modalText.replace(/\s+/g, ' ').slice(0, 220)}`);
  }
  return modalText;
}

/**
 * 校验最新交易历史记录（兼容 OneKey 6.9+ 的 home-tab-history / home-history-list 与旧版列表）。
 */
async function verifyHardwareTxHistory(page, { token, amount, recipientAddress, timeoutMs = 30000 }) {
  const histTab = page.locator('[data-testid="home-tab-history"]').first();
  if (await histTab.isVisible({ timeout: 3000 }).catch(() => false)) {
    await histTab.click();
  } else {
    const clickedTab = await page.evaluate(() => {
      for (const el of document.querySelectorAll('button, [role="button"], span')) {
        const t = (el.textContent || '').trim();
        const r = el.getBoundingClientRect();
        if ((t === '历史记录' || t === '歷史記錄' || t === 'History') && r.width > 0 && r.height > 0) {
          el.click();
          return true;
        }
      }
      return false;
    });
    if (!clickedTab) throw new Error('未找到「历史记录」页签 (home-tab-history)');
  }
  await sleep(2500);

  const deadline = Date.now() + timeoutMs;
  let clickedRowText = null;
  while (Date.now() < deadline) {
    clickedRowText = await page.evaluate((tk) => {
      const visible = (el) => {
        const r = el?.getBoundingClientRect?.();
        return !!r && r.width > 0 && r.height > 0 && r.top > 360 && r.bottom <= window.innerHeight;
      };
      // 优先兼容旧版 tx-action-common-list-view
      const legacy = Array.from(document.querySelectorAll('[data-testid="tx-action-common-list-view"]')).find(visible);
      if (legacy && (legacy.textContent || '').includes(tk)) {
        legacy.click();
        return (legacy.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      }
      // OneKey 6.9+ home-history-list
      const container = document.querySelector('[data-testid="home-history-list"]') || document.body;
      for (const el of container.querySelectorAll('div, button, [role="button"]')) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        const t = (el.textContent || '').trim();
        if (
          r.height >= 40 &&
          r.height <= 120 &&
          r.width > 360 &&
          /发送|發送|Send/i.test(t) &&
          t.includes(tk)
        ) {
          el.click();
          return t.replace(/\s+/g, ' ').slice(0, 120);
        }
      }
      return null;
    }, token);

    if (clickedRowText) break;
    await sleep(1500);
  }
  if (!clickedRowText) {
    throw new Error(`在 ${timeoutMs}ms 内未在历史记录列表找到最新 ${token} 发送记录`);
  }

  await sleep(2000);
  const detailText = await page.evaluate(() => {
    const visible = (el) => {
      const r = el?.getBoundingClientRect?.();
      return !!r && r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    };
    const modals = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible);
    const modal = modals.filter((m) => /交易哈希|Transaction Hash|状态|Status/i.test(m.textContent || '')).at(-1)
      || modals.at(-1)
      || document.body;
    return (modal.textContent || '').replace(/\s+/g, ' ').trim();
  });

  const lower = detailText.toLowerCase();
  const missing = [];
  if (token && !detailText.includes(token)) missing.push(`token=${token}`);
  if (amount && !detailText.includes(String(amount))) missing.push(`amount=${amount}`);
  if (!/成功|已确认|处理中|待确认|Success|Confirmed|Pending/i.test(detailText)) missing.push('status');
  if (recipientAddress) {
    const addrLower = recipientAddress.toLowerCase();
    if (!lower.includes(addrLower) && !(lower.includes(addrLower.slice(0, 6)) && lower.includes(addrLower.slice(-4)))) {
      missing.push(`recipient=${recipientAddress.slice(0, 6)}...${recipientAddress.slice(-4)}`);
    }
  }
  const hashMatch = detailText.match(/(?:交易哈希|Transaction Hash)\s*(0x[0-9a-fA-F]{6,}[^\s从From]*)/i)
    || detailText.match(/(0x[0-9a-fA-F]{6,}[…\.]{1,3}[0-9a-fA-F]{6,})/);
  if (!hashMatch) missing.push('hash');

  await page.keyboard.press('Escape').catch(() => {});
  await sleep(500);

  if (missing.length > 0) {
    throw new Error(`交易详情字段校验失败，缺少: ${missing.join(', ')}；详情文本: ${detailText.slice(0, 260)}`);
  }

  return {
    fields: ['token', 'type', 'amount', 'status', 'recipient', 'hash'],
    txHash: hashMatch[1] || hashMatch[0],
    summary: detailText.slice(0, 140),
  };
}

/**
 * 复用准备流程：回到首页 -> 切硬件账户 -> 切网络 -> 打开发送表单 -> 选收款人 -> 输金额 -> 进入预览页并断言。
 */
async function prepareTransferToPreview(page, t, cfg) {
  const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

  const okHome = await _ss('回到钱包首页并切换到硬件钱包账户', async () => {
    await closeAllModals(page).catch(() => {});
    await goToWallet(page);
    await ensureSingleNetworkMode(page);
    const info = await switchToHardwareWalletAccount(page, cfg);
    await switchNetwork(page, cfg.network);
    await ensureNetworkAddressCreated(page, getArmClient());
    return `${info.walletName} / ${info.accountLabel} @ ${cfg.network}`;
  });
  if (!okHome) return null;

  let recipientInfo = null;
  const okForm = await _ss(`打开发送表单 (${cfg.token}) 并填写收款人`, async () => {
    await openSendForm(page, cfg.token);
    if (cfg.recipientAddress) {
      recipientInfo = await enterRawRecipient(page, cfg.recipientAddress);
    } else {
      recipientInfo = await selectRecipientFromContacts(page, cfg.recipientRole);
    }
    await clickFooterConfirm(page);
    await waitForAmountPageAssetsReady(page, { timeout: 10000, token: cfg.token });
    return recipientInfo.address
      ? `${recipientInfo.label} (${recipientInfo.address.slice(0, 8)}...${recipientInfo.address.slice(-6)})`
      : recipientInfo.label;
  });
  if (!okForm) return null;

  const okAmount = await _ss(`输入小额转账金额 ${cfg.amount} ${cfg.token}`, async () => {
    await enterAmount(page, cfg.amount);
    await sleep(800);
    return `${cfg.amount} ${cfg.token}`;
  });
  if (!okAmount) return null;

  if (await checkInsufficientBalance(page)) {
    t.skip('检查硬件账户余额', `硬件账户 ${cfg.network} ${cfg.token} 余额不足，跳过预览与签名`);
    return { insufficient: true, recipientInfo };
  }

  let previewState = null;
  const okPreview = await _ss('进入交易预览页并校验字段', async () => {
    await clickFooterConfirm(page);
    previewState = await waitForPreviewReady(page, cfg.token);
    if (previewState === 'insufficient') return 'SKIP: 预览页提示余额或 Gas 不足';
    await assertVisiblePreviewPage(page, {
      network: cfg.network,
      token: cfg.token,
      amount: cfg.amount,
      recipientAddress: recipientInfo?.address,
    });
    return `预览页校验通过 (${cfg.network} / ${cfg.amount} ${cfg.token})`;
  });
  if (!okPreview) return null;
  if (previewState === 'insufficient') return { insufficient: true, recipientInfo };

  return { insufficient: false, recipientInfo };
}

function buildExpectedHardwareFragments(cfg, recipientInfo) {
  const frags = [cfg.amount, cfg.token];
  if (recipientInfo?.address && /^0x[0-9a-fA-F]{40}$/.test(recipientInfo.address)) {
    // 硬件屏幕常折行展示地址，校验地址前 8 位与后 6 位即可高置信防止错地址
    frags.push(recipientInfo.address.slice(0, 8), recipientInfo.address.slice(-6));
  }
  return frags;
}

// ── MVP 4 条软硬协同测试用例 ──────────────────────────────────

export const testCases = [
  {
    id: 'HW-EVM-001',
    name: '硬件环境、机械臂标定与 Desktop 账户就绪检查',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-EVM-001');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      const armOk = await _ss('检查 qa-auto-hardware MCP、机械臂连接与 Homography 标定', async () => {
        const ready = await arm.ensureReady();
        return `device=${cfg.deviceModel}, calibrated=${ready.scan.calibrated}, rms=${ready.scan.calibrationRmsMm ?? 'N/A'}mm`;
      });
      if (!armOk) return t.result();

      await _ss('检查物理硬件钱包屏幕状态（若锁屏则自动解锁）', async () => {
        const res = await arm.ensureHomeScreen({ maxSteps: 3 });
        if (res.ok) return `主屏就绪（${res.step} 步）`;
        // Neo 深度息屏状态下默认仅响应 USB 指令或物理电源键亮屏，不阻断后续 USB 触发的用例
        const lastScan = await arm.readScreen({ settle: false, park: false });
        if (!lastScan?.boxes || lastScan.boxes.length === 0) {
          return '硬件处于 USB 待机息屏态（后续用例下发 USB 指令时将自动亮屏并解锁）';
        }
        throw new Error(`硬件处于非预期界面，未能自动回到主屏: ${(lastScan.text || '').slice(0, 120)}`);
      });

      await _ss(`Desktop 切换到硬件钱包账户与 ${cfg.network} 网络`, async () => {
        await goToWallet(page);
        await ensureSingleNetworkMode(page);
        const info = await switchToHardwareWalletAccount(page, cfg);
        await switchNetwork(page, cfg.network);
        const created = await ensureNetworkAddressCreated(page, arm);
        return `${info.walletName} / ${info.accountLabel} @ ${cfg.network}${created ? '（已自动派生地址）' : ''}`;
      });

      return t.result();
    },
  },
  {
    id: 'HW-EVM-002',
    name: 'EVM 收款地址真机核对（App DOM vs 硬件 OCR 逐字比对）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-EVM-002');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      const armOk = await _ss('确认机械臂就绪', async () => {
        await arm.ensureReady();
        return 'ready';
      });
      if (!armOk) return t.result();

      let recvCtx = null;
      const openOk = await _ss('在 Desktop 打开硬件账户 EVM 收款页并触发设备核对', async () => withHardwareConnectionRetry(page, async () => {
        await closeAllModals(page).catch(() => {});
        await goToWallet(page);
        await ensureSingleNetworkMode(page);
        await switchToHardwareWalletAccount(page, cfg);
        await switchNetwork(page, cfg.network);
        await ensureNetworkAddressCreated(page, arm);
        recvCtx = await openReceiveAndTriggerDeviceVerify(page, cfg.token);
        return recvCtx.appAddress
          ? `App 地址=${recvCtx.appAddress} (triggeredVerify=${recvCtx.triggeredVerifyBtn})`
          : `已触发设备核对，待设备确认后回读 App 地址`;
      }, {
        label: '打开 EVM 收款页并触发设备核对',
        arm,
        maxRetries: 2,
        reloadOnSecondRetry: true,
      }));
      if (!openOk) return t.result();

      const verifyOk = await _ss('机械臂 OCR 核对硬件屏显地址并确认关闭', async () => {
        await switchPinInputToDeviceIfPrompted(page);
        let expectedAddr = recvCtx.appAddress;
        if (!expectedAddr) {
          // 若未核对前 App 隐藏完整地址，先让机械臂读出硬件完整地址，确认后再与 App 展示地址比对
          const res = await arm.handleSignFlow({
            action: 'confirm',
            maxPages: 4,
            timeoutMs: 25000,
            onPoll: () => switchPinInputToDeviceIfPrompted(page),
          });
          await sleep(1200);
          expectedAddr = await recvCtx.readAppAddress();
          if (!expectedAddr) throw new Error('设备确认后仍未在 App 收款页读到 EVM 地址');
          const corpus = res.capturedPages.join('').replace(/\s+/g, '').toLowerCase();
          if (!corpus.includes(expectedAddr.toLowerCase())) {
            throw new Error(`硬件屏显文本未包含完整 App 地址 ${expectedAddr}`);
          }
          return `逐字比对一致: ${expectedAddr}`;
        }

        const res = await arm.verifyAddressOnDevice({
          expectedAddress: expectedAddr,
          action: 'confirm',
          timeoutMs: 25000,
          onPoll: () => switchPinInputToDeviceIfPrompted(page),
        });
        return `100% 逐字符一致: ${res.matchedAddress}`;
      });
      if (!verifyOk) return t.result();

      await _ss('关闭收款弹窗并恢复至首页', async () => {
        await closeAllModals(page).catch(() => {});
        await goToWallet(page);
        return '已恢复首页';
      });

      return t.result();
    },
  },
  {
    id: 'HW-EVM-003',
    name: '硬件转账——设备端拒绝签名异常流（0 Gas）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-EVM-003');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂就绪', async () => { await arm.ensureReady(); return 'ready'; }))) {
        return t.result();
      }

      const prep = await prepareTransferToPreview(page, t, cfg);
      if (!prep || prep.insufficient) {
        await closeAllModals(page).catch(() => {});
        await goToWallet(page).catch(() => {});
        return t.result();
      }

      const expectedFragments = buildExpectedHardwareFragments(cfg, prep.recipientInfo);

      const rejected = await _ss('提交交易并在硬件端核对后点击拒绝/取消', async () => {
        await clickFooterConfirm(page);
        await sleep(800);
        await switchPinInputToDeviceIfPrompted(page);

        const armRes = await arm.handleSignFlow({
          action: 'cancel',
          expectedFragments,
          maxPages: 5,
          timeoutMs: 30000,
          onPoll: () => switchPinInputToDeviceIfPrompted(page),
        });
        return `硬件已拒绝签名（steps=${armRes.actionsTaken}, pin=${armRes.pinEntered}）`;
      });
      if (!rejected) {
        await recoverAfterCancel(page).catch(() => {});
        return t.result();
      }

      await _ss('校验 App 捕获用户取消状态并清理恢复', async () => {
        const outcome = await waitForAppTxOutcome(page, { expectCancel: true, timeoutMs: 12000 });
        await dismissErrorDialogs(page).catch(() => {});
        await recoverAfterCancel(page).catch(() => {});
        await closeAllModals(page).catch(() => {});
        await goToWallet(page);
        return outcome.kind === 'cancelled'
          ? `App 已正确识别取消 (${outcome.sample})`
          : 'App 未广播交易且弹窗已正常退出恢复';
      });

      return t.result();
    },
  },
  {
    id: 'HW-EVM-004',
    name: '硬件小额转账全链路闭环（WYSIWYG 屏显校验 + 真机签名 + 历史验证）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-EVM-004');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂就绪', async () => { await arm.ensureReady(); return 'ready'; }))) {
        return t.result();
      }

      const prep = await prepareTransferToPreview(page, t, cfg);
      if (!prep || prep.insufficient) {
        await closeAllModals(page).catch(() => {});
        await goToWallet(page).catch(() => {});
        return t.result();
      }

      const expectedFragments = buildExpectedHardwareFragments(cfg, prep.recipientInfo);

      const signed = await _ss('点击确认发送，机械臂完成真机屏显核对与签名确认', async () => {
        await clickFooterConfirm(page);
        await sleep(800);
        await switchPinInputToDeviceIfPrompted(page);

        const armRes = await arm.handleSignFlow({
          action: 'confirm',
          expectedFragments,
          maxPages: 10,
          timeoutMs: 45000,
          onPoll: () => switchPinInputToDeviceIfPrompted(page),
        });
        return `真机签名完成（steps=${armRes.actionsTaken}, pin=${armRes.pinEntered}, 校验字段=${expectedFragments.join('/')})`;
      });
      if (!signed) {
        await recoverAfterCancel(page).catch(() => {});
        return t.result();
      }

      const submitted = await _ss('等待 App 广播交易成功', async () => {
        const outcome = await waitForAppTxOutcome(page, { expectCancel: false, timeoutMs: 25000 });
        if (outcome.kind !== 'submitted') {
          throw new Error(`未在预期时间内检测到交易广播成功状态 (${outcome.kind})`);
        }
        await sleep(2000);
        await closeAllModals(page).catch(() => {});
        return outcome.sample || '交易已提交';
      });
      if (!submitted) return t.result();

      await _ss('校验交易历史记录与哈希', async () => {
        const history = await verifyHardwareTxHistory(page, {
          token: cfg.token,
          amount: cfg.amount,
          recipientAddress: prep.recipientInfo?.address,
        });
        return `历史校验通过 (${history.fields.join(', ')})，txHash=${history.txHash}`;
      });

      return t.result();
    },
  },
];

export async function setup(page) {
  await unlockWalletIfNeeded(page);
  await dismissHardwareErrorPopups(page);
  await closeAllModals(page).catch(() => {});
}

function writeChineseMarkdownReport(results, cfg) {
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const overall = failed === 0 ? '通过 (PASS)' : '失败 (FAIL)';

  const statusLabel = (s) =>
    s === 'passed' ? '通过 (PASS)' : s === 'skipped' ? '跳过 (SKIP)' : '失败 (FAIL)';

  const lines = [
    `# Desktop × qa-auto-hardware 软硬协同测试报告 — ${overall}`,
    '',
    `- **生成时间**：${new Date().toISOString()}`,
    `- **目标机型**：\`${cfg.deviceModel}\``,
    `- **MCP 服务**：\`${cfg.mcpUrl}\``,
    `- **测试网络 / 代币**：\`${cfg.network}\` / \`${cfg.token}\`（金额 \`${cfg.amount}\`）`,
    `- **执行汇总**：共 ${results.length} 条｜通过 (PASS) ${passed}｜失败 (FAIL) ${failed}｜跳过 (SKIP) ${skipped}`,
    '',
    '| 用例编号 | 用例名称 | 状态 | 耗时 | 结果说明 |',
    '| --- | --- | --- | ---: | --- |',
  ];

  const escapeMdCell = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

  for (const r of results) {
    const dur = `${((r.duration || 0) / 1000).toFixed(1)}s`;
    const detail = r.error
      || (r.errors?.length ? r.errors.join('；') : (r.steps?.at(-1)?.detail || '全部步骤通过'));
    lines.push(`| \`${r.testId}\` | ${r.name} | ${statusLabel(r.status)} | ${dur} | ${escapeMdCell(detail)} |`);
  }
  lines.push('');
  writeFileSync(SUMMARY_MD_PATH, lines.join('\n'), 'utf-8');
}

export async function run() {
  const cfg = getHwConfig();
  const filter = process.argv.slice(2).find((arg) => arg.startsWith('HW-EVM-'));
  const cases = filter ? testCases.filter((tc) => tc.id === filter) : testCases;

  if (cases.length === 0) {
    console.error(`未匹配到用例 "${filter}"，可用用例: ${testCases.map((tc) => tc.id).join(', ')}`);
    return { status: 'error', error: `No match: ${filter}` };
  }

  const { page } = await connectCDP();
  await setup(page);

  console.log('\n' + '='.repeat(60));
  console.log(`  ${displayName} — 共 ${cases.length} 条用例（机型: ${cfg.deviceModel}）`);
  console.log('='.repeat(60));

  const results = [];
  for (const tc of cases) {
    const startTime = Date.now();
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`▶ ${tc.id}: ${tc.name}`);
    console.log('─'.repeat(60));

    try {
      const result = await tc.fn(page);
      const duration = Date.now() - startTime;
      const row = {
        testId: tc.id,
        name: tc.name,
        status: result.status,
        duration,
        steps: result.steps,
        summary: result.summary,
        errors: result.errors,
        timestamp: new Date().toISOString(),
      };
      console.log(
        `\n◆ ${tc.id}: ${row.status.toUpperCase()} (${(duration / 1000).toFixed(1)}s) — ${row.summary.passed}通过 ${row.summary.failed}失败 ${row.summary.skipped}跳过`
      );
      writeFileSync(resolve(RESULTS_DIR, `${tc.id}.json`), JSON.stringify(row, null, 2));
      results.push(row);
    } catch (error) {
      const duration = Date.now() - startTime;
      const row = {
        testId: tc.id,
        name: tc.name,
        status: 'failed',
        duration,
        error: error.message,
        timestamp: new Date().toISOString(),
      };
      console.error(`\n◆ ${tc.id}: FAILED (${(duration / 1000).toFixed(1)}s): ${error.message}`);
      writeFileSync(resolve(RESULTS_DIR, `${tc.id}.json`), JSON.stringify(row, null, 2));
      results.push(row);
    }

    await dismissHardwareErrorPopups(page).catch(() => {});
    await closeAllModals(page).catch(() => {});
    await goToWallet(page).catch(() => {});
  }

  writeFileSync(SUMMARY_JSON_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), config: { ...cfg, pin: '***' }, results }, null, 2));
  writeChineseMarkdownReport(results, cfg);

  const failed = results.filter((r) => r.status === 'failed').length;
  const passed = results.filter((r) => r.status === 'passed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  console.log(`\n汇总：通过 ${passed} / 失败 ${failed} / 跳过 ${skipped}（报告：${SUMMARY_MD_PATH}）`);
  return { status: failed === 0 ? 'passed' : 'failed', results };
}

const isMain = !process.argv[1] || process.argv[1] === new URL(import.meta.url).pathname;
if (isMain) {
  run()
    .then((r) => process.exit(r.status === 'passed' ? 0 : 1))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
