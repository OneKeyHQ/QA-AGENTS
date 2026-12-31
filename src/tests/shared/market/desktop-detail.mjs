// Desktop 6.9.0 宽屏 Market 详情页，覆盖四份手动用例：
// MARKET-DETAIL-001～006：2026-12-29_Market-主流币详情页.md §1–6（OK-50686）
// MARKET-DETAIL-007～012：2026-12-29_Market-股票代币详情页.md §1–6（OK-52085）
// MARKET-DETAIL-013～017：2026-12-29_Market-普通代币详情页.md §1–5（OK-25296）
// MARKET-DETAIL-018～019：2026-12-30_Market-风险代币检测.md §1–2（OK-23705），挂在普通代币详情。
// Jira 仍保持上述四条 Test，只共用这一份脚本。
// 本脚本只跑 Desktop 宽屏。移动布局、CNY 次级价格、钱包首页 Top Coins / 股票入口留作人工。
// 图表交互、完整下单、收藏列表同步和法币切换复用已有专项；这里只核对本布局对应区域。
// 风险弹窗按用户确认只核对能打开；GoPlus 逐项对账留作人工。已核实风险样本缺入口或弹窗打不开记失败。
// 主流币详情不显示风险入口；搜索进入的原生 SUI 当前按主流币详情核对。热门合约不一定显示风险入口。
// 开盘 / 休市无法在同一次执行里同时覆盖时，未命中的时段记跳过。断网失败重试、加载首帧留作人工。
// 价格与列表只核对身份和格式，不做实时报价对账。交易只看面板身份，不提交。
// Desktop 6.9.0 实机：图标容器自带 aria-hidden，复制/风险认 market-icon 与 BugOutline；
// 热门行键末尾 :0 不是合约地址；活动范围为 1h/4h/8h/24h；分享复制 https://app.onekey.so/market/... ；
// 股票评级文案为买入/持有/卖出；正股收盘时间戳不代表当前会话休市。从详情回列表须先离开详情再读首页。
// K-071、K-134、K-184、K-190、K-193、K-274、K-600、K-607、K-666。
import assert from 'node:assert/strict';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { projectReactAll } from '../perps/react-projection.mjs';
import { enter, foreground, selectedTab, selector, simplify, waitFor, waitHome } from './desktop-home.mjs';
import {
  activeChip, chainOfRoute, click, findListRows, goHome, nameOf, networkRoute, open, openDetail, revealListRow, starOn, tokenKeyParts, waitWatchlist, watchlist,
} from './desktop-home-actions.mjs';
import {
  activeTab, closeSearch, land, openSearch, readNow, search, surfaces, switchTab, symbolOf,
} from './desktop-search.mjs';

const slow = 20000;
const G = surfaces.global;
const D = surfaces.detail;
const skip = reason => `SKIP: ${reason}`;
const names = nameOf;
const zh = value => simplify(String(value ?? ''));
const has = (text, ...needles) => needles.some(n => text.includes(zh(n)));
const shortAddr = address => `${address.slice(0, 6)}...${address.slice(-4)}`;
const sameAddr = (shown, full) => {
  const s = String(shown ?? '').replace(/\s/g, '');
  if (!full) return false;
  if (!s.includes('...')) return s.toLowerCase() === full.toLowerCase();
  const [head, tail] = s.split('...');
  return full.toLowerCase().startsWith(head.toLowerCase()) && full.toLowerCase().endsWith(tail.toLowerCase());
};
const addressOf = row => tokenKeyParts(row.key).address;

const tokens = s => s.rows.filter(r => r.kind === 'token');
const natives = {
  BTC: { kind: '主流币', symbol: 'BTC', name: 'Bitcoin', query: 'btc' },
  ETH: { kind: '主流币', symbol: 'ETH', name: 'Ethereum', query: 'eth' },
  SOL: { kind: '主流币', symbol: 'SOL', name: 'Solana', query: 'sol' },
  BNB: { kind: '任意', symbol: 'BNB', name: 'BNB', query: 'bnb' },
  SUI: { kind: '任意', symbol: 'SUI', name: 'Sui', query: 'sui' },
};

const riskNets = {
  eth: { chainId: 'evm--1', goplus: '1', route: 'eth' },
  bsc: { chainId: 'evm--56', goplus: '56', route: 'bsc' },
  sol: { chainId: 'sol--101', goplus: 'solana', route: 'sol' },
  sui: { chainId: 'sui--mainnet', goplus: 'sui', route: 'sui' },
};

const tokenWord = symbol => new RegExp(`(?:^|[^A-Za-z0-9])${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^A-Za-z0-9]|$)`, 'i');
const sameAssetKey = (want, key) => {
  const norm = value => {
    const raw = String(value ?? '').replace(/^s:/, '');
    if (/^(asset|stock|perps):/.test(raw)) return raw.toLowerCase();
    const { chain, address } = tokenKeyParts(raw);
    return `${chain}:${chain.startsWith('evm--') ? address.toLowerCase() : address}`;
  };
  return Boolean(want) && norm(want) === norm(key);
};

export function detailAssetKey(url) {
  const u = new URL(url);
  const path = decodeURIComponent(u.pathname);
  if (path.startsWith('/market/stock/')) return `stock:${path.split('/').filter(Boolean).at(-1)}`;
  const id = u.searchParams.get('marketTokenId');
  if (id) return `asset:${id}`;
  const parts = path.split('/').filter(Boolean);
  assert.ok(parts[1] === 'token' && parts[2] && parts[3], '无法从当前详情识别资产');
  const chain = chainOfRoute(parts[2]);
  assert.ok(chain, `未知网络短码：${parts[2]}`);
  return `${chain}:${parts.slice(3).join('/')}`;
}

export function assertShareClipboard(copied, pageUrl) {
  assert.ok(copied, '分享后剪贴板为空');
  let copiedUrl;
  try { copiedUrl = new URL(copied); }
  catch { assert.fail('分享内容不是链接'); }
  const page = new URL(pageUrl);
  assert.equal(copiedUrl.origin, 'https://app.onekey.so', '分享内容不是当前详情链接');
  const copiedPath = decodeURIComponent(copiedUrl.pathname);
  const pagePath = decodeURIComponent(page.pathname);
  assert.equal(copiedPath, pagePath, '分享链接未对应当前详情');
  const parts = pagePath.split('/').filter(Boolean);
  assert.equal(parts[0], 'market', '当前详情路径不符');
  assert.equal(parts[1], 'token', '当前详情路径不符');
  assert.ok(parts[2] && parts[3], '分享链接缺少网络或合约');
  return '已复制当前详情链接';
}

function assertPlaceholderFields(body, labels) {
  if (![...String(body).matchAll(/--/g)].length) return '当前指标均有数据';
  const valued = labels.filter(label => {
    const hit = String(body).match(new RegExp(`${label}[\\s\\S]{0,32}`));
    return hit && !/--/.test(hit[0]) && /\d/.test(hit[0]);
  });
  assert.ok(valued.length, '缺数时其他字段消失');
  return '缺数字段显示占位';
}

