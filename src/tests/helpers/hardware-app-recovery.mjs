// OneKey Desktop × 硬件钱包连接异常检测与自动恢复公共模块
//
// 能力：
//   1. 检测 App 侧硬件连接报错（硬件交互浮层、错误弹窗、Toast 提示）
//   2. 关闭报错弹窗 / 胶囊浮层并清理遮罩（轻量恢复）
//   3. 刷新 OneKey Desktop 页面并自动解锁恢复就绪（深度恢复）
//   4. 设备管理页严格优先选择「在线 / 已连接」硬件卡片，避免误点离线设备（如未插线的旧设备）
//   5. 提供统一重试包装器 withHardwareConnectionRetry：
//      第 1 次异常 -> 关闭报错弹窗重试；第 2 次仍异常 -> 刷新 Desktop App 重连后再重试。

import {
  closeAllModals,
  dismissErrorDialogs,
  dismissOverlays,
  sleep,
  unlockWalletIfNeeded,
} from './index.mjs';

export const HARDWARE_CONNECTION_ERROR_RE =
  /(设备连接失败|设备未连接|连接失败|连接超时|连接异常|无法连接到设备|无法连接设备|重新连接设备|请重新插拔|设备已断开|设备断开|设备忙碌|通信失败|传输中断|未检测到已连接|未检测到在线|未找到任何已连接设备|USB.*(?:失败|断开|错误|异常|error)|Device\s+not\s+connected|Connection\s+failed|Connect\s+failed|Failed\s+to\s+connect|Device\s+busy|Device\s+interrupted|Device\s+disconnected|Transport.*error|Bridge.*error|HID.*error|EPIPE)/i;

export const HARDWARE_TRANSIENT_SYMPTOM_RE =
  /(切换语言.*超时|亮度滑块点击后数值未明显变化|点击振动和触感开关后状态未变化|自动锁定.*未同步更新|修改设备名称.*超时|等待壁纸应用完成超时|设置壁纸失败|App\s*未展示已验证二维码|morph-overlay|硬件确认后|创建地址.*超时|设备管理页未找到)/i;

/**
 * 判断错误文本是否属于硬件连接/通信异常。
 */
export function isHardwareConnectionErrorText(errOrText, { includeSymptoms = true } = {}) {
  const text = typeof errOrText === 'string'
    ? errOrText
    : String(errOrText?.message || errOrText || '');
  if (!text) return false;
  if (HARDWARE_CONNECTION_ERROR_RE.test(text)) return true;
  if (includeSymptoms && HARDWARE_TRANSIENT_SYMPTOM_RE.test(text)) return true;
  return false;
}

/**
 * 纯函数：从设备管理卡片列表中智能选择目标硬件设备。
 *
 * 规则：
 *   1. 若存在明确标记为在线（connected === true）的设备，严格优先在在线设备中匹配（keywords -> Pro 2 -> 首个在线）；
 *   2. 若所有卡片均未显示实时在线态（OneKey Desktop 6.9+ USB 静息态下列表卡片默认均带 disconnected 标识，
 *      只有进入详情或发起通信时建立会话），则按 keywords（如 walletName='ran'、'Pro 2 A849'、'Pro 2'）精准匹配目标设备，
 *      避免误判为离线死循环或误选旧设备。
 *
 * @param {Array<{ text: string, connected: boolean, index: number }>} cards
 * @param {string[]} keywords 优先关键词（如 [cfg.walletName, 'Pro 2 A849', 'Pro 2']）
 * @param {{ requireOnline?: boolean }} opts
 * @returns {{ card: { text: string, connected: boolean, index: number } | null, onlineCount: number, totalCount: number, matchedBy: string }}
 */
export function pickConnectedDeviceCard(cards, keywords = [], { requireOnline = false } = {}) {
  const list = Array.isArray(cards) ? cards : [];
  if (list.length === 0) {
    return { card: null, onlineCount: 0, totalCount: 0, matchedBy: 'empty' };
  }

  const online = list.filter((c) => c && c.connected);
  const normalizedKeywords = keywords.map((k) => String(k || '').trim()).filter(Boolean);

  const matchInPool = (pool, poolTag) => {
    for (const kw of normalizedKeywords) {
      const exact = pool.find((c) => c.text.includes(kw));
      if (exact) return { card: exact, matchedBy: `${poolTag}:keyword(${kw})` };
    }
    const pro2 = pool.find((c) => /Pro\s*2/i.test(c.text));
    if (pro2) return { card: pro2, matchedBy: `${poolTag}:pro2` };
    if (pool.length > 0) return { card: pool[0], matchedBy: `${poolTag}:first` };
    return null;
  };

  if (online.length > 0) {
    const picked = matchInPool(online, 'online');
    return { ...picked, onlineCount: online.length, totalCount: list.length };
  }

  if (requireOnline) {
    return { card: null, onlineCount: 0, totalCount: list.length, matchedBy: 'no-online' };
  }

  // USB 静息态（全列表均为 disconnected 标记）：按目标关键词精准选择
  const fallback = matchInPool(list, 'usb-idle');
  return { ...fallback, onlineCount: 0, totalCount: list.length };
}

