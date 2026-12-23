// qa-auto-hardware MCP Streamable HTTP 桥接客户端（零第三方依赖）
// 供 QA-AGENTS Desktop / Extension / Mobile 自动化脚本在需要物理硬件交互时调用。
//
// 协议对齐 qa-auto-hardware (electron/mcp/index.ts):
//   GET  /health  -> 健康检查
//   POST /mcp     -> Streamable HTTP JSON-RPC (initialize -> notifications/initialized -> tools/call)

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MCP_URL = process.env.QA_HW_MCP_URL || 'http://localhost:3847/mcp';

// 懒加载 qa-auto-hardware 已编译的 OLED 二维码解码器（存在时启用独立扫码双验）
let _qrDecoderMod = null;
function loadQrDecoder() {
  if (_qrDecoderMod !== null) return _qrDecoderMod || null;
  try {
    const req = createRequire(import.meta.url);
    const hwRepoRoot =
      process.env.QA_HW_REPO_DIR || resolve(__dirname, '..', '..', '..', '..', 'qa-auto-hardware');
    const candidates = [
      process.env.QA_HW_QR_DECODER_PATH || '',
      resolve(hwRepoRoot, 'onekey-cli-qa', 'dist', 'validators', 'qrDecoder.js'),
    ].filter(Boolean);
    for (const p of candidates) {
      if (existsSync(p)) {
        _qrDecoderMod = req(p);
        return _qrDecoderMod;
      }
    }
  } catch {
    // 忽略加载失败，自动降级为纯 OCR 文本核对
  }
  _qrDecoderMod = false;
  return null;
}

export const POSITIVE_CONFIRM_PATTERNS = [
  // 简体中文 / 繁體中文
  /^(确认|確認|批准|同意|签名|簽名|允许|允許|继续|繼續|下一步|完成|好的|确定|確定|我知道了|知道了|仍然继续|继续签名|确认签名|确认交易|批准交易|立即签名|盲签|信任|启用|啟用|开启|開啟|确认启用|禁用|停用|确认禁用|确认关闭|进入|访问|关闭|關閉|更改|修改|切换|切換|是)$/,
  // English / Español / Português / Français / Deutsch
  /^(confirm|confirmar|approve|aprobar|aprovar|sign|firmar|assinar|allow|permitir|autorizar|continue|continuar|next|siguiente|próximo|avançar|done|hecho|concluído|ok|accept|aceptar|aceitar|proceed|yes|sí|sim|oui|ja|sign anyway|confirm & sign|trust|enable|habilitar|ativar|disable|deshabilitar|desativar|turn on|turn off|enter|access|change|cambiar|alterar|changer|ändern|save|guardar|salvar|got it|entendido)$/i,
  // 日本語 / 한국어 / Русский
  /^(確認|確認する|次へ|続行|続ける|完了|許可|はい|変更|有効にする|無効にする|同意|OK|확인|계속|다음|완료|허용|변경|예|활성화|비활성화|Подтвердить|Далее|Готово|Да|Изменить)$/i,
  // 含动词短语的确认按钮
  /(确认签名|批准交易|确认交易|点击确认|确认地址|下一步|确认并签名|仍然继续|允许盲签|继续签署|確認簽名|確認地址|Confirm address|Confirmar dirección)/i,
];

export const CANCEL_ACTION_PATTERNS = [
  /^(取消|拒绝|拒絕|拒绝签名|放弃|放棄|关闭|關閉|返回|否)$/,
  /^(cancel|cancelar|reject|rechazar|recusar|decline|deny|close|cerrar|fechar|back|voltar|volver|no|non|nein)$/i,
  /^(キャンセル|拒否|戻る|いいえ|취소|거부|뒤로|아니오|Отмена|Отклонить|Назад)$/i,
  /(拒绝签名|拒绝交易|取消交易|取消签名)/,
];

export const HOLD_OR_SLIDE_PATTERNS = [
  /(长按|按住|滑动|上滑|右滑|長按|滑動)/,
  /(hold to|slide to|swipe to|press and hold|mantener|deslizar|segure)/i,
];

export const NEO_FIXED_PIN_COORDS = {
  '1': { x: 199, y: 59 },
  '2': { x: 213, y: 60 },
  '3': { x: 228, y: 61 },
  '4': { x: 198, y: 71 },
  '5': { x: 213, y: 72 },
  '6': { x: 228, y: 72 },
  '7': { x: 197, y: 83 },
  '8': { x: 212, y: 84 },
  '9': { x: 227, y: 84 },
  '0': { x: 212, y: 96 },
};

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clampScreenCoord(x, y) {
  return {
    x: Math.min(232, Math.max(192, Math.round(x))),
    y: Math.min(96, Math.max(24, Math.round(y))),
  };
}

/**
 * 解析 MCP Streamable HTTP 响应体（兼容纯 JSON 与 SSE `data: {...}` 封装）。
 */
export function parseMcpResponseText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return {};
  const lines = trimmed.split('\n');
  const dataLines = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  const payloadText = dataLines.length > 0 ? dataLines[dataLines.length - 1] : trimmed;
  const envelope = JSON.parse(payloadText);
  if (envelope?.error) {
    throw new Error(
      `MCP 调用返回错误 (${envelope.error.code ?? 'unknown'}): ${envelope.error.message || JSON.stringify(envelope.error)}`
    );
  }
  const contentText = envelope?.result?.content?.[0]?.text;
  if (typeof contentText === 'string') {
    try {
      return JSON.parse(contentText);
    } catch {
      return { text: contentText };
    }
  }
  return envelope?.result ?? envelope;
}

/**
 * 判断 OCR 扫描结果是否为活跃的 PIN 数字键盘界面。
 * 排除 SLIP39 分片/阈值数字选择界面，并兼容轻微反光漏识别 2~4 个数字的情况。
 */
export function isPinScreen(scan) {
  if (!scan) return false;
  const text = String(scan.text || '');
  if (/份额|分片|阈值/.test(text)) return false;

  const digits = new Set(
    (scan.boxes || [])
      .filter(
        (b) =>
          b.y > 900 &&
          (!b.armCoord ||
            (b.armCoord.x >= 188 && b.armCoord.x <= 236 && b.armCoord.y >= 52 && b.armCoord.y <= 98))
      )
      .map((b) => String(b.text || '').trim())
      .filter((s) => /^[0-9]$/.test(s))
  );

  if (digits.size >= 8 && (digits.has('0') || digits.has('1'))) return true;
  if (
    /(输入\s*PIN|输入新\s*PIN|确认\s*PIN|输入当前\s*PIN|PIN\s*错误|Enter\s*PIN)/i.test(text) &&
    digits.size >= 3
  ) {
    return true;
  }
  return false;
}