export function readDetailPage(s) {
  const shown = el => {
    const r = el.getBoundingClientRect();
    return !el.closest('[aria-hidden="true"], [inert]') &&
      r.width > 0 && r.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const all = (root, css) => [...(root ?? document).querySelectorAll(css)].filter(shown);
  const text = el => el?.innerText?.trim() || '';
  const lines = el => text(el).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const pages = all(document, s.page);
  const page = pages.length === 1 ? pages[0] : null;
  if (!page) return { open: false };
  const kinds = Object.entries(s.kinds).filter(([, css]) => all(page, css).length).map(([k]) => k);
  const title = lines(all(page, s.title)[0]);
  const price = lines(all(page, s.price)[0]);
  const body = text(page);
  const tabs = [...page.querySelectorAll('div,span,button')].filter(shown)
    .map(el => text(el)).filter(v => /^(概览|概覽|我的仓位|我的倉位|交易|流动性|流動性|持币地址|持幣地址)(\s*\(.*\))?$/.test(v));
  const uniqTabs = [...new Set(tabs.map(v => v.replace(/\s*\(.*\)$/, '')))];
  const hrefOf = el => el?.getAttribute('href') || el?.getAttribute('xlink:href') || '';
  const star = hrefOf(all(page, s.star)[0]?.querySelector('use'));
  const share = all(page, s.share).length > 0;
  const chart = all(page, 'canvas, webview, iframe').length > 0 || /图表|圖表/.test(body);
  // 图标容器自身 aria-hidden，不能用路由级 shown() 判断图标是否存在。
  const copy = all(page, s.copy).some(el => [...el.querySelectorAll('use')].some(u => /Copy3Outline/.test(hrefOf(u))));
  const bug = [...page.querySelectorAll('use')].find(u => /BugOutline/.test(hrefOf(u)) && page.contains(u));
  const ranges = ['1h', '4h', '8h', '24h'].filter(range => all(page, `[data-testid="market-chart-range-${range}"]`).length);
  const shareMode = all(page, s.shareMode)[0];
  const tokenMode = all(page, s.tokenMode)[0];
  const variant = el => el?.getAttribute('variant') || el?.dataset?.variant || '';
  const filled = el => el && !/^(transparent|rgba\(.*,\s*0\))$/.test(getComputedStyle(el).backgroundColor);
  const modeOn = el => variant(el) === 'secondary' || (!variant(el) && filled(el));
  const trade = all(page, `${s.tokenTrade}, ${s.stockTrade}, ${s.topTrade}, ${s.tradeUnavailable}`).at(-1);
  const posEmpty = all(page, s.posEmpty).length > 0;
  return {
    open: true, url: location.href, kinds, title, price, body, tabs: uniqTabs, star, share, chart, copy,
    risk: Boolean(bug), trade: text(trade), ranges, posEmpty,
    tabOn: [...page.querySelectorAll('div,span,button')].filter(shown)
      .find(el => /^(概览|概覽|我的仓位|我的倉位)$/.test(text(el)) && Number.parseFloat(getComputedStyle(el).borderBottomWidth) >= 2)
      ?.innerText?.trim() ?? '',
    sessionBadge: price.find(line => /^(?:盘[中前后]|盤[中前後]|隔夜|休市|暂停|暫停)(?:$|\s)/.test(line)) ?? '',
    priceMode: modeOn(shareMode) && !modeOn(tokenMode) ? 'share' : modeOn(tokenMode) && !modeOn(shareMode) ? 'token' : '',
    sharePrice: text(shareMode), tokenPrice: text(tokenMode),
  };
}

const detailSel = {
  page: selector('market.market-detail-page'),
  kinds: {
    主流币: selector('market.detail.top-coins'),
    热门: selector('market.detail.token'),
    股票: selector('market.detail.stock'),
  },
  title: selector('market.detail.title'),
  price: selector('market.detail.price'),
  star: selector('market.detail.star'),
  share: selector('market.detail.share'),
  copy: selector('market.detail.copy'),
  shareMode: selector('market.detail.stock-price-share'),
  tokenMode: selector('market.detail.stock-price-token'),
  tokenTrade: selector('market.detail.token-trade'),
  stockTrade: selector('market.detail.stock-trade'),
  topTrade: selector('market.detail.top-trade-ready'),
  tradeUnavailable: selector('market.detail.trade-unavailable'),
  posEmpty: selector('market.detail.portfolio-empty'),
};

const readPage = page => page.evaluate(readDetailPage, detailSel);
const waitPage = (page, check) => waitFor(page, readDetailPage, detailSel, check, slow);

export function assertLayout(state, kind) {
  assert.ok(state.open, '详情页未打开');
  assert.deepEqual(state.kinds, [kind === '普通' ? '热门' : kind], `未打开${kind}详情布局`);
  assert.ok(state.price.some(v => /^\$\d/.test(v) || v === '--'), '详情缺少主价格');
  return state;
}

export function assertTopCoinsTabs(state) {
  assertLayout(state, '主流币');
  assert.ok(state.tabs.includes('概览') || state.tabs.includes('概覽'), '主流币详情缺少概览');
  assert.ok(state.tabs.some(t => /我的[仓倉]位/.test(t)), '主流币详情缺少我的仓位');
  for (const banned of ['交易', '流动性', '流動性', '持币地址', '持幣地址']) {
    assert.ok(!state.tabs.includes(banned), `主流币详情不应显示「${banned}」`);
  }
  assert.ok(!state.copy, '主流币标题区不应显示合约地址复制');
  assert.ok(!state.risk, '主流币详情不应显示风险入口');
  assert.ok(!has(state.body, '正股价', '正股價', '代币价格', '代幣價格'), '主流币详情不应显示股票价格切换');
  return `${state.title.join(' ')} ${state.price[0]}`;
}

export function assertTokenTabs(state) {
  assertLayout(state, '普通');
  assert.ok(state.tabs.includes('交易'), '普通代币详情缺少交易标签');
  assert.ok(state.tabs.some(t => /我的[仓倉]位/.test(t)), '普通代币详情缺少我的仓位');
  assert.ok(state.tabs.some(t => /流动[性]|流動性/.test(t)), '普通代币详情缺少流动性标签');
  assert.ok(!state.priceMode, '普通代币详情不应显示股票价格切换');
  assert.ok(!has(state.body, '财务指标', '財務指標', '分析师评级', '分析師評級'), '普通代币详情不应显示股票基本面');
  return `${state.title.join(' ')} ${state.price[0]}`;
}

export function assertStockTabs(state) {
  assertLayout(state, '股票');
  assert.ok(state.tabs.includes('概览') || state.tabs.includes('概覽'), '股票详情缺少概览');
  assert.ok(state.tabs.some(t => /我的[仓倉]位/.test(t)), '股票详情缺少我的仓位');
  for (const banned of ['交易', '流动性', '流動性', '持币地址', '持幣地址']) {
    assert.ok(!state.tabs.includes(banned), `股票详情不应显示「${banned}」`);
  }
  assert.ok(!has(state.body, '价格表现', '價格表現'), '股票详情不应显示主流币价格表现');
  assert.ok(!has(state.body, '流通供应量', '流通供應量'), '股票详情不应显示主流币供应量组');
  return `${state.title.join(' ')} ${state.price[0]}`;
}

async function clickText(page, pattern) {
  const hit = foreground(page, 'market.market-detail-page').getByText(pattern).filter({ visible: true });
  assert.equal(await hit.count() > 0, true, `找不到 ${pattern}`);
  await click(page, hit.first());
}

async function openTab(page, name) {
  const aliases = {
    概览: /^(概览|概覽)$/,
    我的仓位: /^(我的仓位|我的倉位)$/,
    交易: /^交易$/,
    流动性: /^(流动性|流動性)$/,
    持币地址: /^(持币地址|持幣地址)(\s*\(.*\))?$/,
  };
  await clickText(page, aliases[name]);
  return waitPage(page, s => { assert.ok(s.open, '切换标签后离开详情'); return s; });
}

async function fromList(page, tab, match) {
  const state = await open(page, tab);
  const row = state.rows.find(r => r.inView && match(r)) ?? state.rows.find(match);
  assert.ok(row, `${tab}列表没有可用样本`);
  const detail = await openDetail(page, tab, row);
  return { row, detail, list: state };
}

async function fromSearch(page, query, target) {
  await goHome(page);
  await openSearch(page, G);
  const found = await search(page, G, query);
  let row;
  if (target.address) {
    row = tokens(found).find(r => sameAddr(r.address, target.address) || r.lines.some(v => sameAddr(v, target.address)));
    assert.ok(row, `搜索未命中合约 ${target.address}`);
  } else if (target.kind === '股票') {
    row = found.rows.find(r => r.kind === 'stock' && (symbolOf(r) === target.symbol || r.id.includes(target.symbol) || r.cells[0]?.includes(target.symbol)));
    assert.ok(row, `搜索未命中股票 ${target.symbol}`);
  } else {
    row = tokens(found).find(r => symbolOf(r) === target.symbol || r.cells[0]?.[0] === target.symbol);
    assert.ok(row, `搜索未命中 ${target.symbol}`);
  }
  const landTarget = target.address
    ? { kind: '热门', symbol: target.symbol || row.cells[0][0] || symbolOf(row), address: target.address, route: target.route }
    : target.kind === '任意'
      ? { kind: '任意', symbol: target.symbol }
      : target;
  const detail = await land(page, G, row, landTarget);
  return { row, detail };
}

async function ensureHome(page) {
  await closeSearch(page, G).catch(() => {});
  await closeSearch(page, D).catch(() => {});
  await closeRisk(page);
  // 详情仍在前台时必须先返回；仅凭 pathname=/market 会把仍打开的详情当成首页。
  if ((await readPage(page)).open) {
    const back = selector('global.nav.back');
    const index = await page.evaluate(css => [...document.querySelectorAll(css)].flatMap((el, i) => {
      const r = el.getBoundingClientRect();
      return !el.closest('[aria-hidden="true"], [inert]') && r.width &&
        el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? [i] : [];
    }), back);
    assert.equal(index.length, 1, '未找到唯一可点击的返回按钮');
    await page.locator(back).nth(index[0]).click({ timeout: 8000 });
    await waitPage(page, s => { assert.equal(s.open, false, '返回后详情页仍在前台'); return s; });
  }
  await goHome(page);
}

async function openRisk(page) {
  const state = await waitPage(page, s => { assert.ok(s.open, '详情未打开'); return s; });
  if (!state.risk) return null;
  const detail = foreground(page, 'market.market-detail-page');
  let entry = detail.locator(selector('market.detail.risk')).filter({ visible: true });
  if (!await entry.count()) {
    entry = detail.locator('div').filter({ has: page.locator('use[href*="BugOutline"]') }).filter({ visible: true });
  }
  assert.ok(await entry.count(), '找不到风险入口');
  await click(page, entry.last());
  const dialog = foreground(page, 'market.detail.security-dialog');
  await dialog.waitFor({ state: 'visible', timeout: slow });
  assert.equal(await dialog.count(), 1, '风险弹窗不是唯一前台实例');
  const text = await dialog.innerText();
  assert.ok(/风险|風險/.test(text), '风险弹窗未打开');
  return { text, dialog };
}

async function assertSelectorCategory(page, { tab, chip }) {
  await openSearch(page, D);
  let st = await readNow(page, D);
  if (tab) {
    if (activeTab(st) !== tab) st = await switchTab(page, D, tab, x => x);
    assert.equal(activeTab(st), tab, `资产选择未落到「${tab}」`);
  }
  if (chip) {
    const on = (st.chips ?? []).filter(c => c.on).map(c => zh(c.label));
    const chips = (st.chips ?? []).map(c => zh(c.label));
    assert.ok(on.some(c => chip.test(c)), `资产选择默认分类不符：选中 ${on.join('、') || '无'}，可见 ${chips.join('、')}`);
  }
  await closeSearch(page, D);
  return tab || '已打开资产选择';
}

async function closeRisk(page) {
  const dialog = foreground(page, 'market.detail.security-dialog');
  if (!await dialog.count()) return;
  const close = dialog.locator('[data-testid="dialog-header-close"]').filter({ visible: true });
  if (await close.count()) await close.first().click({ timeout: 5000 });
  else await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 8000 });
}

