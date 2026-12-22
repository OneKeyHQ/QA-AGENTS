// Desktop Home UI only. The only allowed actions here are history/portfolio and refresh.
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { blocked, formatUnits, toUnits } from '../../../shared/transfer/cosmos/checks.mjs';

const chains = new Map(Object.entries({
  Akash:'akashnet-2', Cosmos:'cosmoshub-4', 'Cronos POS Chain':'crypto-org-chain-mainnet-1',
  'Fetch.ai':'fetchhub-4', Juno:'juno-1', Osmosis:'osmosis-1', 'Secret Network':'secret-4',
  Celestia:'celestia', 'Babylon Genesis':'bbn-1', Noble:'noble-1',
}));

// Home's TokenBalanceView uses formatBalance (4 places plus leading zeros
// below one). Do not silently equate a rounded display with base-unit evidence.
function parseBalance(raw, decimals) {
  if (!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?$/.test(raw) || /^\d+,\d{3}$/.test(raw))
    throw blocked('首页余额缺失、模糊或缩写，无法核对原币');
  const text = raw.replaceAll(',', '');
  let value;
  try { value = formatUnits(toUnits(text,decimals),decimals); }
  catch { throw blocked('首页余额与币种精度不符'); }
  const places = text.split('.')[1]?.length || 0;
  const zeros = text.match(/^0\.(0*)/)?.[1].length || 0;
  return { value, exact: value === '0' || Math.max(4 + zeros, places) >= decimals };
}

// Sent to Playwright, so these helpers must be self-contained.
function homeView({network,accountName,ids,mode}) {
  const shown = el => {
    const box = el.getBoundingClientRect();
    return box.width && box.height && box.bottom>0 && box.right>0 && !(box.left>=innerWidth) &&
      !el.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(el).visibility!=='hidden';
  };
  const visible = selector => [...document.querySelectorAll(selector)].filter(shown);
  const text = el => (el?.innerText ?? el?.textContent ?? '').trim();
  const matches = (selector,expected) => {
    const found = visible(selector);
    return found.length === 1 && text(found[0]) === expected;
  };
  if (visible('[data-testid="APP-Modal-Screen"],[role="dialog"],[role="alertdialog"],input[type="password"]').length)
    return {error:'首页出现意外弹窗或残留发送页面'};
  if (!matches('[data-testid="AccountSelectorTriggerBase"] [data-testid="account-name"]',accountName) ||
      !matches('[data-testid="account-network-trigger-button-text"]',network) ||
      visible('[data-testid="home-send-button"]').length!==1)
    return {error:'未能核对当前首页账户、网络或发送入口'};
  if (mode==='home') return true;
  if (mode==='history') {
    if (visible('[data-testid="history-pagination-retry"]').length)
      return {error:'历史列表读取不完整'};
    const items = visible('[data-testid="tx-action-common-list-view"]');
    const empty = visible('[data-testid="Wallet-No-History-Empty"]');
    // A virtualized list scrolled away from its first entry cannot establish
    // the absence of a new outgoing transfer.
    for (let el=(items[0] || empty[0])?.parentElement;el;el=el.parentElement) {
      if (el.scrollTop>0 && /scroll|auto/.test(getComputedStyle(el).overflowY))
        return {error:'历史列表未停在顶部，不能排除新增转出'};
    }
    const rows = items.map(text);
    if (empty.length === 1 && !rows.length && text(empty[0])) return [];
    if (!empty.length && rows.length && rows.every(Boolean)) return rows;
    return null;
  }
  // TokenListItem: symbol and price in the left column, quantity then fiat
  // in the next column. Never fall back to a numeric substring of the row.
  const amounts = {};
  for (const [symbol,id] of Object.entries(ids)) {
    const rows = visible('[data-testid="'+id+'"]');
    if (!rows.length) return null;
    const cell = rows[0].children[1]?.firstElementChild;
    if (rows.length !== 1 || !cell || !shown(cell) ||
        ![...rows[0].children[0].querySelectorAll('span')].some(el=>shown(el) && text(el)===symbol))
      return {error:'首页原币资产行不唯一或缺失余额'};
    amounts[symbol] = text(cell);
  }
  return amounts;
}

