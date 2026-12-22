import type { TestGroup } from './test-registry.js';

export type MobileTarget = 'android' | 'ios';

// Keep in sync with the single-device picker in index.html.
export function mobileCaseScope(file: string, id: string): MobileTarget | 'both' {
  if (file.startsWith('mobile/modules/ios/') || id.startsWith('IOS-')) return 'ios';
  if (file.startsWith('mobile/modules/android/') || id.startsWith('ANDROID-')) return 'android';
  return 'both';
}

export function mobileWriteAction(file: string, optIn?: string) {
  if (file.startsWith('mobile/modules/onboarding/')) return '在一次性空实例写入测试钱包';
  if (optIn === 'addressBookWrite') return '保存并清理测试联系人';
  if (optIn === 'preferences') return '临时修改并恢复偏好设置';
  return undefined;
}

// Rejects other-platform cases and requires an explicit, matching confirmation
// for every case that writes to the device.
export function checkMobileRun(ids: string[], registry: TestGroup[], target: MobileTarget, confirmed: unknown) {
  const wanted = new Set(ids);
  const writes: string[] = [];
  for (const group of registry.filter(g => g.platform === 'mobile')) {
    for (const c of group.cases.filter(c => wanted.has(c.id))) {
      const scope = mobileCaseScope(group.file, c.id);
      if (scope !== 'both' && scope !== target) {
        throw new Error(`${c.id} 仅适用于 ${scope === 'ios' ? 'iOS' : 'Android'}，当前目标平台为 ${target === 'ios' ? 'iOS' : 'Android'}`);
      }
      if (mobileWriteAction(group.file, c.optIn)) writes.push(c.id);
    }
  }
  if (!writes.length) return;
  const ok = confirmed && typeof confirmed === 'object' &&
    (confirmed as { platform?: unknown }).platform === target &&
    Array.isArray((confirmed as { cases?: unknown }).cases) &&
    new Set((confirmed as { cases: unknown[] }).cases).size === writes.length &&
    writes.every(id => (confirmed as { cases: unknown[] }).cases.includes(id));
  if (!ok) throw new Error('写入类移动端用例需在面板确认目标设备平台及动作');
}
