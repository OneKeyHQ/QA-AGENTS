// A local editor, not a wallet adapter. No transport or submission actions.
// Evaluate text and prices independently of the generator's amount helpers.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readPreview } from '../../src/tests/shared/transfer/generative/receipt.mjs';

function parse(text, decimals) {
  assert.ok(typeof text === 'string' && text.length <= 120 && /^\d+(?:\.\d+)?$/.test(text));
  const [whole, part = ''] = text.split('.');
  assert.ok(!/[1-9]/.test(part.slice(decimals)));
  return BigInt(whole + part.slice(0, decimals).padEnd(decimals, '0'));
}

function display(value, decimals) {
  if (decimals === 0) return String(value);
  const digits = String(value).padStart(decimals + 1, '0');
  return (digits.slice(0, -decimals) + '.' + digits.slice(-decimals)).replace(/\.?0+$/, '');
}

function estimateUSD(product, places) {
  const scale = 10n ** BigInt(places);
  const cents = product * 100n;
  if (cents < scale) return '<$0.01';
  const rounded = cents / scale + (2n * (cents % scale) >= scale ? 1n : 0n);
  return '$' + rounded / 100n + '.' + String(rounded % 100n).padStart(2, '0');
}

// Only the local DOM variant exercises the passive reader. The fast variant
// lets seed sweeps inspect the same synthetic row without creating a window.
function render(root, row) {
  root.replaceChildren();
  function field(name, text) {
    const el = root.ownerDocument.createElement('span');
    el.dataset.preview = name;
    el.textContent = text;
    root.append(el);
    return el;
  }
  field('network', row.networkId).dataset.networkId = row.networkId;
  field('from', row.from);
  field('to', row.to);
  field('amount', '-' + row.amount + ' ' + row.token).dataset.assetId = row.assetId;
  field('fee', row.fee + ' ' + row.feeToken).dataset.assetId = row.feeAssetId;
  const receipt = readPreview(root);
  if (row.memo !== undefined) {
    if (row.memo !== '') field('memo', row.memo);
    receipt.memo = root.querySelector('[data-preview="memo"]')?.textContent ?? '';
  }
  return receipt;
}

export function createForm(terms, { fault = 'normal', dom = false } = {}) {
  const { networkId, assetId, from, to, token, feeAssetId, feeToken, fee, decimals, price } = terms;
  const identity = { networkId, assetId, from, to };
  const stats = { opens: 0, previews: 0, backs: 0, cancels: 0, fiats: 0, faults: 0, closes: 0 };
  const events = [];
  const window = dom ? new JSDOM('<section></section>').window : null;
  const root = window?.document.querySelector('section');
  let screen = 'home';
  let input = '', previous, pendingQuote, zeroEntered, recovered, disabled;
  const requireScreen = expected => assert.equal(screen, expected);
  function inject(name) {
    if (fault !== name || stats.faults) return false;
    stats.faults++;
    return true;
  }

  // Both the positive and negative commands go through this classifier.
  // Neither the model's anticipated state nor the kind of refusal drives it.
  function edit(text, mode) {
    requireScreen('edit');
    if (text === '' && input && inject('clearResidue')) text = input;
    // Revoke the previous amount before parsing. An incomplete paste must
    // never leave a previous valid value available for a quote or preview.
    input = '';
    disabled = true;
    assert.ok(typeof text === 'string' && text.length <= 120);
    if (/^-(?:\d+(?:\.\d+)?)?$/.test(text)) text = '';
    let amount = text && parse(text, decimals);
    if (mode === 'paste' && amount > 0n && inject('pasteLoss')) {
      amount -= 1n;
      text = display(amount, decimals);
    }
    input = text;
    const zero = amount === 0n;
    const insufficient = !!input && amount > parse(terms.available, decimals);
    disabled = !input || zero || insufficient;
    const stale = zeroEntered && !disabled && inject('staleHint');
    if (!disabled && zeroEntered) recovered = true;
    if (zero) zeroEntered = true;
    if ((zero && recovered && inject('zeroAgain')) || (insufficient && inject('enabled'))) disabled = false;
    if (insufficient && amount === parse(terms.available, decimals) + 1n && inject('offByOne'))
      disabled = false;
    return { value: input, disabled, insufficient, zero: stale || (zero && !inject('zeroHint')) };
  }

  function cancel() {
    assert.ok(screen === 'edit' || screen === 'preview');
    if (screen === 'preview') pendingQuote = input;
    root?.replaceChildren();
    stats.cancels++;
    screen = 'home';
    events.push('cancel');
  }

  return {
    stats, events,
    home() {
      requireScreen('home');
      // Deliver a delayed response deterministically after cancellation.
      const previewOpen = pendingQuote !== undefined && inject('lateQuote');
      pendingQuote = undefined;
      return { ...identity, balance: terms.available, feeBalance: terms.feeBalance,
        history: 0, submitted: false, previewOpen };
    },
    open() {
      requireScreen('home');
      if (!stats.opens || !inject('residue')) input = '';
      previous = undefined;
      zeroEntered = recovered = false;
      disabled = true;
      screen = 'edit';
      stats.opens++;
      events.push('open');
      return { ...identity, balance: terms.available, input };
    },
    enter(value, mode = 'type') {
      assert.ok(mode === 'type' || mode === 'paste');
      events.push(mode + ':' + value);
      return edit(value, mode);
    },
    reject(value, kind) {
      events.push('reject:' + kind + ':' + value);
      return edit(value);
    },
    fiat() {
      requireScreen('edit');
      assert.equal(disabled, false);
      const amount = parse(input, decimals);
      const places = price.split('.')[1]?.length ?? 0;
      const rate = parse(price, places);
      assert.ok(rate > 0n);
      const product = amount * rate;
      const converted = display(product, decimals + places);
      // Switch back using the editable USD amount, never the rounded label.
      const dollars = parse(converted, decimals + places);
      const restored = dollars / rate + (inject('fiatDrift') ? 1n : 0n);
      if (restored !== amount) input = display(restored, decimals);
      stats.fiats++;
      events.push('fiat');
      return { value: input, converted, estimate: estimateUSD(product, decimals + places) };
    },
    preview(memo) {
      requireScreen('edit');
      assert.equal(disabled, false);
      const row = { ...identity, token, feeAssetId, feeToken, amount: input, fee };
      if (memo !== undefined) row.memo = memo;
      if (inject('feeOnly')) {
        row.amount = display(parse(input, decimals) * 2n, decimals);
        row.fee = input;
      }
      if (inject('zero')) row.amount = '0';
      if (inject('wrongNetwork')) row.networkId += '-other';
      if (inject('wrongAsset')) row.assetId += '-other';
      if (previous && previous !== input && inject('stale')) row.amount = previous;
      previous = row.amount;
      screen = 'preview';
      stats.previews++;
      events.push('preview');
      return root ? render(root, row) : row;
    },
    back() {
      requireScreen('preview');
      root?.replaceChildren();
      screen = 'edit';
      stats.backs++;
      events.push('back');
      return { value: input, previewOpen: false };
    },
    cancel,
    restore() {
      if (screen !== 'home') cancel();
      events.push('restore');
      if (inject('restore')) throw Error('恢复失败');
    },
    close() {
      if (screen === 'closed') return;
      screen = 'closed';
      window?.close();
      stats.closes++;
      events.push('close');
    },
  };
}