function observeMessages() {
  const notices = '[data-testid="onekey-toast-messages"],[role="status"],[role="alert"],[data-sonner-toast]';
  const unsafe = 'input[type="password"],[role="alertdialog"],[data-testid="password-input"],[data-testid="verifying-password"],[data-testid="dialog-confirm-btn"]';
  let reason;
  function inspect(node,source) {
    const el = node.nodeType===1 ? node : node.parentElement;
    if (el?.matches(unsafe) || el?.querySelector(unsafe)) reason ||= '检测到意外授权或解锁弹窗';
    const toasts = el?.closest(notices) || source?.closest?.(notices)
      ? [node] : [...(el?.querySelectorAll(notices) || [])];
    for (const toast of toasts) {
      const message = toast.textContent || '';
      if (/交易已(?:提交|发送|發送|广播|廣播)|(?:发送|發送|转账|轉帳)成功|transaction (?:submitted|sent|broadcast|successful)|sent successfully/i.test(message))
        reason = '检测到交易提交提示';
      if (/刷新失败|刷新失敗|加载失败|failed to (?:load|refresh)|network error|网络错误/i.test(message))
        reason ||= '刷新失败，缺少可核对的历史与余额';
    }
  }
  inspect(document.body);
  function collect(records) {
    for (const record of records) {
      if (record.type==='characterData') inspect(record.target);
      for (const node of record.addedNodes) inspect(node,record.target);
    }
  }
  const observer = new MutationObserver(collect);
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  // A check may run in the same turn as an overlay that was added and
  // removed. Flush queued records before the next action can be authorized.
  return {read:()=>{collect(observer.takeRecords());return reason;},close:()=>observer.disconnect()};
}

export function parseMemory(stdout,expected) {
  const match = /^(\d+)[ \t]+([^\n\r]+)$/.exec(stdout.trim());
  const bytes = Number(match?.[1])*1024;
  if (!/^\/(?:[^\r\n]+\/)?OneKey\.app\/Contents\/MacOS\/OneKey$/.test(expected) ||
      match?.[2]!==expected || !Number.isSafeInteger(bytes) || bytes<=0)
    throw blocked('无法核对 OneKey Desktop 主进程和 RSS');
  return bytes;
}

export function createAudit(page, options) {
  if (!chains.has(options.network)) throw blocked('缺少首页资产、网络或账户配置');
  return createHomeAudit(page,options,'cosmos--'+chains.get(options.network));
}

