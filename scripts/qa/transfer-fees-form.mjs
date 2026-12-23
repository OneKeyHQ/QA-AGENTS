// A local editor. Quote delivery is explicit and all displayed amounts are
// calculated independently of the reference model and command generator.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createForm } from './transfer-offline-form.mjs';

function parse(value, decimals) {
  assert.ok(typeof value === 'string' && value.length <= 120 && /^\d+(?:\.\d+)?$/.test(value));
  const [whole, fraction = ''] = value.split('.');
  assert.ok(!/[1-9]/.test(fraction.slice(decimals)), '超出输入精度');
  return BigInt(whole + fraction.padEnd(decimals, '0').slice(0, decimals));
}

function display(n, decimals) {
  if (!decimals) return String(n);
  const digits = String(n).padStart(decimals + 1, '0');
  return (digits.slice(0, -decimals) + '.' + digits.slice(-decimals)).replace(/\.?0+$/, '');
}

function allocate({ required, available, rate }) {
  for (const x of [required, available, rate])
    assert.ok(typeof x === 'string' && /^\d{1,60}$/.test(x), '资源数据必须是整数字符串');
  const need = BigInt(required), supply = BigInt(available);
  assert.ok(need > 0n && BigInt(rate) > 0n);
  const covered = need < supply ? need : supply;
  return { required, covered: String(covered), deficit: String(need - covered), rate };
}

function calculate(t, draft, quote, inject) {
  if (t.policy === 'resources') {
    const energy = allocate(quote.energy), bandwidth = allocate(quote.bandwidth);
    const power = BigInt(energy.deficit) * BigInt(energy.rate);
    const bytes = BigInt(bandwidth.deficit) * BigInt(bandwidth.rate);
    let cost = power + bytes;
    if (power && inject('ignoreEnergy')) cost -= power;
    if (bytes && inject('ignoreBandwidth')) cost -= bytes;
    if (cost && inject('doubleCharge')) cost *= 2n;
    return { cost, sponsored: false, resources: { energy, bandwidth } };
  }
  const normal = parse(quote.baseFee, t.feeDecimals);
  assert.ok(normal > 0n, '缺少标准报价');
  const n = parse(draft.value, t.decimals);
  const valid = n > 0n && n <= parse(draft.balance, t.decimals);
  let sponsored;
  if (t.policy === 'always') {
    sponsored = valid && !inject('chargeAlways');
  } else {
    assert.equal(t.policy, 'quota');
    assert.ok(Number.isSafeInteger(t.limit) && t.limit > 0);
    const threshold = parse(t.threshold, t.decimals);
    const above = n > threshold || (n === threshold && inject('inclusive'));
    sponsored = valid && above && (draft.used < t.limit || (draft.used === t.limit && inject('quotaLeak')));
  }
  return { cost: sponsored ? 0n : normal, sponsored, resources: null };
}

// The ordinary offline preview already renders and reads identity, principal
// and fee. Render the fee-specific evidence in a separate read-only section.
function renderDetails(root, fields) {
  root.replaceChildren();
  function field(name, value) {
    const el = root.ownerDocument.createElement('span');
    el.dataset.feeDetail = name;
    el.textContent = String(value);
    root.append(el);
  }
  const read = key => root.querySelector('[data-fee-detail="' + key + '"]')?.textContent;
  field('version', fields.version);
  field('sponsored', fields.sponsored);
  for (const [key, part] of Object.entries(fields.resources ?? {}))
    for (const [name, value] of Object.entries(part)) field(key + '-' + name, value);
  const resources = {};
  for (const key of ['energy', 'bandwidth']) {
    if (read(key + '-required') === undefined) continue;
    resources[key] = {};
    for (const name of ['required', 'covered', 'deficit', 'rate'])
      resources[key][name] = read(key + '-' + name);
  }
  return { version: Number(read('version')), sponsored: read('sponsored') === 'true',
    resources: Object.keys(resources).length ? resources : null };
}

