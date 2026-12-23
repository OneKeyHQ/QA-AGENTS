// Local recipient editor plus the existing amount/preview fixture. No
// provider or account access. A delayed lookup is delivered deterministically.
import { JSDOM } from 'jsdom';
import { normalizeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { createForm } from './transfer-offline-form.mjs';

export const recipientFaults = [
  'invalidEnabled','selfEnabled','lateLookup','addressResidue','previousRecipient','pasteLoss',
  'memoByteCount','memoChangedRecipient','memoResidue','memoTruncate','unsupportedMemo',
  'staleMemo','lateReopen','overEnabled','partialFix','missingTo','missingMemo','missingDisabled',
  'wrongNetwork','wrongAsset','cleanup',
];

export function recipientForm(t, {fault, dom}) {
  const window = dom ? new JSDOM('<input><textarea></textarea><button>Next</button>').window : null;
  const control = tag => window?.document.querySelector(tag) ?? {value:''};
  const addr = control('input'), note = control('textarea'), next = control('button');
  const hasMemo = t.chain === 'cosmos';
  if (!hasMemo) note.remove?.();
  let screen = 'home', revision = 0, pending, previous, lastNote = '', editor;
  const stats = {opens:0, previews:0, cancels:0, faults:0, closed:false};
  function inject(name) {
    if (fault !== name || stats.faults) return false;
    stats.faults++;
    return true;
  }
  function replace(el, text, mode) {
    if (mode === 'paste' && dom) el.setRangeText(text,0,el.value.length,'end');
    else el.value = text;
  }
  function read(cmd) {
    const to = normalizeRecipient(t, addr.value);
    let reason = '';
    const size = new TextEncoder().encode(note.value).length;
    const bytes = size !== note.value.length && inject('memoByteCount') ? note.value.length : size;
    if (!addr.value) reason = 'empty';
    else if (!to) reason = 'invalid';
    else if (t.chain === 'tron' && to === t.from && !inject('selfEnabled')) reason = 'self';
    else if (hasMemo && bytes > 512) reason = 'over';
    next.disabled = Boolean(reason) && !(reason === 'invalid' && inject('invalidEnabled'));
    if (reason === 'over' && inject('overEnabled')) next.disabled = false;
    if (cmd.op === 'memo' && !note.value && !addr.value && inject('partialFix')) next.disabled = false;
    const row = {screen, from:t.from, networkId:t.networkId, assetId:t.assetId,
      address:addr.value, to, reason, disabled:next.disabled, memo:note.value, bytes,
      memoVisible:hasMemo || inject('unsupportedMemo')};
    if (inject('missingDisabled')) delete row.disabled;
    return row;
  }
  function leave() {
    if (editor) {
      editor.restore();
      editor.close();
      editor = undefined;
    }
  }
  function perform(cmd) {
    switch (cmd.op) {
      case 'open':
        if (screen !== 'home') throw Error('表单重复打开');
        if (!stats.opens || !inject('addressResidue')) addr.value = '';
        if (!stats.opens || !note.value || !inject('memoResidue')) note.value = '';
        lastNote = '';
        previous = undefined;
        stats.opens++;
        screen = 'recipient';
        revision++;
        break;
      case 'address':
        replace(addr, cmd.value, cmd.mode);
        if (cmd.mode === 'paste' && inject('pasteLoss')) addr.value = addr.value.slice(0,-1);
        revision++;
        break;
      case 'lookup':
        pending = {address:addr.value, revision, form:stats.opens};
        break;
      case 'resolve':
        if (!pending) throw Error('没有待处理的旧地址校验');
        if (pending.revision === revision || inject('lateLookup') ||
            (pending.form !== stats.opens && inject('lateReopen'))) addr.value = pending.address;
        pending = undefined;
        break;
      case 'memo':
        if (!hasMemo) throw Error('不支持 Memo');
        replace(note, cmd.value, cmd.mode);
        if (note.value) lastNote = note.value;
        if (inject('memoChangedRecipient')) addr.value = t.from;
        break;
      case 'erase':
        note.value = Array.from(note.value).slice(0,-1).join('');
        break;
      case 'tryNext':
        if (!next.disabled) screen = 'amount';
        break;
      case 'preview': {
        if (next.disabled || screen !== 'recipient') throw Error('不能预览当前表单');
        let to = normalizeRecipient(t, addr.value);
        if (previous && to !== previous && inject('previousRecipient')) to = previous;
        previous = to;
        let memo = note.value;
        if (!memo && lastNote && inject('staleMemo')) memo = lastNote;
        if (memo && inject('memoTruncate')) memo = memo.slice(0,-1);
        editor = createForm({...t, to}, {dom, fault:['wrongNetwork','wrongAsset'].includes(fault) ? fault : undefined});
        editor.open();
        editor.enter(t.previewAmount);
        const receipt = editor.preview(memo);
        stats.faults += editor.stats.faults;
        if (inject('missingTo')) delete receipt.to;
        if (inject('missingMemo')) delete receipt.memo;
        screen = 'preview';
        stats.previews++;
        return {screen, receipt};
      }
      case 'back':
        leave();
        screen = 'recipient';
        break;
      case 'cancel': {
        editor ??= createForm(t);
        editor.restore();
        const {history, submitted, previewOpen, balance, networkId, assetId, from} = editor.home();
        editor.close();
        editor = undefined;
        screen = 'home';
        revision++;
        stats.cancels++;
        return {screen, history, submitted, previewOpen, balance, networkId, assetId, from};
      }
      default: throw Error('未知的收款操作');
    }
    return read(cmd);
  }
  return {perform, stats, close() {
    try {
      leave();
      pending = undefined;
      if (inject('cleanup')) throw Error('恢复失败');
    } finally {
      window?.close();
      stats.closed = true;
    }
  }};
}