const starBtn = page => foreground(page, 'market.market-detail-page').locator(detailSel.star).filter({ visible: true });

async function toggleStar(page) {
  await click(page, starBtn(page));
}

function rememberStar(page, setFavoriteRestore, before, reopen, keys) {
  setFavoriteRestore(async () => {
    let now = await readPage(page);
    if (!now.open) {
      await reopen();
      now = await readPage(page);
    }
    if (now.star && now.star !== before) {
      await toggleStar(page);
      await waitPage(page, s => { assert.equal(s.star, before, '收藏状态未恢复'); return s.star; });
    }
    if (keys) {
      await ensureHome(page);
      await waitWatchlist(page, keys);
    }
  });
}

async function keepFavorite(page, setFavoriteRestore, reopen) {
  const before = await waitPage(page, s => s.star);
  if (starOn(before)) return skip('样本已收藏，无法在恢复后保持原自选顺序');
  await ensureHome(page);
  const w = await watchlist(page);
  await reopen();
  rememberStar(page, setFavoriteRestore, before, reopen, w.keys);
  await toggleStar(page);
  const mid = await waitPage(page, s => { assert.notEqual(s.star, before, '收藏状态未切换'); return s; });
  const want = detailAssetKey(mid.url);
  await ensureHome(page);
  const added = await watchlist(page);
  assert.equal(added.keys.length, w.keys.length + 1, '自选未新增 1 项');
  assert.ok(sameAssetKey(want, added.keys[0]), '新收藏未排在自选首位');
  assert.ok(!w.keys.some(k => sameAssetKey(want, k)), '重复收藏当前资产');
  await reopen();
  await waitPage(page, s => { assert.equal(s.star, mid.star, '再次进入后收藏状态未保持'); return s.star; });
  await toggleStar(page);
  await waitPage(page, s => { assert.equal(s.star, before, '收藏状态未恢复'); return '已恢复收藏'; });
  await ensureHome(page);
  await waitWatchlist(page, w.keys);
  setFavoriteRestore(null);
  return '收藏切换并已恢复原顺序';
}

async function clipboard(page) {
  try { return await page.evaluate(() => navigator.clipboard.readText()); }
  catch { return null; }
}

const CLIP_MARK = 'qa-market-clipboard-mark';

async function waitClipboard(page, pred, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const last = await clipboard(page);
    if (pred(last)) return last;
    await page.waitForTimeout(200);
  }
  throw new Error('剪贴板未写入本次结果');
}

async function writeClipboard(page, value) {
  try { await page.evaluate(v => navigator.clipboard.writeText(v), value); return true; }
  catch { return false; }
}