/**
 * 等待 OneKey Desktop 硬件交互遮罩层 (morph-overlay-wall) 退出。
 */
export async function waitForHardwareOverlayClear(page, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const blocking = await page.evaluate(() => {
      const wall = document.querySelector('[data-onekey-overlay-layer="hardware"] [data-testid="morph-overlay-wall"]');
      if (!wall) return false;
      const r = wall.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const st = window.getComputedStyle(wall);
      return (
        st.pointerEvents !== 'none'
        && st.display !== 'none'
        && st.visibility !== 'hidden'
        && Number(st.opacity || 1) > 0.05
      );
    }).catch(() => false);
    if (!blocking) return true;
    await sleep(400);
  }
  return false;
}

/**
 * 检测 OneKey Desktop 当前页面是否出现硬件连接失败 / 断开弹窗、浮层或 Toast。
 */
export async function detectHardwareConnectionError(page) {
  const patternSource = HARDWARE_CONNECTION_ERROR_RE.source;
  const result = await page.evaluate((reSource) => {
    const re = new RegExp(reSource, 'i');
    const isActuallyVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 10) return false;
      let cur = el;
      while (cur && cur !== document.body) {
        const st = window.getComputedStyle(cur);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity || 1) <= 0.05) {
          return false;
        }
        cur = cur.parentElement;
      }
      return true;
    };

    // 1) 检查 Toast / Alert 提示
    const toastEls = Array.from(document.querySelectorAll('[data-testid*="toast"], [data-testid*="Toast"], [role="alert"], [role="status"]'));
    for (const el of toastEls) {
      if (!isActuallyVisible(el)) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt && re.test(txt)) {
        return { hasError: true, source: 'toast', message: txt.slice(0, 180) };
      }
    }

    // 2) 检查当前打开的弹窗（排除背景页面与普通设置项列表）
    const dialogEls = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'));
    for (const el of dialogEls.reverse()) {
      if (!isActuallyVisible(el) || el.closest('[inert]')) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt && txt.length < 1500 && re.test(txt)) {
        return { hasError: true, source: 'dialog', message: txt.slice(0, 180) };
      }
    }

    // 3) 检查硬件交互浮层（只检查真正可见的叶子文本节点，避免命中隐藏的预渲染模板）
    const hwLayer = document.querySelector('[data-onekey-overlay-layer="hardware"]');
    if (hwLayer) {
      const walker = document.createTreeWalker(hwLayer, NodeFilter.SHOW_TEXT);
      const visibleTexts = [];
      let node;
      while ((node = walker.nextNode())) {
        const val = (node.nodeValue || '').trim();
        if (!val) continue;
        const parent = node.parentElement;
        if (parent && isActuallyVisible(parent)) {
          visibleTexts.push(val);
        }
      }
      const joined = visibleTexts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined && re.test(joined)) {
        return { hasError: true, source: 'hardware-overlay', message: joined.slice(0, 180) };
      }
    }

    return { hasError: false, source: null, message: '' };
  }, patternSource).catch(() => ({ hasError: false, source: null, message: '' }));

  return result;
}

/**
 * 关闭硬件连接报错弹窗、硬件交互胶囊/遮罩、Toast 及顶层阻塞弹窗，释放 USB 会话队列。
 */
