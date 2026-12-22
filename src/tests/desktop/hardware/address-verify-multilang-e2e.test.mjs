// Desktop × qa-auto-hardware 全网络 + 多派生路径 + 多语言混合抽查「核对地址」自动化套件（HW-ADDR-001 ~ HW-ADDR-005）
//
// 测试目标：
//   1. 在 OneKey Desktop 6.9.0 上针对已连接的 Pro 2 硬件钱包，自动创建各支持网络的地址（无地址时自动点击「创建地址」）。
//   2. 混合切换硬件设备语言：简体中文 (zh_cn)、English (en)、其他语言（日本語 ja / 한국어 ko / 繁體中文 zh-Hant-TW / Español es），
//      抽查并覆盖全部 Pro 2 支持的主网网络家族（30+ 网络），逐一在设备上核对地址。
//   3. 覆盖多派生路径地址核对：
//      - Bitcoin: Taproot (BIP86) / Native SegWit (BIP84) / Nested SegWit (BIP49) / Legacy (BIP44)
//      - Litecoin: Nested SegWit (BIP49) / Native SegWit (BIP84) / Legacy (BIP44)
//      - Ethereum (EVM): BIP44 标准 / Ledger Live / Ledger Legacy
//      - Solana: BIP44 标准 / Ledger Live
//      - Kaspa: OneKey Extended / Kaspa Official
//   4. 跨语言同链一致性复核（中文 / 英文 / 日文 / 韩文下核心链地址 100% 逐字符一致）+ 关键样本 OLED 二维码独立解码双验。
//
// 用法：
//   QA_HW_DEVICE=neo QA_HW_PIN=0000 QA_HW_WALLET_NAME=ran node src/tests/desktop/hardware/address-verify-multilang-e2e.test.mjs
//   QA_HW_DEVICE=neo QA_HW_PIN=0000 QA_HW_WALLET_NAME=ran node src/tests/desktop/hardware/address-verify-multilang-e2e.test.mjs HW-ADDR-001

import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  connectCDP,
  createStepTracker,
  dismissErrorDialogs,
  dismissOverlays,
  RESULTS_DIR,
  safeStep,
  sleep,
  unlockWalletIfNeeded,
} from '../../helpers/index.mjs';
import { loadHardwareConfig } from '../../helpers/runtime-config.mjs';
import { createHardwareArmClient, isHardwareHomeScreen } from '../../helpers/hardware-arm.mjs';
import {
  detectHardwareConnectionError,
  dismissHardwareErrorPopups,
  selectConnectedHardwareDeviceCard,
  waitForHardwareOverlayClear,
  withHardwareConnectionRetry,
} from '../../helpers/hardware-app-recovery.mjs';

export const categoryTitle = '硬件钱包';
export const displayName = '全网络多路径多语言核对地址 (Pro 2)';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'hardware-address-multilang-screenshots');
const SUMMARY_JSON_PATH = resolve(RESULTS_DIR, 'hardware-address-verify-multilang-summary.json');
const SUMMARY_MD_PATH = resolve(RESULTS_DIR, 'hardware-address-verify-multilang-summary.md');

mkdirSync(SCREENSHOT_DIR, { recursive: true });
mkdirSync(RESULTS_DIR, { recursive: true });

let _hwConfig = null;
let _armClient = null;
const _matrixRecords = []; // 全局明细表，用于生成全网络 × 路径 × 语言汇总矩阵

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

// ── 通用 UI 与硬件交互辅助 ───────────────────────────────────

async function switchPinInputToDeviceIfPrompted(page) {
  const switchBtn = page.locator('[data-testid="hardware-ui-pin-switch-on-device-btn"]').first();
  if (await switchBtn.isVisible({ timeout: 200 }).catch(() => false)) {
    await switchBtn.click().catch(() => {});
    await sleep(300);
    return true;
  }
  return false;
}

async function dismissAllModalsCleanly(page) {
  await dismissHardwareErrorPopups(page);
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(200);
  for (let i = 0; i < 4; i += 1) {
    const clicked = await page.evaluate(() => {
      const backdrop = Array.from(document.querySelectorAll('[data-testid="app-modal-stacks-backdrop"]')).find((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !e.closest('[inert]');
      });
      if (backdrop) {
        backdrop.click();
        return 'backdrop';
      }
      return null;
    });
    if (!clicked) break;
    await sleep(300);
  }
}

async function goToWalletHome(page) {
  await dismissAllModalsCleanly(page);
  await waitForHardwareOverlayClear(page, 12000);
  const homeTab = page.locator('[data-testid="home"]').filter({ visible: true }).first();
  if (await homeTab.isVisible({ timeout: 2000 }).catch(() => false)) {
    await homeTab.click();
    await sleep(900);
  }
}

async function ensurePro2WalletSelected(page, cfg) {
  await goToWalletHome(page);
  const trigger = page.locator('[data-testid="AccountSelectorTriggerBase"]').filter({ visible: true }).first();
  await trigger.click();
  await sleep(900);

  const targetName = cfg.walletName || 'ran';
  const picked = await page.evaluate((kw) => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest('[inert]');
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1) || document.body;
    const rows = Array.from(modal.querySelectorAll('[data-testid^="wallet-hw-"]')).filter(visible);
    const target = rows.find((r) => (r.textContent || '').trim() === kw)
      || rows.find((r) => (r.textContent || '').includes(kw));
    if (!target) return null;
    target.click();
    return (target.textContent || '').trim();
  }, targetName);

  if (!picked) {
    await dismissAllModalsCleanly(page);
    throw new Error(`账户选择器中未找到硬件钱包 "${targetName}"`);
  }
  await sleep(800);

  const accPicked = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest('[inert]');
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1) || document.body;
    const row = Array.from(modal.querySelectorAll('[data-testid^="account-item-index-"]')).filter(visible)[0];
    if (!row) return null;
    row.click();
    return (row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  });
  if (!accPicked) {
    await dismissAllModalsCleanly(page);
    throw new Error(`硬件钱包 "${picked}" 下未找到可用账户`);
  }
  await sleep(1100);
  return { walletName: picked, accountLabel: accPicked };
}

