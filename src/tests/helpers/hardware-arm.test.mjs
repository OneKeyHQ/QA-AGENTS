// 单元测试：hardware-arm.mjs（纯离线，使用内存 mock MCP fetch，无需端口监听或连接真机）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHardwareArmClient,
  extractEvmAddressFromOcr,
  findKeypadCoords,
  isHardwareHomeScreen,
  isPinScreen,
  parseMcpResponseText,
  verifyExpectedFragments,
} from './hardware-arm.mjs';

function makeResponse({ status = 200, body = '', headers = {} }) {
  const normalized = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (key) => normalized.get(String(key).toLowerCase()) ?? null,
    },
    text: async () => body,
  };
}

function createMockMcpFetch({ onToolCall, healthStatus = 200, useSse = true, expireOnceOnTool = false }) {
  const calls = [];
  let sessionCounter = 0;
  let expiredOnce = false;

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET' && String(url).endsWith('/health')) {
      return makeResponse({
        status: healthStatus,
        body: JSON.stringify({ status: healthStatus === 200 ? 'ok' : 'error' }),
        headers: { 'content-type': 'application/json' },
      });
    }

    if (method === 'POST' && String(url).endsWith('/mcp')) {
      const msg = JSON.parse(init.body || '{}');

      if (msg.method === 'initialize') {
        sessionCounter += 1;
        const sid = `mock-session-${sessionCounter}`;
        const payload = JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: { name: 'qa-auto-hardware', version: '1.0.0' },
          },
        });
        return makeResponse({
          status: 200,
          body: useSse ? `event: message\ndata: ${payload}\n\n` : payload,
          headers: {
            'content-type': useSse ? 'text/event-stream' : 'application/json',
            'mcp-session-id': sid,
          },
        });
      }

      if (msg.method === 'notifications/initialized') {
        return makeResponse({ status: 202, body: '' });
      }

      if (msg.method === 'tools/call') {
        if (expireOnceOnTool && !expiredOnce) {
          expiredOnce = true;
          return makeResponse({ status: 404, body: 'Session expired' });
        }
        const { name, arguments: args } = msg.params;
        calls.push({ name, args, sessionId: init.headers?.['mcp-session-id'] });
        const toolResult = onToolCall(name, args, calls.length);
        const payload = JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(toolResult) }],
          },
        });
        return makeResponse({
          status: 200,
          body: useSse ? `event: message\ndata: ${payload}\n\n` : payload,
          headers: { 'content-type': useSse ? 'text/event-stream' : 'application/json' },
        });
      }
    }

    return makeResponse({ status: 404, body: 'Not found' });
  };

  return {
    fetchImpl,
    calls,
    getSessionCount: () => sessionCounter,
  };
}

function makeRandomizedKeypadScan() {
  // 模拟乱序 3x4 PIN 键盘 OCR 结果（全部 10 个数字）
  const layout = [
    ['7', 199, 59], ['3', 213, 60], ['9', 228, 61],
    ['1', 198, 71], ['5', 213, 72], ['0', 228, 72],
    ['8', 197, 83], ['2', 212, 84], ['4', 227, 84],
    ['6', 212, 96],
  ];
  return {
    success: true,
    calibrated: true,
    text: '输入 PIN 7 3 9 1 5 0 8 2 4 6',
    boxes: layout.map(([digit, x, y], idx) => ({
      text: digit,
      x: 300 + (idx % 3) * 180,
      y: 1000 + Math.floor(idx / 3) * 140,
      w: 50,
      h: 50,
      armCoord: { x, y },
    })),
  };
}

function makeHomeScan() {
  return {
    success: true,
    calibrated: true,
    calibrationRmsMm: 0.42,
    text: '收款 安全密钥 同步您的资产组合',
    boxes: [
      { text: '收款', x: 260, y: 1200, w: 120, h: 60, armCoord: { x: 205, y: 80 } },
      { text: '安全密钥', x: 520, y: 1200, w: 160, h: 60, armCoord: { x: 220, y: 80 } },
    ],
  };
}

test('parseMcpResponseText 兼容纯 JSON 与 SSE data 封装', () => {
  const jsonText = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: { content: [{ type: 'text', text: '{"success":true,"calibrated":true}' }] },
  });
  assert.deepEqual(parseMcpResponseText(jsonText), { success: true, calibrated: true });

  const sseText = `event: message\ndata: ${jsonText}\n\n`;
  assert.deepEqual(parseMcpResponseText(sseText), { success: true, calibrated: true });
});