export function createFeeForm(initial, { dom = false, fault } = {}) {
  const window = dom ? new JSDOM('<input><button>Next</button><section></section>').window : null;
  const input = window?.document.querySelector('input') ?? { value: '' };
  const next = window?.document.querySelector('button') ?? {};
  const details = window?.document.querySelector('section');
  const stats = { opens: 0, previews: 0, cancels: 0, faults: 0, closed: false };
  const requests = new Map();
  let screen = 'home', t, draft, version, price, receipt;

  function inject(name) {
    if (fault !== name || stats.faults) return false;
    stats.faults++;
    return true;
  }

  function edit(data, mode) {
    const { from, to, day, used, balance, gas, value } = data;
    assert.ok(Number.isSafeInteger(used) && used >= 0);
    assert.ok(Number.isSafeInteger(version) && version > 0);
    assert.ok(parse(value, t.decimals) % BigInt(t.step) === 0n);
    assert.ok(mode === 'type' || mode === 'paste');
    if (dom && mode === 'paste') input.setRangeText(value, 0, input.value.length, 'end');
    else input.value = value;
    draft = { from, to, day, used, balance, gas, value: input.value };
  }

  function read() {
    const { day, used, balance, gas, from, value } = draft;
    if (screen === 'home')
      return { screen, submitted: false, history: 0, previewOpen: false, day, used, balance, gas, from };
    const pending = !price;
    const n = parse(value, t.decimals);
    const issues = [];
    if (pending) issues.push('pending');
    else if (!n) issues.push('zero');
    else if (n > parse(balance, t.decimals)) issues.push('excess');
    else if (price.cost > parse(gas, t.feeDecimals)) issues.push('fee');
    next.disabled = issues.length > 0;
    if ((pending && inject('pendingEnabled')) || (issues[0] === 'fee' && inject('feeShortEnabled')))
      next.disabled = false;
    const row = { screen, networkId: t.networkId, assetId: t.assetId, token: t.token, ...draft, version,
      pending, fee: pending ? null : display(price.cost, t.feeDecimals), sponsored: price?.sponsored ?? null,
      resources: structuredClone(price?.resources ?? null), issues, disabled: next.disabled };
    if (screen === 'preview') row.receipt = structuredClone(receipt);
    return row;
  }

  function preview() {
    const { from, to, balance, value } = draft;
    const editor = createForm({ ...t, from, to, fee: display(price.cost, t.feeDecimals), available: balance }, { dom });
    try {
      editor.open();
      editor.enter(value);
      const row = editor.preview('');
      const fields = { sponsored: price.sponsored, resources: structuredClone(price.resources), version };
      if (fields.resources && inject('missingResource')) delete fields.resources.energy;
      if (inject('wrongRecipient')) row.to = from;
      if (inject('wrongAsset')) row.assetId += '-other';
      return { ...row, ...(details ? renderDetails(details, fields) : fields) };
    } finally {
      editor.close();
    }
  }

  function discard() {
    details?.replaceChildren();
    receipt = undefined;
    screen = 'edit';
  }

  function perform(cmd) {
    assert.ok(!stats.closed, '表单已关闭');
    if (!['open', 'back', 'cancel', 'resolve'].includes(cmd.op)) assert.equal(screen, 'edit');
    switch (cmd.op) {
      case 'open':
        assert.equal(screen, 'home');
        t = initial;
        version = cmd.snapshot.quote.version;
        edit(cmd.snapshot, 'type');
        price = calculate(t, draft, cmd.snapshot.quote, inject);
        screen = 'edit';
        stats.opens++;
        break;
      case 'request':
        assert.ok(cmd.quote.version > version);
        t = cmd.target ?? t;
        version = cmd.quote.version;
        edit({ ...draft, ...cmd.patch }, cmd.mode);
        price = undefined;
        requests.set(version, structuredClone(cmd.quote));
        break;
      case 'resolve': {
        const quote = requests.get(cmd.version);
        requests.delete(cmd.version);
        if (screen !== 'edit' || !quote || (cmd.version !== version && !inject('staleQuote'))) break;
        version = cmd.version;
        price = calculate(t, draft, quote, inject);
        break;
      }
      case 'balance':
        parse(cmd.gas, t.feeDecimals);
        draft.gas = cmd.gas;
        break;
      case 'preview':
        if (next.disabled) break;
        receipt = preview();
        screen = 'preview';
        stats.previews++;
        break;
      case 'back':
        assert.equal(screen, 'preview');
        discard();
        break;
      case 'cancel':
        assert.ok(screen === 'edit' || screen === 'preview');
        if (inject('consume')) draft.used++;
        requests.clear();
        discard();
        screen = 'home';
        stats.cancels++;
        break;
      default: throw Error('未支持的费用操作');
    }
    return read();
  }

  return { perform, stats, close() {
    if (stats.closed) return;
    requests.clear();
    window?.close();
    stats.closed = true;
    if (inject('cleanup')) throw Error('恢复失败');
  } };
}