export function createHomeAudit(page,{
  guard,stop,token,network,accountName,feeToken=token,
  decimals=token==='CRO'?8:token==='FET'?18:6,feeDecimals=feeToken===token?decimals:6,
}, networkId) {
  const precision = {[token]:decimals,[feeToken]:feeDecimals};
  if (!/^(cosmos|evm|tron)--[a-z0-9-]+$/.test(networkId) || !accountName || ![token,feeToken].every(s=>/^[A-Z][A-Z0-9]{0,14}$/.test(s)))
    throw blocked('缺少首页资产、网络或账户配置');
  const ids = Object.fromEntries(Object.keys(precision).map(s=>[s,'home-token-item-'+networkId+'-'+s]));
  let watcher, interruption, before;
  let historyOpen = false;
  let closed = false;
  let waitingForUser = false;
  const onPopup = () => { interruption = '检测到意外弹窗'; };
  const onDialog = dialog => {
    onPopup();
    // Dismiss only a native JS alert. No answers to confirmations/prompts,
    // no typing or interaction with wallet overlays.
    if (dialog.type()==='alert') void dialog.dismiss().catch(()=>{});
    else waitingForUser=true;
  };
  const onNavigation = frame => {
    if (frame===page.mainFrame()) interruption='检测到主页面跳转';
  };
  async function check() {
    stop();
    if (closed) return;
    if (interruption) throw blocked(interruption);
    if (watcher) {
      const error = await watcher.evaluate(w=>w.read()).catch(()=> '审计中断，页面可能发生跳转');
      if (error?.includes('提交')) throw new Error(error);
      if (error) throw blocked(error);
    }
  }
  async function read(mode) {
    if (closed) throw blocked('首页审计已关闭');
    await check();
    await guard();
    const result = await page.evaluate(homeView,{mode,network,accountName,ids})
      .catch(()=>{throw blocked('无法核对首页界面');});
    if (result?.error) throw blocked(result.error);
    return result;
  }
  async function readBalances() {
    const data = await read('balances');
    if (!data) throw blocked('首页缺少转出币或手续费币余额');
    const balances={},exact={};
    for (const [s,d] of Object.entries(precision))
      ({value:balances[s],exact:exact[s]} = parseBalance(data[s],d));
    return {balances,exact};
  }
  async function wait(probe,reason,timeout=8000) {
    const until = Date.now()+timeout;
    do {
      await check();
      const result = await probe();
      if (result) return result;
      await delay(60);
    } while (Date.now()<until);
    throw blocked(reason);
  }
  async function click(id) {
    await read('home');
    const button=page.locator('[data-testid="'+id+'"]:visible');
    if (await button.count()!==1) throw blocked('首页页签或刷新按钮不唯一');
    await check();
    stop();
    await button.click({timeout:1800}).catch(()=>{throw blocked('未能安全操作首页页签或刷新按钮');});
    return button;
  }
  async function refresh() {
    const button=await click('wallet-refresh-manually');
    const enabled=()=>button.isEnabled({timeout:800}).catch(()=>{throw blocked('刷新状态不可读');});
    const busy=()=>enabled().then(value=>!value);
    if (!await busy()) await wait(busy,'缺少刷新已开始的证据',1200);
    await wait(enabled,'首页未完成刷新');
  }
  async function restore() {
    if (!historyOpen) return;
    await click('home-tab-portfolio');
    historyOpen=false;
    await wait(()=>read('balances'),'未回到原账户资产页');
  }
  async function snapshot() {
    await wait(()=>read('balances'),'未看到当前网络的转出币或手续费币资产行');
    const initial=await readBalances();
    let history;
    try {
      await click('home-tab-history');
      historyOpen=true;
      await wait(()=>read('history'),'未看到历史记录或明确空态');
      await refresh();
      history=await wait(()=>read('history'),'刷新后缺少历史证据');
      await delay(80);
      if (JSON.stringify(history)!==JSON.stringify(await read('history')))
        throw blocked('首页历史记录仍在更新');
    } finally {
      await restore();
    }
    await refresh();
    const amounts=await readBalances();
    await check();
    return {history,amounts,initial};
  }
  async function begin() {
    if (closed) throw blocked('首页审计已关闭');
    if (before) throw blocked('上一轮首页审计尚未结束');
    stop();
    if (!watcher) {
      watcher=await page.evaluateHandle(observeMessages);
      page.on('popup',onPopup);
      page.on('dialog',onDialog);
      page.on('framenavigated',onNavigation);
    }
    before=await snapshot();
    return structuredClone(before.amounts);
  }
  async function end() {
    if (!before) throw blocked('缺少本轮首页基线');
    const after=await snapshot();
    if (JSON.stringify(before.history)!==JSON.stringify(after.history)) {
      // Price or relative time on an existing row may also have moved.
      // Count only newly evidenced outflows as failures. Block other diffs.
      const outgoing = tx => /\b(?:sent|send)\b|发送|發送|转出|轉出|(?:^|\s)[-−]\s*\d/i.test(tx);
      if (after.history.filter(outgoing).length>before.history.filter(outgoing).length)
        throw new Error('历史列表出现新的转出记录');
      throw blocked('历史列表发生变化，无法排除新增转出');
    }
    for (const s of Object.keys(precision)) {
      if (before.amounts.balances[s]!==after.amounts.balances[s]) throw new Error(s+' 首页余额发生变化');
      if (after.initial.balances[s]!==after.amounts.balances[s]) throw blocked('回到首页后余额仍在变化，证据不足');
    }
    before=undefined;
    return after.amounts;
  }
  async function memory() {
    await check();
    const {COSMOS_PREVIEW_PID:pid,ONEKEY_BIN:expected}=process.env;
    if (process.platform!=='darwin' || !/^[1-9]\d{0,8}$/.test(pid) || !expected)
      throw blocked('须指定本批 Desktop 主进程 COSMOS_PREVIEW_PID 和 ONEKEY_BIN');
    let stdout;
    try {
      ({stdout}=await promisify(execFile)('/bin/ps',['-ww','-p',pid,'-o','rss=','-o','comm='],{timeout:1500,maxBuffer:4096}));
    } catch { throw blocked('无法读取指定 Desktop 主进程 RSS'); }
    return parseMemory(stdout,expected);
  }
  async function close() {
    if (closed) return;
    try {
      if (historyOpen) await restore();
    } finally {
      closed=true;
      page.off('popup',onPopup);
      page.off('dialog',onDialog);
      page.off('framenavigated',onNavigation);
      if (watcher) {
        const handle=watcher;
        watcher=undefined;
        const cleanup=handle.evaluate(w=>w.close()).catch(()=>{})
          .then(()=>handle.dispose()).catch(()=>{});
        // A native confirm or prompt pauses the renderer. Queue disconnection
        // for when the user resumes it, without responding on their behalf.
        if (!waitingForUser) await cleanup;
      }
    }
  }
  return {begin,end,readBalances,memory,check,close};
}