test('isPinScreen 与 findKeypadCoords 正确区分乱序键盘、固定键盘反光补齐及非 PIN 页', () => {
  const randomScan = makeRandomizedKeypadScan();
  assert.equal(isPinScreen(randomScan), true);
  const randomPad = findKeypadCoords(randomScan);
  assert.equal(randomPad.layout, 'randomized');
  assert.deepEqual(randomPad.digits.get('1'), { x: 198, y: 71 });
  assert.deepEqual(randomPad.confirm, { x: 228, y: 96 });

  // 固定 Neo 键盘反光漏识别 1 和 7 -> 应识别为 fixed 并补齐所有 10 位
  const glareFixedScan = {
    success: true,
    text: '输入 PIN 2 3 4 5 6 8 9 0',
    boxes: [
      { text: '2', x: 480, y: 1000, armCoord: { x: 213, y: 60 } },
      { text: '5', x: 480, y: 1140, armCoord: { x: 213, y: 72 } },
      { text: '8', x: 480, y: 1280, armCoord: { x: 212, y: 84 } },
      { text: '0', x: 480, y: 1420, armCoord: { x: 212, y: 96 } },
    ],
  };
  assert.equal(isPinScreen(glareFixedScan), true);
  const fixedPad = findKeypadCoords(glareFixedScan);
  assert.equal(fixedPad.layout, 'fixed');
  assert.equal(fixedPad.digits.size, 10);
  assert.deepEqual(fixedPad.digits.get('1'), { x: 199, y: 59 });

  // SLIP39 分片选择页不应误判为 PIN 键盘
  assert.equal(
    isPinScreen({
      text: '选择份额数量 2 3 4 5 6 7 8 9',
      boxes: randomScan.boxes,
    }),
    false
  );
});

test('extractEvmAddressFromOcr 正确拼接折行 EVM 地址并支持 WYSIWYG 校验', () => {
  const wrappedScan = {
    text: '确认地址 0x85a3Eef42613C6 106F03e3eDCEC169 894E221854 确认',
    boxes: [
      { text: '确认地址', x: 200, y: 500 },
      { text: '0x85a3Eef42613C6', x: 180, y: 700 },
      { text: '106F03e3eDCEC169', x: 180, y: 760 },
      { text: '894E221854', x: 180, y: 820 },
      { text: '确认', x: 420, y: 1350 },
    ],
  };
  assert.equal(
    extractEvmAddressFromOcr(wrappedScan),
    '0x85a3Eef42613C6106F03e3eDCEC169894E221854'
  );

  const ok = verifyExpectedFragments(['发送 0.000001 BNB', '收款 0x85a3...1854'], ['0.000001', 'BNB', '0x85a3']);
  assert.equal(ok.ok, true);

  const bad = verifyExpectedFragments(['发送 0.000002 BNB'], ['0.000001', 'BNB']);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing, ['0.000001']);
});

test('isHardwareHomeScreen 识别主屏且不误判签名确认页', () => {
  assert.equal(isHardwareHomeScreen(makeHomeScan()), true);
  assert.equal(isHardwareHomeScreen({ text: '确认交易 收款地址 0x1234 签名' }), false);
});

