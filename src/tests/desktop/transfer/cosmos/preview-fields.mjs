// Desktop Cosmos input checks. K-040–044, K-620. No preview or submission action here.
import { setTimeout as delay } from 'node:timers/promises';
import {decimal, fiatExpectation} from '../../../shared/transfer/generative/amounts.mjs';
import { assertAmount, blocked, toUnits } from '../../../shared/transfer/cosmos/checks.mjs';

const zeroError = /^(无法发送 0 金额|轉帳金額不能為 0|無法發送 0 數量|Cannot send 0 amount)$/i;
const insufficient = /^(资金不足|資金不足|餘額不足|Insufficient funds)$/i;
const memoLimit = /^(最大[为為]\s*512\s*[个個]字符|說明最多\s*512\s*個字元|Description can be up to 512 characters\.?)$/i;
const preview = /^(预览|預覽|Preview)$/i;
const wait = {timeout:1600};

// Synthetic paste in this field alone. Chromium doesn't perform the insertion
// for an untrusted paste. Respect cancellation, then deliver insertFromPaste,
// without a native value setter, OS clipboard access or a typing fallback.
function pasteInField(el, text) {
  if (typeof DataTransfer !== 'function' || typeof ClipboardEvent !== 'function' ||
      typeof InputEvent !== 'function' || !el.isConnected || el.readOnly || el.disabled ||
      el.value || !['textarea','text','tel','search','url'].includes(el.type) ||
      typeof el.setRangeText !== 'function') return false;
  const data = new DataTransfer();
  data.setData('text/plain',text);
  el.focus();
  const event = new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data});
  if (event.clipboardData?.getData('text/plain') !== text || !el.dispatchEvent(event)) return false;
  const init = {bubbles:true,inputType:'insertFromPaste',data:text};
  if (!el.dispatchEvent(new InputEvent('beforeinput',{...init,cancelable:true})) ||
      !el.isConnected || el.value || document.activeElement !== el) return false;
  el.setRangeText(text,0,0,'end');
  const input = new InputEvent('input',init);
  el.dispatchEvent(input);
  return input.inputType === 'insertFromPaste' && input.target === el;
}

