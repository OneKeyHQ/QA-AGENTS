// OK-23878 §1–3. Only switch from values we know how to restore.
export const PREFERENCE_CASES = [
  { id: 'MOBILE-SETTINGS-004', name: '语言：简体中文、英文与界面翻译', kind: 'language', targets: ['zh', 'en'] },
  { id: 'MOBILE-SETTINGS-005', name: '默认货币：分类、搜索、取消与确认', kind: 'currency', targets: ['EUR', 'USD'] },
  { id: 'MOBILE-SETTINGS-006', name: '主题：深浅配色与自动模式', kind: 'theme', targets: ['dark', 'light', 'system'] },
];

export const titles = {
  preferences: ['Preferences', '偏好设置'],
  language: ['Language', '语言'],
  currency: ['Default currency', '默认货币'],
  theme: ['Theme', '主题'],
};
export const options = {
  system: { key: 'settings.preference-system', label: /^(Auto|自动|Follow the system|跟随系统)$/i },
  zh: { key: 'settings.language-simplified', label: /^简体中文(?:（新加坡）)?$/ },
  en: { key: 'settings.language-english', label: /^English$/ },
  dark: { key: 'settings.theme-dark', label: /^(Dark|深色)$/ },
  light: { key: 'settings.theme-light', label: /^(Light|浅色)$/ },
};
export const popular = ['USD - $', 'CNY - ¥', 'EUR - €', 'GBP - £', 'HKD - HK$', 'JPY - ¥'];
export const filters = ['Usd', 'us dollar', 'b', 'dd'];