test('完整模拟：ensureReady + 会话过期重连 + 动态 PIN + 多页确认 + 滑动签名 + WYSIWYG 核对', async () => {
  let ocrStep = 0;
  const mock = createMockMcpFetch({
    expireOnceOnTool: true,
    onToolCall: (name) => {
      if (name === 'arm-connect') return { success: true, message: 'connected' };
      if (name === 'arm-move') return { success: true };
      if (name === 'arm-batch-tap') return { success: true, tapCount: 1 };
      if (name === 'confirm-action') return { success: true };
      if (name === 'ocr-scan') {
        ocrStep += 1;
        if (ocrStep === 1) return makeHomeScan(); // ensureReady 初始扫描
        if (ocrStep === 2) return makeRandomizedKeypadScan(); // handleSignFlow 遇到乱序 PIN 屏
        if (ocrStep === 3) return makeRandomizedKeypadScan(); // enterPinOnDevice 扫描乱序 PIN 键盘
        if (ocrStep === 4) {
          // PIN 输入完毕后的 after-scan -> 交易详情第 1 页
          return {
            success: true,
            calibrated: true,
            text: '发送 0.000001 BNB 到 0x85a3Eef42613C6106F03e3eDCEC169894E221854 下一步',
            boxes: [
              { text: '0.000001 BNB', x: 300, y: 760 },
              { text: '0x85a3Eef42613C6106F03e3eDCEC169894E221854', x: 260, y: 920 },
              { text: '下一步', x: 500, y: 1320, armCoord: { x: 215, y: 90 } },
            ],
          };
        }
        if (ocrStep === 5) {
          // handleSignFlow 下一轮读屏 -> 交易详情第 1 页
          return {
            success: true,
            calibrated: true,
            text: '发送 0.000001 BNB 到 0x85a3Eef42613C6106F03e3eDCEC169894E221854 下一步',
            boxes: [
              { text: '0.000001 BNB', x: 300, y: 760 },
              { text: '0x85a3Eef42613C6106F03e3eDCEC169894E221854', x: 260, y: 920 },
              { text: '下一步', x: 500, y: 1320, armCoord: { x: 215, y: 90 } },
            ],
          };
        }
        if (ocrStep === 6) {
          // 第 2 页：滑动确认签名
          return {
            success: true,
            calibrated: true,
            text: '确认交易 滑动确认',
            boxes: [
              { text: '滑动确认', x: 450, y: 1350, armCoord: { x: 212, y: 92 } },
            ],
          };
        }
        return makeHomeScan();
      }
      return { success: true };
    },
  });

  const arm = createHardwareArmClient({
    mcpUrl: 'http://mock.local:3847/mcp',
    pin: '1502',
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    log: () => {},
  });

  await arm.ensureReady();
  assert.equal(mock.getSessionCount(), 2, '首轮 404 会话过期后应自动重建 MCP 会话');

  const signRes = await arm.handleSignFlow({
    action: 'confirm',
    expectedFragments: ['0.000001', 'BNB', '0x85a3Eef4', '221854'],
  });

  assert.equal(signRes.pinEntered, true);
  assert.equal(signRes.actionsTaken, 2);

  // 验证乱序 PIN 通过单次 arm-batch-tap 按乱序坐标输入了 4 位 + 1 位确认键
  const pinTapCall = mock.calls.find(
    (c) => c.name === 'arm-batch-tap' && c.args.taps.length === 5
  );
  assert.ok(pinTapCall, '应以单次 arm-batch-tap 批量输入 4 位 PIN + 确认键');
  assert.deepEqual(
    pinTapCall.args.taps.map((t) => [t.x, t.y]),
    [
      [198, 71], // 1
      [213, 72], // 5
      [228, 72], // 0
      [212, 84], // 2
      [228, 96], // confirm
    ]
  );

  // 验证滑动确认页调用了 confirm-action(slide)
  const slideCall = mock.calls.find(
    (c) => c.name === 'confirm-action' && c.args.action === 'slide'
  );
  assert.ok(slideCall, '滑动确认页应触发 confirm-action(slide)');
  assert.equal(slideCall.args.fromX, 195);
  assert.equal(slideCall.args.toX, 228);
});

test('模拟设备端拒绝签名 (action=cancel) 与地址核对不一致报错', async () => {
  let step = 0;
  const mock = createMockMcpFetch({
    useSse: false,
    onToolCall: (name) => {
      if (name === 'arm-move' || name === 'arm-batch-tap') return { success: true };
      if (name === 'ocr-scan') {
        step += 1;
        if (step === 1) {
          return {
            success: true,
            calibrated: true,
            text: '确认交易 0.000001 BNB 拒绝 确认',
            boxes: [
              { text: '拒绝', x: 260, y: 1320, armCoord: { x: 200, y: 90 } },
              { text: '确认', x: 640, y: 1320, armCoord: { x: 224, y: 90 } },
            ],
          };
        }
        if (step === 2) return makeHomeScan();
        // 第 3 步给一个差 1 位字符的错误地址
        return {
          success: true,
          calibrated: true,
          text: '确认地址 0x85a3Eef42613C6106F03e3eDCEC169894E221855',
          boxes: [
            { text: '0x85a3Eef42613C6106F03e3eDCEC169894E221855', x: 200, y: 800 },
          ],
        };
      }
      return { success: true };
    },
  });

  const arm = createHardwareArmClient({
    mcpUrl: 'http://mock.local:3847/mcp',
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    log: () => {},
  });

  const cancelRes = await arm.handleSignFlow({
    action: 'cancel',
    expectedFragments: ['0.000001', 'BNB'],
  });
  assert.equal(cancelRes.action, 'cancel');
  assert.equal(cancelRes.actionsTaken, 1);

  const cancelTap = mock.calls.find((c) => c.name === 'arm-batch-tap');
  assert.equal(cancelTap.args.taps[0].x, 200);
  assert.equal(cancelTap.args.taps[0].y, 90);

  await assert.rejects(
    () =>
      arm.verifyAddressOnDevice({
        expectedAddress: '0x85a3Eef42613C6106F03e3eDCEC169894E221854',
        timeoutMs: 2000,
      }),
    /硬件屏显地址与 App 地址不一致/
  );
});

test('未标定 Homography 时 ensureReady 应明确报错阻断', async () => {
  const mock = createMockMcpFetch({
    onToolCall: (name) => {
      if (name === 'arm-connect' || name === 'arm-move') return { success: true };
      if (name === 'ocr-scan') {
        return {
          success: true,
          calibrated: false,
          text: '收款',
          boxes: [{ text: '收款', x: 200, y: 1200 }],
        };
      }
      return { success: true };
    },
  });

  const arm = createHardwareArmClient({
    mcpUrl: 'http://mock.local:3847/mcp',
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    log: () => {},
  });
  await assert.rejects(() => arm.ensureReady(), /尚未完成 Homography 标定/);
});
