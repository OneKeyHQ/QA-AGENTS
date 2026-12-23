// Isolated editor: calculate availability from displayed amounts, independently
// of the property oracle. Only explicit commands can deliver a delayed quote.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { normalizeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { createForm } from './transfer-offline-form.mjs';

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const encoder = new TextEncoder();

function parse(text, places) {
  if (typeof text !== 'string' || text.length > 120 || !/^\d+(?:\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  if (/[1-9]/.test(fraction.slice(places))) return null;
  return BigInt(whole + fraction.slice(0, places).padEnd(places, '0'));
}

function funds(text, places) {
  const n = parse(text, places);
  assert.notEqual(n, null, '缺少完整的十进制余额或报价');
  return n;
}

export function createFixedForm(initial, { dom = false, fault } = {}) {
  const window = dom ? new JSDOM('<input id="address"><textarea></textarea><input id="amount"><button>Next</button>').window : null;
  const field = id => window?.document.querySelector(id) ?? { value: '' };
  const addr = field('#address'), note = field('textarea'), input = field('#amount'), next = field('button');
  const stats = { opens: 0, previews: 0, cancels: 0, faults: 0, closed: false };
  const requests = new Map();
  let t, balance, gas, fee, version, pending, receipt;
  let screen = 'home';

  function inject(name) {
    if (fault !== name || stats.faults) return false;
    stats.faults++;
    return true;
  }

  function replace(el, { value, mode }) {
    assert.equal(typeof value, 'string');
    assert.ok(mode === 'type' || mode === 'paste');
    if (dom && mode === 'paste') el.setRangeText(value, 0, el.value.length, 'end');
    else el.value = value;
  }

  function resetRequests() {
    requests.clear();
    pending = undefined;
  }

  function setBalances(snapshot) {
    const amount = funds(snapshot.balance, t.decimals);
    const paid = funds(snapshot.gas, t.feeDecimals);
    if (t.assetId === t.feeAssetId) assert.equal(amount, paid);
    ({ balance, gas } = snapshot);
  }

  function checkQuote(q) {
    assert.ok(Number.isSafeInteger(q.version) && q.version > 0);
    assert.ok(funds(q.fee, t.feeDecimals) > 0n);
  }

  function start(target, snapshot) {
    t = target;
    setBalances(snapshot);
    checkQuote(snapshot);
    ({ fee, version } = snapshot);
    resetRequests();
    addr.value = note.value = input.value = '';
    note.hidden = !t.memoLimit;
    screen = 'edit';
  }

  function read() {
    if (screen === 'home') return { screen, submitted: false, history: 0, previewOpen: false, balance, gas };
    const value = input.value, memo = note.value, address = addr.value;
    const to = normalizeRecipient(t, address);
    const bytes = encoder.encode(memo).length;
    const amount = parse(value, t.decimals);
    const separate = t.assetId !== t.feeAssetId;
    const cost = funds(fee, t.feeDecimals);
    const principal = funds(balance, t.decimals);
    const issues = [];
    if (!to) issues.push('address');
    if (bytes > t.memoLimit) issues.push('memo');
    if (pending !== undefined) issues.push('pending');
    if (!value) issues.push('empty');
    else if (amount === null || amount % BigInt(t.step)) issues.push('precision');
    else if (!amount) issues.push('zero');
    else if (amount < BigInt(t.minimum)) issues.push('minimum');
    else if (amount + (separate ? 0n : cost) > principal) issues.push('excess');
    if (separate && funds(gas, t.feeDecimals) < cost) issues.push('fee');
    next.disabled = issues.length > 0;
    if (issues.length === 1 && ((issues[0] === 'fee' && inject('feeShortEnabled')) ||
        (issues[0] === 'precision' && inject('precisionEnabled')))) next.disabled = false;
    if (issues.includes('zero') && inject('zeroHint')) issues.splice(issues.indexOf('zero'), 1);
    const row = { screen, networkId: t.networkId, assetId: t.assetId, from: t.from,
      balance, gas, fee, version, pending: pending !== undefined, address, to, memo,
      memoVisible: !note.hidden, bytes, value, issues, disabled: next.disabled };
    if (screen === 'preview') row.receipt = { ...receipt };
    return row;
  }

  function evaluate(op) {
    const to = normalizeRecipient(t, addr.value);
    const editor = createForm({ ...t, to, fee, available: balance }, { dom });
    try {
      editor.open();
      editor.enter(input.value);
      if (op === 'fiat') return editor.fiat();
      const row = editor.preview(note.value);
      if (inject('wrongAsset')) row.assetId += '-other';
      if (inject('wrongFee')) row.fee = '0';
      if (inject('missingFee')) delete row.fee;
      return row;
    } finally {
      editor.close();
    }
  }

  function perform(cmd) {
    assert.ok(!stats.closed, '表单已关闭');
    if (!['open', 'back', 'cancel', 'resolve'].includes(cmd.op)) assert.equal(screen, 'edit');
    switch (cmd.op) {
      case 'open':
        assert.equal(screen, 'home');
        start(initial, cmd.snapshot);
        stats.opens++;
        break;
      case 'switch':
        start(cmd.target, cmd.snapshot);
        break;
      case 'address':
        if (normalizeRecipient(t, addr.value) && !normalizeRecipient(t, cmd.value) && inject('recipientResidue')) break;
        replace(addr, cmd);
        break;
      case 'memo':
        assert.ok(t.memoLimit, '当前网络不支持备注');
        if (note.value && !cmd.value) {
          if (inject('memoResidue')) break;
          if (inject('memoClearsAddress')) addr.value = '';
        }
        replace(note, cmd);
        break;
      case 'erase': {
        assert.ok(t.memoLimit && note.value);
        const last = graphemes.segment(note.value).containing(note.value.length - 1);
        const split = last.segment.length > 1 && inject('splitEmoji');
        note.value = note.value.slice(0, split ? -1 : last.index);
        break;
      }
      case 'enter':
        replace(input, cmd);
        break;
      case 'balance':
        setBalances(cmd);
        break;
      case 'request':
        checkQuote(cmd);
        pending = cmd.version;
        requests.set(pending, cmd.fee);
        break;
      case 'resolve': {
        const update = requests.get(cmd.version);
        requests.delete(cmd.version);
        if (screen !== 'edit' || !update || (cmd.version !== pending && !inject('staleQuote'))) break;
        version = cmd.version;
        fee = update;
        pending = undefined;
        if (input.value && inject('manualDrift')) input.value = '';
        break;
      }
      case 'fiat': {
        assert.ok(!next.disabled);
        const fiat = evaluate('fiat');
        input.value = fiat.value;
        return { ...read(), fiat };
      }
      case 'preview':
        if (next.disabled) break;
        receipt = evaluate('preview');
        screen = 'preview';
        stats.previews++;
        break;
      case 'back':
        assert.equal(screen, 'preview');
        receipt = undefined;
        screen = 'edit';
        break;
      case 'cancel':
        assert.ok(screen === 'edit' || screen === 'preview');
        resetRequests();
        receipt = undefined;
        screen = 'home';
        stats.cancels++;
        break;
      default: throw Error('未知的定额操作');
    }
    return read();
  }

  return { perform, stats, close() {
    if (stats.closed) return;
    resetRequests();
    window?.close();
    stats.closed = true;
    if (inject('cleanup')) throw Error('恢复失败');
  } };
}
