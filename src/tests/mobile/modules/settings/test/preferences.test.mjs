// OK-23878: change one preference at a time, verify after navigation, then roll back.
import assert from 'node:assert/strict';
import { createStepTracker, restoreStep, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { PREFERENCE_CASES, filters, options, popular, titles } from '../data/preferences.mjs';
import { PreferencesPage } from '../pages/preferences.mjs';

export const platform = 'mobile';
export const displayName = '偏好设置';

export function originalOption(kind, value) {
  if (kind === 'currency') return popular.some(s => s.startsWith(`${value} - `)) ? value : null;
  const keys = kind === 'language' ? ['en', 'zh', 'system'] : ['light', 'dark', 'system'];
  return keys.find(key => options[key].label.test(value));
}

export function matchesFilter(query, texts) {
  const rows = texts.filter(t => /^[A-Z]{3,5} - /.test(t));
  const has = (...names) => names.some(name => texts.includes(name));
  if (!query) return has('Popular', '热门') && has('Crypto', '币种', '加密货币') &&
    [...popular, 'BTC - ₿'].every((s, i) => rows[i] === s);
  if (query === 'dd') return !rows.length && has('No Results Found', '未找到结果', '无结果');
  if (query === 'b') return has('GBP - £') && has('BTC - ₿') && has('Fiat', '法币') &&
    has('Crypto', '币种', '加密货币') && !has('USD - $');
  return has('USD - $') && has('US Dollar', '美元') && has('Fiat', '法币') && rows.every(r => r === 'USD - $');
}

function verify(values, kind, target) {
  assert.equal(originalOption(kind, values[kind]), target, `偏好回读：预期 ${target}，实际 ${values[kind]}`);
  if (kind === 'language' && target !== 'system') {
    for (const key of ['language', 'currency', 'theme']) {
      assert.equal(values[`${key}Title`], titles[key][target === 'zh' ? 1 : 0]);
    }
  }
  return `${values[`${kind}Title`]} → ${values[kind]}`;
}

export async function rollback(page, kind, original, before) {
  await page.dismissPicker(kind);
  const current = await page.values();
  if (current[kind] !== before[kind]) {
    await page.picker(kind);
    await page.select(kind, original);
  }
  const restored = await page.values(v => v[kind] === before[kind], `恢复 ${before[kind]}`);
  assert.deepEqual(restored, before, '偏好恢复后与运行前不一致');
  return `${restored.language} / ${restored.currency} / ${restored.theme}`;
}

export const testCases = PREFERENCE_CASES.map(({ id, name, kind, targets }) => ({
  id, name, optIn: 'preferences',
  fn: async (driver) => {
    const t = createStepTracker(id);
    const page = new PreferencesPage(driver);
    const step = (label, fn) => strictStep(driver, t, label, fn);
    let before;
    await step('前置：打开偏好并记录原值', async () => {
      before = await page.enter();
      return `${before.language} / ${before.currency} / ${before.theme}`;
    });
    const original = originalOption(kind, before[kind]);
    try {
      if (!original) {
        t.skip('切换偏好', '原值不在可安全恢复的集合中，保留原设置');
      } else {
        const changes = targets.filter(key => key !== original);
        if (kind === 'currency') {
          await step('打开默认货币', () => page.picker(kind));
          for (const query of ['', ...filters]) {
            await step(query ? `筛选货币：${query}` : '热门六种货币顺序和 BTC 符号', async () => {
              await page.currencyList(query, texts => matchesFilter(query, texts));
              return ({ b: 'GBP、BTC，排除 USD', dd: '无匹配且无残留行', '': popular.join(' / ') })[query] || '仅美元';
            });
          }
          await step('返回后重新选择货币，不确认', async () => {
            await page.dismissPicker(kind);
            await page.picker(kind);
            await page.select(kind, changes[0], true);
            return verify(await page.values(), kind, original);
          });
        }
        for (const target of [...changes, original]) {
          await step(`打开${titles[kind][1]}并核对选项`, () => page.picker(kind));
          await step(`切换至 ${target}`, () => page.select(kind, target));
          await step('核对当前值与界面', async () => {
            const v = await page.values(s => originalOption(kind, s[kind]) === target, `切换到 ${target}`);
            const detail = verify(v, kind, target);
            return kind === 'theme' && target !== 'system' ? `${detail}，${await page.brightness(target)}` : detail;
          });
          await step('退出并重新进入偏好，核对保存值', async () => verify(await page.reopen(), kind, target));
        }
      }
    } finally {
      if (original) await restoreStep(driver, t, '恢复并复核三项原值', () => rollback(page, kind, original, before));
      await restoreStep(driver, t, '返回入口', () => page.exit());
    }
    return t.result();
  },
}));

export const { run, setup } = createMobileRunner({ testCases });
runAsMain(import.meta.url, run);
