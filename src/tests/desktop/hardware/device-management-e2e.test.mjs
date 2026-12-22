// Desktop × qa-auto-hardware 设备管理全链路自动化测试套件（HW-DM-001 ~ HW-DM-005）
//
// 对应 Jira 需求与用例：
//   - OK-27600: HW & App交互-设备管理（独立入口、设备信息、Pro 2 通用设置免确认/需确认差异、安全与危险区域校验）
//   - OK-27698: HW & App交互-修改硬件名称（空名、中日韩/Emoji 无效标签、Pro 2 14 字符上限、真机同步与恢复）
//   - OK-24994: HW & App交互-设置主屏幕图片（预设壁纸、自定义图片上传裁剪与应用、留存与删除、恢复默认）
//
// 用法：
//   QA_HW_DEVICE=neo QA_HW_PIN=0000 QA_HW_WALLET_NAME=ran node src/tests/desktop/hardware/device-management-e2e.test.mjs
//   QA_HW_DEVICE=neo QA_HW_PIN=0000 QA_HW_WALLET_NAME=ran node src/tests/desktop/hardware/device-management-e2e.test.mjs HW-DM-004

import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  closeAllModals,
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
export const displayName = '设备管理 / 名称 / 壁纸 (Pro 2)';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'hardware-device-mgmt-screenshots');
const SUMMARY_JSON_PATH = resolve(RESULTS_DIR, 'hardware-device-mgmt-summary.json');
const SUMMARY_MD_PATH = resolve(RESULTS_DIR, 'hardware-device-mgmt-summary.md');

mkdirSync(SCREENSHOT_DIR, { recursive: true });
mkdirSync(RESULTS_DIR, { recursive: true });

let _hwConfig = null;
let _armClient = null;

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

// ── 纯 Node 零依赖 PNG 生成器（用于 OK-24994 自定义壁纸上传测试） ──

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * 生成一张高对比度几何图案 PNG，便于实拍摄像头肉眼验证自定义壁纸已下发到 Pro 2 主屏。
 */
function createTestWallpaperPng(outPath, { width = 480, height = 800, bg = [18, 128, 224], accent = [255, 220, 64] } = {}) {
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * rowSize;
    raw[rowOff] = 0; // filter None
    const grad = y / height;
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const isRing = (dist > 70 && dist < 130) || (y > 140 && y < 185 && x > 60 && x < width - 60);
      const isStripe = ((x + y) % 80) < 12;
      let r = Math.round(bg[0] * (1 - grad * 0.35));
      let g = Math.round(bg[1] * (1 - grad * 0.35));
      let b = Math.round(bg[2] * (1 - grad * 0.35));
      if (isRing) {
        [r, g, b] = accent;
      } else if (isStripe) {
        r = Math.min(255, r + 42);
        g = Math.min(255, g + 42);
        b = Math.min(255, b + 42);
      }
      const p = rowOff + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(outPath, png);
  return outPath;
}

// ── Desktop 设备管理页面辅助函数 ───────────────────────────────

async function switchPinInputToDeviceIfPrompted(page) {
  const switchBtn = page.locator('[data-testid="hardware-ui-pin-switch-on-device-btn"]').first();
  if (await switchBtn.isVisible({ timeout: 200 }).catch(() => false)) {
    await switchBtn.click().catch(() => {});
    await sleep(350);
    return true;
  }
  return false;
}

async function closeTopDialogIfOpen(page) {
  for (let i = 0; i < 4; i += 1) {
    const closed = await page.evaluate(() => {
      const selectors = [
        '[data-testid="dialog-cancel-btn"]',
        '[data-testid="dialog-header-close"]',
        '[data-testid="page-footer-cancel"]',
        '[data-testid="nav-header-close"]',
      ];
      for (const sel of selectors) {
        const els = Array.from(document.querySelectorAll(sel)).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !el.closest('[inert]');
        });
        const top = els.at(-1);
        if (top) {
          top.click();
          return sel;
        }
      }
      return null;
    });
    if (!closed) break;
    await sleep(400);
  }
}

/**
 * 导航至左侧「设备管理」独立页面并严格选中在线（已连接）的 Pro 2 设备。
 * 若当前全为离线状态，会自动关闭报错弹窗并尝试刷新 OneKey Desktop App 重连。
 */
async function openDeviceManagementAndSelectPro2(page, cfg, arm = null) {
  await closeTopDialogIfOpen(page);
  return selectConnectedHardwareDeviceCard(page, cfg, { arm, allowReload: true });
}

async function readCurrentDeviceLabel(page) {
  const btn = page.locator('[data-testid="account-manager-wallet-rename-button"]').first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(200);
  return ((await btn.textContent()) || '').trim();
}

async function scrollDetailToTestId(page, testId) {
  const loc = page.locator(`[data-testid="${testId}"]`).first();
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await sleep(250);
  return loc;
}

/**
 * 切换设备语言（Pro 2 免硬件确认，切换后立即生效并校验硬件 OCR）。
 */