/**
 * 从 OCR 结果中提取 PIN 键盘每个数字的机械臂物理坐标与右下角确认键坐标。
 * 同时兼容随机乱序键盘（需识别 >= 8 个数字）与 Neo 标准固定键盘（可容忍反光缺字自动补齐）。
 */
export function findKeypadCoords(scan) {
  const boxes = scan?.boxes || [];
  const digits = new Map();

  for (const box of boxes) {
    const label = String(box.text || '').trim();
    if (
      /^[0-9]$/.test(label) &&
      box.armCoord &&
      box.y > 900 &&
      box.armCoord.x >= 188 &&
      box.armCoord.x <= 236 &&
      box.armCoord.y >= 52 &&
      box.armCoord.y <= 98
    ) {
      digits.set(label, { x: box.armCoord.x, y: box.armCoord.y });
    }
  }

  // 检测是否匹配 Neo 固定 3x4 键盘布局，若匹配则补全反光漏识别的数字
  if (digits.size >= 3) {
    let fixedMatches = 0;
    let fixedMismatches = 0;
    for (const [d, pt] of digits.entries()) {
      const ref = NEO_FIXED_PIN_COORDS[d];
      if (!ref) continue;
      if (Math.abs(pt.x - ref.x) <= 6 && Math.abs(pt.y - ref.y) <= 6) {
        fixedMatches += 1;
      } else {
        fixedMismatches += 1;
      }
    }
    if (fixedMatches >= 3 && fixedMismatches === 0) {
      for (const [d, ref] of Object.entries(NEO_FIXED_PIN_COORDS)) {
        if (!digits.has(d)) digits.set(d, { ...ref });
      }
      return {
        digits,
        confirm: { x: 227, y: 95 },
        layout: 'fixed',
      };
    }
  }

  // 随机乱序键盘模式：至少识别 8 个数字以反推 3x4 网格与右下角确认键
  if (digits.size < 8) return null;

  const xs = [...digits.values()].map((p) => p.x).sort((a, b) => a - b);
  const ys = [...digits.values()].map((p) => p.y).sort((a, b) => a - b);
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const minY = ys[0];
  const maxY = ys[ys.length - 1];

  const colSpan = maxX - minX;
  const rowSpan = maxY - minY;
  if (colSpan < 16 || rowSpan < 16) return null;

  const estimatedConfirmY = Math.min(96, rowSpan >= 30 ? maxY : Math.round(minY + (rowSpan / 2) * 3));
  const estimatedConfirmX = Math.min(230, colSpan >= 22 ? maxX : Math.round(minX + colSpan * 2));

  return {
    digits,
    confirm: { x: estimatedConfirmX, y: estimatedConfirmY },
    layout: 'randomized',
  };
}

/**
 * 判断 OCR 扫描文本是否已处于硬件钱包主屏幕（解锁完成态，兼容多语言）。
 * 注意：Pro 2 部分设置确认弹窗（如自动锁定/自动关机）为悬浮卡片，底部仍会露出主屏的「安全密钥/收款」，
 * 因此只要存在任何确认/取消/弹窗交互文案，必须判定为非主屏。
 */
export function isHardwareHomeScreen(scan) {
  const text = String(scan?.text || '');
  if (!text) return false;
  // 若屏幕存在活跃弹窗、确认/取消按钮或敏感操作提示，则绝对不是干净主屏
  if (
    /(取消|确认|確認|拒绝|拒絕|完成|Done|完了|완료|Hecho|Concluído|二维码|二維碼|\bQR\b|路径|路徑|\bPath\b|パス|경로|Ruta|自动锁定|自动关机|自動鎖定|自動關機|更改为|更改為|Auto\s*Lock|Auto\s*Shutdown|Change\s+.*to|\bCancel\b|\bConfirm\b|\bApprove\b|\bReject\b|キャンセル|취소|확인|確認する|签名|簽名|交易|地址|Address|Dirección|Endereço|アドレス|주소|Passphrase|密语|壁纸|Wallpaper|移除安全密钥|添加安全密钥|使用安全密钥|可添加或使用安全密钥|保持应用开启)/i.test(
      text
    )
  ) {
    return false;
  }
  // 多语言主屏强特征（资产组合提示 / 安全密钥入口 / 语言无关的 Pro 2 顶部余额与时间戳卡片）
  if (
    /(安全密钥|安全金鑰|同步您的资产组合|同步您的資產組合|Sync your portfolio|Security Key|セキュリティキー|ポートフォリオ|보안\s*키|포트폴리오|Clave de seguridad|Chave de segurança|Sincroniza)/i.test(
      text
    )
  ) {
    return true;
  }
  if (/(收款|接收|\bReceive\b|受け取る|받기|Recibir|Receber)/i.test(text)) {
    return true;
  }
  // Pro 2 资产同步后的主屏在任意语言下都会展示「Pro 2 ... + MM-DD HH:MM + $余额」
  if (/Pro\s*2/i.test(text) && /\$\d+\.\d{2}/.test(text) && /\d{2}-\d{2}\s*\d{2}:\d{2}/.test(text)) {
    return true;
  }
  return false;
}

/**
 * 通用多链地址 OCR 匹配器（支持 EVM / BTC / SOL / SUI / TON / TRX / ADA / DOT / ATOM / XRP 等全部链格式）。
 * 返回 { matched, exact, visual, normalizedOcr }。
 */