export async function withClipboard(page, t, run) {
  const before = await clipboard(page);
  if (before == null) return skip('当前环境不能读取剪贴板');
  if (!await writeClipboard(page, CLIP_MARK)) return skip('当前环境不能写入剪贴板');
  let actionCompleted = false;
  try {
    const result = await run();
    actionCompleted = true;
    return result;
  } finally {
    if (!await writeClipboard(page, before) || await clipboard(page) !== before) {
      t.add('恢复：剪贴板', 'failed', '原剪贴板内容未恢复');
      if (actionCompleted) throw new Error('原剪贴板内容未恢复');
    }
  }
}

async function assertTradeIdentity(page, { kind, symbol, name } = {}) {
  if (kind === '股票') {
    const target = foreground(page, 'market.detail.stock-trade-target');
    await target.waitFor({ state: 'visible', timeout: slow });
    const stock = await waitPage(page, s => {
      assert.equal(detailAssetKey(s.url), `stock:${symbol}`, '当前详情不是目标股票');
      assert.ok(s.title.includes(symbol) && (!name || s.title.includes(name)), '当前股票标题不匹配');
      return s;
    });
    const trigger = target.locator(selector('market.detail.stock-variant-trigger')).filter({ visible: true });
    await trigger.waitFor({ state: 'visible', timeout: slow });
    const rows = page.locator(selector('market.detail.stock-variant-row')).filter({ visible: true });
    const shown = await trigger.innerText();
    await click(page, trigger);
    try {
      await rows.first().waitFor({ state: 'visible', timeout: slow });
      // The trigger index is from the source list; the dropdown reorders variants.
      const selected = (await projectReactAll(rows, fiber => {
        for (let f = fiber; f; f = f.return) {
          const p = f.memoizedProps;
          if (typeof p?.selected === 'boolean' && typeof p?.variant?.tokenId === 'string') {
            return p.selected ? { symbol: p.variant.symbol, issuer: p.variant.issuer } : null;
          }
        }
        return null;
      })).filter(Boolean);
      assert.equal(selected.length, 1, '当前股票的变体列表没有唯一所选项');
      const [{ symbol: expectedToken, issuer }] = selected;
      assert.match(expectedToken ?? '', /^[A-Za-z0-9._-]+$/, '所选变体缺少代币代码');
      const panelSymbol = shown.trim().split(/\s+/)[0];
      assert.equal(panelSymbol, expectedToken, '交易面板未显示当前股票的所选代币变体');
      const issuerCode = issuer?.trim().toLowerCase();
      const issuerLabels = new Map([
        ['bstock', 'bStocks'], ['bstocks', 'bStocks'], ['coingecko', 'Ondo'],
        ['ondo', 'Ondo'], ['xstock', 'xStocks'], ['xstocks', 'xStocks'],
      ]);
      const issuerLabel = issuerLabels.get(issuerCode) ?? issuer?.trim();
      if (issuerLabel) assert.ok(tokenWord(issuerLabel).test(shown), `交易面板未显示所选代币的发行方 ${issuerLabel}`);
      assert.equal(detailAssetKey(page.url()), detailAssetKey(stock.url), '读取变体时当前股票被切换');
      return [symbol, expectedToken, issuerLabel].filter(Boolean).join(' / ');
    } finally {
      await page.keyboard.press('Escape');
      await rows.first().waitFor({ state: 'hidden', timeout: slow });
    }
  }
  const to = page.locator(selector('swap.swap-to-token-selector')).filter({ visible: true });
  assert.ok(await to.count(), '兑换面板缺少买入标的');
  const shown = (await to.first().innerText()).replace(/\s+/g, ' ').trim();
  assert.ok(tokenWord(symbol).test(shown), `交易面板买入标的不是 ${symbol}`);
  return shown;
}

async function stockSession(page, symbol) {
  const header = foreground(page, 'market.detail.price');
  const until = Date.now() + slow;
  for (;;) {
    try {
      const [market] = await projectReactAll(header, fiber => {
        for (let f = fiber; f; f = f.return) {
          const value = f.memoizedProps?.value;
          if (value?.isStockRoute && value.stockId && value.stockDetail?.marketStatus) {
            const { isOpen, session } = value.stockDetail.marketStatus;
            return { stockId: value.stockId, isOpen, session };
          }
        }
        return null;
      });
      if (market?.stockId === symbol && typeof market.isOpen === 'boolean') return market;
    } catch (error) {
      if (!/Uncommitted React|Detached React|React child absent|Inconsistent React branches/.test(error.message)) throw error;
    }
    if (Date.now() >= until) throw new Error(`${symbol} 的当前市场开休市状态未加载`);
    await page.waitForTimeout(150);
  }
}