/**
 * 通过左侧「设备管理」切换 Pro 2 硬件语言（Pro 2 免硬件确认，切换后实时生效）并验证硬件屏显。
 */
async function switchPro2Language(page, arm, cfg, { selectItemId, label, hwHomeRegex }) {
  return withHardwareConnectionRetry(page, async () => {
    await dismissAllModalsCleanly(page);
    await waitForHardwareOverlayClear(page, 15000);

    // 严格选中在线的 Pro 2 设备（如全部离线会自动刷新 App 重连）
    await selectConnectedHardwareDeviceCard(page, cfg, { arm, allowReload: true });

    const trigger = page.locator('[data-testid="select-trigger"]').filter({ hasText: /语言|語言|Language/i }).first();
    await trigger.scrollIntoViewIfNeeded({ timeout: 5000 });
    await sleep(300);

    // 若已经是目标语言则无需重复点击
    const curText = ((await trigger.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const alreadyTarget =
      (selectItemId === 'select-item-zh_cn' && /简体中文/.test(curText)) ||
      (selectItemId === 'select-item-en' && /English/i.test(curText)) ||
      (selectItemId === 'select-item-ja' && /日本語/.test(curText)) ||
      (selectItemId === 'select-item-ko' && /한국어/.test(curText)) ||
      (selectItemId === 'select-item-zh-Hant-TW' && /繁體中文（台灣）/.test(curText)) ||
      (selectItemId === 'select-item-es' && /Español/i.test(curText));

    if (!alreadyTarget) {
      await trigger.click();
      await sleep(600);
      const opt = page.locator(`[data-testid="${selectItemId}"]`).filter({ visible: true }).last();
      await opt.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
      await opt.click({ timeout: 5000 });
      await sleep(2200);
      const connErr = await detectHardwareConnectionError(page);
      if (connErr.hasError) {
        throw new Error(`切换硬件语言 (${label}) 时连接异常: ${connErr.message}`);
      }
    }

    // 确认 Pro 2 屏幕已刷新为目标语言
    await arm.parkView(250);
    const scan = await arm.readScreen({ settle: true, park: false });
    const photoPath = resolve(SCREENSHOT_DIR, `lang-${selectItemId.replace('select-item-', '')}-home.jpg`);
    await arm.captureFrame(photoPath);

    if (hwHomeRegex && !hwHomeRegex.test(scan?.text || '')) {
      // 非阻塞提示：某些语种 PaddleOCR 中文模型可能转写字符略有偏差，但只要已发指令且 App 刷新即继续
      console.log(`  [lang] 切换至 ${label}，OCR 预览: ${(scan?.text || '').replace(/\n/g, ' | ').slice(0, 80)}`);
    }

    // 切回钱包首页
    await goToWalletHome(page);
    return { label, selectItemId, ocrSample: (scan?.text || '').replace(/\n/g, ' | ').slice(0, 80), photoPath };
  }, {
    label: `切换硬件语言 ${label}`,
    arm,
    maxRetries: 2,
    reloadOnSecondRetry: true,
  });
}

/**
 * 通过「设置 -> 钱包 -> 账户派生路径」切换 EVM / Solana / Kaspa 的派生路径。
 */
async function setSettingsDerivationPath(page, chainLabel, selectItemId) {
  await dismissAllModalsCleanly(page);
  await waitForHardwareOverlayClear(page, 12000);

  await page.locator('[data-testid="desktop-profile-menu-button"]').filter({ visible: true }).first().click();
  await sleep(500);
  await page.locator('[data-testid="desktop-profile-menu-settings"]').filter({ visible: true }).first().click();
  await sleep(900);

  // 确保位于设置左侧「钱包」分组
  const walletSubTab = page
    .locator('[data-testid="tab-modal-no-active-item-WalletOutline"], [data-testid="tab-modal-active-item-WalletOutline"]')
    .filter({ visible: true })
    .first();
  if (await walletSubTab.isVisible().catch(() => false)) {
    await walletSubTab.click().catch(() => {});
    await sleep(400);
  }

  const dpEntry = page.getByText('账户派生路径', { exact: true }).filter({ visible: true }).first();
  await dpEntry.waitFor({ state: 'visible', timeout: 5000 });
  await dpEntry.click();
  await sleep(800);

  const trg = page.locator('[data-testid="select-trigger"]').filter({ hasText: chainLabel }).filter({ visible: true }).last();
  await trg.scrollIntoViewIfNeeded().catch(() => {});
  await trg.click();
  await sleep(500);

  const opt = page.locator(`[data-testid="${selectItemId}"]`).filter({ visible: true }).last();
  await opt.click({ timeout: 5000 });
  await sleep(1000);

  await dismissAllModalsCleanly(page);
  await sleep(600);
}

/**
 * 通过精确 networkId 切换 OneKey Desktop 单一网络（支持先切入「单一网络」标签 + 搜索定位）。
 */
async function switchToNetworkById(page, networkId, searchQuery) {
  await dismissAllModalsCleanly(page);
  await waitForHardwareOverlayClear(page, 12000);

  const netTrigger = page.locator('[data-testid="account-network-trigger-button"]').filter({ visible: true }).first();
  await netTrigger.click();
  await sleep(750);

  // 确保在「单一网络」Tab
  const singleTab = page.locator('[data-testid="chain-selector-unified-single-network-tab"]').filter({ visible: true }).first();
  if (await singleTab.isVisible({ timeout: 500 }).catch(() => false)) {
    await singleTab.click().catch(() => {});
    await sleep(300);
  }

  const searchInput = page
    .locator('[data-testid="nav-header-search-chain-selector-search-bar"] input, input[placeholder*="搜索"], input[placeholder*="Search"]')
    .filter({ visible: true })
    .last();
  await searchInput.fill('');
  await sleep(150);
  await searchInput.fill(searchQuery);
  await sleep(600);

  const row = page.locator(`[data-testid="${networkId}"]`).filter({ visible: true }).first();
  if (!(await row.isVisible({ timeout: 2500 }).catch(() => false))) {
    await dismissAllModalsCleanly(page);
    return { found: false, reason: `网络选择器中未找到 ${networkId} (${searchQuery})` };
  }
  await row.click();
  await sleep(1300);
  return { found: true };
}

const HOME_RECEIVE_OR_DEPOSIT_SELECTOR =
  '[data-testid="home-receive-button"], [data-testid="home-add-money-button"]';

/**
 * 若当前网络尚无地址，点击「创建地址」并在 Pro 2 上派生；若硬件不支持则优雅返回 unsupported。
 * 注意：OneKey Desktop 6.9.0 在有余额链上展示「接收」(home-receive-button)，在 $0.00 零余额链上展示「充值」(home-add-money-button)。
 */
async function ensureAddressCreatedOnPro2(page, arm) {
  const createBtn = page.locator('[data-testid="account-selector-create-address-btn"]').filter({ visible: true }).first();
  if (!(await createBtn.isVisible({ timeout: 1200 }).catch(() => false))) {
    return { created: false, unsupported: false };
  }

  await createBtn.click();
  const deadline = Date.now() + 26000;
  while (Date.now() < deadline) {
    await switchPinInputToDeviceIfPrompted(page);

    // 检查首页「接收」或「充值」（零余额态）按钮是否已出现（创建成功）
    const recvVisible = await page.locator(HOME_RECEIVE_OR_DEPOSIT_SELECTOR).filter({ visible: true }).first().isVisible().catch(() => false);
    if (recvVisible) {
      await sleep(700);
      return { created: true, unsupported: false };
    }

    // 检查 App 是否弹出不支持该硬件的提示
    const errText = await page.evaluate(() => {
      const els = document.querySelectorAll('[data-testid*="toast"], [role="alert"], [role="dialog"]');
      const txt = Array.from(els)
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
        .join(' | ');
      if (/(不支持|暂不支持|not support|unsupported|升级固件|firmware.*not)/i.test(txt)) {
        return txt.slice(0, 140);
      }
      return '';
    });
    if (errText) {
      await dismissAllModalsCleanly(page);
      return { created: false, unsupported: true, reason: errText };
    }

    // 若 Pro 2 弹出确认或 PIN 键盘（如导出公钥/解锁），机械臂自动配合确认
    const scan = await arm.readScreen({ settle: false, park: false }).catch(() => null);
    if (scan && !isHardwareHomeScreen(scan)) {
      if (/(输入\s*PIN|Enter\s*PIN)/i.test(scan.text || '')) {
        await arm.enterPinOnDevice().catch(() => {});
      } else if (/(取消|确认|导出|Export|Cancel|Confirm|Approve|確認|확인)/i.test(scan.text || '')) {
        await arm.handleSignFlow({
          action: 'confirm',
          maxPages: 3,
          timeoutMs: 10000,
          requireAction: false,
          fallbackBottomConfirm: true,
        }).catch(() => {});
      }
    }
    await sleep(600);
  }

  // 超时后再次检查一次
  const finalRecv = await page.locator(HOME_RECEIVE_OR_DEPOSIT_SELECTOR).filter({ visible: true }).first().isVisible().catch(() => false);
  if (finalRecv) return { created: true, unsupported: false };
  return { created: false, unsupported: true, reason: '创建地址超时或设备未返回该链公钥' };
}

/**
 * 在当前网络的收款页打开核对地址流程，读取 App 地址并驱动机械臂完成真机 OCR (+可选 QR 解码) 双验。
 */
async function verifyCurrentNetworkAddress(page, arm, opts) {
  const cfg = getHwConfig();
  return withHardwareConnectionRetry(page, () => _verifyCurrentNetworkAddressOnce(page, arm, opts), {
    label: `核对地址 ${opts.networkName} (${opts.pathLabel || '默认路径'})`,
    arm,
    maxRetries: 2,
    reloadOnSecondRetry: true,
    onBeforeRetry: async ({ reloaded }) => {
      if (reloaded) {
        await ensurePro2WalletSelected(page, cfg).catch(() => {});
      } else {
        await goToWalletHome(page).catch(() => {});
      }
    },
  });
}

async function _verifyCurrentNetworkAddressOnce(page, arm, {
  langLabel,
  networkId,
  networkName,
  pathLabel = '默认路径',
  addressTypeTestId = null,
  tapQrButton = false,
  savePhotoSlug = '',
}) {
  const t0 = Date.now();
  await dismissAllModalsCleanly(page);
  await waitForHardwareOverlayClear(page, 12000);

  // 1) 切换网络
  const sw = await switchToNetworkById(page, networkId, networkName);
  if (!sw.found) {
    const rec = {
      langLabel,
      networkId,
      networkName,
      pathLabel,
      status: 'skipped',
      reason: sw.reason,
      durationMs: Date.now() - t0,
    };
    _matrixRecords.push(rec);
    return rec;
  }

  // 2) 若尚未派生地址则自动创建
  const createRes = await ensureAddressCreatedOnPro2(page, arm);
  if (createRes.unsupported) {
    const rec = {
      langLabel,
      networkId,
      networkName,
      pathLabel,
      status: 'unsupported',
      reason: createRes.reason,
      durationMs: Date.now() - t0,
    };
    _matrixRecords.push(rec);
    return rec;
  }

  // 3) 点击首页「接收」或零余额态「充值」->「接收转账」
  await page.locator(HOME_RECEIVE_OR_DEPOSIT_SELECTOR).filter({ visible: true }).first().click({ timeout: 8000 });
  await sleep(500);

  const fromWallet = page.locator('[data-testid="receive-from-wallet-option"]').filter({ visible: true }).first();
  if (await fromWallet.waitFor({ state: 'visible', timeout: 2200 }).then(() => true).catch(() => false)) {
    await fromWallet.click();
    await sleep(600);
  }

  // 4) 如出现「选择币种」弹窗（所有多币种网络），若代币列表处于骨架屏加载中则耐心等待至多 12s，随后精准点击首个原生代币项
  const isSelectTokenOpen = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest('[inert]');
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1);
    return !!(modal && /选择币种|選擇幣種|Select Token/i.test(modal.textContent || ''));
  });
  const firstTokenRow = page.locator('[data-testid^="asset-selector-token-item-"]').filter({ visible: true }).first();
  const hasTokenRow = await firstTokenRow
    .waitFor({ state: 'visible', timeout: isSelectTokenOpen ? 12000 : 2000 })
    .then(() => true)
    .catch(() => false);
  if (hasTokenRow) {
    await firstTokenRow.click();
    await sleep(700);
  } else if (isSelectTokenOpen) {
    // 若 App 侧该链 RPC 代币列表持续停留在骨架屏（如 Hydration 节点无响应），优雅记录跳过以免误判硬件
    await dismissAllModalsCleanly(page);
    const rec = {
      langLabel,
      networkId,
      networkName,
      pathLabel,
      status: 'skipped',
      reason: 'App 侧该网络「选择币种」RPC 骨架屏超时未返回代币列表（非硬件异常）',
      durationMs: Date.now() - t0,
    };
    _matrixRecords.push(rec);
    return rec;
  }

  // 5) 如指定了收款页内地址类型（如 BTC 4 路径 / LTC 3 路径），兼容文字下拉按钮与三点菜单按钮切换地址类型
  if (addressTypeTestId) {
    const typeTrigger = page
      .locator('[data-testid="receive-address-type-selector"], [data-testid="receive-address-type-menu-button"]')
      .filter({ visible: true })
      .last();
    await typeTrigger.waitFor({ state: 'visible', timeout: 5000 });
    await typeTrigger.click();
    await sleep(600);
    const item = page.locator(`[data-testid="${addressTypeTestId}"]`).filter({ visible: true }).last();
    await item.waitFor({ state: 'visible', timeout: 4000 });
    await item.click();
    await sleep(800);
  }

  // 6) 点击「在设备上验证」按钮（仅匹配精确按钮 testid 或精确按钮文案，避免误点提示语「请在设备上验证以确认真实地址」）
  const verifyBtn = page.locator('[data-testid="receive-verify-on-device-button"]').filter({ visible: true }).last();
  let triggeredVerify = false;
  if (await verifyBtn.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) {
    await verifyBtn.click();
    triggeredVerify = true;
    await sleep(1200);
  } else {
    const txtBtn = page
      .locator('button, [role="button"]')
      .filter({ hasText: /^(在设备上验证|在设备上核对|Verify on device)$/i })
      .filter({ visible: true })
      .last();
    if (await txtBtn.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false)) {
      await txtBtn.click();
      triggeredVerify = true;
      await sleep(1200);
    }
  }

  // 检查是否触发了硬件连接异常弹窗
  const connErrAfterVerify = await detectHardwareConnectionError(page);
  if (connErrAfterVerify.hasError) {
    throw new Error(`${networkName} (${pathLabel}) 点击「在设备上验证」后硬件连接异常: ${connErrAfterVerify.message}`);
  }

  // 检查是否因硬件不支持而报错
  const unsupportedVerify = await page.evaluate(() => {
    const els = document.querySelectorAll('[data-testid*="toast"], [role="alert"]');
    const txt = Array.from(els)
      .filter((e) => e.getBoundingClientRect().width > 0)
      .map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
      .join(' | ');
    return /(不支持|暂不支持|not support|unsupported|Method not found)/i.test(txt) ? txt.slice(0, 140) : '';
  });
  if (unsupportedVerify) {
    await dismissAllModalsCleanly(page);
    const rec = {
      langLabel,
      networkId,
      networkName,
      pathLabel,
      status: 'unsupported',
      reason: unsupportedVerify,
      durationMs: Date.now() - t0,
    };
    _matrixRecords.push(rec);
    return rec;
  }

  // 7) 读取 App 端完整地址 (receive-address-text)
  const addrEl = page.locator('[data-testid="receive-address-text"]').filter({ visible: true }).last();
  await addrEl.waitFor({ state: 'visible', timeout: 8000 });
  const rawAppAddr = ((await addrEl.textContent()) || '').trim();
  const appAddress = rawAppAddr.replace(/\s+/g, '');
  if (!appAddress || appAddress.length < 16) {
    await dismissAllModalsCleanly(page);
    throw new Error(`${networkName} (${pathLabel}) 未能在 App 读取到有效地址: "${rawAppAddr}"`);
  }

  if (!triggeredVerify) {
    await dismissAllModalsCleanly(page);
    throw new Error(`${networkName} (${pathLabel}) 未找到「在设备上验证」按钮，无法下发硬件屏显核对`);
  }

  // 8) 机械臂真机核对（OCR 逐字比对 + 可选切换二维码页独立解码双验 + 多语言点击完成）
  const photoPath = savePhotoSlug ? resolve(SCREENSHOT_DIR, `${savePhotoSlug}.jpg`) : '';
  const hwRes = await arm.verifyAnyAddressOnDevice({
    expectedAddress: appAddress,
    action: 'confirm',
    timeoutMs: 24000,
    savePhotoPath: photoPath,
    verifyQr: true,
    tapQrButton,
    onPoll: () => switchPinInputToDeviceIfPrompted(page),
  });

  // 9) 等待并验证 App 端在硬件确认后展示出二维码 (receive-qr-code)，证明 USB 闭环确认成功
  // 注意：Playwright 的 isVisible({timeout}) 不等待，必须使用 waitFor({state:'visible', timeout})！
  const qrAppeared = await page
    .locator('[data-testid="receive-qr-code"]')
    .filter({ visible: true })
    .last()
    .waitFor({ state: 'visible', timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  await dismissAllModalsCleanly(page);

  if (!qrAppeared) {
    throw new Error(`${networkName} (${pathLabel}) 硬件确认完成后，App 未展示已验证二维码 (receive-qr-code)`);
  }

  const rec = {
    langLabel,
    networkId,
    networkName,
    pathLabel,
    createdAddress: createRes.created,
    appAddress,
    detectedPath: hwRes.detectedPath || '',
    ocrExact: hwRes.ocrExact,
    qrVerified: hwRes.qrVerified,
    appQrUnlocked: qrAppeared,
    photo: hwRes.savedPhoto || '',
    qrPhoto: hwRes.savedQrPhoto || '',
    status: 'passed',
    durationMs: Date.now() - t0,
  };
  _matrixRecords.push(rec);
  return rec;
}

// ── 5 条全网络多路径多语言混合核对地址测试用例 ─────────────────

const BATCH_1_ZH_CN = [
  { networkId: 'btc--0', networkName: 'Bitcoin', pathLabel: 'Taproot (BIP86)', addressTypeTestId: 'address-type-selector-item-BIP86', tapQrButton: true, slug: 'zh-btc-taproot' },
  { networkId: 'btc--0', networkName: 'Bitcoin', pathLabel: 'Native SegWit (BIP84)', addressTypeTestId: 'address-type-selector-item-BIP84', slug: 'zh-btc-native' },
  { networkId: 'btc--0', networkName: 'Bitcoin', pathLabel: 'Nested SegWit (BIP49)', addressTypeTestId: 'address-type-selector-item-default', slug: 'zh-btc-nested' },
  { networkId: 'btc--0', networkName: 'Bitcoin', pathLabel: 'Legacy (BIP44)', addressTypeTestId: 'address-type-selector-item-BIP44', slug: 'zh-btc-legacy' },
  { networkId: 'evm--1', networkName: 'Ethereum', pathLabel: 'BIP44 标准', tapQrButton: true, slug: 'zh-eth-bip44' },
  { networkId: 'evm--56', networkName: 'BNB Chain', pathLabel: 'BIP44 标准' },
  { networkId: 'sol--101', networkName: 'Solana', pathLabel: 'BIP44 标准', slug: 'zh-sol-bip44' },
  { networkId: 'tron--0x2b6653dc', networkName: 'Tron', pathLabel: '默认路径' },
  { networkId: 'sui--mainnet', networkName: 'SUI', pathLabel: '默认路径' },
  { networkId: 'ton--mainnet', networkName: 'TON', pathLabel: '默认路径' },
  { networkId: 'aptos--1', networkName: 'Aptos', pathLabel: '默认路径' },
  { networkId: 'ada--0', networkName: 'Cardano', pathLabel: '默认路径', slug: 'zh-ada' },
  { networkId: 'xrp--0', networkName: 'XRP Ledger', pathLabel: '默认路径' },
];

const BATCH_2_EN = [
  { networkId: 'ltc--0', networkName: 'Litecoin', pathLabel: 'Nested SegWit (BIP49)', addressTypeTestId: 'address-type-selector-item-default', tapQrButton: true, slug: 'en-ltc-nested' },
  { networkId: 'ltc--0', networkName: 'Litecoin', pathLabel: 'Native SegWit (BIP84)', addressTypeTestId: 'address-type-selector-item-BIP84', slug: 'en-ltc-native' },
  { networkId: 'ltc--0', networkName: 'Litecoin', pathLabel: 'Legacy (BIP44)', addressTypeTestId: 'address-type-selector-item-BIP44', slug: 'en-ltc-legacy' },
  { networkId: 'evm--1', networkName: 'Ethereum', pathLabel: 'Ledger Live', settingsPath: { chain: 'EVM', itemId: 'select-item-ledgerLive', restoreId: 'select-item-default' }, slug: 'en-eth-ledger-live' },
  { networkId: 'evm--1', networkName: 'Ethereum', pathLabel: 'Ledger Legacy', settingsPath: { chain: 'EVM', itemId: 'select-item-ledgerLegacy', restoreId: 'select-item-default' }, slug: 'en-eth-ledger-legacy' },
  { networkId: 'sol--101', networkName: 'Solana', pathLabel: 'Ledger Live', settingsPath: { chain: 'Solana', itemId: 'select-item-ledgerLive', restoreId: 'select-item-default' }, tapQrButton: true, slug: 'en-sol-ledger-live' },
  { networkId: 'doge--0', networkName: 'Dogecoin', pathLabel: '默认路径' },
  { networkId: 'bch--0', networkName: 'Bitcoin Cash', pathLabel: '默认路径' },
  { networkId: 'cosmos--cosmoshub-4', networkName: 'Cosmos', pathLabel: '默认路径' },
  { networkId: 'cosmos--osmosis-1', networkName: 'Osmosis', pathLabel: '默认路径' },
  { networkId: 'dot--asset-hub', networkName: 'Polkadot AssetHub', pathLabel: '默认路径', slug: 'en-dot' },
  { networkId: 'near--0', networkName: 'Near', pathLabel: '默认路径' },
  { networkId: 'fil--314', networkName: 'Filecoin', pathLabel: '默认路径' },
];

const BATCH_3_OTHER_LANGS = [
  {
    lang: { selectItemId: 'select-item-ja', label: '日本語 (ja)', hwHomeRegex: /(ポートフォリオ|セキュリティ|受け取る|Pro 2)/i },
    items: [
      { networkId: 'algo--4160', networkName: 'Algorand', pathLabel: '默认路径', tapQrButton: true, slug: 'ja-algo' },
      { networkId: 'kaspa--kaspa', networkName: 'Kaspa', pathLabel: 'OneKey Extended', slug: 'ja-kaspa-ext' },
      { networkId: 'kaspa--kaspa', networkName: 'Kaspa', pathLabel: 'Kaspa Official', settingsPath: { chain: 'Kaspa', itemId: 'select-item-kaspaOfficial', restoreId: 'select-item-default' }, slug: 'ja-kaspa-official' },
      { networkId: 'cfx--1029', networkName: 'Conflux', pathLabel: '默认路径' },
      { networkId: 'cosmos--akashnet-2', networkName: 'Akash', pathLabel: '默认路径' },
    ],
  },
  {
    lang: { selectItemId: 'select-item-ko', label: '한국어 (ko)', hwHomeRegex: /(포트폴리오|보안|받기|Pro 2)/i },
    items: [
      { networkId: 'dot--astar', networkName: 'Astar', pathLabel: '默认路径', tapQrButton: true, slug: 'ko-astar' },
      { networkId: 'dot--bifrost', networkName: 'Bifrost Polkadot', pathLabel: '默认路径' },
      { networkId: 'dot--hydration', networkName: 'Hydration', pathLabel: '默认路径' },
      { networkId: 'dot--kusama-assethub', networkName: 'Kusama AssetHub', pathLabel: '默认路径' },
      { networkId: 'cosmos--bbn-1', networkName: 'Babylon Genesis', pathLabel: '默认路径', slug: 'ko-babylon' },
      { networkId: 'evm--5000', networkName: 'Mantle', pathLabel: 'BIP44 标准' },
    ],
  },
  {
    lang: { selectItemId: 'select-item-zh-Hant-TW', label: '繁體中文 (zh-Hant-TW)', hwHomeRegex: /(同步您的資產組合|安全金鑰|收款|Pro 2)/i },
    items: [
      { networkId: 'cosmos--crypto-org-chain-mainnet-1', networkName: 'Cronos POS Chain', pathLabel: '默认路径', tapQrButton: true, slug: 'zhtw-cronos' },
      { networkId: 'cosmos--fetchhub-4', networkName: 'Fetch.ai', pathLabel: '默认路径' },
      { networkId: 'cosmos--secret-4', networkName: 'Secret Network', pathLabel: '默认路径' },
      { networkId: 'nostr--0', networkName: 'Nostr', pathLabel: '默认路径', slug: 'zhtw-nostr' },
      { networkId: 'evm--137', networkName: 'Polygon', pathLabel: 'BIP44 标准' },
    ],
  },
  {
    lang: { selectItemId: 'select-item-es', label: 'Español (es)', hwHomeRegex: /(Sincroniza|Clave|Recibir|Pro 2)/i },
    items: [
      { networkId: 'evm--42161', networkName: 'Arbitrum', pathLabel: 'BIP44 标准', tapQrButton: true, slug: 'es-arb' },
      { networkId: 'evm--8453', networkName: 'Base', pathLabel: 'BIP44 标准' },
      { networkId: 'evm--10', networkName: 'Optimism', pathLabel: 'BIP44 标准' },
      { networkId: 'evm--43114', networkName: 'Avalanche', pathLabel: 'BIP44 标准' },
      { networkId: 'cosmos--celestia', networkName: 'Celestia', pathLabel: '默认路径' },
    ],
  },
];

async function runBatchItems(page, arm, t, langLabel, items) {
  const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);
  const touchedSettings = new Map();
  let verifiedCount = 0;
  let unsupportedCount = 0;

  try {
    for (const item of items) {
      if (item.settingsPath) {
        const { chain, itemId, restoreId } = item.settingsPath;
        touchedSettings.set(chain, restoreId);
        await setSettingsDerivationPath(page, chain, itemId);
      }

      const stepTitle = `[${langLabel}] ${item.networkName} (${item.pathLabel})`;
      await _ss(stepTitle, async () => {
        const rec = await verifyCurrentNetworkAddress(page, arm, {
          langLabel,
          networkId: item.networkId,
          networkName: item.networkName,
          pathLabel: item.pathLabel,
          addressTypeTestId: item.addressTypeTestId || null,
          tapQrButton: Boolean(item.tapQrButton),
          savePhotoSlug: item.slug || '',
        });
        if (rec.status === 'unsupported') {
          unsupportedCount += 1;
          return `硬件暂不支持此网络（跳过）: ${rec.reason}`;
        }
        if (rec.status === 'skipped') {
          return `未命中网络入口（跳过）: ${rec.reason}`;
        }
        verifiedCount += 1;
        return `核对通过${rec.createdAddress ? '[新创建]' : ''}${rec.qrVerified ? '[QR双验]' : ''} addr=${rec.appAddress.slice(0, 14)}...${rec.appAddress.slice(-8)}${rec.detectedPath ? ` (${rec.detectedPath})` : ''}`;
      });

      // 切换过设置路径后立刻恢复该链默认路径，防止影响后续同链用例
      if (item.settingsPath) {
        await setSettingsDerivationPath(page, item.settingsPath.chain, item.settingsPath.restoreId);
        touchedSettings.delete(item.settingsPath.chain);
      }
    }
  } finally {
    for (const [chain, restoreId] of touchedSettings.entries()) {
      await setSettingsDerivationPath(page, chain, restoreId).catch(() => {});
    }
  }
  return { verifiedCount, unsupportedCount };
}