export async function dismissHardwareErrorPopups(page) {
  let dismissedAny = false;

  // 1) 关闭顶部/浮层硬件交互胶囊或卡片关闭按钮
  const closeCapsule = page
    .locator('[data-testid="morph-overlay-capsule-close"], [data-testid="morph-overlay-close-button"]')
    .filter({ visible: true })
    .last();
  if (await closeCapsule.isVisible().catch(() => false)) {
    await closeCapsule.click().catch(() => {});
    dismissedAny = true;
    await sleep(500);
  }

  // 2) 检查硬件交互层内可见的关闭 / 取消 / 知道了 / 右上角 × 按钮
  const clickedHwClose = await page.evaluate(() => {
    const hwLayer = document.querySelector('[data-onekey-overlay-layer="hardware"]');
    if (!hwLayer) return false;
    const isActuallyVisible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 12) return false;
      let cur = el;
      while (cur && cur !== document.body) {
        const st = window.getComputedStyle(cur);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity || 1) <= 0.05 || st.pointerEvents === 'none') {
          return false;
        }
        cur = cur.parentElement;
      }
      const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!(topEl && (el.contains(topEl) || topEl.contains(el)));
    };

    const buttons = Array.from(hwLayer.querySelectorAll('button, [role="button"]')).filter(isActuallyVisible);
    // 优先点明确的关闭/取消/知道了按钮（不盲点「重试」，由测试重试循环统一重发指令）
    const explicitClose = buttons.find((b) => /^(关闭|取消|知道了|确定|Close|Cancel|Dismiss|OK)$/i.test((b.textContent || '').trim()));
    if (explicitClose) {
      explicitClose.click();
      return true;
    }
    // 其次点卡片右上角小 × 图标按钮
    const iconClose = buttons.find((b) => {
      const r = b.getBoundingClientRect();
      return r.width >= 18 && r.width <= 48 && r.height >= 18 && r.height <= 48 && r.top > 80 && r.top < window.innerHeight - 80;
    });
    if (iconClose) {
      iconClose.click();
      return true;
    }
    return false;
  }).catch(() => false);

  if (clickedHwClose) {
    dismissedAny = true;
    await sleep(500);
  }

  // 3) 关闭常规错误对话框、Toast、顶层弹窗
  await dismissErrorDialogs(page).catch(() => {});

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
      // 兜底检查带「关闭 / 知道了 / 确定」按钮的错误对话框
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter((d) => {
        const r = d.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !d.closest('[inert]');
      });
      const topDialog = dialogs.at(-1);
      if (topDialog) {
        const btn = Array.from(topDialog.querySelectorAll('button, [role="button"]')).find((b) => {
          const r = b.getBoundingClientRect();
          const t = (b.textContent || '').trim();
          return r.width > 0 && r.height > 0 && /^(关闭|知道了|取消|确定|Close|OK|Cancel)$/i.test(t);
        });
        if (btn) {
          btn.click();
          return 'dialog-btn';
        }
      }
      return null;
    }).catch(() => null);

    if (!closed) break;
    dismissedAny = true;
    await sleep(350);
  }

  await dismissOverlays(page).catch(() => {});
  await waitForHardwareOverlayClear(page, 4000).catch(() => {});
  return dismissedAny;
}

/**
 * 刷新 OneKey Desktop App 并等待主界面恢复就绪（如触发锁屏则自动解锁）。
 * 兼容 Electron file:/// 协议下 page.reload() 偶发抛出 net::ERR_FAILED 但后台实际已完成重载的行为。
 */
export async function reloadDesktopApp(page, { arm = null, reason = '' } = {}) {
  console.log(`  [hw-recovery] 刷新 OneKey Desktop App（原因：${reason || '连接异常恢复'}）...`);
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 12000 });
  } catch (err) {
    const msg = String(err?.message || '');
    // Electron 自定义 file:/// 路由重载时 Chromium 常抛出 net::ERR_FAILED / ERR_ABORTED，
    // 但 Electron 主进程已在重新渲染应用，直接进入就绪等待循环即可。
    if (!/ERR_FAILED|ERR_ABORTED|Execution context|navigation|Timeout/i.test(msg)) {
      await page.evaluate(() => window.location.reload()).catch(() => {});
    }
  }
  await sleep(2200);

  let ready = false;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    // 若刷新后进入应用锁屏页，自动输入密码解锁
    const hasPwdInput = await page
      .locator('input[type="password"]')
      .first()
      .isVisible({ timeout: 250 })
      .catch(() => false);
    if (hasPwdInput) {
      await unlockWalletIfNeeded(page).catch(() => {});
      await sleep(1200);
    }

    const navReady = await page.evaluate(() => {
      const sels = [
        '[data-testid="devicemanagement"]',
        '[data-testid="home"]',
        '[data-testid="AccountSelectorTriggerBase"]',
      ];
      return sels.some((s) => {
        const el = document.querySelector(s);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
    }).catch(() => false);

    if (navReady) {
      ready = true;
      break;
    }
    await sleep(600);
  }

  await sleep(1200);
  await dismissHardwareErrorPopups(page).catch(() => {});
  await closeAllModals(page).catch(() => {});

  // 顺带确保物理硬件也回到主屏（避免残留旧确认框导致下一次重连阻塞）
  if (arm && typeof arm.ensureHomeScreen === 'function') {
    await arm.ensureHomeScreen({ maxSteps: 3 }).catch(() => {});
  }

  console.log(`  [hw-recovery] OneKey Desktop 刷新完成（ready=${ready}）`);
  return { reloaded: true, ready };
}

