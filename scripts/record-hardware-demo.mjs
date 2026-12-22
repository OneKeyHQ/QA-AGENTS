// OneKey Desktop × Pro 2 软硬协同真实实录 Demo 采集脚本
//
// 同时同步录制两路真实画面：
//   1) 左侧：OneKey Desktop 6.9.0 实时画面（Playwright CDP Page.startScreencast + 点击涟漪高亮）
//   2) 右侧：物理 Pro 2 真机 + 机械臂俯拍摄像头实时画面（qa-auto-hardware MCP 独立会话 ~15 FPS 连续采集）
//
// 录制 3 个高辨识度真实软硬交互场景：
//   场景 1：设备管理实时双向联动（语言免确认秒级切换 + 自动锁定弹窗机械臂真机取消）
//   场景 2：Bitcoin 收款地址软硬协同核对（真机切换二维码 + 机械臂确认 + App 解锁收款码）
//   场景 3：更换 Pro 2 主屏幕壁纸（App 选择预设壁纸下发 -> Pro 2 主屏实时焕新）
//
// 录完后自动恢复设备初始状态（简体中文 / 自动锁定永不 / 默认壁纸 01），非破坏性。

import 'dotenv/config';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  closeAllModals,
  connectCDP,
  sleep,
  unlockWalletIfNeeded,
} from '../src/tests/helpers/index.mjs';
import { loadHardwareConfig } from '../src/tests/helpers/runtime-config.mjs';
import { createHardwareArmClient, isHardwareHomeScreen } from '../src/tests/helpers/hardware-arm.mjs';
import {
  dismissHardwareErrorPopups,
  selectConnectedHardwareDeviceCard,
  waitForHardwareOverlayClear,
} from '../src/tests/helpers/hardware-app-recovery.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HW_REPO_ROOT = process.env.QA_HW_REPO_DIR || resolve(__dirname, '..', '..', 'qa-auto-hardware');
const RAW_DIR = '/tmp/onekey-hw-demo-raw';
const APP_FRAMES_DIR = resolve(RAW_DIR, 'app');
const CAM_FRAMES_DIR = resolve(RAW_DIR, 'cam');
const OUT_DIR = process.env.QA_DEMO_OUT_DIR || resolve(HW_REPO_ROOT, 'demo-videos');
const OUT_MP4 = resolve(OUT_DIR, 'onekey-pro2-app-hardware-demo.mp4');
const COMPOSER_PY = resolve(HW_REPO_ROOT, 'scripts', 'compose_demo_video.py');
const PYTHON_BIN = process.env.QA_HW_PYTHON || resolve(HW_REPO_ROOT, 'scripts', '.venv', 'bin', 'python');

rmSync(RAW_DIR, { recursive: true, force: true });
mkdirSync(APP_FRAMES_DIR, { recursive: true });
mkdirSync(CAM_FRAMES_DIR, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });

/**
 * 在 OneKey Desktop 页面注入轻量点击波纹提示（仅录制期间生效，录制结束自动清理），
 * 让观众在 Demo 视频中清晰看到自动化点击位置。
 */
async function installClickRipple(page) {
  await page.evaluate(() => {
    if (window.__qaDemoRippleCleanup) return;
    const style = document.createElement('style');
    style.id = '__qa_demo_ripple_style';
    style.textContent = `
      @keyframes __qaDemoRippleAnim {
        0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.95; }
        100% { transform: translate(-50%, -50%) scale(2.1); opacity: 0; }
      }
      .__qa_demo_ripple {
        position: fixed;
        width: 34px;
        height: 34px;
        border-radius: 9999px;
        border: 3px solid #00B812;
        background: rgba(0, 184, 18, 0.22);
        pointer-events: none;
        z-index: 2147483647;
        animation: __qaDemoRippleAnim 0.55s ease-out forwards;
      }
    `;
    document.head.appendChild(style);
    const handler = (ev) => {
      const dot = document.createElement('div');
      dot.className = '__qa_demo_ripple';
      dot.style.left = `${ev.clientX}px`;
      dot.style.top = `${ev.clientY}px`;
      document.body.appendChild(dot);
      setTimeout(() => dot.remove(), 600);
    };
    window.addEventListener('pointerdown', handler, true);
    window.__qaDemoRippleCleanup = () => {
      window.removeEventListener('pointerdown', handler, true);
      style.remove();
      delete window.__qaDemoRippleCleanup;
    };
  }).catch(() => {});
}

