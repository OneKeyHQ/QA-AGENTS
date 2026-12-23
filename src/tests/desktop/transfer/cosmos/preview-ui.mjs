// Only passive reads in this part of the adapter. No dependency on a live wallet.
import { setTimeout as delay } from 'node:timers/promises';
import { blocked } from '../../../shared/transfer/cosmos/checks.mjs';
import { signatureSnapshot } from './preview-signature.mjs';

async function until(probe, reason, stop, timeout = 8500) {
  const end = Date.now() + timeout;
  do {
    stop();
    const result = await probe();
    if (result) return result;
    if (Date.now() >= end) break;
    await delay(100);
  } while (Date.now() < end);
  throw blocked(reason);
}

// Transfer amount, addresses and fee live in three distinct App components.
// Scope by the active modal and by fields, not numbers elsewhere on the page.
function previewSnapshot() {
  const shown = el => {
    const r = el.getBoundingClientRect();
    return r.width && r.height && r.bottom > 0 && r.right > 0 &&
      !el.closest('[hidden], [aria-hidden="true"]') && getComputedStyle(el).visibility !== 'hidden';
  };
  const many = (scope, selector) => [...scope.querySelectorAll(selector)].filter(shown);
  const one = (scope, selector) => {
    const nodes = many(scope, selector);
    return nodes.length === 1 ? nodes[0] : null;
  };
  const text = el => (el?.innerText ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (many(document, 'input[type="password"],[data-testid="password-input"],[data-testid="verifying-password"],[role="alertdialog"],[role="dialog"],[data-testid="dialog-confirm-btn"],[data-testid="dialog-header-close"],[data-testid="dialog-bounded-close"]').length)
    return {unsafe: true};
  const modal = one(document, '[data-testid="APP-Modal-Screen"]');
  if (modal && many(modal,'[data-testid="sig-confirm-tx-risk-checkbox"]').length) return {unsafe:true};
  if (modal && many(modal,'[data-testid="sig-confirm-tx-details"],[data-testid="sig-confirm-tx-actions"]').length)
    return {signature:true};
  const tx = modal && one(modal, '[data-testid="tx-confirmation-body"]');
  if (!tx) return null;
  const amount = one(tx, '[data-testid="transfer-tx-amount"]');
  const details = one(tx, '[data-testid="transfer-tx-action"]');
  const fee = one(modal, '[data-testid="send-fee-container"]');
  const confirm = one(modal, '[data-testid="send-confirm-button"],[data-testid="page-footer-confirm"]');
  if (!amount || !details || !fee || !confirm) return null;
  if (confirm.dataset.testid === 'page-footer-confirm' && !/^(Confirm|确认|確認)$/i.test(text(confirm))) return null;
  const rows = [...details.children].filter(shown);
  const labels = label => {
    const row = rows.find(r => label.test(text(r.children[0])));
    if (!row?.children[1]) return [];
    return many(row.children[1],'span').filter(node => !node.children.length).map(text).filter(Boolean).slice(1);
  };
  const get = label => {
    const matching = rows.filter(row => label.test(text(row.children[0])));
    if (matching.length !== 1 || !matching[0].children[1]) return '';
    const value = matching[0].children[1];
    const leaf = many(value, 'span').find(el => !el.children.length && text(el));
    return text(leaf || value);
  };
  // TxFeeContainer lays out the level above the quote. Read the entire
  // quote row, including any visible rounding marker, separately from the level.
  const feeRows = [...fee.children].filter(shown);
  const quote = feeRows.length === 2 && feeRows[1].children.length ? feeRows[1] : fee;
  const tags = many(modal,'span').filter(el=>!el.children.length && /^(Memo\/Tag\/Note|Memo|备注|備註)$/i.test(text(el)));
  let memo = null;
  if (tags.length === 1) {
    let tag=tags[0];
    while (tag && tag !== modal && !tag.nextElementSibling) tag=tag.parentElement;
    const value=tag && tag !== modal && tag.nextElementSibling;
    if (value && shown(value) && !value.querySelector('input,textarea')) {
      memo = value.innerText ?? value.textContent;
    }
  }
  const icons = many(amount,'img,[role="img"],[style*="background-image"]').filter(el=>{
    // A smaller network badge can share the token container.
    for(let node=el.parentElement;node && node!==amount;node=node.parentElement)
      if(getComputedStyle(node).position==='absolute') return false;
    return true;
  }).map(el =>
    el.currentSrc || el.src || getComputedStyle(el).backgroundImage?.match(/^url\(["']?(.+?)["']?\)$/)?.[1]).filter(Boolean);
  return {
    disabled:confirm.matches(':disabled,[aria-disabled="true"]'),
    insufficient:/不足以支付网[络路]费|不足以支付網[絡路]費|网络费用不足|insufficient.*network fee/i.test(text(modal)),
    icons, memo, labels:{from:labels(/^(From|从|從)$/i),to:labels(/^(To|至|到)$/i)},
    amount: text(amount), fee: text(quote), from: get(/^(From|从|從)$/i),
    to: get(/^(To|至|到)$/i), network: get(/^(Network|网络|網絡|網路)$/i),
    level: text(one(fee, '[data-testid="send-fee-selector"]')),
  };
}

function amountFromRow(text, token, outgoing) {
  // Match the whole field. A substring of "1e-3 AKT" or "$-3 AKT"
  // must never be accepted as an outgoing transfer of three tokens.
  const value = outgoing
    ? text.replace(/^(?:预估结果|估算结果|預估結果|Estimated results)\s*/i, '')
    : text.replace(/^(?:预估网络费用|预计网络费用|預估網路費用|Est\. network fee|Fee)\s*/i, '')
      .replace(/\s*\(\s*(?:[~≈<>]?\s*\p{Sc}\s*[<>]?\s*[\d.,]+|[\d.,]+\s*\p{Sc})\s*\)$/u, '');
  const match = /^([+\-−]?)([0-9]+(?:\.[0-9]+)?)\s+([A-Za-z][A-Za-z0-9]{0,14})$/.exec(value);
  if (!match) throw blocked('金额或网络费用缺少唯一、完整数值');
  const [, sign, amount, symbol] = match;
  if (symbol !== token) throw new Error(outgoing?'预览页资产与目标资产不符':'预览页网络费用资产不符，预期 '+token+'，实际 '+symbol);
  if (outgoing && !['-', '−'].includes(sign)) throw new Error('未显示预期的转出方向');
  if (!outgoing && sign) throw new Error('网络费用格式不符');
  return amount;
}

export async function readCosmosPreview(page, options) {
  if (!options.token || !options.network || !/^[a-z0-9]+1[a-z0-9]{20,}$/.test(options.recipientAddress || ''))
    throw blocked('缺少已核对的目标账户地址或币种信息');
  return readReceipt(page, options);
}

async function readReceipt(page, {
  token, network, recipientAddress, senderAddress, timeout, stop = () => {}, changedFrom,
  feeToken=token, proof, gasShort=false, previousFee, onReady, allowSignature=Boolean(proof),
}, binding) {
  const data = await until(async () => {
    const raw = await page.evaluate(previewSnapshot);
    if (raw?.signature && !allowSignature) throw blocked('新版确认页仅支持独立预览流程');
    const result = raw?.signature ? await page.evaluate(signatureSnapshot) : raw;
    if (result?.unsafe) throw blocked('检测到解锁或授权弹窗，停止预览');
    if (result?.insufficient && !gasShort) throw new Error('本笔出现网络费用不足');
    if (result?.disabled && !(gasShort && result.insufficient)) return null;
    if (!result?.network || !result.from || !result.to || !/\d/.test(result.fee)) return null;
    if (gasShort && !result.disabled) throw new Error('费用不足时仍允许确认');
    if (changedFrom && result.level === changedFrom) return null;
    if (previousFee && amountFromRow(result.fee,feeToken,false) === previousFee) return null;
    if (onReady && result.amount) {
      amountFromRow(result.fee,feeToken,false);
      onReady();
      onReady=undefined;
    }
    if (proof && (!result.icons.length || (proof.memo && result.memo == null))) return null;
    if (proof?.labels && (!result.labels.from.length || !result.labels.to.length)) return null;
    return result;
  }, '缺少当前交易完整预览或有效费用', stop, timeout);
  if (data.network !== network) throw new Error('预览网络不符');
  if (/[.…*]/.test(data.to + data.from)) throw blocked('地址未完整展示');
  if (binding) {
    binding.assertPair(data.from,data.to);
    if (data.memo != null) throw new Error('预览含有异常备注');
  } else if (data.to !== recipientAddress) throw new Error('收款方与目标账户不符');
  else if ((senderAddress && data.from !== senderAddress) || data.from === data.to)
    throw new Error('发送账户发生变化或与收款方相同');
  if (proof) {
    if (new Set(data.icons).size!==1) throw blocked('主图与网络角标不能区分');
    if (!data.icons.includes(proof.icon)) throw new Error('转出资产图标与独立参考不符');
    if (proof.memo && data.memo !== proof.memo) throw new Error('预览备注与完整输入不一致');
    if (proof.labels) {
      for (const side of ['from','to']) {
        const expected = proof.labels[side];
        if (!Array.isArray(expected) || !expected.length) throw blocked('缺少钱包及地址簿标签依据');
        if (JSON.stringify(data.labels[side]) !== JSON.stringify(expected))
          throw new Error('地址所属钱包或地址簿标签与预置关系不符');
      }
    }
  }
  return {
    amount: amountFromRow(data.amount, token, true),
    fee: amountFromRow(data.fee, feeToken, false),
    ...(proof ? {insufficient:data.insufficient} : {}),
    level: data.level,
  };
}

// The visible Available balance is independent of the Max value populated in
// the editable input. Only use full native-unit decimals from that card.
export async function readAvailableBalance(page, token) {
  const value = await page.evaluate(() => {
    const visible = node => node.getBoundingClientRect().width > 0 &&
      !node.closest('[hidden],[aria-hidden="true"]');
    const buttons = [...document.querySelectorAll('[data-testid="APP-Modal-Screen"] [data-testid="send-max-button"]')].filter(visible);
    if (buttons.length !== 1) return null;
    const card = buttons[0].parentElement;
    const label = [...card.querySelectorAll('span')].filter(el =>
      visible(el) && /^(Available|可用)$/i.test(el.textContent.trim()));
    if (label.length !== 1) return null;
    const balance = label[0].nextElementSibling;
    if (!balance || !visible(balance)) return null;
    const fields=[...balance.children].filter(visible);
    if(fields[0]?.querySelector('span,sub,sup')) return null;
    return fields.map(el => el.textContent.trim());
  });
  if (!value || !/^\d+(?:\.\d+)?$/.test(value[0]) || value[1] !== token)
    throw blocked('可用余额或精度不可核对');
  return value[0];
}

export function readAccountRows(form, configured) {
  let wallet = null;
  const matches = { primary:[], secondary:[] };
  for (const node of form.querySelectorAll('[data-testid="send-recipient-quick-wallet-toggle"],[data-testid^="send-recipient-item-"]')) {
    if (!node.getBoundingClientRect().width || node.closest('[hidden],[aria-hidden="true"]')) continue;
    const key = node.getAttribute('data-testid');
    if (key === 'send-recipient-quick-wallet-toggle') {
      wallet = node.textContent.trim();
      continue;
    }
    for (const role of ['primary','secondary']) {
      const target = configured[role];
      if (wallet === target.walletName && [...node.querySelectorAll('span')].some(el =>
        el.textContent.trim() === target.accountName && el.getBoundingClientRect().width))
        matches[role].push(key.slice('send-recipient-item-'.length));
    }
  }
  return matches;
}

export async function waitForAccountPair(form, accounts, guard = () => {}, stop = () => {}) {
  return until(async () => {
    await guard();
    const rows = await form.evaluate(readAccountRows, accounts, {timeout:1000});
    return rows.primary.length && rows.secondary.length && rows;
  }, '账户列表中没有当前两组钱包和账户', stop);
}

// The preview pilot never navigates a wallet selector, unlocks, or clicks a
// transaction confirmation. A mismatch leaves the selected account untouched.
export function createAkashPreviewDriver(page, accounts, stop = () => {}) {
  return createCosmosPreviewDriver(page,accounts,stop,{network:'Akash',token:'AKT'});
}

export function createCosmosPreviewDriver(page, accounts, stop, asset) {
  return createPreviewUI(page, accounts, stop, asset);
}

// A chain binding adds stricter selection and receipt checks. The Cosmos
// entry points never receive one and retain their original Bech32 checks.
export function createPreviewUI(page, accounts, stop, asset, binding) {
  const modal = page.locator('[data-testid="APP-Modal-Screen"]:visible');
  const id = (name, scope = modal) => scope.locator('[data-testid="' + name + '"]:visible');
  const tx = id('tx-confirmation-body');
  const amountField = modal.locator('input[data-testid="send-amount-input"]:visible,[data-testid="send-amount-input"] input:visible');
  const recipientForm = id('send-recipient-amount-form');
  const tokenPicker = modal.getByText(/^(选择币种|選擇幣種|Select crypto)$/i);
  const send = id('home-send-button', page);
  const guard = async (feeEditor = false) => {
    stop();
    await asset.check?.();
    if (await page.locator('input[type="password"]:visible,[data-testid="password-input"]:visible,[data-testid="verifying-password"]:visible,[role="alertdialog"]:visible,[data-testid="dialog-confirm-btn"]:visible').count())
      throw blocked('检测到密码或授权弹窗，停止操作');
    if (await modal.count() > 1 || await id('sig-confirm-tx-risk-checkbox').count())
      throw blocked('存在额外弹层或风险确认，停止操作');
    const dialogs = await page.locator('[data-testid="dialog-header-close"]:visible,[data-testid="dialog-bounded-close"]:visible').count();
    if (dialogs > (feeEditor ? 1 : 0) || (!feeEditor && await page.locator('[data-testid="send-callback-btn"]:visible,[role="dialog"]:visible').count()))
      throw blocked('检测到其他弹窗，停止操作');
  };
  async function wait(locator, description, fee = false) {
    return until(async () => {
      await guard(fee);
      const count = await locator.count();
      if (count > 1) throw blocked('控件不唯一，' + description);
      return count === 1 && await locator.isEnabled({ timeout: 400 });
    }, '等待超时，' + description, stop);
  }
  async function click(locator, description, fee = false, onClick) {
    try {
      await wait(locator, description, fee);
      stop();
      // Next/Preview and Confirm can share page-footer-confirm. Retain the
      // semantic filter on the actual click, not just on its preceding wait.
      onClick?.();
      await locator.click({timeout:1800});
    } catch (error) {
      if (error.message === '__STOP_REQUESTED__' || error.blocked) throw error;
      // Playwright includes the full recipient selector in wait/click errors.
      throw blocked('控件不可交互，' + description);
    }
  }
  async function identity() {
    await guard();
    if (await modal.count() || await page.locator('[data-testid="tx-confirmation-body"]:visible,[data-testid="send-confirm-button"]:visible').count())
      throw blocked('请先退出已有弹层，预览不接管旧交易');
    const name = page.locator('[data-testid="AccountSelectorTriggerBase"] [data-testid="account-name"]:visible');
    const network = id('account-network-trigger-button-text', page);
    if (await name.count() !== 1 || await network.count() !== 1 ||
      (await name.textContent({timeout:800})).trim() !== accounts.primary.accountName ||
      await send.count() !== 1)
      throw blocked('需选择 Dashboard 主账户，停在已解锁的单网络钱包首页');
    return (await network.textContent({timeout:800})).trim();
  }
  async function home() {
    if (await identity() !== asset.network) throw blocked('首页未选定 ' + asset.network + ' 网络');
  }
  const footer = re => id('page-footer-confirm').filter({hasText:re});
  let pair;
  let owned = false, requestedPreview = false;
  const osmosisPair = asset.line===33 && asset.network==='Osmosis' &&
    asset.token==='ATOM' && asset.feeToken==='OSMO';
  async function start(onSend) {
    await beginSend(onSend,asset.token,false);
  }
  async function beginSend(onSend,symbol,strictPicker) {
    await home();
    await click(send, '发送入口', false, onSend);
    owned = true;
    // AssetSelector/testIDs.ts and TokenListView/TokenListItem.tsx scope
    // a symbol to the sending network, independent of the home token list.
    const networkId = binding?.networkId ?? (strictPicker ? 'cosmos--osmosis-1' : null);
    const row = networkId ? id('asset-selector-token-item-'+networkId+'-'+symbol) : null;
    if (binding) {
      await wait(tokenPicker, '单网络币种选择页');
      await binding.filterAsset(modal, row, guard);
    }
    const token = row ? row.getByText(symbol,{exact:true}).filter({visible:true})
      : modal.getByText(symbol,{exact:true});
    await until(async () => {
      await guard();
      if (row) {
        if (await recipientForm.count()) throw blocked('切换资产时未经过币种选择页');
        const titles=await tokenPicker.count(), rows=await row.count(), labels=await token.count();
        if (titles>1 || rows>1 || labels>1) throw blocked('币种选择项不唯一');
        return titles===1 && rows===1 && labels===1;
      }
      return await recipientForm.count() || (await tokenPicker.count() === 1 && await token.count());
    }, '找不到目标资产', stop);
    return {token,row};
  }
  async function selectRecipient(symbol) {
    const tab=id('send-recipient-quick-account-tab',recipientForm);
    await wait(tab,'本地账户');
    if (await tab.getAttribute?.('aria-selected',{timeout:800}) !== 'true') await click(tab,'本地账户');
    const matches = await waitForAccountPair(recipientForm, accounts, guard, stop);
    const senderAddress = matches.primary[0], recipientAddress = matches.secondary[0];
    if (matches.primary.length !== 1 || matches.secondary.length !== 1) throw blocked('目标地址不唯一');
    if (binding) binding.assertPair(senderAddress,recipientAddress);
    else if (![senderAddress,recipientAddress].every(a => /^[a-z0-9]+1[a-z0-9]{20,}$/.test(a) &&
          (asset.network !== 'Akash' || a.startsWith('akash1')) &&
          (!osmosisPair || a.startsWith('osmo1'))) ||
        senderAddress === recipientAddress) throw blocked('目标地址不唯一或账户配置不一致');
    if (pair && (pair.senderAddress !== senderAddress || pair.recipientAddress !== recipientAddress))
      throw new Error('重开时账户地址发生变化');
    pair = {senderAddress,recipientAddress,token:symbol,network:asset.network,feeToken:asset.feeToken,stop,allowSignature:true};
    if (binding) await binding.enterRecipient(recipientForm,recipientAddress,guard);
    else await click(id('send-recipient-item-' + recipientAddress,recipientForm),'目标账户');
  }
  async function open({ requireBalance = true, writeMemo, onSend, proof, fresh=false, token=asset.token } = {}) {
    const strictPicker=osmosisPair && fresh;
    if (token!==asset.token && !(strictPicker && token==='OSMO'))
      throw blocked('当前用例不允许切换至该资产');
    if (strictPicker && !requireBalance) throw blocked('切换资产必须核对可用余额和币种');
    const choice=await beginSend(onSend,token,strictPicker);
    if (choice.row) {
      if (await tokenPicker.count()!==1 || await choice.row.count()!==1 ||
          !await choice.row.isEnabled({timeout:800})) throw blocked('币种选择项不可核对');
      await click(choice.token,'选择目标网络资产');
    } else if (!await recipientForm.count()) await click(choice.token,'选择目标资产');
    await wait(recipientForm, '收款人页');
    const reselect=()=>selectRecipient(token);
    await reselect();
    if (writeMemo) await writeMemo(reselect);
    pair.proof = proof;
    await click(footer(/^(下一步|Next)$/i),'收款页下一步');
    await wait(amountField, '输入金额');
    if (fresh && !/^(?:0(?:\.0*)?)?$/.test(await amountField.inputValue({timeout:800})))
      throw new Error('取消重开后仍带有上一笔金额');
    if (!requireBalance) return;
    await wait(id('send-max-button'), '可用余额');
    return readAvailableBalance(page,token);
  }
  async function enter(amount) {
    await wait(amountField, '金额输入框');
    if (amount === 'Max') return click(id('send-max-button'), '最大金额');
    stop();
    await amountField.selectText({ timeout: 1500 });
    await guard();
    stop();
    await amountField.press('Backspace', { timeout: 1500 });
    await guard();
    stop();
    await amountField.pressSequentially(amount, {delay: 35, timeout: 3000});
    if ((await amountField.inputValue({timeout:1000})).replace(/,/g,'') !== amount)
      throw new Error('金额输入回读不一致');
  }
  async function preview(amount) {
    await enter(amount);
    return showPreview();
  }
  async function showPreview({gasShort=false, onPreview, onReady}={}) {
    if (!pair) throw blocked('缺少当前收付款账户');
    // Private Send can also show Max. Keep both constraints on the click.
    const button = binding
      ? modal.filter({has:page.locator('[data-testid="send-max-button"]:visible'),
          hasNot:page.locator('[data-testid^="private-send-"]:visible')})
        .locator('[data-testid="page-footer-confirm"]:visible').filter({hasText:/^(预览|預覽|Preview)$/i})
      : footer(/^(预览|預覽|Preview)$/i);
    await click(button,'仅进入预览',false,()=>{ requestedPreview=true; onPreview?.(); });
    await wait(tx, '转账确认页');
    return binding ? readReceipt(page,pair,binding) : readCosmosPreview(page,{...pair,gasShort,onReady});
  }
  async function rejectZero() {
    await enter('0');
    const zero = modal.getByText(/无法发送 0 金额|轉帳金額不能為 0|Cannot send 0 amount/i);
    const button = footer(/^(预览|預覽|Preview)$/i);
    // Allow the amount validator to settle, and observe the button independently
    // of the message. Never click an enabled zero-amount Preview to test it.
    const settled = Date.now() + 800;
    await until(async () => {
      await guard();
      if (await tx.count()) throw new Error('零金额进入预览');
      if (await button.count() !== 1) return false;
      const disabled = await button.isDisabled({timeout:800});
      if (!disabled && Date.now() >= settled) throw new Error('零金额未禁用预览');
      return disabled && await zero.count() === 1 && await zero.isVisible();
    }, '缺少零金额拦截信息或预览按钮', stop);
  }
  async function changeFee(previous, target) {
    if (!previous.level) throw blocked('当前网络没有可核对的费用档位');
    const current=await id('sig-confirm-fee-selector-trigger').count();
    await click(id(current?'sig-confirm-fee-selector-trigger':'send-fee-selector'), '打开费用编辑器');
    const save = id(current?'signature-confirm-btn':'send-callback-btn',page).filter({hasText:/^(保存|儲存|Save)$/i});
    // Desktop's OverlayDialogPresentation need not expose role=dialog.
    // Anchor to the nearest dialog containing the fee-specific Save control.
    const dialog = save.locator('xpath=ancestor::*[.//*[@data-testid="dialog-header-close" or @data-testid="dialog-bounded-close"]][1]');
    const tier = target || (/^(快速|Fast)$/i.test(previous.level) ? /^(正常|Normal)$/i : /^(快速|Fast)$/i);
    if (typeof tier === 'string' && !/^(快速|正常|慢速|标准|標準|慢|Fast|Normal|Slow|Standard)$/i.test(tier))
      throw blocked('不支持的费用档位');
    await click(dialog.getByText(tier, {exact:true}),'切换网络费用',true);
    await click(save,'保存费用档位',true);
    await until(async () => {
      await guard(true);
      return !await save.count() && !await page.locator('[data-testid="dialog-header-close"]:visible,[data-testid="dialog-bounded-close"]:visible').count();
    }, '费用编辑器未关闭', stop);
    const next = await readCosmosPreview(page,{...pair,changedFrom:previous.level,previousFee:previous.fee});
    if (typeof tier==='string' ? tier!==next.level : !tier.test(next.level)) throw new Error('保存后未选中目标费用档位');
    return next;
  }
  async function back() {
    await wait(tx,'确认页');
    await click(id('nav-header-back'), '返回编辑');
    await wait(amountField, '返回金额页');
    if (await tx.count()) throw new Error('返回后旧预览仍存在');
    requestedPreview=false;
  }
  async function cancel() {
    await guard();
    if (await tx.count()) {
      if (binding && (!requestedPreview || await tx.locator(
        '[data-testid="transfer-tx-action"]:visible,[data-testid="sig-confirm-tx-details"]:visible').count()!==1))
        throw blocked('未知交易页面，不操作取消');
      const cancelButton = modal.locator('[data-testid="send-cancel-button"]:visible,[data-testid="page-footer-cancel"]:visible');
      await click(cancelButton.filter({hasText:/^(取消|Cancel)$/i}), '取消预览');
    } else if (await amountField.count() || await recipientForm.count() || await tokenPicker.count()) {
      if (await amountField.count() && !await id('nav-header-close').count()) {
        await click(id('nav-header-back'), '返回收款人页');
        await wait(recipientForm, '收款人页');
      }
      if (await recipientForm.count() && !await id('nav-header-close').count()) {
        await click(id('nav-header-back'), '返回币种选择页');
        await wait(tokenPicker, '币种选择页');
      }
      await click(id('nav-header-close'), '退出本次发送');
    } else throw blocked('未知页面，无法安全退出本次预览');
    await until(async () => !await modal.count(), '未退出预览', stop);
    await home();
    requestedPreview=false;
    owned = false;
  }
  async function restore() {
    if (!owned) return '未遗留本次弹层';
    await guard();
    if (await modal.count()) await cancel();
    await home();
    owned = false;
  }
  return {home, identity, guard, start, open, preview, showPreview, rejectZero, changeFee, back, cancel, restore};
}