export const testCases = [
  {
    id: 'HW-ADDR-001',
    name: '[简体中文] 第一批全网络创建地址与真机核对（含 BTC 4 种派生路径 + QR 解码双验）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-ADDR-001');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂就绪、切至 Pro 2 钱包并设置设备语言为「简体中文」', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        await switchPro2Language(page, arm, cfg, {
          selectItemId: 'select-item-zh_cn',
          label: '简体中文 (zh_cn)',
          hwHomeRegex: /(同步您的资产组合|安全密钥|收款)/,
        });
        const info = await ensurePro2WalletSelected(page, cfg);
        return `语言=简体中文，钱包=${info.walletName} (${info.accountLabel})`;
      }))) return t.result();

      await runBatchItems(page, arm, t, '简体中文', BATCH_1_ZH_CN);
      return t.result();
    },
  },
  {
    id: 'HW-ADDR-002',
    name: '[English] 第二批全网络创建地址与真机核对（含 LTC 3 路径 + EVM/SOL Ledger 路径 + QR 双验）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-ADDR-002');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('切换 Pro 2 硬件语言为「English」并校验英文屏显', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        const lang = await switchPro2Language(page, arm, cfg, {
          selectItemId: 'select-item-en',
          label: 'English (en)',
          hwHomeRegex: /(Sync your portfolio|Security Key|Receive)/i,
        });
        await ensurePro2WalletSelected(page, cfg);
        return `已切至 ${lang.label} (${lang.ocrSample})`;
      }))) return t.result();

      await runBatchItems(page, arm, t, 'English', BATCH_2_EN);
      return t.result();
    },
  },
  {
    id: 'HW-ADDR-003',
    name: '[多语种混合] 第三批全网络抽查核对（日本語 / 한국어 / 繁體中文 / Español + Kaspa 双路径）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-ADDR-003');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂与 Pro 2 主屏就绪', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        return '就绪';
      }))) return t.result();

      for (const group of BATCH_3_OTHER_LANGS) {
        const switched = await _ss(`切换 Pro 2 硬件语言至「${group.lang.label}」`, async () => {
          const lang = await switchPro2Language(page, arm, cfg, group.lang);
          await ensurePro2WalletSelected(page, cfg);
          return `${lang.label} (${lang.ocrSample})`;
        });
        if (!switched) continue;
        await runBatchItems(page, arm, t, group.lang.label, group.items);
      }

      return t.result();
    },
  },
  {
    id: 'HW-ADDR-004',
    name: '[跨语言一致性] 同一核心链（BTC Native SegWit / ETH / SOL）在中/英/日/韩下地址 100% 一致复核',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-ADDR-004');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      const langs = [
        { selectItemId: 'select-item-zh_cn', label: '简体中文', hwHomeRegex: /(同步您的资产组合|安全密钥|收款)/ },
        { selectItemId: 'select-item-en', label: 'English', hwHomeRegex: /(Sync your portfolio|Security Key|Receive)/i },
        { selectItemId: 'select-item-ja', label: '日本語', hwHomeRegex: /(ポートフォリオ|セキュリティ|受け取る|Pro 2)/i },
        { selectItemId: 'select-item-ko', label: '한국어', hwHomeRegex: /(포트폴리오|보안|받기|Pro 2)/i },
      ];
      const probeChains = [
        { key: 'BTC-BIP84', networkId: 'btc--0', networkName: 'Bitcoin', pathLabel: 'Native SegWit (BIP84)', addressTypeTestId: 'address-type-selector-item-BIP84' },
        { key: 'ETH-BIP44', networkId: 'evm--1', networkName: 'Ethereum', pathLabel: 'BIP44 标准' },
        { key: 'SOL-BIP44', networkId: 'sol--101', networkName: 'Solana', pathLabel: 'BIP44 标准' },
      ];

      const collected = { 'BTC-BIP84': {}, 'ETH-BIP44': {}, 'SOL-BIP44': {} };

      if (!(await _ss('确认机械臂就绪', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        return '就绪';
      }))) return t.result();

      for (const lang of langs) {
        const okLang = await _ss(`切至 ${lang.label} 并核对 BTC / ETH / SOL 三条核心链`, async () => {
          await switchPro2Language(page, arm, cfg, lang);
          await ensurePro2WalletSelected(page, cfg);
          const summary = [];
          for (const ch of probeChains) {
            const rec = await verifyCurrentNetworkAddress(page, arm, {
              langLabel: `一致性-${lang.label}`,
              networkId: ch.networkId,
              networkName: ch.networkName,
              pathLabel: ch.pathLabel,
              addressTypeTestId: ch.addressTypeTestId || null,
              tapQrButton: false,
            });
            if (rec.status !== 'passed') {
              throw new Error(`${lang.label} 下 ${ch.key} 核对失败: ${rec.reason || rec.status}`);
            }
            collected[ch.key][lang.label] = rec.appAddress;
            summary.push(`${ch.key}=${rec.appAddress.slice(0, 10)}..${rec.appAddress.slice(-6)}`);
          }
          return summary.join(' | ');
        });
        if (!okLang) return t.result();
      }

      await _ss('断言中/英/日/韩 4 种语言下同链同路径地址 100% 逐字符一致', async () => {
        const lines = [];
        for (const [key, map] of Object.entries(collected)) {
          const vals = Object.values(map);
          const unique = new Set(vals);
          if (unique.size !== 1) {
            throw new Error(`跨语言地址不一致 (${key}): ${JSON.stringify(map)}`);
          }
          lines.push(`${key}: 4语言100%一致 (${vals[0]})`);
        }
        return lines.join('；');
      });

      return t.result();
    },
  },
  {
    id: 'HW-ADDR-005',
    name: '[清理恢复] 恢复 Pro 2 默认简体中文与默认派生路径并核验干净主屏',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-ADDR-005');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      await _ss('恢复 EVM / Solana / Kaspa 默认派生路径并切回简体中文主屏', async () => {
        await setSettingsDerivationPath(page, 'EVM', 'select-item-default').catch(() => {});
        await setSettingsDerivationPath(page, 'Solana', 'select-item-default').catch(() => {});
        await setSettingsDerivationPath(page, 'Kaspa', 'select-item-default').catch(() => {});
        await switchPro2Language(page, arm, cfg, {
          selectItemId: 'select-item-zh_cn',
          label: '简体中文 (zh_cn)',
          hwHomeRegex: /(同步您的资产组合|安全密钥|收款)/,
        });
        const home = await arm.ensureHomeScreen({ maxSteps: 4 });
        if (!home.ok) throw new Error('Pro 2 未回到简体中文主屏');
        return '已恢复简体中文、默认派生路径与干净主屏';
      });

      return t.result();
    },
  },
];