/**
 * 导航至左侧「设备管理」独立页并选中目标 Pro 2 设备卡片。
 * 规则：
 *   - 自动关闭残余弹窗/设置页与报错浮层；
 *   - 若当前已在设备详情页，先点左上角返回 `<` 回到设备列表页（确保列表和「添加设备」入口可见）；
 *   - 优先选择在线卡片，USB 静息态下按 walletName / Pro 2 精准匹配；
 *   - 若仍无法加载出设备列表卡片，自动刷新 OneKey Desktop App 后重试。
 */
export async function selectConnectedHardwareDeviceCard(page, cfg, { arm = null, allowReload = true } = {}) {
  const targetKeywords = [cfg?.walletName, 'Pro 2 A849', 'Pro 2'].filter(Boolean);

  const navigateAndScan = async (waitMs = 5000) => {
    await dismissHardwareErrorPopups(page);
    await closeAllModals(page).catch(() => {});
    await waitForHardwareOverlayClear(page, 12000);

    // 1) 点击左侧栏「设备」入口（带 force + DOM 兜底，避免首次点击仅展开 Tooltip）
    const tab = page.locator('[data-testid="devicemanagement"]').filter({ visible: true }).first();
    if (await tab.isVisible({ timeout: 4000 }).catch(() => false)) {
      await tab.click({ force: true }).catch(() => {});
      await sleep(800);
    }

    // 2) 若当前在设备详情子页（device-details-content 可见而列表被压在栈下/inert），点左上角返回箭头回到设备列表
    const onDetailSubpage = await page.evaluate(() => {
      const detail = document.querySelector('[data-testid="device-details-content"]');
      const visibleItems = Array.from(document.querySelectorAll('[data-testid="device-mgmt-device-list-item"]')).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.closest('[inert]');
      });
      return !!(detail && detail.getBoundingClientRect().width > 0 && !detail.closest('[inert]') && visibleItems.length === 0);
    }).catch(() => false);

    if (onDetailSubpage) {
      const backBtn = page.locator('[data-testid="nav-header-back"]').filter({ visible: true }).last();
      if (await backBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await backBtn.click({ force: true }).catch(() => {});
        await sleep(800);
      }
    }

    const deadline = Date.now() + waitMs;
    let lastCards = [];
    while (Date.now() <= deadline) {
      lastCards = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[data-testid="device-mgmt-device-list-item"]')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !el.closest('[inert]');
        });
        return items.map((el, index) => ({
          index,
          text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
          connected: !el.querySelector('[data-testid="device-mgmt-device-status-disconnected"]'),
        }));
      }).catch(() => []);

      if (lastCards.length === 0) {
        // 再尝试点击一次侧边栏「设备」图标（排除首次被 tooltip/过渡拦截）
        await page.evaluate(() => {
          const el = document.querySelector('[data-testid="devicemanagement"]');
          if (el) el.click();
        }).catch(() => {});
        await sleep(700);
        continue;
      }

      const picked = pickConnectedDeviceCard(lastCards, targetKeywords, { requireOnline: false });
      if (picked.card) {
        const addBtnVisibleOnList = await page
          .locator('[data-testid="device-mgmt-add-new-device-btn"]')
          .filter({ visible: true })
          .first()
          .isVisible({ timeout: 1000 })
          .catch(() => false);

        await page.evaluate((idx) => {
          const items = Array.from(document.querySelectorAll('[data-testid="device-mgmt-device-list-item"]')).filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && !el.closest('[inert]');
          });
          items[idx]?.click();
        }, picked.card.index);
        await sleep(1000);

        // 等待设备详情容器渲染并滚回顶部
        await page.locator('[data-testid="device-details-content"]').first().waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
        await page.evaluate(() => {
          const detail = document.querySelector('[data-testid="device-details-content"]');
          if (detail) {
            let sc = detail;
            while (sc && sc !== document.body) {
              if (sc.scrollHeight > sc.clientHeight + 20) {
                sc.scrollTop = 0;
                break;
              }
              sc = sc.parentElement;
            }
          }
        }).catch(() => {});
        await sleep(300);

        return {
          found: true,
          connected: picked.card.connected,
          matchedBy: picked.matchedBy,
          addBtnVisibleOnList,
          selectedText: picked.card.text,
          count: lastCards.length,
          onlineCount: picked.onlineCount,
          list: lastCards.map((c) => `${c.connected ? '[在线]' : '[USB待机]'} ${c.text}`),
        };
      }

      if (Date.now() >= deadline) break;
      await sleep(700);
    }

    return {
      found: false,
      connected: false,
      count: lastCards.length,
      onlineCount: 0,
      list: lastCards.map((c) => `${c.connected ? '[在线]' : '[USB待机]'} ${c.text}`),
    };
  };

  // 第 1 次扫描
  let res = await navigateAndScan(5000);
  if (res.found) return { ...res, reloaded: false };

  // 若首次未加载出设备列表卡片，尝试刷新 Desktop App 后重扫
  if (allowReload) {
    console.log(`  [hw-recovery] 设备管理页暂未加载出设备卡片（列表：${res.list.join(' / ') || '空'}），尝试刷新 OneKey Desktop App 重连...`);
    await reloadDesktopApp(page, { arm, reason: '设备管理页未加载出设备列表' });
    res = await navigateAndScan(8000);
    if (res.found) return { ...res, reloaded: true };
  }

  throw new Error('设备管理页未找到任何设备卡片 (device-mgmt-device-list-item)，请检查 OneKey Desktop 状态与 USB 连接');
}

