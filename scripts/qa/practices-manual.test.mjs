// Manual case quality only. No device, subscription, or payment flow is executed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

function manualRows(path) {
  const file = fileURLToPath(new URL('../../docs/qa/testcases/cases/' + path, import.meta.url));
  const checker = fileURLToPath(new URL('../check-manual-cases.mjs', import.meta.url));
  execFileSync(process.execPath, [checker, file], { timeout: 5000 });
  return readFileSync(file, 'utf8').split(/\r?\n/)
    .filter(line => /^\s*\|\s*(?:❗️)*P[012]/u.test(line))
    .map(line => line.split(/(?<!\\)\|/).slice(2, 5).map(cell => cell.trim()));
}

// Hardware OK-20152 and hardware-rules §14.7: QR, device text and an independent reference.
test('hardware 手工稿 · 二维码独立解码、设备文本与同账户参考三方核对', () => {
  const rows = manualRows('hardware/HW-通用/2026-11-09_Hardware-中文地址二维码核对.md');
  const row = rows.find(([, steps]) => /网络/.test(steps) && /地址类型/.test(steps) && /二维码|QR/i.test(steps));
  assert.ok(row, '缺少按网络和地址类型核对二维码的场景');
  const [, steps, expected] = row;
  assert.match(steps, /独立.{0,8}(?:解码|解析|扫码)/);
  const covers = text => !/[不未](?:完全)?一致/.test(text) &&
    [/解码|解析|扫码/, /设备|硬件/, /同一?账户.{0,6}(?:参考|基准)/,
      /(?:逐(?:字符?|位)|完全)一致/, /大小写/, /前缀/, /长度/].every(field => field.test(text));
  assert.ok(covers(expected), '预期须同时核对三个来源与地址完整性');
  assert.equal(covers(expected.replace('一致', '不一致')), false, '三方地址不一致应无法通过');
  for (const field of [/设备|硬件/g, /参考|基准/g, /大小写/g, /前缀/g, /长度/g]) {
    assert.equal(covers(expected.replace(field, '')), false, '删掉 ' + field + ' 应无法通过');
  }
});

// Prime rules §3.4, §5.3: cancellation keeps benefits through the remaining period.
test('prime 手工稿 · 信用卡试用取消后，到期前保留权益，到期后失效', () => {
  const rows = manualRows('prime/2026-04-14_Prime-会员权益与订阅管理.md');
  const row = rows.find(([condition]) => /信用卡/.test(condition) && /trial|试用/i.test(condition) &&
    /取消.{0,4}续费/.test(condition) && !/(?:未|没有).{0,3}取消/.test(condition));
  assert.ok(row, '缺少信用卡试用期间取消自动续费的场景');
  const [, steps, expected] = row;
  assert.match(steps, /(?:周期内|到期前).*(?:到期|结束)后/);
  const checks = expected.split(/<br\s*\/?>/i);
  const covers = items => items.some(item => /(?:结束前|到期前|周期内)[^不未无]*(?:保持|保留|仍可).*权益/.test(item)) &&
    items.some(item => /(?:结束后|到期后)[^不未无]*(?:失效|收回|不可用)/.test(item));
  assert.ok(covers(checks), '到期前后须分别写明权益状态');
  for (const state of [/保持|保留|仍可/, /失效|收回|不可用/]) {
    assert.equal(covers(checks.map(item => item.replace(state, '不$&'))), false, '反转 ' + state + ' 应无法通过');
  }
  for (const boundary of [/结束前|到期前|周期内/, /结束后|到期后/]) {
    assert.equal(covers(checks.filter(item => !boundary.test(item))), false, '漏验 ' + boundary + ' 应无法通过');
  }
});
