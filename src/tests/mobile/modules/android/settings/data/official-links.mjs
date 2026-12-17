import { CHANNELS } from '../../../settings/data/information.mjs';

export const OFFICIAL_LINK_CASES = [
  { id: 'ANDROID-SETTINGS-001', name: '官方渠道：逐个打开并核对外部 App 或 Chrome 目标' },
];

// 外链基线独立于页面读取结果；X 在中文与英文环境的目标不同。
export function officialLinks(chinese) {
  const x = chinese ? 'OneKeyCN' : 'OneKeyHQ';
  const destinations = {
    '官方网站': { host: 'onekey.so', path: '/' },
    'X (Twitter)': { host: 'x.com', path: `/${x}`, app: 'com.twitter.android', handle: `@${x}` },
    GitHub: { host: 'github.com', path: '/OneKeyHQ', app: 'com.github.android', handle: 'OneKeyHQ' },
    Reddit: { host: 'reddit.com', path: '/r/OneKeyHQ', app: 'com.reddit.frontpage', handle: 'r/OneKeyHQ' },
    Instagram: { host: 'instagram.com', path: '/onekeyhq', app: 'com.instagram.android', handle: 'onekeyhq' },
  };
  return CHANNELS.map(row => ({ ...row, ...destinations[row.labels[0]] }));
}