/**
 * 通用硬件连接异常自动恢复重试器：
 * - 第 1 次失败（若命中连接异常或页面弹出连接报错）：关闭报错弹窗后重试；
 * - 第 2 次仍失败（若允许刷新）：刷新 OneKey Desktop App 后恢复上下文并再次重试；
 * - 非连接类的真实业务断言失败不盲目重试，直接抛出。
 */
export async function withHardwareConnectionRetry(
  page,
  actionFn,
  {
    label = '硬件交互',
    arm = null,
    maxRetries = 2,
    reloadOnSecondRetry = true,
    onBeforeRetry = null,
  } = {}
) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    try {
      return await actionFn({
        attempt,
        recovered: attempt === 1 ? null : attempt === 2 ? 'dismiss-popup' : 'reload-app',
      });
    } catch (err) {
      lastError = err;
      const uiErr = await detectHardwareConnectionError(page).catch(() => ({ hasError: false, source: null, message: '' }));
      const isConnErr = uiErr.hasError || isHardwareConnectionErrorText(err?.message, { includeSymptoms: true });

      if (!isConnErr || attempt > maxRetries) {
        if (uiErr.hasError && err?.message && !err.message.includes(uiErr.message)) {
          throw new Error(`${err.message}（App 报错提示：${uiErr.message}）`);
        }
        throw err;
      }

      const reason = uiErr.hasError ? uiErr.message : String(err?.message || err).slice(0, 140);
      if (attempt === 1) {
        console.log(`  [hw-recovery] [${label}] 检测到连接异常（${reason}），先关闭报错弹窗后第 1 次重试...`);
        await dismissHardwareErrorPopups(page).catch(() => {});
        if (arm && typeof arm.ensureHomeScreen === 'function') {
          await arm.ensureHomeScreen({ maxSteps: 2 }).catch(() => {});
        }
        await sleep(1200);
        if (typeof onBeforeRetry === 'function') {
          await onBeforeRetry({ attempt: 2, reloaded: false, error: err, uiError: uiErr });
        }
      } else if (reloadOnSecondRetry) {
        console.log(`  [hw-recovery] [${label}] 关闭弹窗重试后仍异常（${reason}），刷新 OneKey Desktop App 后第 2 次重试...`);
        await reloadDesktopApp(page, { arm, reason: `${label}: ${reason}` });
        await sleep(1200);
        if (typeof onBeforeRetry === 'function') {
          await onBeforeRetry({ attempt: attempt + 1, reloaded: true, error: err, uiError: uiErr });
        }
      } else {
        console.log(`  [hw-recovery] [${label}] 关闭报错弹窗后第 ${attempt} 次重试...`);
        await dismissHardwareErrorPopups(page).catch(() => {});
        await sleep(1200);
        if (typeof onBeforeRetry === 'function') {
          await onBeforeRetry({ attempt: attempt + 1, reloaded: false, error: err, uiError: uiErr });
        }
      }
    }
  }
  throw lastError;
}
