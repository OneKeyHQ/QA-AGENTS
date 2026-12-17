import { MobilePage } from '../../../mobile-page.mjs';
import { findByText, waitVisible } from '../../../helpers/index.mjs';
import { nativeId, waitForView } from '../../../helpers/native-view.mjs';
import { WalletHomePage } from '../../wallet/pages/wallet-home.mjs';
import { tabs } from '../data/universal.mjs';

// The horizontal tabs and the list section headers have identical labels.
// Use the first text band below the search input, never a matching list title.
const tabOf = text => Object.keys(tabs).find(key => tabs[key].includes(text));
export function searchFrame(nodes, ids) {
  const input = nodes.find(n => n.id === ids.input);
  if (!input) return null;
  const below = nodes.filter(n => n.y >= input.bottom);
  const labels = below.filter(n => tabOf(n.text));
  const band = labels[0];
  const visible = band ? labels.filter(n => n.y < band.bottom && n.bottom > band.y) : [];
  const body = band ? below.filter(n => n.y >= band.bottom) : [];
  const sections = body.filter(n => tabOf(n.text) && n.x === 0);
  return {
    input: input.text, band, visible: visible.map(n => tabOf(n.text)),
    sections: sections.map(n => tabOf(n.text)), body,
    initial: !band && below.some(n => ['Recent', 'Trending', '最近', '热门'].includes(n.text)),
    options: body.filter(n => n.id === ids.option),
    articles: body.filter(n => n.id.startsWith(ids.article)),
    ids,
  };
}

export class UniversalSearchPage extends MobilePage {
  constructor(driver) {
    super(driver);
    this.home = new WalletHomePage(driver);
    this.ids = Object.fromEntries(['input', 'option', 'article', 'stock', 'token'].map(key =>
      [key, nativeId(driver, `global.universal-search.${key}`).split('{')[0]]));
  }

  frame(check, description, timeout) {
    return waitForView(this.driver, nodes => {
      const view = searchFrame(nodes, this.ids);
      return view && check(view) && view;
    }, description, timeout);
  }

  async open() {
    if (await this.find('global.universal-search.input')) await this.close();
    await this.home.ensureHome();
    await this.tap('global.home-header-search-btn');
    await this.waitFor('global.universal-search.input');
    this.opened = true;
    const view = await this.frame(v => v.initial, '首页通用搜索初始态');
    this.chinese = view.input === '搜索任何内容';
    return '搜索框与最近记录或热门区可见';
  }

  async clear() {
    await this.tap('global.universal-search.clear');
    await this.frame(v => v.initial && ['', '搜索任何内容', 'Search anything'].includes(v.input), '清空查询后恢复初始态');
    return '已清空输入并返回初始态';
  }

  async type(word, reset = true) {
    if (reset && await this.find('global.universal-search.clear')) await this.clear();
    await (await this.waitFor('global.universal-search.input')).setValue(word);
    if (await this.platform() === 'android' && await this.driver.isKeyboardShown()) await this.driver.hideKeyboard();
    // UiAutomator2's XML can leave non-BMP characters as decimal entities.
    // Verify the native value directly, including spaces and surrogate pairs.
    await this.driver.waitUntil(async () => {
      const input = await this.find('global.universal-search.input');
      return input && await input.getText() === word;
    }, { timeout: 8000, interval: 300, timeoutMsg: '输入框回显与本次查询不一致' });
    return `输入回显一致（${[...word].length} 字符）`;
  }

  async switchTab(word, tab) {
    const view = await this.frame(v => v.input === word && v.visible.includes(tab), `显示 ${tabs[tab][1]} Tab`);
    const el = await waitVisible(this.driver, () => findByText(this.driver, tabs[tab], async item => {
      const { y } = await item.getLocation();
      return y >= view.band.y && y < view.band.bottom;
    }), `${tabs[tab][0]} 分类栏`);
    await this.tap(el);
    return this.frame(v => v.input === word && v.sections.length === 1 && v.sections[0] === tab,
      `切换至 ${tabs[tab][0]} 并保留搜索词`);
  }

  async close() {
    await this.waitFor('global.universal-search.input');
    await this.tap('nav-header-close');
    await this.driver.waitUntil(async () => !await this.find('global.universal-search.input'),
      { timeout: 8000, timeoutMsg: '通用搜索未关闭' });
    this.opened = false;
    return this.home.waitForReady();
  }
}
