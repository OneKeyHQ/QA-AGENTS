// Local Max editor. Its pricing and input handling are independent of the
// reference model. Responses only arrive through explicit resolve commands.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createForm } from './transfer-offline-form.mjs';

function units(text) {
  assert.ok(typeof text === 'string' && /^\d{1,120}$/.test(text), '需要无符号最小单位字符串');
  return BigInt(text);
}

function display(amount, decimals) {
  const digits = String(amount).padStart(decimals + 1, '0');
  if (!decimals) return digits;
  return (digits.slice(0, -decimals) + '.' + digits.slice(-decimals)).replace(/\.?0+$/, '');
}

function parse(text, decimals) {
  assert.ok(typeof text === 'string' && text.length <= 120 && /^\d+(?:\.\d+)?$/.test(text));
  const [whole, fraction = ''] = text.split('.');
  assert.ok(!/[1-9]/.test(fraction.slice(decimals)), '超出资产精度');
  return BigInt(whole + fraction.slice(0, decimals).padEnd(decimals, '0'));
}

function price(t, quote, inject) {
  let fee;
  switch (t.policy) {
    case 'reserve': {
      fee = units(quote.fee);
      const scaled = fee * units(t.numerator);
      const divisor = units(t.denominator);
      return { fee, reserve: scaled / divisor + (scaled % divisor ? 1n : 0n) };
    }
    case 'gas':
      fee = units(quote.gasLimit) * units(quote.gasPrice);
      break;
    case 'cap':
      fee = units(quote.gasLimit) * (units(quote.base) + units(quote.tip));
      break;
    case 'split':
      fee = units(quote.l1) + units(quote.l2);
      break;
    case 'inclusive': {
      const l1 = units(quote.l1);
      fee = units(quote.total);
      assert.ok(fee >= l1);
      if (l1 && inject('doubleL1')) fee += l1;
      break;
    }
    case 'resource': {
      assert.equal(typeof quote.activated, 'boolean');
      const deficit = units(quote.bandwidth) - units(quote.covered);
      const activation = units(quote.activation);
      fee = (deficit > 0n ? deficit : 0n) * units(quote.unitPrice);
      if (!quote.activated && activation && !inject('ignoreActivation')) fee += activation;
      break;
    }
    default: throw Error('未知费用策略');
  }
  return { fee, reserve: fee };
}

