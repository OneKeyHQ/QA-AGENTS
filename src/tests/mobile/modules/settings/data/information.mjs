// 手机布局，简体中文 / 英文。行名必须与同一行的标识匹配。
export const INFORMATION_CASES = [
  { id: 'MOBILE-SETTINGS-001', kind: 'support', name: '客服：首页加载、历史切换与关闭' },
  { id: 'MOBILE-SETTINGS-002', kind: 'channels', name: '官方渠道：五个渠道的名称与可用状态' },
  { id: 'MOBILE-SETTINGS-003', kind: 'about', name: '关于 OneKey：版本、更新、帮助与协议' },
];

export const ENTRIES = {
  support: { labels: ['客服', 'Support'] },
  channels: { key: 'settings.official-channels', labels: ['官方渠道', 'Official channels'] },
  about: { key: 'settings.setting-about', labels: ['关于 OneKey', 'About OneKey'] },
};

export const CHANNELS = [
  { key: 'settings.setting-social-onekey-website-btn', labels: ['官方网站', 'Official website'] },
  { key: 'settings.setting-social-x-btn', labels: ['X (Twitter)'] },
  { key: 'settings.setting-social-github-btn', labels: ['GitHub'] },
  { key: 'settings.social-reddit-btn', labels: ['Reddit'] },
  { key: 'settings.social-instagram-btn', labels: ['Instagram'] },
];

export const ABOUT_ROWS = [
  { labels: ['新功能', 'What’s new', 'App 新版本可供更新', 'App update available'] },
  { labels: ['帮助中心', 'Help center'] },
  { labels: ['用户协议', 'User agreement'] },
  { labels: ['隐私政策', 'Privacy policy'] },
  { key: 'settings.export-diagnostic-logs', labels: ['导出诊断日志', 'Export diagnostic logs'] },
];
