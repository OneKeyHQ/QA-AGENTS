// ANDROID-SETTINGS-001：五个官方渠道 → 外部应用身份或浏览器目标 → 返回。
// K-557：核对可点击祖先的名称；外部应用不截图、不记录原始网址或用户页面。
import { createStepTracker, strictStep } from '../../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../../run-mobile.mjs';
import { officialLinks, OFFICIAL_LINK_CASES } from '../data/official-links.mjs';
import { OfficialLinksPage } from '../pages/official-links.mjs';

export const platform = 'mobile';
export const displayName = '官方渠道外部跳转';

function parseTarget(value, host) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`);
  } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      url.hostname.replace(/^www\./, '') !== host) return null;
  return url;
}

export function instagramLoginTarget(row, actual) {
  if (row.host !== 'instagram.com') return false;
  const url = parseTarget(actual.url, row.host);
  if (url?.pathname !== '/accounts/login/' || url.searchParams.getAll('next').length !== 1) return false;
  const next = url.searchParams.get('next');
  const target = next.startsWith('/') ? new URL(next, url).href : next;
  return matchesChannel(row, { url: target });
}

export function matchesChannel(row, actual) {
  if (actual.app) return actual.app === row.app && actual.handle === row.handle;
  const url = parseTarget(actual.url, row.host);
  if (!url) return false;
  const path = url.pathname.replace(/\/$/, '') || '/';
  if (row.host === 'x.com' && path === '/intent/follow') {
    return url.searchParams.getAll('screen_name').length === 1 &&
      url.searchParams.get('screen_name') === row.path.slice(1);
  }
  return path.toLowerCase() === row.path.toLowerCase();
}

export const testCases = OFFICIAL_LINK_CASES.map(def => ({
  ...def, optIn: 'external',
  fn: async driver => {
    const t = createStepTracker(def.id);
    const page = new OfficialLinksPage(driver);
    const step = (name, fn) => strictStep(driver, t, name, fn, null);
    await step('前置：进入设置首页', () => page.enterSettings());
    try {
      await step('进入官方渠道', () => page.open('channels'));
      for (const row of officialLinks(Boolean(await page.findText('官方渠道')))) {
        const label = row.labels[0];
        await step(`点击${label}并等待切换前台`, () => page.openExternal(row));
        let loginRequired = false;
        try {
          await step(`核对${label}的外部落点`, async () => {
            const actual = await page.destination(row);
            loginRequired = instagramLoginTarget(row, actual);
            if (loginRequired) return 'Instagram 登录页 · 已核对 next 指向官方账号 onekeyhq';
            if (!matchesChannel(row, actual)) throw Error(`未核实预期地址 ${row.host}${row.path}，请检查页面或重定向`);
            if (actual.followPrompt) return `${row.app} · ${row.handle} 关注确认页（未关注）`;
            return actual.app ? `${row.app} · ${row.handle}` : `Chrome · ${row.host}${row.path}`;
          });
          if (loginRequired) t.skip('Instagram 主页落地', '平台要求登录，未看到账号主页');
        } catch {
          // strictStep 已记为失败。只有确认恢复列表后才可检查下一个独立渠道。
        } finally {
          await step(`从${label}返回 OneKey`, () => page.returnToChannels());
        }
      }
    } finally {
      await step('恢复设置入口', () => page.restore());
    }
    return t.result();
  },
}));

export const { run, setup } = createMobileRunner({ testCases, connectOptions: { platform: 'android' } });
runAsMain(import.meta.url, run);