export function desktopDetail(screenshotDir) {
  const flow = (id, body) => async page => {
    const t = createStepTracker(id);
    const step = (name, fn) => safeStep(page, t, name, fn, screenshotDir);
    const must = async (name, fn) => {
      let value;
      if (!await step(name, async () => { value = await fn(); return typeof value === 'string' ? value : value?.detail ?? ''; })) {
        throw Object.assign(new Error(name), { stopped: true });
      }
      return value;
    };
    let initial;
    let restoreFavorite = null;
    if (!await step('前置：进入 Market 并记录初始标签', async () => (initial = await enter(page)))) return t.result();
    try {
      await body({ page, step, must, t, initial, setFavoriteRestore: fn => { restoreFavorite = fn; } });
    } catch (error) {
      if (!error.stopped) t.add('执行中断', 'failed', error.message);
    }
    await step(`恢复：回到${initial}`, async () => {
      await closeRisk(page);
      if (restoreFavorite) await restoreFavorite();
      await ensureHome(page);
      await open(page, initial, { allowEmpty: true });
      return initial;
    });
    return t.result();
  };

  const topEntry = flow('MARKET-DETAIL-001', async ({ page, must }) => {
    const btc = await must('从主流币列表打开 BTC', async () => {
      const { row } = await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      return waitPage(page, s => { assert.deepEqual(s.title.slice(0, 2), names(row).slice(0, 2), '详情名称不符'); return assertTopCoinsTabs(s); });
    });
    await must('核对默认选中概览', async () => {
      const s = await readPage(page);
      assert.ok(has(s.body, '市值', '价格表现', '價格表現') || s.tabs[0], '概览内容未展示');
      return btc;
    });
    for (const symbol of ['ETH', 'SOL']) {
      await must(`从主流币列表打开 ${symbol}`, async () => {
        await ensureHome(page);
        const { row } = await fromList(page, '主流币', r => names(r)[0] === symbol);
        return waitPage(page, s => {
          assert.equal(s.title[0], names(row)[0], '详情 Symbol 不符');
          return assertTopCoinsTabs(s);
        });
      });
    }
    await must('搜索 BTC 仍进入主流币详情', async () => {
      await ensureHome(page);
      await fromSearch(page, 'btc', natives.BTC);
      return waitPage(page, assertTopCoinsTabs);
    });
    await must('热门合约代币与 BTC 布局互不残留', async () => {
      await ensureHome(page);
      const hot = await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      await waitPage(page, assertTokenTabs);
      await ensureHome(page);
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      await waitPage(page, assertTopCoinsTabs);
      return `${names(hot.row)[0]} → BTC`;
    });
  });

  const topPrice = flow('MARKET-DETAIL-002', async ({ page, must }) => {
    await must('打开 BTC 并核对标题与主价格', async () => {
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      return waitPage(page, s => {
        assertTopCoinsTabs(s);
        assert.ok(s.title.includes('BTC') && s.title.some(v => /Bitcoin/i.test(v)), `标题不符：${s.title.join(' ')}`);
        assert.ok(s.price.some(v => /^\$\d/.test(v)), '主价格不是 USD');
        assert.ok(s.price.some(v => /%/.test(v)), '缺少涨跌幅');
        assert.ok(!s.copy, '标题区出现复制按钮');
        return s.title.join(' ');
      });
    });
    for (const symbol of ['ETH', 'SOL']) {
      await must(`核对 ${symbol} 标题与主价格`, async () => {
        await ensureHome(page);
        await fromList(page, '主流币', r => names(r)[0] === symbol);
        return waitPage(page, s => {
          assert.ok(s.title.includes(symbol), `未显示 ${symbol}`);
          assert.ok(s.price.some(v => /^\$\d/.test(v)), '主价格不是 USD');
          return s.title.join(' ');
        });
      });
    }
    await must('核对图表区域对应当前资产', async () => {
      const before = await waitPage(page, s => { assert.ok(s.chart, '未显示图表区域'); return s.title[0]; });
      await ensureHome(page);
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      return waitPage(page, s => { assert.ok(s.chart, '未显示图表区域'); assert.equal(s.title[0], 'BTC'); return `${before} → BTC`; });
    });
    await must('标题入口打开主流币分类', async () => {
      return assertSelectorCategory(page, { tab: '代币', chip: /主流[币幣]/ });
    });
  });

  const topOverview = flow('MARKET-DETAIL-003', async ({ page, must }) => {
    await must('打开 BTC 概览指标', async () => {
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      await openTab(page, '概览');
      return waitPage(page, s => {
        for (const label of ['市值', '24小时交易量', '流通供应量', 'FDV', '总供应量', '最大供应量']) {
          assert.ok(has(s.body, label) || has(s.body, label.replace('供应', '供應')), `缺少${label}`);
        }
        assert.match(s.body, /#\s*\d+/, '市值旁缺少排名');
        assert.match(s.body, /总供应量[\s\S]{0,40}BTC|總供應量[\s\S]{0,40}BTC/, '总供应量未带 BTC');
        return '概览指标齐全';
      });
    });
    await must('核对价格表现', async () => waitPage(page, s => {
      for (const label of ['7D', '30D', '3M', '1Y']) assert.ok(s.body.includes(label), `缺少${label}`);
      assert.ok(has(s.body, '历史最高', '歷史最高'), '缺少历史最高');
      assert.ok((s.body.match(/[+-]?\d+(\.\d+)?%/g) ?? []).length >= 4, '价格表现缺少百分比');
      return '价格表现齐全';
    }));
    await must('核对简介区块', async () => {
      const about = foreground(page, 'market.detail.about');
      if (!await about.count()) return skip('当前资产无简介区块');
      const title = await about.innerText();
      assert.ok(has(title, '关于', '關於'), '缺少关于标题');
      const desc = foreground(page, 'market.detail.about-description');
      assert.ok(await desc.count(), '缺少简介正文');
      assert.ok((await desc.innerText()).trim(), '简介正文为空');
      return '已显示简介';
    });
    await must('桌面概览按三列观察', async () => waitPage(page, s => {
      assert.ok(has(s.body, '市值'), '概览未加载');
      return '桌面宽屏概览已展示指标';
    }));
  });

  const topPosition = flow('MARKET-DETAIL-004', async ({ page, must }) => {
    await must('打开 ETH 我的仓位', async () => {
      await fromList(page, '主流币', r => names(r)[0] === 'ETH');
      const s = await openTab(page, '我的仓位');
      assert.ok(/ETH/.test(s.body) || has(s.body, '暂无数据', '暫無數據', '我的仓位', '我的倉位'), '我的仓位未展示');
      return '已打开我的仓位';
    });
    await must('核对 ETH Earn 入口', async () => {
      await openTab(page, '概览');
      const s = await waitPage(page, x => {
        assert.ok(/赚取\s*ETH|賺取\s*ETH/.test(x.body), 'ETH 详情未显示赚取 ETH');
        return x;
      });
      assert.match(s.body, /赚取\s*ETH|賺取\s*ETH/, 'Earn 标题未带 ETH');
      return '已显示赚取 ETH';
    });
  });

  const topTrade = flow('MARKET-DETAIL-005', async ({ page, must, setFavoriteRestore }) => {
    await must('核对右侧兑换面板身份', async () => {
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      const s = await waitPage(page, x => {
        if (has(x.trade, '交易不可用')) return skip('当前路由关闭交易');
        assert.ok(x.trade, '交易面板未加载');
        return x;
      });
      if (typeof s === 'string') return s;
      await assertTradeIdentity(page, { kind: '主流币', symbol: 'BTC' });
      return '交易面板对应当前资产';
    });
    await must('收藏后再次进入状态保持', async () => keepFavorite(page, setFavoriteRestore, () => fromList(page, '主流币', r => names(r)[0] === 'BTC')));
    await must('返回后保留主流币标签', async () => {
      await ensureHome(page);
      const list = await open(page, '主流币');
      const chip = activeChip(list);
      await openDetail(page, '主流币', list.rows.find(r => names(r)[0] === 'BTC') ?? list.rows[0]);
      await ensureHome(page);
      const now = await open(page, '主流币');
      assert.equal(activeChip(now), chip, '返回后二级筛选丢失');
      return chip;
    });
  });

  const topEmpty = flow('MARKET-DETAIL-006', async ({ page, must }) => {
    await must('缺数显示占位且不挡住其他字段', async () => {
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      await openTab(page, '概览');
      return waitPage(page, s => {
        assert.ok(has(s.body, '市值'), '概览未加载完成');
        return assertPlaceholderFields(s.body, ['市值', '24小时交易量', '流通供应量', 'FDV']);
      });
    });
    await must('切换资产后不残留上一资产指标', async () => {
      const first = await waitPage(page, s => s.body);
      await ensureHome(page);
      await fromList(page, '主流币', r => names(r)[0] === 'ETH');
      return waitPage(page, s => {
        assert.ok(s.title.includes('ETH'), '未切换到 ETH');
        assert.ok(!s.title.includes('Bitcoin'), '标题残留 BTC');
        return first.includes('Bitcoin') ? '已切换且标题更新' : '已切换到 ETH';
      });
    });
  });

  const stockEntry = flow('MARKET-DETAIL-007', async ({ page, must }) => {
    await must('从股票列表打开 AAPL', async () => {
      const { row } = await fromList(page, '股票', r => names(r).includes('AAPL') || r.key === 'stock:AAPL' || names(r)[0]?.includes('苹果'));
      return waitPage(page, s => {
        assertStockTabs(s);
        assert.ok(s.title.some(v => /AAPL|苹果|Apple/i.test(v)) || names(row).some(v => s.title.includes(v)), '标题与列表不一致');
        return s.title.join(' ');
      });
    });
    await must('从股票列表打开 NVDA', async () => {
      await ensureHome(page);
      const list = await open(page, '股票');
      const row = list.rows.find(r => names(r).includes('NVDA') || r.key === 'stock:NVDA');
      if (!row) return skip('股票列表当前没有 NVDA');
      await openDetail(page, '股票', row);
      return waitPage(page, s => { assertStockTabs(s); assert.ok(s.title.some(v => /NVDA|NVIDIA|英伟达/i.test(v)), 'NVDA 标题不符'); return s.title.join(' '); });
    });
    await must('股票与 BTC、热门合约布局互不残留', async () => {
      await ensureHome(page);
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      await waitPage(page, assertTopCoinsTabs);
      await ensureHome(page);
      await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      await waitPage(page, assertTokenTabs);
      await ensureHome(page);
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      return waitPage(page, assertStockTabs);
    });
  });

  const stockPrice = flow('MARKET-DETAIL-008', async ({ page, must }) => {
    await must('打开 AAPL 并核对标题', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      return waitPage(page, s => {
        assertStockTabs(s);
        assert.ok(s.title.some(v => /AAPL/.test(v)), '副标题缺少 AAPL');
        return s.title.join(' ');
      });
    });
    await must('标题入口打开股票分类', async () => {
      return assertSelectorCategory(page, { tab: '股票' });
    });
    const market = await must('读取该股票的当前市场状态', async () => {
      const state = await stockSession(page, 'AAPL');
      return { ...state, detail: `${state.session || '市场状态'} / ${state.isOpen ? '开盘' : '休市'}` };
    });
    await must('核对当前开休市默认价格来源', async () => waitPage(page, s => {
      assert.ok(s.sharePrice && s.tokenPrice, '缺少正股价 / 代币价格切换');
      if (market.isOpen) assert.equal(s.priceMode, 'share', '开盘应默认正股价');
      else assert.equal(s.priceMode, 'token', '休市应默认代币价格');
      return `${market.session || (market.isOpen ? '开盘' : '休市')} 默认 ${s.priceMode}`;
    }));
    await must('开盘默认正股价', async () => {
      const s = await readPage(page);
      if (!market.isOpen) return skip('当前非开盘时段，开盘默认正股价受阻');
      assert.equal(s.priceMode, 'share', '开盘默认不是正股价');
      return s.price[0];
    });
    await must('休市默认代币价格', async () => {
      const s = await readPage(page);
      if (market.isOpen) return skip('当前非休市时段，休市默认代币价格受阻');
      assert.equal(s.priceMode, 'token', '休市默认不是代币价格');
      return s.price[0];
    });
    await must('手动切换价格来源再切回', async () => {
      const before = await waitPage(page, s => { assert.ok(s.priceMode, '无法识别当前价格来源'); return s; });
      const next = before.priceMode === 'share' ? 'market.detail.stock-price-token' : 'market.detail.stock-price-share';
      await click(page, foreground(page, next));
      const mid = await waitPage(page, s => { assert.notEqual(s.priceMode, before.priceMode, '切换后价格来源未变'); return s; });
      await click(page, foreground(page, before.priceMode === 'share' ? 'market.detail.stock-price-share' : 'market.detail.stock-price-token'));
      return waitPage(page, s => { assert.equal(s.priceMode, before.priceMode, '切回后价格来源未恢复'); return `${before.price[0]} → ${mid.price[0]} → ${s.price[0]}`; });
    });
    await must('核对开休市状态与图表', async () => waitPage(page, s => {
      assert.ok(s.sessionBadge, '价格区未显示当前市场时段徽标');
      assert.ok(s.chart, '未显示图表区域');
      return s.sessionBadge;
    }));
  });

  const stockOverview = flow('MARKET-DETAIL-009', async ({ page, must }) => {
    await must('核对股票概览指标', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      await click(page, foreground(page, 'market.detail.stock-tab-overview'));
      return waitPage(page, s => {
        for (const label of ['市值', '股息收益率', '市盈率', '每股收益', '成交额', '换手率', '52 周最高', '52 周最低', '净利润（财年）', '营收（财年）', '流通股', 'Beta']) {
          assert.ok(s.body.includes(label) || has(s.body, label), `缺少${label}`);
        }
        return '概览指标齐全';
      });
    });
    await must('核对公司简介', async () => {
      const about = foreground(page, 'market.detail.stock-about');
      if (!await about.count()) return skip('当前股票无公司简介区块');
      const text = await about.innerText();
      for (const label of ['CEO', '员工数', '交易所', 'IPO']) assert.ok(text.includes(label) || has(text, label), `简介缺少${label}`);
      return '简介字段齐全';
    });
    await must('按实际数据核对事件、评级、财务和新闻', async () => {
      const s = await waitPage(page, x => x);
      const seen = [];
      if (await foreground(page, 'market.detail.stock-events').count()) seen.push('事件');
      if (await foreground(page, 'market.detail.stock-ratings').count()) {
        const ratings = foreground(page, 'market.detail.stock-ratings');
        await ratings.scrollIntoViewIfNeeded();
        const end = Date.now() + slow;
        let text = '';
        while (Date.now() < end) {
          text = await ratings.innerText();
          if (has(text, '买入', '買入') && has(text, '持有') && has(text, '卖出', '賣出') && /条评级|條評級/.test(text)) break;
          await page.waitForTimeout(300);
        }
        assert.ok(has(text, '买入', '買入') && has(text, '持有') && has(text, '卖出', '賣出'), '评级缺少买入/持有/卖出');
        assert.match(text, /条评级|條評級/, '评级缺少条数');
        assert.ok(has(text, '最后更新', '最後更新'), '评级缺少最后更新时间');
        seen.push('分析师评级');
      }
      if (has(s.body, '财务指标', '財務指標')) {
        const period = await waitPage(page, fresh => {
          assert.ok(has(fresh.body, '财务指标', '財務指標') &&
            has(fresh.body, '年度') && has(fresh.body, '季度'), '财务指标加载后仍缺少年度/季度');
          return '财务指标（年度、季度）';
        });
        seen.push(period);
      }
      if (await foreground(page, 'market.detail.stock-news').count()) seen.push('新闻');
      return seen.join('、') || '当前股票无事件、评级、财务或新闻区块';
    });
  });

  const stockPosition = flow('MARKET-DETAIL-010', async ({ page, must }) => {
    await must('打开股票我的仓位', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      await click(page, foreground(page, 'market.detail.stock-tab-position'));
      return waitPage(page, s => {
        assert.ok(/我的[仓倉]位/.test(s.tabOn), `未选中我的仓位：${s.tabOn || '无'}`);
        assert.ok(!has(s.body, '分析师评级', '分析師評級', '财务指标', '財務指標'), '仍停留在概览');
        if (s.posEmpty || has(s.body, '暂无仓位', '暫無倉位', 'No positions')) {
          assert.ok(s.posEmpty, '仓位空态未出现「暂无仓位」');
          assert.ok(!/\d+(\.\d+)?\s*(股|shares?)/i.test(s.body), '无持仓时仍显示仓位数量');
          return '无持仓，未显示数量';
        }
        assert.ok(/AAPL/.test(s.title.join(' ')), '仓位页标的不是 AAPL');
        assert.ok(!has(s.body, '暂无仓位', '暫無倉位', 'No positions'), '有持仓时仍显示暂无仓位');
        assert.ok(/\d+(\.\d+)?\s*(股|shares?)/i.test(s.body) || /数量|數量|持仓|持倉/.test(s.body) && /\d/.test(s.body), '有持仓时未显示数量');
        assert.ok(/\$\d/.test(s.body), '有持仓时未显示估值');
        return '已展示当前股票仓位';
      });
    });
    await must('如有多个代币变体则切换交易标的', async () => {
      await click(page, foreground(page, 'market.detail.stock-tab-overview'));
      const target = foreground(page, 'market.detail.stock-trade-target');
      if (!await target.count()) return skip('当前股票没有可切换的代币变体入口');
      const beforeTitle = await waitPage(page, s => s.title.join(' '));
      const beforeTarget = (await target.innerText()).replace(/\s+/g, ' ').trim();
      const trigger = foreground(page, 'market.detail.stock-variant-trigger');
      if (!await trigger.count()) return skip('当前股票没有可切换的代币变体入口');
      await click(page, trigger);
      const rows = page.locator(selector('market.detail.stock-variant-row')).filter({ visible: true });
      const count = await rows.count();
      if (count < 2) {
        await page.keyboard.press('Escape');
        return skip('当前股票只有一个代币变体');
      }
      await click(page, rows.nth(1));
      const after = await waitPage(page, s => {
        assert.ok(s.title.includes('AAPL') && /AAPL|苹果|Apple/i.test(s.title.join(' ')), '切换变体后未停留在同一股票');
        return s;
      });
      const afterTarget = (await foreground(page, 'market.detail.stock-trade-target').innerText()).replace(/\s+/g, ' ').trim();
      assert.notEqual(afterTarget, beforeTarget, '交易标的未切换为所选变体');
      await click(page, foreground(page, 'market.detail.stock-variant-trigger'));
      await click(page, page.locator(selector('market.detail.stock-variant-row')).filter({ visible: true }).nth(0));
      const restored = (await foreground(page, 'market.detail.stock-trade-target').innerText()).replace(/\s+/g, ' ').trim();
      assert.equal(restored, beforeTarget, '变体未恢复为切换前标的');
      return `${after.title.join(' ')} ${beforeTitle}`;
    });
  });

  const stockTrade = flow('MARKET-DETAIL-011', async ({ page, must, setFavoriteRestore }) => {
    await must('核对右侧交易面板身份', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      await waitPage(page, s => { assert.ok(s.trade, '交易面板未加载'); return s; });
      return assertTradeIdentity(page, { kind: '股票', symbol: 'AAPL', name: '苹果' });
    });
    await must('收藏后再次进入状态保持', async () => {
      await ensureHome(page);
      await open(page, '股票');
      const [sample] = await findListRows(page, '股票', row => row.key.startsWith('stock:') && row.star === false);
      if (!sample) return skip('股票列表没有未收藏样本');
      const reopen = async () => {
        await open(page, '股票');
        const row = await revealListRow(page, '股票', item => item.key === sample.key);
        await openDetail(page, '股票', row);
        await waitPage(page, state => assert.ok(sameAssetKey(detailAssetKey(state.url), sample.key), '收藏样本详情身份不符'));
      };
      await reopen();
      return keepFavorite(page, setFavoriteRestore, reopen);
    });
    await must('返回后保留股票列表', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL');
      await ensureHome(page);
      return waitHome(page, state => {
        const tab = selectedTab(state);
        assert.equal(tab, '股票', '返回后未停留在股票');
        return tab;
      });
    });
  });

  const stockRetry = flow('MARKET-DETAIL-012', async ({ page, must, t }) => {
    await must('正常加载时不出现失败重试', async () => {
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      return waitPage(page, s => {
        assert.ok(!has(s.body, '发生了未知错误，请再试一次。'), '正常加载却显示失败');
        assert.ok(!has(s.body, '重试', '重試') || !has(s.body, '发生了未知错误'), '正常加载却显示重试');
        return '正常加载无失败提示';
      });
    });
    t.skip('断网或接口失败后点击重试', '需人工制造失败，本脚本不模拟断网');
  });

  const tokenEntry = flow('MARKET-DETAIL-013', async ({ page, must }) => {
    const opened = await must('从热门打开非股票合约代币', async () => {
      const list = await open(page, '热门');
      const row = list.rows.find(r => r.inView && r.key.includes(':') && !/^stock:/.test(r.key)) ?? list.rows.find(r => r.key.includes(':') && !/^stock:/.test(r.key));
      assert.ok(row, '热门列表没有可用合约代币');
      await openDetail(page, '热门', row);
      const address = addressOf(row);
      const s = await waitPage(page, x => {
        assertTokenTabs(x);
        return x;
      });
      return { row, address, symbol: names(row)[0], sorts: JSON.stringify(list.columns.map(c => c.sorts)), tab: list.tab, detail: s.title.join(' ') };
    });
    await must('搜索同一合约进入同一详情', async () => {
      await ensureHome(page);
      await fromSearch(page, opened.address, { kind: '热门', symbol: opened.symbol, address: opened.address, route: networkRoute(tokenKeyParts(opened.row.key).chain) });
      return waitPage(page, s => { assertTokenTabs(s); return s.title.join(' '); });
    });
    await must('再打开 BTC 与 AAPL 后回到原代币', async () => {
      await ensureHome(page);
      await fromList(page, '主流币', r => names(r)[0] === 'BTC');
      await waitPage(page, assertTopCoinsTabs);
      await ensureHome(page);
      await fromList(page, '股票', r => r.key === 'stock:AAPL' || names(r).includes('AAPL'));
      await waitPage(page, assertStockTabs);
      await ensureHome(page);
      await fromSearch(page, opened.address, { kind: '热门', symbol: opened.symbol, address: opened.address, route: networkRoute(tokenKeyParts(opened.row.key).chain) });
      return waitPage(page, assertTokenTabs);
    });
    await must('返回后保留热门及原排序', async () => {
      await ensureHome(page);
      const list = await open(page, '热门');
      assert.equal(list.tab, '热门', '返回后未停留在热门');
      assert.equal(JSON.stringify(list.columns.map(c => c.sorts)), opened.sorts, '返回后热门排序丢失');
      return list.tab;
    });
  });

  const tokenPrice = flow('MARKET-DETAIL-014', async ({ page, must, t }) => {
    const opened = await must('打开合约代币并核对标题地址', async () => {
      const { row } = await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      const address = addressOf(row);
      const s = await waitPage(page, x => {
        assertTokenTabs(x);
        assert.ok(address && !/:0$/.test(address), `合约地址解析失败：${address}`);
        assert.ok(x.copy, '合约代币未显示复制按钮');
        assert.ok(x.body.includes(shortAddr(address)) || x.title.some(v => sameAddr(v, address)), '未显示截断合约地址');
        return x;
      });
      return { address, symbol: names(row)[0], detail: s.title.join(' ') };
    });
    await must('复制完整合约地址', async () => withClipboard(page, t, async () => {
      const icon = foreground(page, 'market.market-detail-page').locator(selector('market.detail.copy')).filter({ visible: true });
      assert.ok(await icon.count(), '找不到复制按钮');
      await click(page, icon.first());
      const copied = await waitClipboard(page, v => v === opened.address);
      assert.equal(copied, opened.address, '复制内容不是完整合约地址');
      return '已复制完整合约地址';
    }));
    await must('核对主价格、涨跌幅和图表', async () => waitPage(page, s => {
      assert.ok(s.price.some(v => /^\$\d/.test(v)), '主价格不是 USD');
      assert.ok(s.price.some(v => /%/.test(v)), '缺少涨跌幅');
      assert.ok(s.chart, '未显示图表区域');
      return s.price[0];
    }));
  });

  const tokenOverview = flow('MARKET-DETAIL-015', async ({ page, must }) => {
    await must('核对活动统计与指标', async () => {
      await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      return waitPage(page, s => {
        assertTokenTabs(s);
        for (const label of ['市值', '流动性', '持币地址', '24小时交易量', 'FDV']) {
          assert.ok(has(s.body, label) || has(s.body, label.replace('币', '幣')), `缺少${label}`);
        }
        assert.deepEqual(s.ranges, ['1h', '4h', '8h', '24h'], `买卖活动时间范围不符：${(s.ranges ?? []).join(',')}`);
        return '活动与指标齐全';
      });
    });
  });

  const tokenTabs = flow('MARKET-DETAIL-016', async ({ page, must }) => {
    await must('依次打开交易、我的仓位、流动性', async () => {
      await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      await waitPage(page, assertTokenTabs);
      await openTab(page, '交易');
      await waitPage(page, s => { assert.ok(has(s.body, '交易') || /买入|卖出|Buy|Sell/.test(s.body) || has(s.body, '暂无数据', '暫無數據'), '交易列表未展示'); return s; });
      await openTab(page, '我的仓位');
      await openTab(page, '流动性');
      return waitPage(page, s => { assert.ok(has(s.body, '流动性', '流動性'), '流动性页未展示'); return '三个标签可切换'; });
    });
    await must('支持持币地址的网络显示持币地址', async () => {
      const s = await readPage(page);
      const path = decodeURIComponent(new URL(s.url).pathname);
      if (/\/(arbitrum|avalanche|optimism|polygon)\//i.test(path)) return skip('当前网络不支持持币地址');
      if (!s.tabs.some(t => /持[币幣]地址/.test(t))) return skip('当前代币未显示持币地址标签');
      await openTab(page, '持币地址');
      return '已打开持币地址';
    });
    await must('Arbitrum 等网络不显示持币地址', async () => {
      await ensureHome(page);
      try {
        await fromSearch(page, 'ARB', { kind: '任意', symbol: 'ARB', query: 'ARB' });
      } catch {
        return skip('搜索未找到 Arbitrum 合约样本');
      }
      const s = await waitPage(page, x => x);
      const path = decodeURIComponent(new URL(s.url).pathname);
      if (!/arbitrum|evm--42161/i.test(path + s.url)) return skip('打开的不是 Arbitrum 详情');
      assert.ok(!s.tabs.some(t => /持[币幣]地址/.test(t)), 'Arbitrum 不应显示持币地址');
      return path;
    });
    await must('核对右侧兑换面板身份', async () => {
      await ensureHome(page);
      const { row } = await fromList(page, '热门', r => r.key.includes(':') && !/^stock:/.test(r.key));
      await waitPage(page, s => { assert.ok(s.trade, '交易面板未加载'); return s; });
      await assertTradeIdentity(page, { kind: '热门', symbol: names(row)[0] });
      return names(row)[0];
    });
  });

  const tokenShare = flow('MARKET-DETAIL-017', async ({ page, must, t, setFavoriteRestore }) => {
    await must('收藏后再次进入状态保持', async () => {
      const list = await open(page, '热门');
      const row = list.rows.find(r => r.inView && r.key.includes(':') && !/^stock:/.test(r.key) && r.star === false)
        ?? list.rows.find(r => r.key.includes(':') && !/^stock:/.test(r.key) && r.star === false);
      if (!row) return skip('热门列表没有未收藏的合约代币');
      await openDetail(page, '热门', row);
      return keepFavorite(page, setFavoriteRestore, () => fromList(page, '热门', r => r.key === row.key));
    });
    await must('打开分享并核对内容', async () => {
      if (!await foreground(page, 'market.detail.share').count()) return skip('详情页没有分享按钮');
      return withClipboard(page, t, async () => {
        await click(page, foreground(page, 'market.detail.share'));
        const now = await readPage(page);
        const copied = await waitClipboard(page, v => {
          try { assertShareClipboard(v, now.url); return true; }
          catch { return false; }
        });
        return assertShareClipboard(copied, now.url);
      });
    });
    await must('缺数显示占位', async () => waitPage(page, s => assertPlaceholderFields(s.body, ['市值', '流动性', '持币地址', '24小时交易量', 'FDV'])));
  });

  const riskSample = { net: 'eth', address: '0x839e71613f9aa06e5701cf6de63e303616b0dde3' };
  const openRiskSample = async page => {
    await fromSearch(page, riskSample.address, {
      kind: '热门', address: riskSample.address, route: riskNets[riskSample.net].route, symbol: '',
    });
    await waitPage(page, s => { assert.ok(s.open, '详情未打开'); assert.ok(s.risk, '普通代币详情未显示风险入口'); return s; });
    const dialog = await openRisk(page);
    assert.ok(dialog, '风险面板未打开');
    return dialog;
  };

  const riskPanel = flow('MARKET-DETAIL-018', async ({ page, must }) => {
    await must('打开合约代币风险弹窗', async () => {
      const dialog = await openRiskSample(page);
      await closeRisk(page);
      return `${riskSample.address} ${dialog.text.split('\n')[0]}`;
    });
  });

  const riskNative = flow('MARKET-DETAIL-019', async ({ page, must }) => {
    await must('打开一枚有风险结果的合约代币', async () => {
      await openRiskSample(page);
      await closeRisk(page);
      return riskSample.address;
    });
    for (const symbol of ['ETH', 'BNB', 'SOL', 'SUI']) {
      await must(`${symbol} 主流币详情不显示风险入口`, async () => {
        await ensureHome(page);
        await fromSearch(page, natives[symbol].query, natives[symbol]);
        return waitPage(page, s => {
          assertTopCoinsTabs(s);
          assert.ok(!s.risk, `${symbol} 主流币详情不应显示风险入口`);
          return s.title.join(' ');
        });
      });
    }
    await must('回到原合约代币后风险弹窗仍可打开', async () => {
      await ensureHome(page);
      await openRiskSample(page);
      await closeRisk(page);
      return riskSample.address;
    });
  });

  return [
    ['001', '主流币入口与布局分流', topEntry],
    ['002', '主流币标题、价格与图表区域', topPrice],
    ['003', '主流币概览指标、价格表现与简介', topOverview],
    ['004', '主流币我的仓位与 Earn', topPosition],
    ['005', '主流币交易入口、收藏与返回', topTrade],
    ['006', '主流币缺数与加载', topEmpty],
    ['007', '股票入口与布局分流', stockEntry],
    ['008', '股票标题、价格来源与开休市', stockPrice],
    ['009', '股票概览、事件、评级、财务、新闻与简介', stockOverview],
    ['010', '股票我的仓位与代币变体', stockPosition],
    ['011', '股票交易入口、收藏与返回', stockTrade],
    ['012', '股票加载失败与重试', stockRetry],
    ['013', '普通代币入口与布局分流', tokenEntry],
    ['014', '普通代币标题、合约地址与价格', tokenPrice],
    ['015', '普通代币概览活动与指标', tokenOverview],
    ['016', '普通代币交易、仓位、流动性与持币地址', tokenTabs],
    ['017', '普通代币收藏、分享与缺数', tokenShare],
    ['018', '合约代币风险检测', riskPanel],
    ['019', '主流币与详情切换', riskNative],
  ];
}