export function matchAnyAddressInOcr(scanOrText, expectedAddress) {
  const expectedRaw = String(expectedAddress || '').trim();
  if (!expectedRaw) return { matched: false, exact: false, visual: false, normalizedOcr: '' };

  // 如果地址带有链前缀（如 bitcoincash:q... 或 kaspa:q...），同时尝试去前缀匹配
  const stripPrefix = (s) => s.replace(/^[a-zA-Z0-9_-]+:/, '');
  const candidates = [expectedRaw];
  const bare = stripPrefix(expectedRaw);
  if (bare && bare !== expectedRaw) candidates.push(bare);

  const rawText =
    typeof scanOrText === 'string'
      ? scanOrText
      : Array.isArray(scanOrText?.boxes) && scanOrText.boxes.length > 0
        ? [...scanOrText.boxes]
            .sort((a, b) => (Math.abs(a.y - b.y) > 25 ? a.y - b.y : a.x - b.x))
            .map((b) => String(b.text || '').trim())
            .join('')
        : String(scanOrText?.text || '');

  const compact = rawText.replace(/\s+/g, '');
  const compactLower = compact.toLowerCase();

  for (const cand of candidates) {
    if (compact.includes(cand)) {
      return { matched: true, exact: true, visual: true, normalizedOcr: compact };
    }
    // hex / bech32 不区分大小写匹配
    const isCaseInsensitiveAddr = /^(0x[0-9a-f]+|bc1[a-z0-9]+|tb1[a-z0-9]+|ltc1[a-z0-9]+|cosmos1[a-z0-9]+|addr1[a-z0-9]+|osmo1[a-z0-9]+|celestia1[a-z0-9]+|inj1[a-z0-9]+|sei1[a-z0-9]+|q[a-z0-9]{30,})$/i.test(
      cand
    );
    if (isCaseInsensitiveAddr && compactLower.includes(cand.toLowerCase())) {
      return { matched: true, exact: true, visual: true, normalizedOcr: compact };
    }
  }

  // 容忍 OLED 反光下的单字形混淆（0/O/Q, 1/l/I）以及超长地址（如 Cardano 103 字符）在固定卡片上的前后缀展示
  const normConfusable = (s) =>
    s
      .replace(/[oOqQ]/g, '0')
      .replace(/[lI|]/g, '1')
      .toLowerCase();
  const normOcr = normConfusable(compact);

  for (const cand of candidates) {
    const normCand = normConfusable(cand);
    if (normOcr.includes(normCand)) {
      return { matched: true, exact: false, visual: true, normalizedOcr: compact };
    }
    // 允许折行拼接时前后至少各 10 位同时精确命中（如地址中间夹入微小图标/标点）
    if (normCand.length >= 24) {
      const head = normCand.slice(0, 12);
      const tail = normCand.slice(-10);
      if (normOcr.includes(head) && normOcr.includes(tail)) {
        return { matched: true, exact: false, visual: true, normalizedOcr: compact };
      }
      // 极长地址（> 60 字符，如 Cardano / Sui）可能展示前 32+ 字符并省略尾部
      if (normCand.length >= 60 && normOcr.includes(normCand.slice(0, 32))) {
        return { matched: true, exact: false, visual: true, normalizedOcr: compact };
      }
      // 容忍 OLED 绿色高亮区域偶发的 1~2 位单字符形近误识（如 Filecoin 尾部 l->7、BTC/DOT 头部 Q->0）
      if (normCand.length >= 30) {
        const maxDiff = normCand.length >= 40 ? 2 : 1;
        const anchors = [
          { str: normCand.slice(0, 10), offset: 0 },
          { str: normCand.slice(-10), offset: normCand.length - 10 },
        ];
        for (const { str, offset } of anchors) {
          let idx = normOcr.indexOf(str);
          while (idx !== -1) {
            const start = idx - offset;
            if (start >= 0 && start + normCand.length <= normOcr.length) {
              let diff = 0;
              for (let k = 0; k < normCand.length; k += 1) {
                if (normOcr[start + k] !== normCand[k]) {
                  diff += 1;
                  if (diff > maxDiff) break;
                }
              }
              if (diff <= maxDiff) {
                return { matched: true, exact: false, visual: true, normalizedOcr: compact };
              }
            }
            idx = normOcr.indexOf(str, idx + 1);
          }
        }
      }
    }
  }

  return { matched: false, exact: false, visual: false, normalizedOcr: compact };
}

/**
 * 从硬件屏 OCR 文本（可能折行展示）中提取 EVM (0x...) 地址。
 * 例如硬件屏把 42 位地址分成 2~3 行时自动拼接还原。
 */
export function extractEvmAddressFromOcr(scanOrText) {
  const raw =
    typeof scanOrText === 'string'
      ? scanOrText
      : Array.isArray(scanOrText?.boxes) && scanOrText.boxes.length > 0
        ? [...scanOrText.boxes]
            .sort((a, b) => (Math.abs(a.y - b.y) > 25 ? a.y - b.y : a.x - b.x))
            .map((b) => String(b.text || '').trim())
            .join('')
        : String(scanOrText?.text || '');

  const compact = raw.replace(/\s+/g, '');
  // 精确匹配 0x + 40 位十六进制字符
  const match = compact.match(/0[xX][0-9a-fA-F]{40}/);
  if (match) return match[0];

  // 兼容极少数 OCR 把字母 O 误认成 0 的前缀（仅限 0x 开头段）
  const fuzzy = compact.match(/[0Oo][xX][0-9a-fA-F]{40}/);
  if (fuzzy) return `0x${fuzzy[0].slice(2)}`;
  return null;
}

/**
 * 所见即所得（WYSIWYG）校验：在多页采集的硬件屏 OCR 文本中检查所有预期片段。
 */
export function verifyExpectedFragments(capturedPages, expectedFragments = []) {
  const list = (expectedFragments || []).filter((f) => f !== undefined && f !== null && String(f).trim() !== '');
  if (list.length === 0) return { ok: true, missing: [] };

  const normalizedCorpus = (capturedPages || [])
    .join('\n')
    .replace(/\s+/g, '')
    .toLowerCase();

  const missing = [];
  for (const frag of list) {
    const needle = String(frag).replace(/\s+/g, '').toLowerCase();
    if (!normalizedCorpus.includes(needle)) {
      missing.push(String(frag));
    }
  }
  return { ok: missing.length === 0, missing };
}

/**
 * 创建 qa-auto-hardware MCP 桥接客户端。
 */