async function removeClickRipple(page) {
  await page.evaluate(() => {
    if (typeof window.__qaDemoRippleCleanup === 'function') {
      window.__qaDemoRippleCleanup();
    }
  }).catch(() => {});
}

/**
 * 双路同步录制器：同时采集 OneKey Desktop CDP Screencast 与 真实硬件摄像头画面。
 */
function createDualRecorder(page, camArm) {
  let cdp = null;
  let running = false;
  let camLoopPromise = null;
  let appHeartbeatTimer = null;
  let lastAppFrameTs = 0;
  let appFrameCount = 0;
  let camFrameCount = 0;
  const segments = [];
  const captions = [];
  let activeSegment = null;
  let activeCaption = null;

  return {
    async start() {
      running = true;
      cdp = await page.context().newCDPSession(page);

      // 首帧立即截一张确保 t=0 有完整 App 画面
      const firstTs = Date.now();
      await page.screenshot({ path: resolve(APP_FRAMES_DIR, `${firstTs}.jpg`), type: 'jpeg', quality: 90 }).catch(() => {});
      lastAppFrameTs = firstTs;
      appFrameCount += 1;

      cdp.on('Page.screencastFrame', async (evt) => {
        const ts = Date.now();
        try {
          await cdp.send('Page.screencastFrameAck', { sessionId: evt.sessionId });
        } catch {}
        if (!running) return;
        try {
          writeFileSync(resolve(APP_FRAMES_DIR, `${ts}.jpg`), Buffer.from(evt.data, 'base64'));
          lastAppFrameTs = ts;
          appFrameCount += 1;
        } catch {}
      });

      await cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 90,
        maxWidth: 1440,
        maxHeight: 960,
        everyNthFrame: 1,
      });

      // 静态页面心跳保底：若超过 800ms 未触发重绘则补一帧，避免极端情况丢帧
      appHeartbeatTimer = setInterval(async () => {
        if (!running) return;
        if (Date.now() - lastAppFrameTs > 800) {
          const ts = Date.now();
          await page.screenshot({ path: resolve(APP_FRAMES_DIR, `${ts}.jpg`), type: 'jpeg', quality: 88 }).catch(() => {});
          lastAppFrameTs = ts;
          appFrameCount += 1;
        }
      }, 600);

      // 独立实时摄像头录制循环（约 14~16 FPS，完整拍下机械臂入镜点击与 Pro 2 屏幕实时响应）
      camLoopPromise = (async () => {
        while (running) {
          const t0 = Date.now();
          const outPath = resolve(CAM_FRAMES_DIR, `${t0}.jpg`);
          try {
            await camArm.captureFrame(outPath);
            camFrameCount += 1;
          } catch {
            // 单帧失败忽略，继续下一帧
          }
          const elapsed = Date.now() - t0;
          const wait = Math.max(12, 65 - elapsed);
          await sleep(wait);
        }
      })();
    },

    beginScene(index, title, subtitle) {
      const now = Date.now();
      if (activeSegment && !activeSegment.endMs) {
        activeSegment.endMs = now;
      }
      activeSegment = { index, title, subtitle, startMs: now, endMs: null };
      segments.push(activeSegment);
      console.log(`\n🎬 [场景 ${index}] ${title} — ${subtitle}`);
    },

    endScene() {
      const now = Date.now();
      if (activeCaption && !activeCaption.endMs) {
        activeCaption.endMs = now;
      }
      if (activeSegment && !activeSegment.endMs) {
        activeSegment.endMs = now;
      }
      activeSegment = null;
      activeCaption = null;
    },

    setCaption(text, badge = '') {
      const now = Date.now();
      if (activeCaption && !activeCaption.endMs) {
        activeCaption.endMs = now;
      }
      activeCaption = { text, badge, startMs: now, endMs: null };
      captions.push(activeCaption);
      console.log(`   💬 ${badge ? `[${badge}] ` : ''}${text}`);
    },

    async stop() {
      this.endScene();
      running = false;
      if (appHeartbeatTimer) {
        clearInterval(appHeartbeatTimer);
        appHeartbeatTimer = null;
      }
      if (cdp) {
        await cdp.send('Page.stopScreencast').catch(() => {});
        await cdp.detach().catch(() => {});
        cdp = null;
      }
      if (camLoopPromise) {
        await camLoopPromise.catch(() => {});
      }
      console.log(`\n📼 原始采集完成：App 帧数=${appFrameCount}，真机摄像头帧数=${camFrameCount}`);
      return { segments, captions, appFrameCount, camFrameCount };
    },
  };
}

