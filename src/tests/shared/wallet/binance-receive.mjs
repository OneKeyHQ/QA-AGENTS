// Wallet §7.2. A row press can create an address or a Binance pre-order.
// The live runner cannot press a token, choose a chain or submit a transaction.
import { readFileSync } from 'node:fs';
import { networks as walletNetworks } from '../../api/modules/wallet-networks.mjs';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import { sleep } from '../../helpers/constants.mjs';
import { mustStopAfterResult } from '../../helpers/execution-policy.mjs';

const { elements } = JSON.parse(readFileSync(new URL('../../../../shared/ui-semantic-map.json', import.meta.url)));
const selector = key => elements[key].primary;
const ui = {
  modal: selector('global.modal.container'),
  header: selector('wallet.home.header'),
  receive: selector('wallet.home-receive-button'),
  account: selector('wallet.account.selector.name'),
  accountTrigger: selector('wallet.account.selector.trigger'),
  all: selector('wallet.account.all_networks_manager_trigger'),
  network: selector('wallet.network.selector.trigger'),
  label: selector('wallet.network.selector.text'),
  exchanges: selector('wallet.receive-exchange-list'),
  exchange: selector('wallet.receive-exchange-item'),
  list: selector('wallet.asset-selector-token-list'),
  networks: ['wallet.asset-selector-aggregate-token-list', 'wallet.asset-selector-aggregate-token-list-item'].map(selector).join(','),
  prefix: elements['wallet.asset-selector-token-item'].source_testid + '-',
  search: selector('wallet.home.search'),
  empty: selector('wallet.token-selector-search-empty'),
  error: ['wallet.token-selector-search-error', 'wallet.token-selector-search-retry'].map(selector).join(','),
  back: selector('global.nav.back'),
  close: [selector('global.nav.close'), selector('global.page-close-trigger')].join(','),
  unsafe: ['global.unlock-screen', 'security.password.input', 'browser.dapp-connection-request-layout',
    'wallet.signature-confirm-btn', 'global.one-key-auth-handle-confirm-btn'].map(selector)
    .concat('input[type=password]', '[data-testid^="sig-confirm-"]').join(','),
};

// Scope every action to the same visible screen as its guard. Never clear an
// unknown modal or use the document as a fallback for a missing exchange.
function inspect({ ui, action, initial }) {
  const shown = (root, selector) => [...root.querySelectorAll(selector)].filter(el => {
    const r = el.getBoundingClientRect();
    return r.width && r.height && !el.closest('[hidden],[aria-hidden="true"]') &&
      getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity !== '0';
  });
  function click(nodes) {
    const [target] = nodes;
    if (nodes.length !== 1 || target.closest('[disabled],[aria-disabled=true]')) throw Error('目标不可操作或不唯一');
    if (target.closest(ui.modal)) target.scrollIntoView?.({ block: 'nearest' });
    const r = target.getBoundingClientRect();
    if (document.elementFromPoint && !target.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) {
      throw Error('目标被遮挡');
    }
    target.click();
  }
  const modals = shown(document, ui.modal);
  if (shown(document, ui.unsafe).length || modals.length > 1) throw Error('锁屏、授权、密码或多层弹窗，停止操作');
  if (!modals.length) {
    if (action && action !== 'receive') throw Error('接收弹窗已退出');
    const headers = shown(document, ui.header);
    if (headers.length !== 1) return { screen: 'outside' };
    const [header] = headers;
    const buttons = shown(header, ui.receive);
    const receive = buttons.length ? buttons : shown(header, 'button').filter(b => /^(接收|Receive)$/i.test(b.textContent.trim()));
    const triggers = shown(document, ui.network + ',' + ui.all);
    const accounts = shown(document, ui.account);
    if (receive.length !== 1 || triggers.length !== 1 || accounts.length > 1) return { screen: 'unknown' };
    const [trigger] = triggers;
    const label = trigger.getAttribute('aria-label')?.trim() || shown(trigger, ui.label)[0]?.textContent?.trim();
    const all = trigger.matches(ui.all) || /^(所有網絡|所有網路|所有网络|投资组合|Portfolio|All Networks)$/i.test(label);
    if (!all && !label) return { screen: 'unknown' };
    // Horizontal headers combine wallet and account. Vertical headers render them as siblings.
    const name = accounts[0]?.innerText.trim();
    const headerText = accounts[0]?.closest(ui.accountTrigger)?.innerText.trim();
    const account = name && headerText && (headerText !== name || name.includes(' / '))
      ? JSON.stringify([headerText, name]) : undefined;
    const context = { screen: 'home', all, label: label || '', account };
    if (action) {
      if (initial?.all !== all || initial.account !== account || initial.label !== context.label) throw Error('钱包上下文已改变');
      click(receive);
    }
    return context;
  }

  const [modal] = modals;
  const lists = shown(modal, ui.list);
  const exchanges = shown(modal, ui.exchanges);
  const network = shown(modal, ui.networks).length > 0;
  const inputs = shown(modal, 'input' + ui.search + ',' + ui.search + ' input');
  if (network || lists.length > 1 || (lists.length && exchanges.length)) throw Error('选币前出现选链页或多个活动页面');
  const error = !!shown(modal, ui.error).length;
  const empty = !!shown(modal, ui.empty).length;
  if (lists.length === 1 || (inputs.length === 1 && (error || empty))) {
    if (action === 'back') click(shown(modal, ui.back));
    else if (action) throw Error('选币页只允许返回');
    const rows = shown(modal, '[data-testid^="' + ui.prefix + '"]').map(el => ({
      key: el.dataset.testid.slice(ui.prefix.length), text: el.innerText.trim(),
    }));
    return { screen: 'tokens', rows, query: inputs.length === 1 ? inputs[0].value : null,
      empty, error,
      busy: !!shown(modal, '[aria-busy="true"],[role="progressbar"]').length };
  }
  if (exchanges.length === 1 && !inputs.length) {
    const binance = shown(exchanges[0], ui.exchange).filter(el => el.textContent.trim() === 'Binance');
    if (action === 'binance') click(binance);
    else if (action === 'close') click(shown(modal, ui.close));
    else if (action) throw Error('接收入口已改变');
    return { screen: 'receive', ready: binance.length === 1 };
  }
  if (action) throw Error('无法确认当前弹窗，停止操作');
  return { screen: 'otherModal' };
}