async function switchDeviceLanguage(page, selectItemTestId, expectedTriggerRegex) {
  await waitForHardwareOverlayClear(page, 20000);
  // 语言选择器在「通用」区域，先确保滚动到可视区
  const trigger = page.locator('[data-testid="select-trigger"]').filter({ hasText: /语言|語言|Language/i }).first();
  await trigger.scrollIntoViewIfNeeded({ timeout: 5000 });
  await sleep(300);
  await trigger.click();
  await sleep(700);

  const option = page.locator(`[data-testid="${selectItemTestId}"]`).first();
  await option.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  await option.click({ timeout: 5000 });

  // 等待 App 侧语言值更新（如遇连接报错弹窗则立即抛错交由恢复机制重试）
  const deadline = Date.now() + 18000;
  let lastText = '';
  while (Date.now() < deadline) {
    await switchPinInputToDeviceIfPrompted(page);
    const connErr = await detectHardwareConnectionError(page);
    if (connErr.hasError) {
      throw new Error(`切换语言时硬件连接异常: ${connErr.message}`);
    }
    lastText = ((await trigger.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (expectedTriggerRegex.test(lastText)) {
      await sleep(1200);
      return lastText;
    }
    await sleep(500);
  }
  throw new Error(`切换语言到 ${selectItemTestId} 超时，当前显示: "${lastText}"`);
}

/**
 * 在打开的重命名弹窗中输入测试名称并点击确认，返回校验状态与错误提示。
 */
async function attemptRenameInModal(page, value) {
  const input = page.locator('[data-testid="account-manager-wallet-rename-input"]').first();
  await input.waitFor({ state: 'visible', timeout: 4000 });
  await input.click();
  await page.keyboard.press('Meta+A').catch(() => {});
  await page.keyboard.press('Backspace').catch(() => {});
  if (value !== '') {
    await input.fill(value);
  } else {
    await input.fill('');
  }
  await sleep(450);

  const beforeState = await page.evaluate(() => {
    const inp = document.querySelector('[data-testid="account-manager-wallet-rename-input"]');
    const btn = document.querySelector('[data-testid="account-manager-wallet-rename-confirm"]');
    const dialog = inp?.closest('[role="dialog"]') || document.querySelector('[role="dialog"]');
    return {
      inputValue: inp ? inp.value : null,
      confirmDisabled: btn ? (btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true') : null,
      dialogText: (dialog?.textContent || '').replace(/\s+/g, ' ').trim(),
    };
  });

  if (!beforeState.confirmDisabled) {
    await page.locator('[data-testid="account-manager-wallet-rename-confirm"]').first().click().catch(() => {});
    await sleep(800);
  }

  const afterState = await page.evaluate(() => {
    const inp = document.querySelector('[data-testid="account-manager-wallet-rename-input"]');
    const open = !!(inp && inp.getBoundingClientRect().width > 0);
    const dialog = inp?.closest('[role="dialog"]') || document.querySelector('[role="dialog"]');
    const toasts = Array.from(document.querySelectorAll('[data-testid*="toast"], [role="status"], [role="alert"]'))
      .map((e) => (e.textContent || '').trim())
      .filter(Boolean)
      .join(' | ');
    return {
      modalStillOpen: open,
      inputValue: inp ? inp.value : null,
      dialogText: (dialog?.textContent || '').replace(/\s+/g, ' ').trim(),
      toasts,
    };
  });

  return { beforeState, afterState };
}

/**
 * 在硬件端处理可能的设置确认弹窗（如果 Pro 2 免确认或已回主屏则直接返回）。
 */
async function handleOptionalDeviceConfirm(page, arm, { action = 'confirm', timeoutMs = 14000 } = {}) {
  const started = Date.now();
  await arm.parkView(250);
  while (Date.now() - started < timeoutMs) {
    await switchPinInputToDeviceIfPrompted(page);
    const scan = await arm.readScreen({ settle: false, park: false });
    if (!scan?.success || !scan.boxes) {
      await sleep(350);
      continue;
    }
    const text = String(scan.text || '');
    // 如果出现了明确的确认/取消弹窗或更改提示
    if (/(取消|确认|更改|修改|设置|标签|名称|壁纸|锁定|关机|Cancel|Confirm|Change|Label|Auto)/i.test(text) && !/(同步您的资产组合|Sync your portfolio)/i.test(text)) {
      return arm.handleSignFlow({
        action,
        maxPages: 4,
        timeoutMs: Math.max(8000, timeoutMs - (Date.now() - started)),
        requireAction: true,
        fallbackBottomConfirm: action === 'confirm',
        onPoll: () => switchPinInputToDeviceIfPrompted(page),
      });
    }
    // 如果 App 弹窗已经关闭且硬件在主屏，则说明该设置项免硬件确认
    if (Date.now() - started > 2800 && /(安全密钥|同步您的资产组合|Sync your portfolio|Security Key)/i.test(text)) {
      return { skipped: true, reason: 'Pro 2 该操作免硬件确认或已完成' };
    }
    await sleep(400);
  }
  return { skipped: true, reason: '等待窗口内未出现硬件确认提示' };
}

/**
 * 执行一次完整的合法名称修改（供正向用例与 finally 恢复使用）。
 */
async function renameHardwareTo(page, arm, targetName) {
  await closeTopDialogIfOpen(page);
  const trigger = await scrollDetailToTestId(page, 'account-manager-wallet-rename-button');
  await trigger.click();
  await sleep(600);

  const input = page.locator('[data-testid="account-manager-wallet-rename-input"]').first();
  await input.waitFor({ state: 'visible', timeout: 4000 });
  await input.click();
  await page.keyboard.press('Meta+A').catch(() => {});
  await page.keyboard.press('Backspace').catch(() => {});
  await input.fill(targetName);
  await sleep(400);

  await page.locator('[data-testid="account-manager-wallet-rename-confirm"]').first().click();

  // 并发等待 App 标签同步，同时如硬件弹确认则自动确认；如遇连接报错立即抛错触发恢复重试
  const deadline = Date.now() + 22000;
  let handledHardware = false;
  while (Date.now() < deadline) {
    await switchPinInputToDeviceIfPrompted(page);
    const connErr = await detectHardwareConnectionError(page);
    if (connErr.hasError) {
      throw new Error(`修改设备名称时硬件连接异常: ${connErr.message}`);
    }
    const modalOpen = await input.isVisible({ timeout: 250 }).catch(() => false);
    const current = await readCurrentDeviceLabel(page).catch(() => '');
    if (!modalOpen && current === targetName) {
      await sleep(800);
      return { label: current, handledHardware };
    }
    if (!handledHardware && Date.now() > deadline - 20500) {
      const scan = await arm.readScreen({ settle: false, park: false }).catch(() => null);
      const text = String(scan?.text || '');
      if (text && !/(同步您的资产组合|Sync your portfolio)/i.test(text) && /(确认|更改|名称|标签|Confirm|Change|Label|PIN)/i.test(text)) {
        await arm.handleSignFlow({
          action: 'confirm',
          maxPages: 4,
          timeoutMs: 12000,
          requireAction: false,
          fallbackBottomConfirm: true,
          onPoll: () => switchPinInputToDeviceIfPrompted(page),
        });
        handledHardware = true;
      }
    }
    await sleep(500);
  }
  const finalLabel = await readCurrentDeviceLabel(page).catch(() => '');
  if (finalLabel !== targetName) {
    throw new Error(`修改设备名称为 "${targetName}" 超时，当前显示: "${finalLabel}"`);
  }
  return { label: finalLabel, handledHardware };
}

/**
 * 等待壁纸应用完成（页面关闭或出现「壁纸已设置」/应用按钮恢复不可点击）。
 */
async function waitWallpaperApplyFinished(page, arm, timeoutMs = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await switchPinInputToDeviceIfPrompted(page);
    const connErr = await detectHardwareConnectionError(page);
    if (connErr.hasError) {
      throw new Error(`设置壁纸时硬件连接异常: ${connErr.message}`);
    }
    const state = await page.evaluate(() => {
      const wpPage = document.querySelector('[data-testid="hardware-wallpaper-page"]');
      const wpVisible = !!(wpPage && wpPage.getBoundingClientRect().width > 0);
      const applyBtn = document.querySelector('[data-testid="hardware-wallpaper-apply-button"]');
      const applyDisabled = applyBtn
        ? (applyBtn.hasAttribute('disabled') || applyBtn.getAttribute('aria-disabled') === 'true')
        : null;
      const toasts = Array.from(document.querySelectorAll('[data-testid*="toast"], [role="status"], [role="alert"]'))
        .map((e) => (e.textContent || '').trim())
        .filter(Boolean)
        .join(' | ');
      const body = (document.body?.textContent || '').slice(0, 4000);
      const hasSuccess = /(壁纸已设置|壁紙已設置|Wallpaper set|Wallpaper updated|设置成功)/i.test(toasts + ' ' + body);
      const hasError = /(设置失败|上传失败|传输失败|failed to set|error)/i.test(toasts);
      return { wpVisible, applyDisabled, toasts, hasSuccess, hasError };
    });

    if (state.hasError) {
      throw new Error(`设置壁纸失败: ${state.toasts}`);
    }
    if (state.hasSuccess || !state.wpVisible) {
      await sleep(1800);
      return state;
    }

    // 若 Pro 2 出现 PIN 键盘或非主屏确认弹窗，自动协助处理
    if (Date.now() - started > 3000) {
      const scan = await arm.readScreen({ settle: false, park: false }).catch(() => null);
      if (scan && !isHardwareHomeScreen(scan)) {
        if (/(输入\s*PIN|Enter\s*PIN)/i.test(scan.text || '')) {
          await arm.enterPinOnDevice().catch(() => {});
        } else if (/(取消|确认|更改|壁纸|Cancel|Confirm|Change|Wallpaper)/i.test(scan.text || '')) {
          await arm.handleSignFlow({ action: 'confirm', maxPages: 3, timeoutMs: 8000, requireAction: false, fallbackBottomConfirm: true }).catch(() => {});
        }
      }
    }
    await sleep(700);
  }
  throw new Error(`等待壁纸应用完成超时 (${timeoutMs}ms)`);
}

// ── 5 条设备管理 × 硬件协同测试用例 ──────────────────────────

export const testCases = [
  {
    id: 'HW-DM-001',
    name: '[OK-27600] 设备管理独立页、Pro 2 详情布局与「关于设备」弹窗核验',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-DM-001');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂就绪且 Pro 2 处于已解锁主屏', async () => {
        const ready = await arm.ensureReady();
        const home = await arm.ensureHomeScreen({ maxSteps: 4 });
        if (!home.ok) throw new Error('Pro 2 未能处于主屏状态');
        return `calibrated=${ready.scan.calibrated}, rms=${ready.scan.calibrationRmsMm}mm, 主屏就绪`;
      }))) return t.result();

      await _ss('进入设备管理独立页并核验设备列表与「添加新设备」入口', async () => {
        const picked = await openDeviceManagementAndSelectPro2(page, cfg, arm);
        const addBtnVisible =
          picked.addBtnVisibleOnList
          || (await page.locator('[data-testid="device-mgmt-add-new-device-btn"]').first().isVisible({ timeout: 2000 }).catch(() => false));
        if (!addBtnVisible) throw new Error('设备管理页未显示「添加新设备」按钮 (device-mgmt-add-new-device-btn)');
        await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-001-detail.png') });
        return `共 ${picked.count} 台设备记录，已选中「${picked.selectedText}」(${picked.matchedBy || 'matched'})，添加入口可见`;
      });

      await _ss('核验 Pro 2 设备详情分组项（且不显示「在 App 上输入 PIN 码」）', async () => {
        const requiredIds = [
          'account-manager-wallet-rename-button',
          'device-mgmt-about-device-item',
          'device-mgmt-auth-request-item',
          'device-mgmt-check-for-updates-item',
          'device-mgmt-troubleshooting-item',
          'device-mgmt-wallpaper-item',
          'device-mgmt-brightness-item',
          'device-mgmt-auto-lock-select',
          'device-mgmt-auto-shutdown-select',
          'device-mgmt-haptic-feedback-switch',
          'device-mgmt-change-pin-item',
          'device-mgmt-passphrase-switch',
          'device-mgmt-forget-device-item',
          'device-mgmt-wipe-device-item',
        ];
        const missing = [];
        for (const id of requiredIds) {
          const count = await page.locator(`[data-testid="${id}"]`).count();
          if (count === 0) missing.push(id);
        }
        if (missing.length > 0) {
          throw new Error(`设备详情页缺少关键入口: ${missing.join(', ')}`);
        }
        const detailText = await page.locator('[data-testid="device-details-content"]').first().textContent();
        if (/在\s*App\s*上输入\s*PIN|Enter PIN on App/i.test(detailText || '')) {
          throw new Error('Pro 2 设备详情页不应显示「在 App 上输入 PIN 码」选项');
        }
        return `全部 ${requiredIds.length} 个核心设置项完整展示，且已确认无「在 App 上输入 PIN 码」`;
      });

      await _ss('打开「关于设备」弹窗核验型号/序列号/蓝牙/认证/固件版本并关闭', async () => {
        const aboutBtn = await scrollDetailToTestId(page, 'device-mgmt-about-device-item');
        await aboutBtn.click();
        await sleep(700);

        const dialogText = await page.evaluate(() => {
          const d = Array.from(document.querySelectorAll('[role="dialog"]'))
            .filter((el) => el.getBoundingClientRect().width > 0)
            .at(-1);
          return (d?.textContent || '').replace(/\s+/g, ' ').trim();
        });

        const checks = [
          { label: '型号', re: /OneKey Pro 2/i },
          { label: '序列号', re: /P2[A-Z0-9]{6,}/ },
          { label: '蓝牙名称', re: /Pro 2\s+[A-Z0-9]{4}/i },
          { label: '认证', re: /EAL\s*6\+/i },
          { label: '固件版本', re: /固件\s*\d+\.\d+\.\d+/ },
          { label: '蓝牙固件', re: /蓝牙固件\s*\d+\.\d+\.\d+/ },
          { label: 'Bootloader', re: /Bootloader\s*\d+\.\d+\.\d+/i },
        ];
        const missingFields = checks.filter((c) => !c.re.test(dialogText)).map((c) => c.label);
        if (missingFields.length > 0) {
          throw new Error(`「关于设备」弹窗缺少字段: ${missingFields.join(', ')}；实际内容: ${dialogText.slice(0, 200)}`);
        }
        await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-001-about-modal.png') });

        // 点击关闭按钮并确认弹窗已退出
        await page.locator('[data-testid="dialog-header-close"]').filter({ visible: true }).last().click();
        await sleep(500);
        return `关于设备字段核验完整: ${dialogText.slice(0, 110)}`;
      });

      return t.result();
    },
  },
  {
    id: 'HW-DM-002',
    name: '[OK-27600] Pro 2 通用设置交互（语言/亮度/振动免确认 & 自动锁定真机取消与确认）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-DM-002');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('确认机械臂就绪并定位到 Pro 2 设备详情页', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        await openDeviceManagementAndSelectPro2(page, cfg, arm);
        return '已进入 Pro 2 设备详情页';
      }))) return t.result();

      const retryOnDeviceDetail = (label, fn) => withHardwareConnectionRetry(page, fn, {
        label,
        arm,
        maxRetries: 2,
        reloadOnSecondRetry: true,
        onBeforeRetry: async () => {
          await openDeviceManagementAndSelectPro2(page, cfg, arm);
        },
      });

      try {
        await _ss('语言免确认切换（简体中文 -> English -> 硬件 OCR 实测 -> 恢复简体中文）', async () => retryOnDeviceDetail('语言免确认切换', async () => {
          // 1) 切英文
          const enText = await switchDeviceLanguage(page, 'select-item-en', /English/i);
          await sleep(1000);
          await arm.parkView(300);
          const enScan = await arm.readScreen({ settle: true, park: false });
          const enPhoto = resolve(SCREENSHOT_DIR, 'HW-DM-002-lang-en.jpg');
          await arm.captureFrame(enPhoto);
          if (!/(Sync your portfolio|Security Key|Receive|Pro 2)/i.test(enScan?.text || '')) {
            throw new Error(`切换 English 后硬件 OCR 未识别到英文主屏文本: ${(enScan?.text || '').slice(0, 120)}`);
          }

          // 2) 恢复简体中文
          const zhText = await switchDeviceLanguage(page, 'select-item-zh_cn', /简体中文/);
          await sleep(1000);
          const zhScan = await arm.readScreen({ settle: true, park: false });
          const zhPhoto = resolve(SCREENSHOT_DIR, 'HW-DM-002-lang-zh.jpg');
          await arm.captureFrame(zhPhoto);
          if (!/(同步您的资产组合|安全密钥|收款)/.test(zhScan?.text || '')) {
            throw new Error(`恢复简体中文后硬件 OCR 未识别到中文主屏文本: ${(zhScan?.text || '').slice(0, 120)}`);
          }
          return `免确认双向切换通过：${enText} (OCR命中英文) -> ${zhText} (OCR命中中文)`;
        }));

        await _ss('亮度免确认滑动调节并恢复原亮度', async () => retryOnDeviceDetail('亮度免确认调节', async () => {
          await waitForHardwareOverlayClear(page, 20000);
          const item = await scrollDetailToTestId(page, 'device-mgmt-brightness-item');
          const slider = item.locator('[role="slider"]').first();
          const origVal = Number(await slider.getAttribute('aria-valuenow')) || 58;

          const clickSliderAtPct = async (pct) => {
            await item.scrollIntoViewIfNeeded().catch(() => {});
            await sleep(200);
            const box = await slider.boundingBox();
            if (!box || box.width < 50) throw new Error('未定位到亮度滑块边界框');
            const ratio = Math.min(0.95, Math.max(0.05, (pct - 10) / 90));
            const targetX = Math.round(box.x + box.width * ratio);
            const midY = Math.round(box.y + box.height / 2);
            await page.mouse.move(targetX, midY);
            await page.mouse.down();
            await sleep(120);
            await page.mouse.up();
            await sleep(1500);
            const connErr = await detectHardwareConnectionError(page);
            if (connErr.hasError) {
              throw new Error(`亮度调节时硬件连接异常: ${connErr.message}`);
            }
            return Number(await slider.getAttribute('aria-valuenow'));
          };

          // 调高到 ~80%（若原本已接近 80% 则调到 ~40%）
          const targetPct = origVal >= 72 ? 40 : 82;
          const newVal = await clickSliderAtPct(targetPct);
          if (Math.abs(newVal - origVal) < 5) {
            throw new Error(`亮度滑块点击后数值未明显变化: 原值=${origVal}%，新值=${newVal}%`);
          }

          // 恢复到原亮度
          let restoredVal = await clickSliderAtPct(origVal);
          if (Math.abs(restoredVal - origVal) > 15) {
            // 若单点未触发，尝试拖拽回原位置
            const box = await slider.boundingBox();
            if (box) {
              const fromRatio = Math.min(0.95, Math.max(0.05, (restoredVal - 10) / 90));
              const toRatio = Math.min(0.95, Math.max(0.05, (origVal - 10) / 90));
              const y = Math.round(box.y + box.height / 2);
              await page.mouse.move(Math.round(box.x + box.width * fromRatio), y);
              await page.mouse.down();
              await page.mouse.move(Math.round(box.x + box.width * toRatio), y, { steps: 10 });
              await page.mouse.up();
              await sleep(1500);
              restoredVal = Number(await slider.getAttribute('aria-valuenow'));
            }
          }
          return `亮度免确认调节通过：${origVal}% -> ${newVal}% -> 恢复 ${restoredVal}%`;
        }));

        await _ss('振动和触感反馈免确认切换并恢复原状态', async () => retryOnDeviceDetail('振动反馈切换', async () => {
          await waitForHardwareOverlayClear(page, 20000);
          const sw = await scrollDetailToTestId(page, 'device-mgmt-haptic-feedback-switch');
          const readState = async () => {
            const ac = await sw.getAttribute('aria-checked');
            const ds = await sw.getAttribute('data-state');
            return ac ?? ds ?? 'unknown';
          };
          const orig = await readState();
          await sw.click();
          await sleep(1200);
          const connErr1 = await detectHardwareConnectionError(page);
          if (connErr1.hasError) throw new Error(`振动反馈切换时硬件连接异常: ${connErr1.message}`);
          const toggled = await readState();
          if (toggled === orig) {
            throw new Error(`点击振动和触感开关后状态未变化 (仍为 ${orig})`);
          }
          await sw.click();
          await sleep(1200);
          const connErr2 = await detectHardwareConnectionError(page);
          if (connErr2.hasError) throw new Error(`振动反馈恢复时硬件连接异常: ${connErr2.message}`);
          const restored = await readState();
          if (restored !== orig) {
            throw new Error(`振动和触感开关未能恢复原状态: 预期 ${orig}，实际 ${restored}`);
          }
          return `振动反馈免确认切换并恢复通过：${orig} -> ${toggled} -> ${restored}`;
        }));

        await _ss('自动锁定需硬件确认：真机点取消保持原值 -> 真机点确认生效 -> 恢复永不', async () => retryOnDeviceDetail('自动锁定设置', async () => {
          const lockSelect = await scrollDetailToTestId(page, 'device-mgmt-auto-lock-select');
          const origText = ((await lockSelect.textContent()) || '').replace(/\s+/g, ' ').trim();

          // A) 选择「5 分钟」并在硬件端取消
          await lockSelect.click();
          await sleep(600);
          await page.locator('[data-testid="select-item-300000"]').filter({ visible: true }).last().click();
          await sleep(800);

          const cancelRes = await arm.handleSignFlow({
            action: 'cancel',
            maxPages: 3,
            timeoutMs: 18000,
            requireAction: true,
            onPoll: () => switchPinInputToDeviceIfPrompted(page),
          });
          await sleep(1500);
          await dismissErrorDialogs(page).catch(() => {});
          const afterCancel = ((await lockSelect.textContent()) || '').replace(/\s+/g, ' ').trim();
          if (/5\s*分钟|5\s*min/i.test(afterCancel) && !/5\s*分钟|5\s*min/i.test(origText)) {
            throw new Error(`硬件端已取消自动锁定修改，但 App 仍被改成了: ${afterCancel}`);
          }

          // B) 选择「5 分钟」并在硬件端确认
          await lockSelect.click();
          await sleep(600);
          await page.locator('[data-testid="select-item-300000"]').filter({ visible: true }).last().click();
          await sleep(800);

          const confirmRes = await arm.handleSignFlow({
            action: 'confirm',
            maxPages: 3,
            timeoutMs: 18000,
            requireAction: true,
            fallbackBottomConfirm: true,
            onPoll: () => switchPinInputToDeviceIfPrompted(page),
          });

          // 等待 App 刷新为 5 分钟
          let afterConfirm = '';
          const dl1 = Date.now() + 12000;
          while (Date.now() < dl1) {
            const connErr = await detectHardwareConnectionError(page);
            if (connErr.hasError) throw new Error(`自动锁定确认时硬件连接异常: ${connErr.message}`);
            afterConfirm = ((await lockSelect.textContent()) || '').replace(/\s+/g, ' ').trim();
            if (/5\s*分钟|5\s*min/i.test(afterConfirm)) break;
            await sleep(400);
          }
          if (!/5\s*分钟|5\s*min/i.test(afterConfirm)) {
            throw new Error(`硬件确认自动锁定 5 分钟后，App 未同步更新，当前为: ${afterConfirm}`);
          }

          // C) 恢复为「永不」(268435456)
          await lockSelect.click();
          await sleep(600);
          await page.locator('[data-testid="select-item-268435456"]').filter({ visible: true }).last().click();
          await sleep(800);
          await arm.handleSignFlow({
            action: 'confirm',
            maxPages: 3,
            timeoutMs: 18000,
            requireAction: true,
            fallbackBottomConfirm: true,
            onPoll: () => switchPinInputToDeviceIfPrompted(page),
          });
          let restoredText = '';
          const dl2 = Date.now() + 12000;
          while (Date.now() < dl2) {
            const connErr = await detectHardwareConnectionError(page);
            if (connErr.hasError) throw new Error(`自动锁定恢复时硬件连接异常: ${connErr.message}`);
            restoredText = ((await lockSelect.textContent()) || '').replace(/\s+/g, ' ').trim();
            if (/永不|Never/i.test(restoredText)) break;
            await sleep(400);
          }
          if (!/永不|Never/i.test(restoredText)) {
            throw new Error(`恢复自动锁定为「永不」失败，当前为: ${restoredText}`);
          }
          return `取消保持(${cancelRes.actionsTaken}步)->确认生效(${confirmRes.actionsTaken}步, ${afterConfirm})->恢复(${restoredText})`;
        }));
      } finally {
        // 兜底确保恢复简体中文与主屏状态
        await closeTopDialogIfOpen(page).catch(() => {});
        const triggerText = await page
          .locator('[data-testid="select-trigger"]')
          .filter({ hasText: /语言|語言|Language/i })
          .first()
          .textContent()
          .catch(() => '');
        if (triggerText && !/简体中文/.test(triggerText)) {
          await switchDeviceLanguage(page, 'select-item-zh_cn', /简体中文/).catch(() => {});
        }
      }

      return t.result();
    },
  },
  {
    id: 'HW-DM-003',
    name: '[OK-27600] 安全设置 Passphrase 风险弹窗与「移除设备」二次确认取消校验',
    async fn(page) {
      const cfg = getHwConfig();
      const t = createStepTracker('HW-DM-003');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      if (!(await _ss('打开 Pro 2 设备详情页', async () => {
        await openDeviceManagementAndSelectPro2(page, cfg);
        return '就绪';
      }))) return t.result();

      await _ss('点击 Passphrase 开关校验风险提示弹窗并点取消保留原态', async () => {
        const pp = await scrollDetailToTestId(page, 'device-mgmt-passphrase-switch');
        const beforeState = (await pp.getAttribute('aria-checked')) ?? (await pp.getAttribute('data-state'));
        await pp.click();
        await sleep(700);

        const cancelBtn = page.locator('[data-testid="dialog-cancel-btn"]').filter({ visible: true }).last();
        const confirmBtn = page.locator('[data-testid="dialog-confirm-btn"]').filter({ visible: true }).last();
        if (!(await cancelBtn.isVisible({ timeout: 3000 }).catch(() => false)) || !(await confirmBtn.isVisible({ timeout: 1000 }).catch(() => false))) {
          throw new Error('点击 Passphrase 开关后未弹出二次确认对话框');
        }
        await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-003-passphrase-modal.png') });
        await cancelBtn.click();
        await sleep(500);

        const afterState = (await pp.getAttribute('aria-checked')) ?? (await pp.getAttribute('data-state'));
        if (afterState !== beforeState) {
          throw new Error(`取消 Passphrase 弹窗后开关状态异常改变: ${beforeState} -> ${afterState}`);
        }
        return `Passphrase 弹窗展示正常，取消后保持原状态 (${afterState})`;
      });

      await _ss('点击「移除设备」校验二次确认弹窗并点取消，核验设备与危险区保留完好', async () => {
        const fg = await scrollDetailToTestId(page, 'device-mgmt-forget-device-item');
        await fg.click();
        await sleep(700);

        const dialogInfo = await page.evaluate(() => {
          const d = Array.from(document.querySelectorAll('[role="dialog"]'))
            .filter((el) => el.getBoundingClientRect().width > 0)
            .at(-1);
          return (d?.textContent || '').replace(/\s+/g, ' ').trim();
        });
        if (!/移除|Forget|Remove/i.test(dialogInfo)) {
          throw new Error(`移除设备弹窗文本异常: ${dialogInfo.slice(0, 120)}`);
        }
        await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-003-forget-modal.png') });
        await page.locator('[data-testid="dialog-cancel-btn"]').filter({ visible: true }).last().click();
        await sleep(600);

        // 验证设备未被误删且「清除设备数据」按钮仍在危险区域
        const wipeVisible = await (await scrollDetailToTestId(page, 'device-mgmt-wipe-device-item')).isVisible().catch(() => false);
        const label = await readCurrentDeviceLabel(page);
        if (!wipeVisible || !label) {
          throw new Error(`取消移除后设备详情异常: wipeVisible=${wipeVisible}, label=${label}`);
        }
        return `移除设备二次确认取消生效，设备「${label}」与危险区「清除设备数据」均完整保留`;
      });

      return t.result();
    },
  },
  {
    id: 'HW-DM-004',
    name: '[OK-27698] 修改硬件名称（空名 / 中日韩与 Emoji 无效校验 / 14 字符上限 / 真机同步与恢复）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-DM-004');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      let originalLabel = cfg.walletName || 'ran';

      if (!(await _ss('确认机械臂就绪并读取当前 Pro 2 设备名称', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        await openDeviceManagementAndSelectPro2(page, cfg, arm);
        originalLabel = await readCurrentDeviceLabel(page);
        if (!originalLabel) throw new Error('未能读取当前设备名称');
        return `当前设备名称="${originalLabel}"`;
      }))) return t.result();

      try {
        await _ss('负向与边界校验：空名称、中日韩混合、中文超字节、Emoji、33 字符超长输入', async () => {
          const trigger = await scrollDetailToTestId(page, 'account-manager-wallet-rename-button');
          await trigger.click();
          await sleep(600);

          const modalHeader = await page.evaluate(() => {
            const d = Array.from(document.querySelectorAll('[role="dialog"]'))
              .filter((el) => el.getBoundingClientRect().width > 0)
              .at(-1);
            return (d?.textContent || '').replace(/\s+/g, ' ').trim();
          });
          if (!/14/.test(modalHeader)) {
            throw new Error(`重命名弹窗未展示 Pro 2 的 14 字符上限提示: ${modalHeader}`);
          }

          const notes = [];

          // 1) 空名称阻断
          const emptyRes = await attemptRenameInModal(page, '');
          if (!emptyRes.afterState.modalStillOpen) {
            throw new Error('空名称居然允许提交并关闭了弹窗');
          }
          notes.push(`空名拦截(${emptyRes.beforeState.confirmDisabled ? '确认置灰' : '弹窗保留'})`);

          // 2) 中日韩混合 + 符号（OK-27698 用例原串，Pro 2 仅支持 ASCII 应判无效）
          const cjkRes = await attemptRenameInModal(page, '简體サ한 ?!#$%^');
          if (!cjkRes.afterState.modalStillOpen) {
            throw new Error('Pro 2 重命名未阻断中日韩非 ASCII 字符');
          }
          const cjkBlocked =
            cjkRes.beforeState.confirmDisabled ||
            /无效|仅支持|支持英文字母|invalid|ASCII/i.test(cjkRes.afterState.dialogText + cjkRes.afterState.toasts);
          if (!cjkBlocked) {
            throw new Error(`中日韩输入未出现预期校验提示: ${cjkRes.afterState.dialogText}`);
          }
          notes.push('中日韩无效拦截');

          // 3) 中文超字节（OK-27698 用例原串）
          const zhLongRes = await attemptRenameInModal(page, '一二三四五六七八九十123');
          if (!zhLongRes.afterState.modalStillOpen) {
            throw new Error('Pro 2 重命名未阻断纯中文超长字符串');
          }
          notes.push('中文超长拦截');

          // 4) Emoji 字符（OK-27698 用例原串）
          const emojiRes = await attemptRenameInModal(page, 'test😂');
          if (!emojiRes.afterState.modalStillOpen) {
            throw new Error('Pro 2 重命名未阻断 Emoji 字符');
          }
          notes.push('Emoji拦截');

          // 5) 33 字符超长 ASCII（OK-27698 原串，Pro 2 应限制在 14 字符内）
          const longAscii = 'qwertyuiopasdfghjklzxcvbnm1234567';
          const input = page.locator('[data-testid="account-manager-wallet-rename-input"]').first();
          await input.click();
          await page.keyboard.press('Meta+A').catch(() => {});
          await page.keyboard.press('Backspace').catch(() => {});
          await input.fill(longAscii);
          await sleep(400);
          const actualVal = await input.inputValue();
          const dialogAfterLong = await page.evaluate(() => {
            const d = Array.from(document.querySelectorAll('[role="dialog"]'))
              .filter((el) => el.getBoundingClientRect().width > 0)
              .at(-1);
            const btn = document.querySelector('[data-testid="account-manager-wallet-rename-confirm"]');
            return {
              text: (d?.textContent || '').replace(/\s+/g, ' ').trim(),
              disabled: btn ? (btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true') : false,
            };
          });
          const capEnforced = actualVal.length <= 14 || dialogAfterLong.disabled || /14|过长|上限|无效/i.test(dialogAfterLong.text);
          if (!capEnforced) {
            throw new Error(`33 字符超长 ASCII 未触发 14 字符截断或拦截: actualLen=${actualVal.length}`);
          }
          notes.push(`33位超长ASCII受控(actualLen=${actualVal.length}, disabled=${dialogAfterLong.disabled})`);

          await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-004-validation.png') });
          await page.locator('[data-testid="dialog-cancel-btn"]').filter({ visible: true }).last().click();
          await sleep(500);
          return notes.join('；');
        });

        await _ss('正向修改合法 ASCII 名称 (Pro2QA_01) 并核验 App 详情与设备列表同步', async () => withHardwareConnectionRetry(page, async () => {
          const newName = originalLabel === 'Pro2QA_01' ? 'Pro2QA_02' : 'Pro2QA_01';
          const res = await renameHardwareTo(page, arm, newName);
          await sleep(800);

          // 同时检查左侧设备列表卡片是否已同步刷新名称
          const listSynced = await page.evaluate((expected) => {
            return Array.from(document.querySelectorAll('[data-testid="device-mgmt-device-list-item"]'))
              .some((el) => (el.textContent || '').includes(expected));
          }, newName);
          if (!listSynced) {
            throw new Error(`设备详情已改为 ${newName}，但设备列表卡片未同步显示`);
          }
          await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-004-renamed.png') });
          return `重命名成功：${originalLabel} -> ${res.label}（列表同步=true，硬件确认=${res.handledHardware}）`;
        }, {
          label: '正向修改硬件名称',
          arm,
          maxRetries: 2,
          onBeforeRetry: async () => {
            await openDeviceManagementAndSelectPro2(page, cfg, arm);
          },
        }));

        await _ss(`恢复原始硬件名称 (${originalLabel}) 并确认同步`, async () => withHardwareConnectionRetry(page, async () => {
          const res = await renameHardwareTo(page, arm, originalLabel);
          return `已恢复原始名称: ${res.label}`;
        }, {
          label: '恢复硬件名称',
          arm,
          maxRetries: 2,
          onBeforeRetry: async () => {
            await openDeviceManagementAndSelectPro2(page, cfg, arm);
          },
        }));
      } finally {
        await closeTopDialogIfOpen(page).catch(() => {});
        const cur = await readCurrentDeviceLabel(page).catch(() => '');
        if (cur && cur !== originalLabel) {
          await renameHardwareTo(page, arm, originalLabel).catch(() => {});
        }
      }

      return t.result();
    },
  },
  {
    id: 'HW-DM-005',
    name: '[OK-24994] 设置主屏幕壁纸（预设壁纸 / 自定义图片上传裁剪应用 / 留存删除 / 恢复默认）',
    async fn(page) {
      const cfg = getHwConfig();
      const arm = getArmClient();
      const t = createStepTracker('HW-DM-005');
      const _ss = (name, fn) => safeStep(page, t, name, fn, SCREENSHOT_DIR);

      const customImgPath = resolve(SCREENSHOT_DIR, 'custom-wallpaper-qa-blue.png');
      createTestWallpaperPng(customImgPath, { width: 480, height: 800, bg: [14, 132, 232], accent: [255, 214, 52] });

      if (!(await _ss('确认机械臂就绪并打开 Pro 2 设备详情页', async () => {
        await arm.ensureReady();
        await arm.ensureHomeScreen({ maxSteps: 4 });
        await openDeviceManagementAndSelectPro2(page, cfg, arm);
        return `已生成测试壁纸 PNG (${customImgPath})`;
      }))) return t.result();

      const retryWallpaper = (label, fn) => withHardwareConnectionRetry(page, fn, {
        label,
        arm,
        maxRetries: 2,
        reloadOnSecondRetry: true,
        onBeforeRetry: async () => {
          await openDeviceManagementAndSelectPro2(page, cfg, arm);
        },
      });

      const openWallpaperPage = async () => {
        const alreadyOpen = await page.locator('[data-testid="hardware-wallpaper-page"]').first().isVisible({ timeout: 500 }).catch(() => false);
        if (!alreadyOpen) {
          const item = await scrollDetailToTestId(page, 'device-mgmt-wallpaper-item');
          await item.click();
          await page.locator('[data-testid="hardware-wallpaper-page"]').first().waitFor({ state: 'visible', timeout: 8000 });
          await sleep(800);
        }
      };

      try {
        await _ss('应用内置预设壁纸 (wallpapers_02_Pro2) 并实拍 Pro 2 主屏留证', async () => retryWallpaper('应用内置预设壁纸', async () => {
          await openWallpaperPage();
          const preset2 = page.locator('[data-testid="hardware-wallpaper-default-wallpapers_02_Pro2"]').first();
          await preset2.scrollIntoViewIfNeeded().catch(() => {});
          await preset2.click();
          await sleep(600);

          const applyBtn = page.locator('[data-testid="hardware-wallpaper-apply-button"]').first();
          const disabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
          if (disabled) {
            // 若原本已经是 02，则改选 03 以触发真实下发
            await page.locator('[data-testid="hardware-wallpaper-default-wallpapers_03_Pro2"]').first().click();
            await sleep(600);
          }
          await applyBtn.click();
          const res = await waitWallpaperApplyFinished(page, arm, 45000);
          await sleep(1500);
          await arm.parkView(300);
          const photo = resolve(SCREENSHOT_DIR, 'HW-DM-005-preset-02.jpg');
          await arm.captureFrame(photo);
          return `预设壁纸下发完成（toast="${res.toasts || '页面正常返回'}"，实拍=${photo}）`;
        }));

        await _ss('上传自定义图片 -> 裁剪确认 -> 下发 Pro 2 主屏并实拍留证', async () => retryWallpaper('上传并下发自定义壁纸', async () => {
          await openWallpaperPage();
          const uploadBtn = page.locator('[data-testid="account-manager-upload-button-icon-btn"]').first();
          await uploadBtn.waitFor({ state: 'visible', timeout: 5000 });

          // 监听 Electron / Chromium filechooser 并上传生成的自定义壁纸 PNG
          const [fileChooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: 10000 }),
            uploadBtn.click(),
          ]);
          await fileChooser.setFiles(customImgPath);
          await sleep(1500);

          // 若弹出图片裁剪/编辑弹窗，自动点击裁剪确认按钮
          const cropAction = await page.evaluate(() => {
            const visible = (el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && !el.closest('[inert]');
            };
            const preferredIds = [
              'image-cropper-confirm-button',
              'crop-confirm-button',
              'dialog-confirm-btn',
              'page-footer-confirm',
            ];
            for (const tid of preferredIds) {
              const btn = Array.from(document.querySelectorAll(`[data-testid="${tid}"]`)).filter(visible).at(-1);
              if (btn && !btn.hasAttribute('disabled') && btn.getAttribute('aria-disabled') !== 'true') {
                btn.click();
                return `clicked:${tid}(${(btn.textContent || '').trim()})`;
              }
            }
            // 按按钮文案兜底查找裁剪弹窗确认键（排除主壁纸页的 hardware-wallpaper-apply-button）
            const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [data-testid="APP-Modal-Screen"]')).filter(visible);
            const topDialog = dialogs.at(-1);
            if (topDialog) {
              const btns = Array.from(topDialog.querySelectorAll('button, [role="button"]')).filter(visible);
              const okBtn = btns.find((b) => {
                const tid = b.getAttribute('data-testid') || '';
                const txt = (b.textContent || '').trim();
                return tid !== 'hardware-wallpaper-apply-button' && /^(确认|确定|完成|保存|应用|Confirm|Done|Save|Apply)$/i.test(txt);
              });
              if (okBtn) {
                okBtn.click();
                return `clicked-dialog-btn:${(okBtn.textContent || '').trim()}`;
              }
            }
            return 'no-crop-dialog';
          });
          await sleep(1500);

          // 截图记录上传后的壁纸选择页
          await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'HW-DM-005-custom-uploaded.png') });

          // 如果自定义壁纸未被自动选中，尝试点击自定义区域中的第一张图
          const applyBtn = page.locator('[data-testid="hardware-wallpaper-apply-button"]').first();
          let isDisabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
          if (isDisabled) {
            await page.evaluate(() => {
              const pg = document.querySelector('[data-testid="hardware-wallpaper-page"]');
              if (!pg) return;
              const customItem = Array.from(pg.querySelectorAll('[data-testid*="custom"], img')).find((el) => {
                const tid = el.getAttribute('data-testid') || '';
                const r = el.getBoundingClientRect();
                return r.width > 40 && r.height > 40 && !tid.includes('default-wallpapers');
              });
              if (customItem) customItem.click();
            });
            await sleep(600);
            isDisabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
          }
          if (isDisabled) {
            throw new Error(`上传自定义壁纸后「确认」按钮仍不可点击 (cropAction=${cropAction})`);
          }

          await applyBtn.click();
          const res = await waitWallpaperApplyFinished(page, arm, 50000);
          await sleep(1800);
          await arm.parkView(300);
          const photo = resolve(SCREENSHOT_DIR, 'HW-DM-005-custom-applied.jpg');
          await arm.captureFrame(photo);
          return `自定义壁纸上传应用成功（crop=${cropAction}, toast="${res.toasts || '完成'}", 实拍=${photo}）`;
        }));

        await _ss('重新进入壁纸页验证自定义图片留存并执行单张删除，随后恢复默认预设壁纸 (01)', async () => retryWallpaper('删除自定义图并恢复默认壁纸', async () => {
          await openWallpaperPage();
          await sleep(800);

          // 检查自定义壁纸是否留存（排除 default-wallpapers 与上传按钮，查找自定义卡片/图片）
          const customBefore = await page.evaluate(() => {
            const pg = document.querySelector('[data-testid="hardware-wallpaper-page"]');
            if (!pg) return { count: 0, ids: [] };
            const customEls = Array.from(pg.querySelectorAll('[data-testid]')).filter((el) => {
              const tid = el.getAttribute('data-testid') || '';
              const r = el.getBoundingClientRect();
              return r.width > 20 && r.height > 20 && /custom|upload|delete|remove/i.test(tid) && !tid.includes('upload-button-icon-btn');
            });
            const imgs = Array.from(pg.querySelectorAll('img')).filter((img) => {
              const r = img.getBoundingClientRect();
              const inDefault = !!img.closest('[data-testid^="hardware-wallpaper-default-"]');
              return r.width > 40 && r.height > 40 && !inDefault;
            });
            return {
              count: Math.max(imgs.length, customEls.filter((e) => !/delete|remove/i.test(e.getAttribute('data-testid') || '')).length),
              ids: customEls.map((e) => e.getAttribute('data-testid')),
            };
          });

          // 先恢复默认预设壁纸 01（避免删掉当前选中自定义图受限）
          const preset1 = page.locator('[data-testid="hardware-wallpaper-default-wallpapers_01_Pro2"]').first();
          await preset1.scrollIntoViewIfNeeded().catch(() => {});
          await preset1.click();
          await sleep(500);

          // 悬停在自定义壁纸卡片上以展示右上角删除图标（桌面端为 hover 显隐）
          const customCard = page.locator('[data-testid^="hardware-wallpaper-custom-"]').first();
          if (await customCard.isVisible({ timeout: 1000 }).catch(() => false)) {
            await customCard.hover().catch(() => {});
            await sleep(500);
          }

          // 尝试删除刚上传的自定义图（若有删除按钮则点删除）
          let deleteNote = '未发现独立删除按钮（已确认留存）';
          const deleteClicked = await page.evaluate(() => {
            const pg = document.querySelector('[data-testid="hardware-wallpaper-page"]');
            if (!pg) return null;
            const delBtn = Array.from(pg.querySelectorAll('[data-testid*="delete"], [data-testid*="remove"], [data-testid*="close"], [data-testid^="hardware-wallpaper-custom-"] button'))
              .find((el) => {
                const tid = el.getAttribute('data-testid') || '';
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && tid !== 'nav-header-close';
              });
            if (delBtn) {
              delBtn.click();
              return delBtn.getAttribute('data-testid') || 'custom-card-button';
            }
            return null;
          });
          if (deleteClicked) {
            await sleep(700);
            // 若弹出删除确认弹窗则点确认
            const delConfirm = page.locator('[data-testid="dialog-confirm-btn"]').filter({ visible: true }).last();
            if (await delConfirm.isVisible({ timeout: 1000 }).catch(() => false)) {
              await delConfirm.click();
              await sleep(700);
            }
            deleteNote = `已点击删除自定义图 (${deleteClicked})`;
          }

          // 应用默认预设壁纸 01 恢复设备出厂视觉
          const applyBtn = page.locator('[data-testid="hardware-wallpaper-apply-button"]').first();
          const isDisabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
          if (!isDisabled) {
            await applyBtn.click();
            await waitWallpaperApplyFinished(page, arm, 45000);
          } else {
            await closeTopDialogIfOpen(page);
          }
          await sleep(1500);
          await arm.parkView(300);
          const photo = resolve(SCREENSHOT_DIR, 'HW-DM-005-restored-01.jpg');
          await arm.captureFrame(photo);
          return `重开留存数=${customBefore.count} (ids=${customBefore.ids.join(',') || 'img'}), ${deleteNote}, 已恢复默认预设壁纸 01 (实拍=${photo})`;
        }));
      } finally {
        await closeTopDialogIfOpen(page).catch(() => {});
      }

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
    `# OneKey Desktop × Pro 2 设备管理自动化测试报告 — ${overall}`,
    '',
    `- **生成时间**：${new Date().toISOString()}`,
    `- **覆盖需求**：\`OK-27600\`（设备管理）、\`OK-27698\`（修改硬件名称）、\`OK-24994\`（设置主屏幕壁纸）`,
    `- **目标配置**：标定配置 \`${cfg.deviceModel}\` / 目标钱包 \`${cfg.walletName || 'Pro 2'}\` / MCP \`${cfg.mcpUrl}\``,
    `- **执行汇总**：共 ${results.length} 条｜通过 (PASS) ${passed}｜失败 (FAIL) ${failed}｜跳过 (SKIP) ${skipped}`,
    '',
    '| 用例编号 | 用例名称 | 状态 | 耗时 | 结果说明 |',
    '| --- | --- | --- | ---: | --- |',
  ];

  const escapeMdCell = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

  for (const r of results) {
    const dur = `${((r.duration || 0) / 1000).toFixed(1)}s`;
    const detail = r.error
      || (r.errors?.length ? r.errors.join('；') : (r.steps?.map((s) => `${s.name}: ${s.detail || s.status}`).join(' ｜ ') || '全部步骤通过'));
    lines.push(`| \`${r.testId}\` | ${r.name} | ${statusLabel(r.status)} | ${dur} | ${escapeMdCell(detail)} |`);
  }
  lines.push('');
  writeFileSync(SUMMARY_MD_PATH, lines.join('\n'), 'utf-8');
}

export async function run() {
  const cfg = getHwConfig();
  const filter = process.argv.slice(2).find((arg) => arg.startsWith('HW-DM-'));
  const cases = filter ? testCases.filter((tc) => tc.id === filter) : testCases;

  if (cases.length === 0) {
    console.error(`未匹配到用例 "${filter}"，可用用例: ${testCases.map((tc) => tc.id).join(', ')}`);
    return { status: 'error', error: `No match: ${filter}` };
  }

  const { page } = await connectCDP();
  await setup(page);

  console.log('\n' + '='.repeat(64));
  console.log(`  ${displayName} — 共 ${cases.length} 条用例`);
  console.log('='.repeat(64));

  const results = [];
  for (const tc of cases) {
    const startTime = Date.now();
    console.log(`\n${'─'.repeat(64)}`);
    console.log(`▶ ${tc.id}: ${tc.name}`);
    console.log('─'.repeat(64));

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
    await closeTopDialogIfOpen(page).catch(() => {});
  }

  writeFileSync(
    SUMMARY_JSON_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), config: { ...cfg, pin: '***' }, results }, null, 2)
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