export function createMaxForm(initial, { dom = false, fault } = {}) {
  let t, step, separate;
  const window = dom ? new JSDOM('<input><label><input type="checkbox">Max</label><button>Next</button>').window : null;
  const [input, max] = window?.document.querySelectorAll('input') ?? [{ value: '' }, {}];
  const next = window?.document.querySelector('button') ?? {};
  const stats = { opens: 0, previews: 0, cancels: 0, faults: 0, closed: false };
  const requests = new Map();
  let screen = 'home', balance, gas, quote, charge, pendingVersion, receipt;

  function inject(name) {
    if (fault !== name || stats.faults) return false;
    stats.faults++;
    return true;
  }

  function setBalances(snapshot) {
    units(snapshot.balance);
    units(snapshot.gas);
    if (!separate) assert.equal(snapshot.balance, snapshot.gas);
    ({ balance, gas } = snapshot);
  }

  function setQuote(updated) {
    assert.ok(Number.isSafeInteger(updated.version) && updated.version > 0);
    assert.ok(typeof updated.to === 'string' && updated.to.trim());
    charge = price(t, updated, inject);
    quote = { ...updated };
  }

  function discard() {
    requests.clear();
    pendingVersion = undefined;
  }

  function setContext(target, snapshot) {
    discard();
    t = target;
    step = units(t.step);
    assert.ok(step > 0n);
    separate = t.assetId !== t.feeAssetId;
    setBalances(snapshot);
    setQuote(snapshot.quote);
  }

  function limit() {
    const available = units(balance) - (separate ? 0n : charge.reserve);
    return available > 0n ? available / step * step : 0n;
  }

  function refresh() {
    if (!max.checked) return;
    let amount = limit();
    if (separate && amount && charge.reserve && inject('foreignDeduct'))
      amount = amount > charge.reserve ? amount - charge.reserve : 0n;
    input.value = display(amount, t.decimals);
  }

  function read() {
    if (screen === 'home')
      return { screen, submitted: false, history: 0, previewOpen: false, balance, gas };
    const value = input.value;
    const pending = pendingVersion !== undefined;
    let reason = '';
    if (pending) reason = 'pending';
    else if (!value) reason = 'empty';
    else if (separate && units(gas) < charge.reserve) reason = 'fee';
    else {
      const amount = parse(value, t.decimals), upper = limit();
      if (!upper || !amount) reason = 'zero';
      else if (amount > upper || amount % step !== 0n) reason = 'excess';
    }
    next.disabled = Boolean(reason);
    if ((reason === 'pending' && inject('pendingEnabled')) ||
        (reason === 'fee' && inject('feeShortEnabled'))) next.disabled = false;
    const row = { screen, networkId: t.networkId, assetId: t.assetId, balance, gas,
      quote: { ...quote }, selected: max.checked, value, pending, disabled: next.disabled, reason };
    if (screen === 'preview') row.receipt = { ...receipt };
    return row;
  }

  function readAmount(op) {
    const drift = op === 'fiat' && inject('fiatDrift');
    const editor = createForm({ ...t, available: display(units(balance), t.decimals),
      to: quote.to, fee: display(charge.fee, t.feeDecimals) }, { dom, fault: drift ? 'fiatDrift' : undefined });
    try {
      editor.open();
      editor.enter(input.value);
      if (op === 'fiat') return editor.fiat();
      const row = editor.preview();
      if (inject('zeroReceipt')) row.amount = '0';
      if (inject('minusOne')) row.amount = display(parse(row.amount, t.decimals) - 1n, t.decimals);
      if (inject('wrongNetwork')) row.networkId += '-other';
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
        setContext(initial, cmd.snapshot);
        if (!input.value || !inject('residue')) input.value = '';
        max.checked = false;
        screen = 'edit';
        stats.opens++;
        break;
      case 'switch':
        if (inject('switchResidue')) break;
        setContext(cmd.target, cmd.snapshot);
        refresh();
        break;
      case 'fiat': {
        const fiat = readAmount('fiat');
        input.value = fiat.value;
        return { ...read(), fiat };
      }
      case 'max':
        max.checked = true;
        refresh();
        break;
      case 'enter':
        assert.ok(cmd.mode === 'paste' || cmd.mode === 'type');
        max.checked = false;
        input.value = '';
        next.disabled = true;
        if (cmd.value !== '') parse(cmd.value, t.decimals);
        if (dom && cmd.mode === 'paste') input.setRangeText(cmd.value, 0, 0, 'end');
        else input.value = cmd.value;
        break;
      case 'balance':
        if (cmd.networkId !== undefined && cmd.networkId !== t.networkId) break;
        setBalances(cmd);
        refresh();
        break;
      case 'request':
        assert.ok(Number.isSafeInteger(cmd.quote.version) && cmd.quote.version > 0);
        pendingVersion = cmd.quote.version;
        requests.set(pendingVersion, { ...cmd.quote });
        break;
      case 'discard':
        discard();
        break;
      case 'resolve': {
        const updated = requests.get(cmd.version);
        requests.delete(cmd.version);
        if (!updated || (cmd.version !== pendingVersion && !inject('staleQuote'))) break;
        setQuote(updated);
        pendingVersion = undefined;
        if (!max.checked && input.value && inject('manualDrift')) max.checked = true;
        refresh();
        break;
      }
      case 'preview':
        if (next.disabled) break;
        receipt = readAmount('preview');
        stats.previews++;
        screen = 'preview';
        break;
      case 'back':
        assert.equal(screen, 'preview');
        receipt = undefined;
        screen = 'edit';
        break;
      case 'cancel':
        assert.ok(screen === 'edit' || screen === 'preview');
        discard();
        receipt = undefined;
        screen = 'home';
        stats.cancels++;
        break;
      default: throw Error('未知的 Max 操作');
    }
    return read();
  }

  return { perform, stats, close() {
    if (stats.closed) return;
    discard();
    window?.close();
    stats.closed = true;
    if (inject('cleanup')) throw Error('恢复失败');
  } };
}