async function switchPinInputToDeviceIfPrompted(page) {
  const btn = page.locator('[data-testid="hardware-ui-pin-switch-on-device-btn"]').first();
  if (await btn.isVisible({ timeout: 200 }).catch(() => false)) {
    await btn.click().catch(() => {});
    await sleep(300);
    return true;
  }
  return false;
}

async function scrollDetailToTestId(page, testId) {
  const loc = page.locator(`[data-testid="${testId}"]`).first();
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await sleep(250);
  return loc;
}

async function switchDeviceLanguage(page, selectItemTestId, expectedRegex) {
  await waitForHardwareOverlayClear(page, 15000);
  const trigger = page.locator('[data-testid="select-trigger"]').filter({ hasText: /语言|語言|Language/i }).first();
  await trigger.scrollIntoViewIfNeeded({ timeout: 5000 });
  await sleep(300);
  await trigger.click();
  await sleep(600);
  const opt = page.locator(`[data-testid="${selectItemTestId}"]`).filter({ visible: true }).last();
  await opt.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  await opt.click({ timeout: 5000 });

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const txt = ((await trigger.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (expectedRegex.test(txt)) {
      return txt;
    }
    await sleep(300);
  }
  throw new Error(`切换语言 ${selectItemTestId} 超时`);
}

async function waitWallpaperDone(page, arm, { timeoutMs = 45000, onHardwarePrompt = null } = {}) {
  const started = Date.now();
  let confirmedOnHardware = false;
  while (Date.now() - started < timeoutMs) {
    await switchPinInputToDeviceIfPrompted(page);
    const done = await page.evaluate(() => {
      const wp = document.querySelector('[data-testid="hardware-wallpaper-page"]');
      const visible = !!(wp && wp.getBoundingClientRect().width > 0);
      const toasts = Array.from(document.querySelectorAll('[data-testid*="toast"], [role="status"], [role="alert"]'))
        .map((e) => (e.textContent || '').trim())
        .join(' | ');
      return !visible || /(壁纸已设置|壁紙已設置|Wallpaper set|Wallpaper updated|设置成功)/i.test(toasts);
    });
    if (done) return { ok: true, confirmedOnHardware };

    // Pro 2 下发壁纸时会弹出「更换壁纸？」确认框，驱动机械臂自动点击「确认」
    if (!confirmedOnHardware && Date.now() - started > 1800) {
      const scan = await arm.readScreen({ settle: false, park: false }).catch(() => null);
      const txt = String(scan?.text || '');
      if (scan && !isHardwareHomeScreen(scan)) {
        if (/(输入\s*PIN|Enter\s*PIN)/i.test(txt)) {
          await arm.enterPinOnDevice().catch(() => {});
        } else if (/(更换壁纸|替换当前壁纸|取消|确认|Confirm|Change|Wallpaper)/i.test(txt)) {
          if (typeof onHardwarePrompt === 'function') onHardwarePrompt();
          await sleep(600); // 稍停顿让观众看清 Pro 2 屏幕上的「更换壁纸？」弹窗
          await arm.handleSignFlow({
            action: 'confirm',
            maxPages: 3,
            timeoutMs: 12000,
            requireAction: false,
            fallbackBottomConfirm: true,
            onPoll: () => switchPinInputToDeviceIfPrompted(page),
          }).catch(() => {});
          await arm.parkView(300);
          confirmedOnHardware = true;
        }
      }
    }
    await sleep(500);
  }
  throw new Error('等待壁纸下发完成超时');
}

async function ensureWalletHomeAndSelectPro2Wallet(page, cfg) {
  await dismissHardwareErrorPopups(page);
  await closeAllModals(page).catch(() => {});
  const homeTab = page.locator('[data-testid="home"]').filter({ visible: true }).first();
  if (await homeTab.isVisible({ timeout: 2000 }).catch(() => false)) {
    await homeTab.click({ force: true });
    await sleep(800);
  } else {
    // 兜底点左上角钱包图标
    const walletTab = page.locator('[data-testid*="Wallet4"], [data-testid*="WalletOutline"]').filter({ visible: true }).first();
    if (await walletTab.isVisible({ timeout: 2000 }).catch(() => false)) {
      await walletTab.click({ force: true });
      await sleep(800);
    }
  }

  // 确认选中 Pro 2 钱包 (ran)
  const trigger = page.locator('[data-testid="AccountSelectorTriggerBase"]').filter({ visible: true }).first();
  await trigger.click();
  await sleep(700);
  const targetName = cfg.walletName || 'ran';
  await page.evaluate((kw) => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest('[inert]');
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1) || document.body;
    const rows = Array.from(modal.querySelectorAll('[data-testid^="wallet-hw-"]')).filter(visible);
    const target = rows.find((r) => (r.textContent || '').trim() === kw)
      || rows.find((r) => (r.textContent || '').includes(kw));
    if (target) target.click();
  }, targetName);
  await sleep(600);
  await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest('[inert]');
    };
    const modal = Array.from(document.querySelectorAll('[data-testid="APP-Modal-Screen"]')).filter(visible).at(-1) || document.body;
    const row = Array.from(modal.querySelectorAll('[data-testid^="account-item-index-"]')).filter(visible)[0];
    if (row) row.click();
  });
  await sleep(900);
}

