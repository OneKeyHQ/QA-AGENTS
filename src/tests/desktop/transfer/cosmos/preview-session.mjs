// Binds one row to an already selected, unlocked Desktop page. No session
// creation, account switching, credential access, clipboard or submission.
import {setTimeout as delay} from 'node:timers/promises';
import {blocked, toUnits} from '../../../shared/transfer/cosmos/checks.mjs';
import {chapters, checkReference} from './preview-chapters.mjs';
import {createCosmosPreviewDriver} from './preview-ui.mjs';
import {createFields} from './preview-fields.mjs';
import {createAudit} from './preview-audit.mjs';

const networks=new Set(chapters.flatMap(c=>c.rows.map(r=>r.network)));

function referenceTable(raw=process.env.COSMOS_PREVIEW_DATA) {
  try {
    return JSON.parse(raw||'{}');
  } catch { throw blocked('COSMOS_PREVIEW_DATA 须为有效 JSON'); }
}

function checkedReference(spec,data) {
  const key=spec.network+'/'+spec.token;
  const config=data?.[key];
  if (!config) throw blocked('缺少本轮已核实的 '+key+' 参考数据');
  checkReference(spec,config);
  return config;
}

export function references(spec,raw) {
  return checkedReference(spec,referenceTable(raw));
}

export function selectedLines(chapter,raw=process.env.COSMOS_PREVIEW_LINES) {
  if (raw===undefined) return;
  const lines=raw.split(',').map(s=>s.trim());
  if(new Set(lines).size!==lines.length || !lines.every(key=>chapter.rows.some(r=>'L'+r.line===key)))
    throw blocked('COSMOS_PREVIEW_LINES 只能指定本章节不重复的评审稿行号');
  return lines;
}

// A selector is owned only after our own network trigger click. Do not use
// fuzzy search results, Escape, a back button on an unknown modal or a retry.
export function networkSession(page,ui,stop,target) {
  let original, selecting=false;
  const opts={timeout:3500};
  const modal=page.locator('[data-testid="APP-Modal-Screen"]:visible');
  const search=modal.locator('input[data-testid*="chain-selector"]:visible,[data-testid="chain-selector-search-bar"] input:visible');
  async function action(locator,fn) {
    await locator.waitFor({state:'visible',...opts});
    await ui.guard();
    if(await locator.count()!==1) throw blocked('网络选择器控件不唯一');
    stop();
    await fn();
  }
  async function change(name) {
    const trigger=page.locator('[data-testid="account-network-trigger-button"]:visible');
    await action(trigger,()=>trigger.click(opts));
    selecting=true;
    await action(search,()=>search.selectText(opts));
    await action(search,()=>search.press('Backspace',opts));
    await action(search,()=>search.pressSequentially(name,{delay:30,...opts}));
    if(await search.inputValue(opts)!==name) throw blocked('网络搜索条件不一致');
    const item=modal.getByText(name,{exact:true});
    await action(item,async()=>{
      if(await search.count()!==1) throw blocked('已离开网络选择器');
      stop();
      await item.click(opts);
    });
    await modal.waitFor({state:'hidden',...opts});
    selecting=false;
    const end=Date.now()+4000;
    do {
      const visible=await ui.identity();
      if(visible===name) return;
      if(visible!==target && visible!==original) throw blocked('切换期间网络变化');
      await delay(100);
    } while(Date.now()<end);
    throw blocked('未能核实目标网络');
  }
  async function prepare() {
    const current=await ui.identity();
    if(!networks.has(current) || !networks.has(target)) throw blocked('开始时需在本批 Cosmos 系单网络首页');
    original=current;
    if(current!==target) await change(target);
  }
  async function restoreNetwork() {
    if (!original) return;
    if (selecting && await modal.count()) {
      await ui.guard();
      if (await search.count()!==1) throw blocked('无法辨认本次网络选择器，停止恢复');
      const close=modal.locator('[data-testid="nav-header-close"]:visible');
      await action(close,()=>close.click(opts));
      await modal.waitFor({state:'hidden',...opts});
    }
    const current=await ui.identity();
    if(current!==original) {
      if(current!==target) throw blocked('检测到第三个网络，停止恢复');
      await change(original);
    }
    if(await ui.identity()!==original) throw blocked('无法恢复原网络或付款账户');
  }
  return {prepare,restoreNetwork};
}

export async function waitForSnapshot(ui,audit,config,stop,expected,timeout=10000) {
  const end=Date.now()+timeout;
  const {feeToken,feeDecimals}=config;
  do {
    stop();
    await ui.home();
    const {balances,exact}=await audit.readBalances();
    if(!exact[feeToken]) throw blocked('快照费用余额显示精度不足');
    if(toUnits(balances[feeToken],feeDecimals)===expected) return '已回读同一账户的下一组余额';
    if(Date.now()>=end) break;
    await delay(250);
  } while(Date.now()<end);
  throw blocked('未观察到同一账户的下一份预置余额快照');
}

export function createChapterSession(page,accounts,spec,stop,raw) {
  const data=referenceTable(raw);
  const config=checkedReference(spec,data);
  const nativeConfig=spec.line===33?data['Osmosis/OSMO']:undefined;
  const {feeToken,decimals,feeDecimals}=config;
  const ui=createCosmosPreviewDriver(page,accounts,stop,{...spec,feeToken,check:()=>audit.check()});
  const audit=createAudit(page,{guard:ui.guard,stop,network:spec.network,token:spec.token,
    accountName:accounts.primary.accountName,feeToken,decimals,feeDecimals});
  const fields=createFields(page,{guard:ui.guard,stop});
  return {ui,audit,fields,config,nativeConfig,now:()=>performance.now(),
    ...networkSession(page,ui,stop,spec.network),
    waitSnapshot:expected=>waitForSnapshot(ui,audit,config,stop,expected)};
}