export function createHardwareArmClient(options = {}) {
  const mcpUrl = options.mcpUrl || DEFAULT_MCP_URL;
  const healthUrl = options.healthUrl || mcpUrl.replace(/\/mcp\/?$/, '/health');
  const deviceTestSetId = options.deviceModel || options.deviceTestSetId || process.env.QA_HW_DEVICE || 'neo';
  const defaultPin = String(options.pin || process.env.QA_HW_PIN || '1111');
  const viewPos = options.viewPos || { x: 260, y: 0 };
  const armServerIp = options.armServerIp || '';
  const armComPort = options.armComPort || '';
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sleep = options.sleepImpl || defaultSleep;
  const log = options.log || ((msg) => console.log(`  [hw-arm] ${msg}`));

  let sessionId = null;
  let initialized = false;
  let rpcId = 1;

  async function postJsonRpc(body) {
    const res = await fetchImpl(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
      },
      body: JSON.stringify(body),
    });
    return res;
  }

  async function ensureInitialized() {
    if (initialized && sessionId) return;
    const res = await fetchImpl(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: rpcId++,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'qa-agents-hardware-bridge', version: '1.0.0' },
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`初始化 qa-auto-hardware MCP 失败: HTTP ${res.status} (${mcpUrl})`);
    }
    sessionId = res.headers?.get?.('mcp-session-id') || null;
    await res.text();

    await postJsonRpc({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    initialized = true;
  }

  async function callTool(name, args = {}, { retryOnSessionExpired = true } = {}) {
    await ensureInitialized();
    const res = await postJsonRpc({
      jsonrpc: '2.0',
      id: rpcId++,
      method: 'tools/call',
      params: { name, arguments: args },
    });

    if ((res.status === 400 || res.status === 404) && retryOnSessionExpired) {
      // MCP Server 重启后会话过期：重置会话并重试一次
      initialized = false;
      sessionId = null;
      return callTool(name, args, { retryOnSessionExpired: false });
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`调用 MCP 工具 ${name} 失败: HTTP ${res.status} ${errBody.slice(0, 200)}`);
    }
    const raw = await res.text();
    return parseMcpResponseText(raw);
  }

  async function checkHealth() {
    let res;
    try {
      res = await fetchImpl(healthUrl, { method: 'GET' });
    } catch (err) {
      throw new Error(
        `无法连接 qa-auto-hardware MCP (${healthUrl})，请确认已启动 QA Auto Hardware 桌面端: ${err.message}`
      );
    }
    if (!res.ok) {
      throw new Error(`qa-auto-hardware 健康检查失败: HTTP ${res.status} (${healthUrl})`);
    }
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { status: 'ok', raw: text };
    }
  }

  async function parkView(settleMs = 320) {
    await callTool('arm-move', {
      x: Math.round(viewPos.x),
      y: Math.round(viewPos.y),
      returnFrame: false,
    });
    if (settleMs > 0) await sleep(settleMs);
  }

  async function clickAt(x, y, depth = 12) {
    const pt = clampScreenCoord(x, y);
    await callTool('arm-batch-tap', {
      taps: [{ x: pt.x, y: pt.y, depth, settleBeforeMs: 110, clickDelayMs: 100, delayAfterMs: 80 }],
      parkAfter: { x: Math.round(viewPos.x), y: Math.round(viewPos.y), delayAfterMs: 320 },
    });
  }

  async function swipeCalibrated(fromX, fromY, toX, toY, swipeSegments = 1) {
    try {
      await callTool('confirm-action', {
        action: 'slide',
        fromX,
        fromY,
        toX,
        toY,
        swipeSegments,
        returnFrame: false,
      });
    } finally {
      await parkView(320);
    }
  }

  async function wakeScreen() {
    log('硬件屏幕暗屏，双击屏幕 (213,45) 唤醒...');
    try {
      await callTool('arm-move', { x: 213, y: 45, returnFrame: false });
      await sleep(500);
      await callTool('arm-click', { depth: 12, returnFrame: false });
      await sleep(450);
      await callTool('arm-click', { depth: 12, returnFrame: false });
      await sleep(200);
    } finally {
      await parkView(320);
    }
    await sleep(900);
  }

  async function readScreen({ settle = false, park = false } = {}) {
    if (park) await parkView(320);
    return callTool('ocr-scan', {
      deviceTestSetId,
      waitStable: settle,
      returnFrame: false,
    });
  }

  /**
   * 抓拍当前物理摄像头实时画面（用于壁纸实拍、二维码解码、多语言界面留证）。
   */
  async function captureFrame(savePath = '') {
    await ensureInitialized();
    const res = await postJsonRpc({
      jsonrpc: '2.0',
      id: rpcId++,
      method: 'tools/call',
      params: { name: 'capture-frame', arguments: {} },
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const raw = await res.text();
    const lines = raw.split('\n');
    const dataLine = lines.find((l) => l.startsWith('data:'));
    const env = JSON.parse(dataLine ? dataLine.slice(5).trim() : raw);
    const items = Array.isArray(env?.result?.content) ? env.result.content : [];
    const img = items.find((c) => c?.type === 'image' && typeof c?.data === 'string');
    if (!img) return { ok: false, error: 'MCP capture-frame 未返回图像' };
    const buffer = Buffer.from(img.data, 'base64');
    if (savePath) {
      mkdirSync(dirname(savePath), { recursive: true });
      writeFileSync(savePath, buffer);
    }
    return { ok: true, buffer, mimeType: img.mimeType || 'image/jpeg', path: savePath || undefined };
  }

  async function waitForText(targets, { timeoutMs = 15000, pollIntervalMs = 300 } = {}) {
    await parkView(250);
    return callTool('wait-for-text', {
      targets,
      timeoutMs,
      pollIntervalMs,
      deviceTestSetId,
      returnFrame: false,
    });
  }

  async function ensureReady() {
    const health = await checkHealth();
    if (health && health.ocrReady === false) {
      throw new Error(
        `qa-auto-hardware OCR 引擎未就绪: ${health.message || '请检查 PaddleOCR 模型与 Python 环境'}`
      );
    }
    const connectArgs = {};
    if (armServerIp) connectArgs.serverIP = armServerIp;
    if (armComPort) connectArgs.comPort = armComPort;

    const connectRes = await callTool('arm-connect', connectArgs);
    if (connectRes && connectRes.success === false) {
      throw new Error(`机械臂连接失败: ${connectRes.message || JSON.stringify(connectRes)}`);
    }

    await parkView(320);
    let scan = await readScreen({ settle: true, park: false });
    if (scan && scan.success && (!scan.boxes || scan.boxes.length === 0)) {
      await wakeScreen();
      scan = await readScreen({ settle: true, park: false });
    }
    if (!scan || scan.success === false) {
      throw new Error(`OCR 初始扫描失败: ${scan?.message || '摄像头或 OCR 未就绪'}`);
    }
    if (scan.calibrated === false) {
      throw new Error('qa-auto-hardware 尚未完成 Homography 标定，请先在桌面端完成标定后再执行联动用例');
    }

    log(
      `环境就绪: device=${deviceTestSetId}, calibrated=${scan.calibrated}, rms=${scan.calibrationRmsMm ?? 'N/A'}mm`
    );
    return { health, connectRes, scan };
  }

  /**
   * 识别并在硬件动态/固定键盘上输入 PIN 码。
   */
  async function enterPinOnDevice(pinCode = defaultPin, { maxAttempts = 12 } = {}) {
    const activePin = String(pinCode);
    let darkFrames = 0;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) await sleep(500);
      const scan = await readScreen({ settle: false, park: false });
      if (!scan?.success) continue;

      if (!scan.boxes || scan.boxes.length === 0) {
        darkFrames += 1;
        if (darkFrames === 2) {
          await wakeScreen();
          darkFrames = 0;
        }
        continue;
      }
      darkFrames = 0;

      if (!isPinScreen(scan)) continue;

      const keypad = findKeypadCoords(scan);
      if (!keypad) {
        log(`第 ${attempt + 1} 次扫描未完整识别 PIN 键盘，重试...`);
        continue;
      }

      const missingDigit = [...activePin].find((d) => !keypad.digits.has(d));
      if (missingDigit) {
        log(`未定位到数字 "${missingDigit}"，重试扫描...`);
        continue;
      }

      log(`识别到 ${keypad.layout} PIN 键盘，批量输入 ${activePin.length} 位 PIN...`);
      const taps = [
        ...[...activePin].map((ch) => {
          const pt = keypad.digits.get(ch);
          return { x: pt.x, y: pt.y, settleBeforeMs: 80, clickDelayMs: 95, delayAfterMs: 85 };
        }),
        {
          x: keypad.confirm.x,
          y: Math.min(96, keypad.confirm.y),
          settleBeforeMs: 90,
          clickDelayMs: 100,
          delayAfterMs: 80,
        },
      ];

      await callTool('arm-batch-tap', {
        taps,
        parkAfter: { x: Math.round(viewPos.x), y: Math.round(viewPos.y), delayAfterMs: 420 },
      });

      const after = await readScreen({ settle: false, park: false });
      if (after && !isPinScreen(after)) {
        log('硬件 PIN 解锁成功');
        return { unlocked: true, layout: keypad.layout };
      }
    }

    throw new Error(`在 ${maxAttempts} 次扫描内未能完成硬件 PIN 输入`);
  }

  /**
   * 确保硬件设备已解锁并停留在干净的主屏状态。
   */
  async function ensureHomeScreen({ maxSteps = 10 } = {}) {
    await parkView(320);
    for (let step = 1; step <= maxSteps; step += 1) {
      let scan = await readScreen({ settle: false, park: false });
      if (!scan?.success || !scan.boxes || scan.boxes.length === 0) {
        await wakeScreen();
        scan = await readScreen({ settle: false, park: false });
      }
      if (!scan?.success || !scan.boxes) continue;

      if (isHardwareHomeScreen(scan)) {
        log('硬件已处于主屏状态');
        return { ok: true, step, text: scan.text || '' };
      }

      const text = String(scan.text || '');
      if (isPinScreen(scan)) {
        await enterPinOnDevice(defaultPin);
        await sleep(700);
        const afterUnlock = await readScreen({ settle: false, park: false });
        if (afterUnlock && isHardwareHomeScreen(afterUnlock)) {
          log('硬件 PIN 解锁后已进入主屏状态');
          return { ok: true, step, text: afterUnlock.text || '' };
        }
        continue;
      }

      // 锁屏页轻触解锁
      if (/解锁|unlock/i.test(text)) {
        const btn = scan.boxes.find((b) => b.armCoord && /解锁|unlock/i.test(b.text));
        const pt = btn?.armCoord ?? { x: 212, y: 92 };
        await clickAt(pt.x, pt.y);
        await sleep(600);
        continue;
      }

      // 锁屏时钟状态条（显示 Neo / Pro / 100% 但无主屏图标）
      if (text.includes('Neo') || text.includes('Pro') || text.includes('100%')) {
        await clickAt(212, 92);
        await sleep(800);
        continue;
      }

      await sleep(450);
    }
    return { ok: false, step: maxSteps };
  }

  /**
   * 收款地址真机核对（所见即所得）：
   * 等待硬件屏展示地址 -> 必要时先输 PIN -> OCR 拼接完整 EVM 地址 -> 与 App 展示地址 100% 比对 -> 硬件确认关闭。
   */
  async function verifyAddressOnDevice({
    expectedAddress,
    action = 'confirm',
    timeoutMs = 25000,
    onPoll,
  } = {}) {
    if (!expectedAddress) throw new Error('verifyAddressOnDevice 缺少 expectedAddress 参数');
    const normalizedExpected = String(expectedAddress).trim().toLowerCase();
    const started = Date.now();
    const capturedPages = [];
    let matchedAddress = null;
    let pinEntered = false;

    await parkView(300);

    while (Date.now() - started < timeoutMs) {
      if (onPoll) await onPoll();
      const scan = await readScreen({ settle: false, park: false });
      if (!scan?.success) {
        await sleep(400);
        continue;
      }
      if (!scan.boxes || scan.boxes.length === 0) {
        await wakeScreen();
        continue;
      }

      if (isPinScreen(scan)) {
        await enterPinOnDevice(defaultPin);
        pinEntered = true;
        await sleep(500);
        continue;
      }

      const text = String(scan.text || '');
      if (text && capturedPages[capturedPages.length - 1] !== text) {
        capturedPages.push(text);
      }

      const extracted = extractEvmAddressFromOcr(scan);
      if (extracted) {
        matchedAddress = extracted;
        if (extracted.toLowerCase() !== normalizedExpected) {
          throw new Error(
            `硬件屏显地址与 App 地址不一致！App=${expectedAddress}，硬件OCR=${extracted}`
          );
        }
        log(`硬件屏显地址逐字符核对通过: ${extracted}`);
        break;
      }

      await sleep(450);
    }

    if (!matchedAddress) {
      throw new Error(
        `在 ${timeoutMs}ms 内未在硬件屏幕上识别到完整 EVM 地址 (${expectedAddress})；OCR 快照:\n${capturedPages.join('\n---\n')}`
      );
    }

    // 在硬件端点击确认或取消关闭地址核对页
    const actionResult = await handleSignFlow({
      action,
      expectedFragments: [],
      maxPages: 3,
      timeoutMs: 12000,
      requireAction: false,
    });

    return {
      matchedAddress,
      pinEntered,
      capturedPages,
      actionResult,
    };
  }

  /**
   * 通用多链 / 多语言地址真机核对（支持 OCR 文本比对 + 独立二维码解码双重校验）。
   * 适用于 BTC（Legacy/Nested/Native/Taproot）、EVM、SOL、SUI、TON、ADA、DOT、ATOM、XRP、TRX 等全部支持网络。
   */
  async function verifyAnyAddressOnDevice({
    expectedAddress,
    action = 'confirm',
    timeoutMs = 25000,
    savePhotoPath = '',
    verifyQr = true,
    tapQrButton = false,
    onPoll,
  } = {}) {
    if (!expectedAddress) throw new Error('verifyAnyAddressOnDevice 缺少 expectedAddress 参数');
    const started = Date.now();
    const capturedPages = [];
    let ocrResult = null;
    let qrResult = null;
    let pinEntered = false;
    let savedPhoto = '';
    let savedQrPhoto = '';
    let detectedPath = null;
    let matchedScan = null;

    await parkView(300);

    while (Date.now() - started < timeoutMs) {
      if (onPoll) await onPoll();
      const scan = await readScreen({ settle: false, park: false });
      if (!scan?.success) {
        await sleep(350);
        continue;
      }
      if (!scan.boxes || scan.boxes.length === 0) {
        await wakeScreen();
        continue;
      }

      if (isPinScreen(scan)) {
        await enterPinOnDevice(defaultPin);
        pinEntered = true;
        await sleep(500);
        continue;
      }

      // 锁屏状态下先点击解锁
      const text = String(scan.text || '');
      if (
        /(解锁|解鎖|Unlock|ロック解除|잠금 해제|Desbloquear)/i.test(text) &&
        !/(地址|Address|Confirm|确认|確認|확인)/i.test(text)
      ) {
        const uBtn = scan.boxes.find(
          (b) => b.armCoord && /(解锁|解鎖|Unlock|ロック解除|잠금 해제|Desbloquear)/i.test(b.text)
        );
        const pt = uBtn?.armCoord ?? { x: 212, y: 92 };
        await clickAt(pt.x, Math.min(92, pt.y));
        await sleep(600);
        continue;
      }

      if (text && capturedPages[capturedPages.length - 1] !== text) {
        capturedPages.push(text);
      }

      // 提取硬件屏显的派生路径（如 m/86'/0'/0'/0/0）
      const pathHit = text.match(/m\/[0-9'’/]+/);
      if (pathHit) detectedPath = pathHit[0];

      const ocrCheck = matchAnyAddressInOcr(scan, expectedAddress);
      if (ocrCheck.matched) {
        ocrResult = ocrCheck;
        matchedScan = scan;
        if (verifyQr || savePhotoPath) {
          const frame = await captureFrame(savePhotoPath);
          if (frame.ok) {
            savedPhoto = frame.path || '';
            if (verifyQr && frame.buffer && !tapQrButton) {
              const qrMod = loadQrDecoder();
              if (qrMod?.decodeQrFromImageBuffer) {
                const decoded = qrMod.decodeQrFromImageBuffer(frame.buffer, frame.mimeType);
                if (decoded?.ok && decoded.data) {
                  const normalizedQr = qrMod.normalizeQrAddressPayload
                    ? qrMod.normalizeQrAddressPayload(decoded.data)
                    : decoded.data.trim();
                  const qrMatch =
                    normalizedQr === expectedAddress ||
                    normalizedQr.toLowerCase() === expectedAddress.toLowerCase() ||
                    normalizedQr.replace(/^[a-z0-9]+:/i, '').toLowerCase() ===
                      expectedAddress.replace(/^[a-z0-9]+:/i, '').toLowerCase();
                  qrResult = { ok: qrMatch, decoded: normalizedQr, strategy: decoded.strategy };
                  if (!qrMatch) {
                    throw new Error(
                      `硬件二维码解码地址与 App 地址不一致！App=${expectedAddress}，QR=${normalizedQr}`
                    );
                  }
                } else {
                  qrResult = { ok: false, decoded: null, note: '本页为文本地址核对页' };
                }
              }
            }
          }
        }
        // 如启用 tapQrButton，主动点击 Pro 2 左下「二维码/QR」按钮切到二维码页进行独立解码双验
        if (tapQrButton && verifyQr) {
          const qrMod = loadQrDecoder();
          if (qrMod?.decodeQrFromImageBuffer) {
            const qrBtn = (matchedScan?.boxes || []).find(
              (b) => b.armCoord && b.y >= 1350 && b.armCoord.x <= 212 && /(二维码|二維碼|QR|Código)/i.test(b.text)
            );
            const qpt = qrBtn?.armCoord || { x: 201, y: 95 };
            await clickAt(qpt.x, qpt.y);
            await sleep(750);
            const qrPath = savePhotoPath ? savePhotoPath.replace(/\.(jpg|jpeg|png)$/i, '-qr.$1') : '';
            const qrFrame = await captureFrame(qrPath);
            if (qrFrame.ok && qrFrame.buffer) {
              savedQrPhoto = qrFrame.path || '';
              const decoded = qrMod.decodeQrFromImageBuffer(qrFrame.buffer, qrFrame.mimeType);
              if (decoded?.ok && decoded.data) {
                const normalizedQr = qrMod.normalizeQrAddressPayload
                  ? qrMod.normalizeQrAddressPayload(decoded.data)
                  : decoded.data.trim();
                const qrMatch =
                  normalizedQr === expectedAddress ||
                  normalizedQr.toLowerCase() === expectedAddress.toLowerCase() ||
                  normalizedQr.replace(/^[a-z0-9]+:/i, '').toLowerCase() ===
                    expectedAddress.replace(/^[a-z0-9]+:/i, '').toLowerCase();
                qrResult = { ok: qrMatch, decoded: normalizedQr, strategy: decoded.strategy };
                if (!qrMatch) {
                  throw new Error(
                    `硬件二维码解码地址与 App 地址不一致！App=${expectedAddress}，QR=${normalizedQr}`
                  );
                }
              } else {
                qrResult = { ok: false, decoded: null, note: '已切至 Pro 2 圆点二维码页并拍照留证' };
              }
            }
            // 关闭 Pro 2 二维码浮层（右上角白色圆形 × 按钮位于 (228, 34)），回到地址核对页点击「完成」
            await clickAt(228, 34);
            await sleep(650);
          }
        }
        log(
          `硬件屏显地址核对通过 (${ocrCheck.exact ? '精确匹配' : '视觉匹配'}${
            qrResult?.ok ? ' + QR解码一致' : ''
          }${detectedPath ? `, 路径=${detectedPath}` : ''}): ${expectedAddress}`
        );
        break;
      }

      // 即使 OCR 暂时漏字，若屏幕出现确认页且支持 QR，也尝试直接扫码比对
      if (verifyQr && !isHardwareHomeScreen(scan) && Date.now() - started > 3000) {
        const qrMod = loadQrDecoder();
        if (qrMod?.decodeQrFromImageBuffer) {
          const frame = await captureFrame(savePhotoPath);
          if (frame.ok && frame.buffer) {
            const decoded = qrMod.decodeQrFromImageBuffer(frame.buffer, frame.mimeType);
            if (decoded?.ok && decoded.data) {
              const normalizedQr = qrMod.normalizeQrAddressPayload
                ? qrMod.normalizeQrAddressPayload(decoded.data)
                : decoded.data.trim();
              const qrMatch =
                normalizedQr === expectedAddress ||
                normalizedQr.toLowerCase() === expectedAddress.toLowerCase() ||
                normalizedQr.replace(/^[a-z0-9]+:/i, '').toLowerCase() ===
                  expectedAddress.replace(/^[a-z0-9]+:/i, '').toLowerCase();
              if (qrMatch) {
                savedPhoto = frame.path || '';
                qrResult = { ok: true, decoded: normalizedQr, strategy: decoded.strategy };
                ocrResult = ocrCheck;
                log(`硬件二维码独立解码核对通过 (${decoded.strategy}): ${normalizedQr}`);
                break;
              }
            }
          }
        }
      }

      await sleep(400);
    }

    if (!ocrResult?.matched && !qrResult?.ok) {
      throw new Error(
        `在 ${timeoutMs}ms 内未在硬件屏幕上核对到目标地址 (${expectedAddress})；OCR 快照:\n${capturedPages.join('\n---\n')}`
      );
    }

    // 在硬件端点击多语言确认按钮（若 OCR 未识别某小语种文字，兜底点击底部右侧确认键 (223, 94)）
    const actionResult = await handleSignFlow({
      action,
      expectedFragments: [],
      maxPages: 3,
      timeoutMs: 10000,
      requireAction: false,
      fallbackBottomConfirm: true,
    });

    return {
      matchedAddress: expectedAddress,
      detectedPath,
      ocrExact: Boolean(ocrResult?.exact),
      ocrVisual: Boolean(ocrResult?.visual),
      qrDecoded: qrResult?.decoded || null,
      qrVerified: Boolean(qrResult?.ok),
      savedPhoto,
      savedQrPhoto,
      pinEntered,
      capturedPages,
      actionResult,
    };
  }

  /**
   * 闭环处理硬件端签名/交易核对交互（支持自动 PIN 解锁、多页翻页、滑动/长按确认、拒绝取消、WYSIWYG 屏显断言）。
   */
  async function handleSignFlow({
    action = 'confirm',
    expectedFragments = [],
    maxPages = 10,
    timeoutMs = 45000,
    pin = defaultPin,
    onPoll,
    donePredicate,
    requireAction = true,
    fallbackBottomConfirm = false,
  } = {}) {
    const started = Date.now();
    const capturedPages = [];
    let pinEntered = false;
    let actionsTaken = 0;
    let noMatchStreak = 0;
    let darkStreak = 0;

    await parkView(300);

    while (Date.now() - started < timeoutMs && actionsTaken < maxPages) {
      if (donePredicate && (await donePredicate())) {
        log('检测到 App 侧已完成签名交互，结束机械臂轮询');
        break;
      }
      if (onPoll) await onPoll();

      const scan = await readScreen({ settle: false, park: false });
      if (!scan?.success || !scan.boxes) {
        await sleep(400);
        continue;
      }

      if (scan.boxes.length === 0) {
        darkStreak += 1;
        if (darkStreak >= 3) {
          await wakeScreen();
          darkStreak = 0;
        }
        await sleep(400);
        continue;
      }
      darkStreak = 0;

      if (isPinScreen(scan)) {
        noMatchStreak = 0;
        await enterPinOnDevice(pin);
        pinEntered = true;
        await sleep(500);
        continue;
      }

      const fullText = String(scan.text || '');
      if (fullText && capturedPages[capturedPages.length - 1] !== fullText) {
        capturedPages.push(fullText);
      }

      // 若处于锁屏页（"轻触解锁" 或仅显示设备名/电量时钟），先点解锁区呼出 PIN 键盘
      const isLockOnly =
        (/解锁|unlock/i.test(fullText) && !/(签名|交易|确认|地址|Passphrase|设置)/i.test(fullText)) ||
        ((fullText.includes('Neo') || fullText.includes('Pro') || fullText.includes('100%')) &&
          scan.boxes.length <= 3 &&
          !isHardwareHomeScreen(scan));
      if (isLockOnly) {
        noMatchStreak = 0;
        const unlockBox = scan.boxes.find((b) => b.armCoord && /解锁|unlock/i.test(b.text));
        const pt = unlockBox?.armCoord ?? { x: 212, y: 92 };
        log('检测到锁屏页，点击解锁区域呼出 PIN 键盘...');
        await clickAt(pt.x, pt.y);
        await sleep(600);
        continue;
      }

      // 若已经做过操作且硬件回到主屏，说明交互已结束
      if (isHardwareHomeScreen(scan)) {
        if (actionsTaken > 0 || !requireAction) {
          log('硬件已返回主屏，签名交互闭环结束');
          break;
        }
        noMatchStreak = 0;
        await sleep(400);
        continue;
      }

      const lowerBoxes = scan.boxes.filter((b) => b.armCoord && b.y > 680);
      const bottomBarBoxes = lowerBoxes.filter((b) => b.y >= 1180);

      // 分支 A：拒绝/取消签名（异常流）
      if (action === 'cancel') {
        const findCancel = (pool) =>
          pool
            .filter((b) => CANCEL_ACTION_PATTERNS.some((re) => re.test(String(b.text || '').trim())))
            .sort((a, b) => b.y - a.y)[0];

        const cancelTarget =
          findCancel(bottomBarBoxes) ||
          findCancel(lowerBoxes.filter((b) => b.y >= 900)) ||
          scan.boxes.find(
            (b) => b.armCoord && /^[×✕xX←<‹]$/.test(String(b.text || '').trim())
          );

        if (cancelTarget?.armCoord) {
          actionsTaken += 1;
          noMatchStreak = 0;
          log(`拒绝签名第 ${actionsTaken} 步：点击 "${String(cancelTarget.text).trim()}"`);
          await clickAt(cancelTarget.armCoord.x, cancelTarget.armCoord.y);
          await sleep(650);
          const after = await readScreen({ settle: false, park: false });
          if (after && isHardwareHomeScreen(after)) break;
          continue;
        }

        // 兜底：Neo/Pro2 的交易页取消键常为纯图形「×」图标（左下或左上），优先调用 navigate-back 或点击左下角取消区
        if (noMatchStreak >= 1) {
          actionsTaken += 1;
          noMatchStreak = 0;
          if (deviceTestSetId === 'neo' || deviceTestSetId === 'pro2') {
            // Neo 交易审核页底部左侧为「×」圆形取消按钮 (200, 93)，左上角为返回/关闭 (196, 31)
            const fallbackCoord = actionsTaken === 1 ? { x: 200, y: 93 } : { x: 196, y: 31 };
            log(`拒绝签名第 ${actionsTaken} 步：未识别到取消文案，点击 ${deviceTestSetId} 图形取消区 (${fallbackCoord.x},${fallbackCoord.y})`);
            await clickAt(fallbackCoord.x, fallbackCoord.y);
            await sleep(750);
            const after = await readScreen({ settle: false, park: false });
            if (after && isHardwareHomeScreen(after)) break;
            continue;
          }
          log('未识别到取消文案按钮，走 confirm-action(cancel) 兜底');
          try {
            await callTool('confirm-action', { action: 'cancel', returnFrame: false });
          } finally {
            await parkView(320);
          }
          await sleep(650);
          break;
        }
        noMatchStreak += 1;
        await sleep(450);
        continue;
      }

      // 分支 B：正向确认签名
      // 1) 优先识别滑动/长按确认条（避免“滑动确认”被当成普通点击）
      const holdCandidate = bottomBarBoxes
        .filter((b) => HOLD_OR_SLIDE_PATTERNS.some((re) => re.test(String(b.text || '').trim())))
        .sort((a, b) => b.y - a.y)[0];

      if (holdCandidate?.armCoord) {
        actionsTaken += 1;
        noMatchStreak = 0;
        const txt = String(holdCandidate.text || '').trim();
        const isUpSlide = /上滑/.test(txt);
        const isSlide = /(滑动|右滑|上滑|slide|swipe)/i.test(txt);
        const pt = clampScreenCoord(holdCandidate.armCoord.x, holdCandidate.armCoord.y);

        if (isUpSlide) {
          log(`第 ${actionsTaken} 步：上滑确认 "${txt}"`);
          await swipeCalibrated(212, 92, 212, 50, 1);
        } else if (isSlide) {
          log(`第 ${actionsTaken} 步：水平滑动确认 "${txt}" (195,${pt.y})->(228,${pt.y})`);
          await swipeCalibrated(195, pt.y, 228, pt.y, 1);
        } else {
          log(`第 ${actionsTaken} 步：长按确认 "${txt}" @ (${pt.x},${pt.y})`);
          await swipeCalibrated(pt.x, pt.y, pt.x, pt.y, 12);
        }
        await sleep(1400);
        continue;
      }

      // 2) 识别底部/悬浮弹窗的确认或下一步按钮
      const findPositive = (pool) =>
        pool
          .filter((b) => POSITIVE_CONFIRM_PATTERNS.some((re) => re.test(String(b.text || '').trim())))
          .sort((a, b) => b.y - a.y)[0];

      const confirmTarget =
        findPositive(bottomBarBoxes) || findPositive(lowerBoxes.filter((b) => b.y >= 900));

      if (confirmTarget?.armCoord) {
        actionsTaken += 1;
        noMatchStreak = 0;
        log(`第 ${actionsTaken} 步：点击 "${String(confirmTarget.text).trim()}"`);
        await clickAt(confirmTarget.armCoord.x, confirmTarget.armCoord.y);
        await sleep(700);
        continue;
      }

      // 2.5) Pro 2 白色高亮确认/完成按钮偶发 OCR 失真（如把「确认」误识成「d确1」或小语种白底反光），
      // 若左侧清晰识别到「取消/Cancel/二维码/QR」按钮，则同行右侧对称位置即为「确认/完成」按钮。
      const leftAnchor = lowerBoxes
        .filter(
          (b) =>
            b.y >= 900 &&
            b.armCoord &&
            b.armCoord.x < 214 &&
            (CANCEL_ACTION_PATTERNS.some((re) => re.test(String(b.text || '').trim())) ||
              /(二维码|二維碼|QR|Código|地址|Address|アドレス|주소)/i.test(String(b.text || '').trim()))
        )
        .sort((a, b) => b.y - a.y)[0];

      if (leftAnchor?.armCoord) {
        const rightSibling = lowerBoxes.find(
          (b) =>
            b.armCoord &&
            b.armCoord.x >= leftAnchor.armCoord.x + 12 &&
            Math.abs(b.armCoord.y - leftAnchor.armCoord.y) <= 5
        );
        const pt = rightSibling?.armCoord || { x: 222, y: Math.min(95, leftAnchor.armCoord.y) };
        actionsTaken += 1;
        noMatchStreak = 0;
        log(
          `第 ${actionsTaken} 步：通过左侧 "${String(leftAnchor.text).trim()}" 锚定右侧确认按钮 (${pt.x},${pt.y})`
        );
        await clickAt(pt.x, pt.y);
        await sleep(750);
        continue;
      }

      // 3) 连续 2 帧无按钮且有文本：多语言确认兜底或向下滚动详情页露出底部按钮
      noMatchStreak += 1;
      if (noMatchStreak >= 2 && lowerBoxes.length > 0) {
        actionsTaken += 1;
        noMatchStreak = 0;
        if (fallbackBottomConfirm) {
          log(`第 ${actionsTaken} 步：多语言界面兜底点击右下确认按钮 (223,94)...`);
          await clickAt(223, 94);
          await sleep(650);
          continue;
        }
        log(`第 ${actionsTaken} 步：未见底部按钮，向下滚动交易详情页...`);
        await swipeCalibrated(212, 84, 212, 50, 1);
        await sleep(650);
        continue;
      }

      await sleep(450);
    }

    if (requireAction && actionsTaken === 0 && !pinEntered) {
      throw new Error(
        `在 ${timeoutMs}ms 内未检测到硬件交互确认页；已采集屏显:\n${capturedPages.join('\n---\n')}`
      );
    }

    const check = verifyExpectedFragments(capturedPages, expectedFragments);
    if (!check.ok) {
      throw new Error(
        `硬件屏显所见即所得校验失败，缺少字段: [${check.missing.join(', ')}]；实际 OCR 文本:\n${capturedPages.join('\n---\n')}`
      );
    }

    return {
      action,
      pinEntered,
      actionsTaken,
      capturedPages,
    };
  }

  return {
    mcpUrl,
    healthUrl,
    deviceTestSetId,
    viewPos,
    checkHealth,
    ensureReady,
    callTool,
    parkView,
    clickAt,
    swipeCalibrated,
    wakeScreen,
    readScreen,
    captureFrame,
    waitForText,
    enterPinOnDevice,
    ensureHomeScreen,
    verifyAddressOnDevice,
    verifyAnyAddressOnDevice,
    handleSignFlow,
  };
}