async function until(read, match, message) {
  for (let attempt = 0; attempt < 32; attempt++) {
    const state = await read();
    if (match(state)) return state;
    await sleep(200);
  }
  throw Error(message);
}

async function search(page, read, term, match) {
  const before = await read();
  if (before.screen !== 'tokens' || before.query == null || before.error) throw Error('缺少可用的选币搜索框');
  const input = page.locator(ui.modal + ':visible :is(input' + ui.search + ',' + ui.search + ' input):visible');
  const options = { timeout: 2000 };
  if (before.query) {
    await input.evaluate(el => el.select(), undefined, options);
    await input.press('Backspace', options);
  }
  if (term) await input.pressSequentially(term, { ...options, delay: 40 });
  let stable = 0;
  return until(read, state => {
    if (state.screen !== 'tokens' || state.error) throw Error('搜索出错或已离开选币页');
    // Wait through the selector debounce, including All Networks remote search.
    const ready = state.query === term && !state.busy && match(state);
    stable = ready ? stable + 1 : 0;
    return stable >= 7;
  }, term ? '搜索结果与当前输入不符，或缺少明确空态' : '清空搜索后未恢复原列表');
}

// Only observe requests begun during this click. Background/cache hits are
// common, so absence of an independent catalog is never proof of support.
function watchCatalog(page) {
  let catalog, problem, preOrder = false, requests = 0;
  const onRequest = async request => {
    const path = new URL(request.url()).pathname;
    if (path === '/wallet/v1/exchange/binance/pre-order') preOrder = true;
    if (path !== '/wallet/v1/exchange/binance/supported-assets' || request.method() !== 'GET') return;
    if (++requests > 1) return;
    try {
      const response = await request.response();
      if (!response?.ok()) throw Error();
      const body = await response.json();
      if ((body.code != null && body.code !== 0) || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw Error();
      catalog = body.data;
    } catch {
      problem = 'Binance 支持清单请求失败或响应无效';
    }
  };
  page.on('request', onRequest);
  return {
    stop: () => page.off('request', onRequest),
    check() {
      if (preOrder) throw Error('只读检查中出现预订单请求');
      if (problem) throw Error(problem);
    },
    assertReadOnly() { if (preOrder) throw Error('只读检查中出现预订单请求，停止后续用例'); },
    catalog: () => requests === 1 ? catalog : undefined,
  };
}

function parseRow({ key, text }) {
  // Match a displayed ticker suffix rather than splitting hyphenated chain IDs.
  const ticker = text.split(/\s/)[0];
  const suffix = ticker && key.endsWith('-' + ticker) ? ticker : key.slice(key.lastIndexOf('-') + 1);
  const networkId = key.slice(0, -suffix.length - 1);
  if (!suffix || !text || !/^\w+--.+$/.test(networkId)) throw Error('选币行缺少可辨认的网络或币种');
  return { networkId, symbol: suffix.toUpperCase(), aggregate: networkId === 'aggregate--0' };
}

function withdrawable(assets, networkId, symbol) {
  return assets[networkId]?.[symbol]?.withdrawEnable === true;
}

// Only for isolated selector observations. This has no Page or wallet access
// and cannot promote a live, read-only result to a completed withdrawal.
function verifySelection(all, { token, assets, owned = [], global = [], values = {} }, observed) {
  const symbol = (token.commonSymbol ?? token.symbol)?.toUpperCase();
  if (!symbol || !assets) throw Error('缺少币种或可提现清单');
  let direct = token.networkId;
  if (token.isAggregateToken) {
    if (!all) throw Error('单网络不应出现聚合资产');
    const ids = [...new Set([...owned, ...global].map(t => t.networkId).filter(Boolean))];
    if (!ids.length) throw Error('缺少聚合成员');
    const positive = owned.filter(t => Number(values[t.$key]?.fiatValue) > 0);
    if (ids.length === 1) direct = ids[0];
    else if (owned.length > 1 && !global.length && positive.length === 1) direct = positive[0].networkId;
    else {
      // Decide whether the picker is required before filtering its rows.
      const eligible = ids.filter(id => withdrawable(assets, id, symbol));
      const rows = observed.networks;
      if (observed.networkId || !Array.isArray(rows) || rows.length !== eligible.length ||
          eligible.some(id => !rows.includes(id))) throw Error('选链页缺失或可提现网络集合不符');
      return 'networks';
    }
  }
  if (!direct || !withdrawable(assets, direct, symbol) || observed.networks != null ||
      observed.networkId !== direct) throw Error('直选网络错误、停提或出现多余选链页');
  return 'direct';
}

function selectedNetwork(home) {
  if (home.all) return undefined;
  const matches = walletNetworks.filter(n => n.name.toLowerCase() === home.label.toLowerCase());
  return matches.length === 1 ? matches[0].networkId : undefined;
}

function checkRows(rows, home, assets) {
  const networks = new Set();
  const expected = selectedNetwork(home);
  let unresolved = false;
  for (const row of rows) {
    const { networkId, symbol, aggregate } = parseRow(row);
    networks.add(networkId);
    if (!home.all && (aggregate || networks.size > 1 || (expected && expected !== networkId))) {
      throw Error('单网络出现聚合币或跨网络行');
    }
    if (!assets) continue;
    // The DOM key contains symbol, not necessarily the exchange commonSymbol.
    if (!Object.values(assets).some(tokens => Object.hasOwn(tokens ?? {}, symbol))) {
      unresolved = true;
      continue;
    }
    const allowed = aggregate ? Object.keys(assets).some(id => withdrawable(assets, id, symbol))
      : withdrawable(assets, networkId, symbol);
    if (!allowed) throw Error('列表出现不在 Binance 可提现清单中的币种或网络');
  }
  return !unresolved;
}

export function binanceReceiveCase({ prefix, namePrefix, goToWallet, openReceive, number }) {
  const id = prefix + '-' + number;
  const all = number === '005';
  const mode = all ? '所有网络' : '单网络';
  return {
    id, name: namePrefix + 'Binance ' + mode + '选币与搜索（只读）',
    verifySelection: (input, observed) => verifySelection(all, input, observed),
    covers: all ? ['§2.1 先选币的实现与原稿顺序有差异', '§2.1.3/6/7 可见列表、匹配与空态']
      : ['§2.2.1/3 直接进入选币、可见列表和搜索'],
    async fn(page) {
      const t = createStepTracker(id);
      if (prefix.startsWith('WEB-')) {
        t.skip('接收入口', 'Web 无本地钱包');
        return t.result();
      }
      let home, observer, opened = false;
      const read = action => page.evaluate(inspect, { ui, action, initial: home });
      const readTokens = () => {
        observer.check();
        return read();
      };
      const step = (name, fn) => safeStep(page, t, name, fn);
      async function run() {
        if (!await step('核对钱包和当前网络模式', async () => {
          home = await read();
          if (!['home', 'outside', 'unknown'].includes(home.screen)) throw Error('已有其他弹窗');
          if (home.screen === 'outside') {
            await goToWallet(page);
            home = await read();
          }
          if (home.screen !== 'home' || home.all !== all) return 'SKIP: 需预先选择' + mode + '，不自动切换网络';
          if (!home.account) return 'SKIP: 无法同时核对钱包与账户，未打开接收';
          return mode;
        }) || t.steps.at(-1).status !== 'passed') return;
        if (!await step('打开接收并定位唯一 Binance 入口', async () => {
          opened = true;
          if (openReceive) await openReceive(page);
          else await read('receive');
          await until(read, s => s.screen === 'receive' && s.ready, '未找到唯一 Binance 入口');
        })) return;
        let original, probe, matches;
        if (!await step('Binance 首屏为选币列表', async () => {
          observer = watchCatalog(page);
          await read('binance');
          original = await until(readTokens, s => {
            if (s.error) throw Error('选币页加载失败');
            return s.screen === 'tokens' && !s.busy && !s.empty && s.rows.length;
          }, '未进入有可见代币的选币页');
          if (original.query !== '') throw Error('搜索框缺失、重复或已有内容');
          checkRows(original.rows, home);
          probe = original.rows.map(parseRow).find(r => /^[A-Z0-9]{2,12}$/.test(r.symbol))?.symbol;
          if (!probe) throw Error('没有可核对的代币符号');
          return original.rows.length + ' 个可见币种行';
        })) return;
        if (all) t.skip('原手工稿 §2.1 先选链', '当前先选币，保留验收差异');
        if (!await step('不存在的代币返回明确空态且无残留行', async () => {
          await search(page, readTokens, 'ZZZZNOTEXIST99', s => s.empty && !s.rows.length);
        })) return;
        if (!await step('搜索已展示的币种，只保留匹配行', async () => {
          matches = await search(page, readTokens, probe, s => !s.empty && s.rows.length &&
            s.rows.every(r => parseRow(r).symbol.includes(probe) || r.text.split('\n').slice(0, 2).some(v => v.toUpperCase().includes(probe))) &&
            s.rows.some(r => original.rows.some(o => o.key === r.key && parseRow(o).symbol === probe)));
          return matches.rows.length + ' 个匹配行';
        })) return;
        if (!await step('清空搜索并核对原可见币种', async () => {
          const keys = rows => rows.map(r => r.key).sort().join('\n');
          const baseline = keys(original.rows);
          await search(page, readTokens, '', s => !s.empty && keys(s.rows) === baseline);
        })) return;
        if (!await step('对照本次 Binance 可提现清单', async () => {
          observer.check();
          const assets = observer.catalog();
          const resolved = checkRows([...original.rows, ...matches.rows], home, assets);
          if (!assets) return 'SKIP: 缓存或后台响应不可见，缺少本次独立支持清单';
          if (!home.all && !selectedNetwork(home)) return 'SKIP: 无法唯一识别首页网络名称，未核实可提现网络';
          if (!resolved) return 'SKIP: 无法由可见币种唯一核对 commonSymbol，需独立币种映射';
          return '已逐行核对可见候选，聚合行不证明最终网络可提现';
        })) return;
        t.skip('选币、条件选链及预订单', '只读止于点击代币前，选择可能创建地址或预订单');
        t.skip('外部页面、币种代入及提币结果', '需要各自的外部证据，弹窗回退不计成功');
      }
      try {
        await run();
      } finally {
        if (opened) await step('恢复钱包首页并核对原网络和账户', async () => {
          let current = await read();
          if (current.screen === 'tokens') {
            await read('back');
            current = await until(read, s => s.screen === 'receive' || s.screen === 'home', '选币页未退出');
          }
          if (current.screen === 'receive') {
            await read('close');
            current = await until(read, s => s.screen === 'home', '接收弹窗未关闭');
          }
          if (current.screen !== 'home' || current.all !== home.all || current.label !== home.label ||
              current.account !== home.account) throw Error('未恢复原钱包上下文，停止后续用例');
          observer?.assertReadOnly();
        });
        observer?.stop();
      }
      const result = t.result();
      return { ...result, fatalRestore: mustStopAfterResult(result) || result.steps[0]?.status === 'failed' };
    },
  };
}