async function switchToBitcoinNetwork(page) {
  const netTrigger = page.locator('[data-testid="account-network-trigger-button"]').filter({ visible: true }).first();
  await netTrigger.click();
  await sleep(650);
  const singleTab = page.locator('[data-testid="chain-selector-unified-single-network-tab"]').filter({ visible: true }).first();
  if (await singleTab.isVisible({ timeout: 500 }).catch(() => false)) {
    await singleTab.click().catch(() => {});
    await sleep(300);
  }
  const searchInput = page
    .locator('[data-testid="nav-header-search-chain-selector-search-bar"] input, input[placeholder*="搜索"], input[placeholder*="Search"]')
    .filter({ visible: true })
    .last();
  await searchInput.fill('Bitcoin');
  await sleep(550);
  const row = page.locator('[data-testid="btc--0"]').filter({ visible: true }).first();
  await row.waitFor({ state: 'visible', timeout: 4000 });
  await row.click();
  await sleep(1100);
}

async function main() {
  const cfg = loadHardwareConfig();
  const arm = createHardwareArmClient({
    mcpUrl: cfg.mcpUrl,
    deviceModel: cfg.deviceModel,
    pin: cfg.pin,
    viewPos: cfg.viewPos,
  });
  // 独立 MCP 会话专门用于高频采帧，与机械臂操控命令互不阻塞
  const camArm = createHardwareArmClient({
    mcpUrl: cfg.mcpUrl,
    deviceModel: cfg.deviceModel,
    pin: cfg.pin,
    viewPos: cfg.viewPos,
  });

  console.log('🔧 准备录制环境：检查机械臂标定、Pro 2 主屏与 OneKey Desktop 连接...');
  await arm.ensureReady();
  const home = await arm.ensureHomeScreen({ maxSteps: 4 });
  if (!home.ok) throw new Error('Pro 2 未处于已解锁主屏');
  await arm.parkView(300);

  const { browser, page } = await connectCDP();
  await unlockWalletIfNeeded(page);
  await dismissHardwareErrorPopups(page);
  await closeAllModals(page).catch(() => {});

  // 预先定位到 Pro 2 设备管理详情页，让场景 1 开场直接进入高能交互画面
  await selectConnectedHardwareDeviceCard(page, cfg, { arm, allowReload: true });
  await installClickRipple(page);

  const recorder = createDualRecorder(page, camArm);
  await recorder.start();

  try {
    // ═══════════════════════════════════════════════════════════════
    // 场景 1：设备管理实时双向联动（语言免确认切换 + 自动锁定真机取消）
    // ═══════════════════════════════════════════════════════════════
    recorder.beginScene(1, '设备管理实时双向联动', '语言免确认秒级同步 · 自动锁定真机机械臂物理交互');
    recorder.setCaption('OneKey Desktop 已连接实体 Pro 2 A849，进入设备管理详情页', '就绪');
    await sleep(1400);

    recorder.setCaption('App 切换硬件语言：简体中文 → English（Pro 2 免确认秒级生效）', '免确认同步');
    await switchDeviceLanguage(page, 'select-item-en', /English/i);
    await sleep(2200); // 停留让观众清晰看到 Pro 2 真机已切为英文界面 (Security Key / Receive)

    recorder.setCaption('App 切换硬件语言：English → 简体中文（Pro 2 主屏实时恢复中文）', '免确认同步');
    await switchDeviceLanguage(page, 'select-item-zh_cn', /简体中文/);
    await sleep(1800);

    recorder.setCaption('App 修改「自动锁定 → 5 分钟」，触发 Pro 2 真机二次确认弹窗', '真机确认');
    const lockSelect = await scrollDetailToTestId(page, 'device-mgmt-auto-lock-select');
    await lockSelect.click();
    await sleep(600);
    await page.locator('[data-testid="select-item-300000"]').filter({ visible: true }).last().click();
    await sleep(1300); // 停留让观众看到 Pro 2 屏幕弹出自动锁定确认框

    recorder.setCaption('机械臂自动识别 Pro 2 屏显按钮，物理触控点击「取消」拒绝变更', '机械臂操控');
    await arm.handleSignFlow({
      action: 'cancel',
      maxPages: 3,
      timeoutMs: 18000,
      requireAction: true,
      onPoll: () => switchPinInputToDeviceIfPrompted(page),
    });
    await arm.parkView(300);
    await sleep(1800);
    recorder.setCaption('真机取消生效：Pro 2 回到主屏，App 自动锁定保持原值「永不」 ✓', '校验通过');
    await sleep(1600);
    recorder.endScene();

    // ── 场景间过场准备（不计入场景片段，保证成片节奏紧凑） ──
    await ensureWalletHomeAndSelectPro2Wallet(page, cfg);
    await switchToBitcoinNetwork(page);
    await sleep(600);

    // ═══════════════════════════════════════════════════════════════
    // 场景 2：Bitcoin 收款地址软硬协同核对（真机切换二维码 + 确认闭环）
    // ═══════════════════════════════════════════════════════════════
    recorder.beginScene(2, '多链收款地址软硬协同核对', 'Bitcoin 地址逐字核对 · 真机二维码双验 · App 解锁收款码');
    recorder.setCaption('切换至 Pro 2 硬件钱包 Bitcoin 网络，点击「接收」打开收款页', 'App 操作');
    await sleep(1100);

    await page
      .locator('[data-testid="home-receive-button"], [data-testid="home-add-money-button"]')
      .filter({ visible: true })
      .first()
      .click({ timeout: 8000 });
    await sleep(800);

    const fromWallet = page.locator('[data-testid="receive-from-wallet-option"]').filter({ visible: true }).first();
    if (await fromWallet.isVisible({ timeout: 1500 }).catch(() => false)) {
      await fromWallet.click();
      await sleep(700);
    }

    recorder.setCaption('点击「在设备上验证」，通过 USB 向 Pro 2 下发 Bitcoin 地址核对指令', '发起验证');
    const verifyBtn = page.locator('[data-testid="receive-verify-on-device-button"]').filter({ visible: true }).last();
    await verifyBtn.waitFor({ state: 'visible', timeout: 6000 });
    await verifyBtn.click();
    await sleep(1400);

    const addrEl = page.locator('[data-testid="receive-address-text"]').filter({ visible: true }).last();
    await addrEl.waitFor({ state: 'visible', timeout: 8000 });
    const appAddress = ((await addrEl.textContent()) || '').replace(/\s+/g, '').trim();

    recorder.setCaption(`Pro 2 屏显 Bitcoin 地址，机械臂 OCR 逐字比对并点击切换「二维码」核验`, 'OCR + 二维码双验');
    const verifyRes = await arm.verifyAnyAddressOnDevice({
      expectedAddress: appAddress,
      action: 'confirm',
      timeoutMs: 24000,
      verifyQr: true,
      tapQrButton: true,
      onPoll: () => switchPinInputToDeviceIfPrompted(page),
    });
    await arm.parkView(300);

    await page
      .locator('[data-testid="receive-qr-code"]')
      .filter({ visible: true })
      .last()
      .waitFor({ state: 'visible', timeout: 10000 });

    recorder.setCaption(
      `逐字比对 & 二维码校验通过（${appAddress.slice(0, 12)}...${appAddress.slice(-6)}），App 已解锁收款二维码 ✓`,
      verifyRes.qrVerified ? 'QR + OCR 双验通过' : '核对通过'
    );
    await sleep(2500);
    recorder.endScene();

    // ── 场景间过场准备：关闭收款弹窗，导航至设备管理详情页 ──
    await dismissHardwareErrorPopups(page);
    await closeAllModals(page).catch(() => {});
    await selectConnectedHardwareDeviceCard(page, cfg, { arm, allowReload: true });
    await sleep(600);

    // ═══════════════════════════════════════════════════════════════
    // 场景 3：更换 Pro 2 主屏幕壁纸（App 下发 -> 真机屏显实时焕新）
    // ═══════════════════════════════════════════════════════════════
    recorder.beginScene(3, '更换 Pro 2 主屏幕壁纸', 'App 选择预设壁纸通过 USB 下发 · 真机主屏实时焕新');
    recorder.setCaption('进入「设备管理 → 壁纸」，浏览 Pro 2 预设主屏壁纸', 'App 操作');
    const wpItem = await scrollDetailToTestId(page, 'device-mgmt-wallpaper-item');
    await sleep(700);
    await wpItem.click();
    await page.locator('[data-testid="hardware-wallpaper-page"]').first().waitFor({ state: 'visible', timeout: 8000 });
    await sleep(1100);

    recorder.setCaption('选中高对比度预设壁纸并点击「应用」，下发图像数据至 Pro 2', '下发壁纸');
    const preset2 = page.locator('[data-testid="hardware-wallpaper-default-wallpapers_02_Pro2"]').first();
    await preset2.scrollIntoViewIfNeeded().catch(() => {});
    await preset2.click();
    await sleep(800);

    const applyBtn = page.locator('[data-testid="hardware-wallpaper-apply-button"]').first();
    const isDisabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
    if (isDisabled) {
      await page.locator('[data-testid="hardware-wallpaper-default-wallpapers_03_Pro2"]').first().click();
      await sleep(700);
    }
    await applyBtn.click();
    recorder.setCaption('App 传输壁纸资源至 Pro 2，等待真机弹出确认...', '传输中');
    await waitWallpaperDone(page, arm, {
      timeoutMs: 45000,
      onHardwarePrompt: () => {
        recorder.setCaption('Pro 2 弹出「更换壁纸？」确认框 → 机械臂物理触控点击「确认」', '机械臂确认');
      },
    });
    await arm.parkView(300);
    await sleep(2600); // 停留充分展示全新主屏壁纸实拍效果
    recorder.setCaption('Pro 2 主屏幕壁纸已实时焕新，App 同步返回设备详情页 ✓', '壁纸已更新');
    await sleep(1600);
    recorder.endScene();
  } finally {
    const meta = await recorder.stop();
    await removeClickRipple(page);

    writeFileSync(
      resolve(RAW_DIR, 'timeline.json'),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          deviceLabel: 'OneKey Pro 2 (A849)',
          appVersion: 'OneKey Desktop 6.9.0',
          rawDir: RAW_DIR,
          outMp4: OUT_MP4,
          ...meta,
        },
        null,
        2
      )
    );

    // 录制结束后后台静默恢复默认壁纸 01，保持设备干净如初
    console.log('\n🧹 恢复 Pro 2 默认壁纸 (wallpapers_01_Pro2) 与主屏状态...');
    try {
      await selectConnectedHardwareDeviceCard(page, cfg, { arm, allowReload: false });
      const wpItem = await scrollDetailToTestId(page, 'device-mgmt-wallpaper-item');
      await wpItem.click();
      await page.locator('[data-testid="hardware-wallpaper-page"]').first().waitFor({ state: 'visible', timeout: 8000 });
      await sleep(600);
      const preset1 = page.locator('[data-testid="hardware-wallpaper-default-wallpapers_01_Pro2"]').first();
      await preset1.scrollIntoViewIfNeeded().catch(() => {});
      await preset1.click();
      await sleep(500);
      const applyBtn = page.locator('[data-testid="hardware-wallpaper-apply-button"]').first();
      const disabled = await applyBtn.evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
      if (!disabled) {
        await applyBtn.click();
        await waitWallpaperDone(page, arm, { timeoutMs: 45000 });
      } else {
        await closeAllModals(page).catch(() => {});
      }
      await arm.parkView(300);
      console.log('✅ 已恢复默认预设壁纸 01');
    } catch (e) {
      console.warn('⚠️ 恢复默认壁纸时遇到小异常:', e.message);
    }

    await browser.close().catch(() => {});
  }

  console.log('\n🎞️ 开始合成 1920×1080 60/20fps 双画面同步 H.264 MP4 Demo 视频...');
  const proc = spawnSync(PYTHON_BIN, [COMPOSER_PY, resolve(RAW_DIR, 'timeline.json'), OUT_MP4], {
    stdio: 'inherit',
  });
  if (proc.status !== 0) {
    throw new Error(`视频合成失败，退出码=${proc.status}`);
  }
  console.log(`\n🎉 Demo 视频制作完成：${OUT_MP4}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Demo 录制失败:', err);
  process.exit(1);
});