export function createFields(page, {guard,stop,timeout=3500,precision}) {
  const modal=page.locator('[data-testid="APP-Modal-Screen"]:visible');
  const form=modal.locator('[data-testid="send-recipient-amount-form"]:visible');
  const field=(scope,id)=>scope.locator(
    ':is(textarea,input):not([type=password])[data-testid="'+id+'"]:visible, '+
    '[data-testid="'+id+'"] :is(input,textarea):not([type=password]):visible');
  const recipient=field(form,'send-recipient-input');
  const note=field(form,'send-memo-textarea');
  const amount=field(modal,'send-amount-input');
  const next=modal.locator('[data-testid="page-footer-confirm"]:visible').filter({hasText:/^(下一步|Next)$/i});
  const footer=modal.locator('[data-testid="page-footer-confirm"]:visible,[data-testid="send-insufficient-funds-button"]:visible');
  const over=form.getByText(memoLimit);
  const zero=modal.getByText(zeroError);
  let invalidKind, unexpected;
  const listeners=[];
  function watchMemo() {
    if (listeners.length) return;
    for (const name of ['dialog','popup','framenavigated']) {
      const listener=event=>{
        if (name!=='framenavigated' || event===page.mainFrame())
          unexpected=new Error('特殊文本备注引发了弹窗或页面跳转');
      };
      page.on(name,listener);
      listeners.push([name,listener]);
    }
  }
  async function check() {
    stop();
    if (unexpected) throw unexpected;
    await guard();
    stop();
    if (await modal.count()!==1) throw blocked('发送弹层不唯一');
    if (await modal.locator('[data-testid="tx-confirmation-body"]:visible').count())
      throw Error('输入阶段意外进入确认页');
    stop();
  }
  async function observe(probe, message, failure=false) {
    const end=Date.now()+timeout;
    do {
      await check();
      const value=await probe();
      if (value) return value;
      if (Date.now()>=end) break;
      await delay(60);
    } while (Date.now()<=end);
    if (failure) throw Error(message);
    throw blocked(message);
  }
  const ready=(locator,name)=>observe(async()=>{
    const count=await locator.count();
    if (count>1) throw blocked(name+'不唯一');
    return count===1 && !await locator.isDisabled(wait);
  },'无法操作'+name);
  async function click(locator,name) {
    await ready(locator,name);
    stop();
    await locator.click(wait);
  }
  async function clear(input) {
    await ready(input,'输入框');
    if (!await input.isEditable(wait)) throw blocked('输入框不可编辑');
    stop();
    await input.selectText(wait);
    await check();
    await input.press('Backspace',wait);
    await observe(async()=>await input.inputValue(wait)==='','未清空输入框',true);
  }
  async function paste(input,text) {
    await check();
    const inserted=await input.evaluate(pasteInField,text,wait).catch(()=>false);
    stop();
    if (!inserted) throw blocked('无法完成受控 DOM 粘贴，未改用键入');
  }
  // Bind a sequence of edits to the original recipient. The model only gets
  // a match flag, never the address itself.
  async function memoEditor(reselect,{fresh=false,keepRecipientOnClear=false}={}) {
    if (fresh) {
      // Check before paste clears the previous draft or a stale warning hides Next.
      await ready(note,'备注输入框');
      if (await note.inputValue(wait)!=='') throw Error('取消重开后仍带有上一笔备注');
    }
    await ready(next,'收款页下一步');
    await observe(async()=>await recipient.count()===1,'无法唯一核对收款地址');
    const original=await recipient.inputValue(wait);
    if (!original) throw blocked('缺少已选收款地址');
    async function sameRecipient() {
      if (await recipient.count()!==1) throw blocked('无法唯一核对收款地址');
      if (await recipient.inputValue(wait)!==original) throw Error('编辑备注时收款人改变');
      return true;
    }
    async function settled(expected) {
      const overflow=Buffer.byteLength(expected)===513;
      return observe(async()=>{
        if (await next.count()!==1 || await note.count()!==1) return false;
        const text=await note.inputValue(wait);
        if (text!==expected) return false;
        const count=await over.count();
        const warning=count===1 && await over.isVisible();
        const disabled=await next.isDisabled(wait);
        if (disabled!==overflow || warning!==overflow || (!overflow && count)) return false;
        return {text,over:warning,disabled,sameRecipient:await sameRecipient()};
      },overflow?'513 字节备注回读、上限提示或禁用下一步不符':'合法备注回读不完整、仍被拦截或提示未清除',true);
    }
    async function write(text) {
      if (typeof text!=='string' || !text || Buffer.byteLength(text)>513)
        throw blocked('备注参数与字节边界不符');
      await check();
      await sameRecipient();
      if (text.includes('<')) watchMemo();
      await clear(note);
      await paste(note,text);
      return settled(text);
    }
    async function shorten() {
      await ready(note,'备注输入框');
      await sameRecipient();
      const text=await note.inputValue(wait);
      if (!await note.isEditable(wait) || Buffer.byteLength(text)!==513 || !text.endsWith('a'))
        throw blocked('仅可从 513 字节备注末尾删除一个 a');
      // Make the caret explicit even when the text wraps. Only the native
      // Backspace edits the value, so no clear or new paste masks a stale hint.
      stop();
      const atEnd=await note.evaluate(el=>{
        el.focus();
        el.setSelectionRange(el.value.length,el.value.length);
        return document.activeElement===el && el.selectionStart===el.value.length &&
          el.selectionEnd===el.value.length;
      },undefined,wait);
      if (!atEnd) throw blocked('无法定位备注末尾');
      await check();
      await note.press('Backspace',wait);
      return settled(text.slice(0,-1));
    }
    async function clearMemo() {
      await check();
      await sameRecipient();
      // Only the label addon in the memo's own field may be clicked.
      const clearButton=note.locator('xpath=ancestor::*[.//span[normalize-space()="Clear" or normalize-space()="清除"] and not(.//*[@data-testid="send-recipient-input"])][1]')
        .getByText(/^(清除|Clear)$/i);
      await click(clearButton,'备注清除按钮');
      await observe(async()=>await note.inputValue(wait)==='','清除后备注仍非空',true);
      if (!await recipient.inputValue(wait)) {
        if (await next.count()!==1) throw blocked('地址清空后无法核对下一步');
        if (!await next.isDisabled(wait)) throw Error('地址为空时下一步仍可用');
        if (keepRecipientOnClear) throw Error('清除备注时收款地址被一并清空');
        if (!reselect) throw blocked('需重新核对本次收款人');
        await check();
        await reselect();
      }
      return settled('');
    }
    return {write,shorten,clear:clearMemo};
  }
  async function memo(text, {overflow=false,reselect,fresh=false}={}) {
    if (typeof text!=='string' || !text || (overflow ? Buffer.byteLength(text)!==513 : Buffer.byteLength(text)>512))
      throw blocked('备注参数与字节边界不符');
    const editor=await memoEditor(reselect,{fresh});
    const first=await editor.write(text);
    if (!overflow) return first.text;
    await editor.clear();
    return (await editor.write('a'.repeat(508)+'🚀')).text;
  }

  async function enter(text,mode='type') {
    if (!['type','paste'].includes(mode)) throw blocked('未声明的金额输入方式');
    if (text==='Max') {
      await clear(amount);
      await click(modal.locator('[data-testid="send-max-button"]:visible'),'Max');
      return observe(async()=>{
        const value=await amount.inputValue(wait);
        return /^\d+(\.\d+)?$/.test(value) && /[1-9]/.test(value) && value;
      },'Max 未填入完整的正数金额');
    }
    decimal(text);
    await clear(amount);
    if (mode==='paste') await paste(amount,text);
    else {
      await check();
      await amount.pressSequentially(text,{delay:25,timeout:5000});
    }
    await observe(async()=>await amount.inputValue(wait)===text,'原币输入回读不一致',true);
    if (invalidKind) {
      await observe(async()=>await footer.count()===1 && preview.test((await footer.textContent(wait)).trim()) &&
        !await footer.isDisabled(wait) && !await zero.count(),'合法金额恢复后错误未解除',true);
      invalidKind=undefined;
    }
    return text;
  }
  async function negative() {
    await clear(amount);
    await check();
    await amount.pressSequentially('-5',{delay:50,timeout:1600});
    await check();
    return amount.inputValue(wait);
  }
  async function reject(kind,invalid) {
    if (!(kind==='minus' && invalid==='-' || kind==='zero' && invalid==='0' ||
          precision!=null && (kind==='empty' && invalid==='' ||
            kind==='zero' && /^0\.0+$/.test(invalid) && invalid.length<=precision+2) ||
          kind==='excess' && typeof invalid==='string' && toUnits(invalid,precision??6)>0n))
      throw blocked('金额拦截参数不匹配');
    await clear(amount);
    await check();
    if (invalid) await amount.pressSequentially(invalid,{delay:25,timeout:5000});
    const observation=await observe(async()=>{
      const value=await amount.inputValue(wait);
      if (value!==(kind==='minus'?'':invalid) || await footer.count()!==1) return false;
      const disabled=await footer.isDisabled(wait);
      const label=(await footer.textContent(wait)).trim();
      const low=insufficient.test(label);
      const count=await zero.count();
      const warning=count===1 && await zero.isVisible();
      if (!disabled || (kind==='excess' ? !low : !preview.test(label)) ||
          (kind==='zero' ? !warning : count!==0)) return false;
      return {value,zero:warning,disabled,insufficient:low};
    },'非法输入拦截不符 '+kind,true);
    invalidKind=kind;
    return observation;
  }

  async function fiat(text,terms) {
    await ready(amount,'金额输入框');
    const quantity=await amount.inputValue(wait);
    if (text!=='Max') assertAmount(text,quantity,36);
    const expected=fiatExpectation(quantity,terms);
    // SendAutoSizeAmountInput: the reversible quote row immediately follows
    // the input+unit row. No geometry guesses or general button fallbacks.
    const row=amount.locator('xpath=ancestor::*[./span[normalize-space()] and following-sibling::*[1][.//*[local-name(.)="svg"]]][1]');
    const unit=row.locator('xpath=./span[normalize-space()]');
    const toggle=row.locator('xpath=following-sibling::*[1][not(@data-testid) and .//*[local-name(.)="svg"]]');
    await ready(unit,'原币标签');
    const token=(await unit.textContent(wait)).trim();
    if (!/^[A-Za-z][A-Za-z0-9]{0,14}$/.test(token) || (terms.token && token!==terms.token))
      throw Error('法币切换前资产不符');
    await ready(toggle,'法币报价和切换入口');
    const estimate=(await toggle.innerText(wait)).replace(/\s/g,'');
    const quote=estimate.replace(/^</,'');
    if (!expected.symbol || !quote.startsWith(expected.symbol)) throw blocked('法币符号或本次报价不可核对');
    const digits=quote.slice(expected.symbol.length);
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(digits))
      throw blocked('无法核实法币估值格式');
    if (estimate.startsWith('<')!==expected.small ||
        toUnits(digits.replaceAll(',',''),terms.decimals)!==expected.display) throw Error('法币估值与当前单价不符');
    await click(toggle,'切换到法币');
    await observe(async()=>(await unit.textContent(wait)).trim()===expected.symbol,
      '未切换到目标法币',true);
    assertAmount(expected.exact,await amount.inputValue(wait),36);
    await click(toggle,'切回原币');
    await observe(async()=>(await unit.textContent(wait)).trim()===token,'原币标签未恢复',true);
    assertAmount(quantity,await amount.inputValue(wait),36);
    return estimate;
  }
  async function clean() {
    for (const [name,listener] of listeners.splice(0)) page.off(name,listener);
    invalidKind=undefined;
    if (unexpected) throw unexpected;
  }
  return {memo,memoEditor,enter,negative,reject,fiat,clean};
}
