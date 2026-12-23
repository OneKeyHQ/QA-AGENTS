import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isHardwareConnectionErrorText,
  pickConnectedDeviceCard,
  withHardwareConnectionRetry,
} from './hardware-app-recovery.mjs';

test('pickConnectedDeviceCard: 严格跳过离线 OneKey Neo，优先选中在线 Pro 2', () => {
  const cards = [
    { index: 0, text: '未验证 OneKey Neo Neo 1CC4 未连接', connected: false },
    { index: 1, text: 'ran 未经验证 Pro 2 A849', connected: true },
    { index: 2, text: 'OneKey Touch 未连接', connected: false },
  ];
  // 即使关键词传入旧的 OneKey Neo，也绝对不能误选离线卡片，应选中唯一在线的 Pro 2
  const res = pickConnectedDeviceCard(cards, ['OneKey Neo', 'Pro 2 A849', 'Pro 2']);
  assert.equal(res.onlineCount, 1);
  assert.equal(res.card?.index, 1);
  assert.match(res.card?.text || '', /Pro 2 A849/);
});

test('pickConnectedDeviceCard: 多台在线设备时按 walletName 精准匹配', () => {
  const cards = [
    { index: 0, text: 'OneKey Neo Neo 1CC4', connected: true },
    { index: 1, text: 'ran Pro 2 A849', connected: true },
  ];
  const res = pickConnectedDeviceCard(cards, ['ran', 'Pro 2']);
  assert.equal(res.onlineCount, 2);
  assert.equal(res.card?.index, 1);
});

test('pickConnectedDeviceCard: USB 静息态全部带 disconnected 时按目标 walletName/Pro 2 精准匹配', () => {
  const cards = [
    { index: 0, text: 'OneKey Neo Neo 1CC4', connected: false },
    { index: 1, text: '未经验证ranPro 2 A849', connected: false },
  ];
  const res = pickConnectedDeviceCard(cards, ['ran', 'Pro 2']);
  assert.equal(res.card?.index, 1);
  assert.equal(res.onlineCount, 0);
  assert.equal(res.totalCount, 2);

  const strict = pickConnectedDeviceCard(cards, ['ran', 'Pro 2'], { requireOnline: true });
  assert.equal(strict.card, null);
});

test('isHardwareConnectionErrorText: 识别中英文连接错误，不误判普通业务文案', () => {
  assert.equal(isHardwareConnectionErrorText('设备连接失败，请检查 USB 线'), true);
  assert.equal(isHardwareConnectionErrorText('Device not connected'), true);
  assert.equal(isHardwareConnectionErrorText('亮度滑块点击后数值未明显变化: 原值=58%，新值=58%'), true);
  assert.equal(isHardwareConnectionErrorText('普通文案「设备连接」菜单项'), false);
  assert.equal(isHardwareConnectionErrorText('重命名弹窗未展示 14 字符上限提示'), false);
});

test('withHardwareConnectionRetry: 遇到连接异常先关弹窗重试，仍失败再刷新 App 重试', async () => {
  const events = [];
  const fakePage = {
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('morph-overlay-wall')) return false;
      if (src.includes('devicemanagement')) return true;
      return { hasError: false, source: null, message: '' };
    },
    locator: () => ({
      filter: () => ({ last: () => ({ isVisible: async () => false }) }),
      first: () => ({ isVisible: async () => false }),
    }),
    reload: async () => {
      events.push('reload');
    },
    keyboard: { press: async () => {} },
  };

  let attempts = 0;
  const out = await withHardwareConnectionRetry(
    fakePage,
    async ({ attempt }) => {
      attempts = attempt;
      events.push(`run-${attempt}`);
      if (attempt < 3) throw new Error('设备连接失败');
      return 'OK-AFTER-RELOAD';
    },
    {
      label: '单元测试恢复',
      maxRetries: 2,
      reloadOnSecondRetry: true,
      onBeforeRetry: async ({ attempt, reloaded }) => {
        events.push(`before-${attempt}-${reloaded ? 'reloaded' : 'dismiss'}`);
      },
    }
  );

  assert.equal(out, 'OK-AFTER-RELOAD');
  assert.equal(attempts, 3);
  assert.ok(events.includes('run-1'));
  assert.ok(events.includes('before-2-dismiss'));
  assert.ok(events.includes('run-2'));
  assert.ok(events.includes('reload'));
  assert.ok(events.includes('before-3-reloaded'));
  assert.ok(events.includes('run-3'));
});

test('withHardwareConnectionRetry: 非连接类真实断言错误直接抛出不盲目重试', async () => {
  const fakePage = {
    evaluate: async () => ({ hasError: false, source: null, message: '' }),
  };
  let count = 0;
  await assert.rejects(
    () =>
      withHardwareConnectionRetry(
        fakePage,
        async () => {
          count += 1;
          throw new Error('「关于设备」弹窗缺少字段: EAL6+');
        },
        { label: '非连接错误', maxRetries: 2 }
      ),
    /关于设备/
  );
  assert.equal(count, 1);
});
