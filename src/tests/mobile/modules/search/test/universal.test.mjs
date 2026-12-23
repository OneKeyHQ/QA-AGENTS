// OK-38137 §1–5, 7–10. Do not open external sites or modify local history.
import assert from 'node:assert/strict';
import { createStepTracker, restoreStep, strictStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { SEARCH_CASES, edges, tabs } from '../data/universal.mjs';
import { UniversalSearchPage } from '../pages/universal.mjs';

export const platform = 'mobile';
export const categoryTitle = '通用搜索';
export const displayName = '首页通用搜索';

const price = /^(?:[A-Z]{0,3}[$¥€£￥₿]|[A-Z]{3}\s)\s*[\d,]+(?:\.\d+)?$/;
const percent = /^[+\-−]?\d+(?:\.\d+)?%$/;
const eth = { tab: 'perps', word: 'ETH', symbol: 'ETH', name: /^Ethereum$/i };

export function hasQuote(view, { tab, symbol, name }) {
  return view.body.some(({ id, fields, label }) => {
    if (tab === 'perps') {
      if (!label.startsWith(`${symbol}, `) || !fields.some(t => /^\d+x$/.test(t))) return false;
    } else {
      const prefix = tab === 'tokens' ? view.ids.token : view.ids.stock;
      if (id !== prefix + symbol || !fields.some(t => percent.test(t))) return false;
    }
    return fields.includes(symbol) && fields.some(t => name.test(t)) &&
      fields.some(t => price.test(t) && /[1-9]/.test(t));
  });
}

export function matchesResult(view, p) {
  if (p.symbol) return hasQuote(view, p);
  if (p.chain) {
    const matches = (chain, address) => view.options.some(n => n.text === chain &&
      n.parent?.fields.some(t => {
        const actual = t.replace('…', '...');
        return address.startsWith('0x') ? actual.toLowerCase() === address.toLowerCase() : actual === address;
      }));
    return matches(p.chain, `${p.word.slice(0, 8)}...${p.word.slice(-6)}`) &&
      (!p.bch || matches('BCH', 'bitcoinc...5s753z')) &&
      !view.options.some(n => p.exclude.includes(n.text));
  }
  if (p.tab === 'assets') return view.body.some(({ fields, label }) =>
    label && fields.some(t => /^Tether(?: USD)?$/i.test(t)) &&
    fields.some(t => /^[\d,.]+\s*USDT$/.test(t) && /[1-9]/.test(t)));
  if (p.tab === 'help') return view.articles.some(({ fields: [title, summary] }) =>
    title && summary && title !== summary && p.keyword.test(`${title} ${summary}`));
  if (p.tab === 'settings') return view.body.some(n =>
    n.fields[0] === p.word && n.fields[1] === p.parent && n.label.includes(p.word));
  if (p.url) return view.options.some(n => n.text.endsWith(` ${p.url}`));
  return view.options.some(n => n.text.toLowerCase().includes(p.word.toLowerCase()) && !/https?:/.test(n.text));
}

export function checkOrder(keys) {
  const order = Object.keys(tabs);
  for (let i = 1; i < keys.length; i++) {
    assert.ok(order.indexOf(keys[i]) > order.indexOf(keys[i - 1]), `分类顺序不符：${keys.join(' → ')}`);
  }
}

async function result(page, p) {
  const tab = p.chain ? 'accounts' : p.tab;
  if (p.invalid || p.url) {
    // Wait through the address validation debounce, not just the first empty frame.
    let since;
    await page.frame(v => {
      if (v.input !== p.word || !v.visible.includes('all') || !v.options.length) {
        since = undefined;
        return false;
      }
      assert.ok(!v.visible.includes('accounts'), '不应出现账户地址建议');
      since ??= Date.now();
      return Date.now() - since >= 1800;
    }, '兜底结果稳定且没有地址建议');
    if (p.invalid) return '有搜索兜底，无 BTC / BCH 账户结果';
  }
  await page.switchTab(p.word, tab);
  const frame = await page.frame(v => v.input === p.word && v.sections.length === 1 &&
    v.sections[0] === tab && matchesResult(v, p), `${tabs[tab][0]}：${p.symbol || p.chain || p.url || p.word} 同行字段`);
  checkOrder(frame.visible);
  if (p.symbol) return `${p.symbol} 代码、名称、价格和${tab === 'perps' ? '杠杆' : '涨跌幅'}`;
  if (p.chain) return p.bch ? 'BTC 与 BCH 缩略地址匹配，排除 Kaspa' : `${p.chain} 网络及地址首尾匹配`;
  return p.url || (p.tab === 'help' ? '标题与摘要匹配' : `${tabs[tab][0]} 分类命中 ${p.word}`);
}

async function boundaries(page, step) {
  await step('连续换词 AAPL → ETH → backup', async () => {
    await page.type('AAPL');
    await page.switchTab('AAPL', 'stocks');
    await page.type('ETH', false);
    await page.type('backup', false);
    const v = await page.frame(f => f.input === 'backup' && f.articles.length && f.visible.includes('all'),
      '换词后展示帮助文章');
    assert.ok(!v.body.some(n => n.id === v.ids.stock + 'AAPL' || n.id === v.ids.token + 'ETH'), '仍展示旧结果');
    return '已显示帮助文章，无旧行情行';
  });
  for (const word of edges) {
    const label = word.length > 32 ? `${word.length} 个 x` : JSON.stringify(word);
    await step(`边界输入 ${label}`, async () => {
      const detail = await page.type(word);
      if (!word.trim()) {
        await page.frame(v => v.initial, '纯空格恢复初始态');
        return '纯空格未进入结果态';
      }
      if (word.trim() === 'ETH') return result(page, { ...eth, word });
      if (['@#$%', 'XYZZZ999'].includes(word)) {
        await page.frame(v => v.input === word && v.visible.includes('dapps') && v.options.length &&
          !v.visible.some(tab => ['accounts', 'stocks', 'perps'].includes(tab)), '无关分类隐藏且有兜底项');
      }
      return detail;
    });
    if (word.length > 32 || /[^\x00-\x7F]/.test(word)) {
      await step(`清空 ${label} 后重搜 ETH`, async () => {
        await page.clear();
        await page.type('ETH', false);
        return result(page, eth);
      });
    }
  }
  await step('关闭有结果的搜索并重新打开', async () => {
    await page.close();
    return page.open();
  });
  await step('重开后再次搜索 ETH', async () => {
    await page.type('ETH');
    return result(page, eth);
  });
}

export const testCases = SEARCH_CASES.map(({ id, name, kind, params }) => ({
  id, name,
  fn: async driver => {
    const t = createStepTracker(id);
    const page = new UniversalSearchPage(driver);
    // No failure screenshots: recent searches and account names may be visible.
    const step = (label, fn) => strictStep(driver, t, label, fn);
    try {
      await step('前置：从钱包首页打开通用搜索', () => page.open());
      if (kind === 'tabs') {
        await step('搜索 eth，核对可见分类与分组顺序', async () => {
          await page.type('eth');
          const v = await page.frame(f => f.visible.includes('tokens') && f.visible.includes('perps') &&
            f.sections.includes('tokens'), '代币及合约分类');
          assert.equal(v.visible[0], 'all');
          checkOrder(v.visible);
          checkOrder(v.sections);
          return v.visible.join(' → ');
        });
        await step('带词切到代币，仅看 ETH 行', () => result(page, { ...eth, word: 'eth', tab: 'tokens' }));
        await step('带词切到合约，排除同名代币', () => result(page, { ...eth, word: 'eth' }));
      } else if (kind === 'input') {
        await boundaries(page, step);
      } else {
        let queries = params;
        if (kind === 'help') queries = page.chinese
          ? ['备份', '助记词'].map(word => ({ word, tab: 'help', keyword: new RegExp(word) }))
          : [{ word: 'backup', tab: 'help', keyword: /back\s?up/i }];
        if (kind === 'settings') queries = [{ tab: 'settings', word: page.chinese ? '语言' : 'Language',
          parent: page.chinese ? '偏好设置' : 'Preferences' }];
        for (const p of queries) {
          await step(`输入 ${p.word}`, () => page.type(p.word));
          await step(`核对 ${p.word} 的${tabs[p.tab || 'accounts'][1]}结果`, () => result(page, p));
        }
      }
    } finally {
      if (page.opened) await restoreStep(driver, t, '关闭搜索并核对钱包首页', () => page.close());
    }
    return t.result();
  },
}));

export const { run, setup } = createMobileRunner({ testCases });
runAsMain(import.meta.url, run);