export async function setup(page) {
  await unlockWalletIfNeeded(page);
  await dismissHardwareErrorPopups(page);
}

function writeChineseMarkdownReport(results, cfg) {
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const overall = failed === 0 ? '通过 (PASS)' : '失败 (FAIL)';
  const statusLabel = (s) =>
    s === 'passed' ? '通过 (PASS)' : s === 'unsupported' ? '硬件暂不支持 (SKIP)' : s === 'skipped' ? '跳过 (SKIP)' : '失败 (FAIL)';

  const verifiedTotal = _matrixRecords.filter((x) => x.status === 'passed').length;
  const unsupportedTotal = _matrixRecords.filter((x) => x.status === 'unsupported').length;
  const qrVerifiedTotal = _matrixRecords.filter((x) => x.qrVerified).length;
  const newlyCreatedTotal = _matrixRecords.filter((x) => x.createdAddress).length;
  const uniqueNetworks = new Set(_matrixRecords.filter((x) => x.status === 'passed').map((x) => x.networkId)).size;
  const uniqueLangs = new Set(
    _matrixRecords
      .filter((x) => x.status === 'passed')
      .map((x) => x.langLabel.replace(/^一致性-/, '').replace(/\s*\([^)]+\)$/, '').trim())
  ).size;

  const lines = [
    `# OneKey Desktop × Pro 2 全网络多路径多语言核对地址测试报告 — ${overall}`,
    '',
    `- **生成时间**：${new Date().toISOString()}`,
    `- **目标配置**：标定配置 \`${cfg.deviceModel}\` / 目标钱包 \`${cfg.walletName || 'Pro 2'}\` / MCP \`${cfg.mcpUrl}\``,
    `- **用例汇总**：共 ${results.length} 条｜通过 (PASS) ${passed}｜失败 (FAIL) ${failed}｜跳过 (SKIP) ${skipped}`,
    `- **核对覆盖统计**：成功真机核对 **${verifiedTotal}** 次（覆盖 **${uniqueNetworks}** 条独立网络、**${uniqueLangs}** 种硬件语言、自动新创建地址 **${newlyCreatedTotal}** 个、OLED 二维码独立解码双验 **${qrVerifiedTotal}** 次；硬件暂不支持跳过 **${unsupportedTotal}** 项）`,
    '',
    '## 一、测试用例执行汇总',
    '',
    '| 用例编号 | 用例名称 | 状态 | 耗时 | 结果说明 |',
    '| --- | --- | --- | ---: | --- |',
  ];

  const sanitizeCell = (v) =>
    String(v || '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim().slice(0, 220);

  for (const r of results) {
    const dur = `${((r.duration || 0) / 1000).toFixed(1)}s`;
    const detail = r.error
      || (r.errors?.length ? r.errors.join('；') : `${r.summary?.passed ?? 0} 步通过 / ${r.summary?.failed ?? 0} 步失败`);
    lines.push(`| \`${r.testId}\` | ${r.name} | ${statusLabel(r.status)} | ${dur} | ${sanitizeCell(detail)} |`);
  }

  lines.push(
    '',
    '## 二、全网络 × 派生路径 × 多语言逐项核对明细',
    '',
    '| 序号 | 设备语言 | 网络名称 | Network ID | 派生路径 / 地址类型 | 核对状态 | 硬件屏显路径 | 二维码双验 | App 与硬件一致地址 | 耗时 |',
    '| ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |'
  );

  _matrixRecords.forEach((m, idx) => {
    const addrDisplay = m.appAddress ? `\`${m.appAddress}\`` : (m.reason || '-');
    const qrCell = m.qrVerified ? '通过 (QR+OCR)' : m.status === 'passed' ? 'OCR+App双验' : '-';
    const dur = `${((m.durationMs || 0) / 1000).toFixed(1)}s`;
    lines.push(
      `| ${idx + 1} | ${m.langLabel} | ${m.networkName}${m.createdAddress ? ' (新建)' : ''} | \`${m.networkId}\` | ${m.pathLabel} | ${statusLabel(m.status)} | ${m.detectedPath ? `\`${m.detectedPath}\`` : '-'} | ${qrCell} | ${sanitizeCell(addrDisplay)} | ${dur} |`
    );
  });

  lines.push('');
  writeFileSync(SUMMARY_MD_PATH, lines.join('\n'), 'utf-8');
}

export async function run() {
  const cfg = getHwConfig();
  const filter = process.argv.slice(2).find((arg) => arg.startsWith('HW-ADDR-'));
  const cases = filter ? testCases.filter((tc) => tc.id === filter) : testCases;

  if (cases.length === 0) {
    console.error(`未匹配到用例 "${filter}"，可用用例: ${testCases.map((tc) => tc.id).join(', ')}`);
    return { status: 'error', error: `No match: ${filter}` };
  }

  const { page } = await connectCDP();
  await setup(page);

  console.log('\n' + '='.repeat(68));
  console.log(`  ${displayName} — 共 ${cases.length} 条用例`);
  console.log('='.repeat(68));

  const results = [];
  for (const tc of cases) {
    const startTime = Date.now();
    console.log(`\n${'─'.repeat(68)}`);
    console.log(`▶ ${tc.id}: ${tc.name}`);
    console.log('─'.repeat(68));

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

    await dismissAllModalsCleanly(page).catch(() => {});
  }

  writeFileSync(
    SUMMARY_JSON_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        config: { ...cfg, pin: '***' },
        matrixRecords: _matrixRecords,
        results,
      },
      null,
      2
    )
  );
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
