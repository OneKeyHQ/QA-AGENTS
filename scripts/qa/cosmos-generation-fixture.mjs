// Offline-only transport for the eight generated Desktop rows. Keep the simulated
// form's arithmetic and navigation independent of the regression model.
import assert from 'node:assert/strict';

function display(units, places) {
  assert.ok(units >= 0n);
  if (!places) return String(units);
  const digits = String(units).padStart(places + 1, '0');
  return (digits.slice(0, -places) + '.' + digits.slice(-places)).replace(/\.?0+$/, '');
}

function parse(text, places) {
  assert.match(text, /^\d+(?:\.\d+)?$/);
  const [whole, part = ''] = text.split('.');
  assert.ok(!/[1-9]/.test(part.slice(places)));
  return BigInt(whole + part.slice(0, places).padEnd(places, '0'));
}

export function fixture(spec, {
  fault, balance = 1000000n, fee = 12n, fast = 14n, ratio = '1', gas, decimals = 6,
} = {}) {
  const {line, token, network} = spec;
  const ibc = network === 'Osmosis' && token === 'ATOM';
  const feeToken = ibc ? 'OSMO' : token;
  const feeDecimals = ibc ? 6 : decimals;
  const charges = {Normal:fee, Fast:fast};
  const [whole, fraction = ''] = ratio.split('.');
  const scale = 10n ** BigInt(fraction.length);
  function hold(charge) {
    const part = charge * BigInt(fraction || 0);
    return charge * BigInt(whole) + part / scale + (part % scale ? 1n : 0n);
  }
  let funds = gas ?? hold(fee);
  const available = display(balance, decimals);
  const quotes = {Normal:display(fee, feeDecimals), Fast:display(fast, feeDecimals)};
  const config = {source:'offline fixture',icon:'https://fixture.invalid/'+token,
    decimals, feeToken, feeDecimals, ratio, available, quotes, referenceFee:quotes.Normal};

  const events = [];
  const stats = {opens:0, previews:0, changes:0, backs:0, rejects:0, snapshots:0,
    cancels:0, faults:0, starts:0, ends:0};
  let screen = 'home', auditing = false, level, input, mode, last, switches, edits;
  function requireScreen(expected) {
    assert.equal(screen, expected, 'Unexpected simulated navigation from ' + screen + ' to ' + expected);
  }
  function balances() {
    return {balances:{[token]:available,...(ibc ? {OSMO:display(funds,feeDecimals)} : {})},
      exact:{[token]:true,[feeToken]:true}};
  }
  function receipt() {
    const reserve = hold(charges[level]);
    const max = ibc ? balance : balance - reserve;
    let amount = input === 'Max' ? max : parse(input, decimals);
    let insufficient = ibc ? funds < reserve : amount > max;
    const correct = amount;
    if (fault === 'fixed' && last === undefined) amount -= 1n;
    if (fault === 'extra') {
      if (line === 45 && mode === 'paste' && amount >= 3n) amount -= 1n;
      if (line === 46 && switches >= 3 && input === 'Max') amount = last;
      if (line === 47 && edits >= 2 && input !== 'Max') amount = last;
      if (line === 48 && stats.opens >= 3 && last !== undefined) amount = last;
      if (line === 56 && amount >= 3n) amount -= 1n;
      if (line === 57 && funds > reserve + 1n && input === 'Max') amount -= 1n;
      if (line === 58 && funds > 0n && funds < reserve - 1n) {
        insufficient = false;
        stats.faults++;
      }
    }
    if (amount !== correct) stats.faults++;
    last = amount;
    return {amount:display(amount,decimals), fee:display(charges[level],feeDecimals), level, insufficient};
  }
  const ui = {
    async home() { requireScreen('home'); },
    async open({onSend} = {}) {
      requireScreen('home');
      onSend?.();
      screen = 'edit';
      input = undefined;
      level = 'Normal';
      switches = edits = 0;
      events.push('open');
      stats.opens++;
      return available;
    },
    async showPreview({onPreview,onReady} = {}) {
      requireScreen('edit');
      assert.ok(input, 'No valid amount to preview');
      onPreview?.();
      screen = 'preview';
      events.push('preview');
      stats.previews++;
      const result = receipt();
      if (!result.insufficient) onReady?.();
      return result;
    },
    async changeFee(previous,target) {
      requireScreen('preview');
      assert.equal(previous.level,level);
      level = target ?? (level === 'Normal' ? 'Fast' : 'Normal');
      assert.ok(Object.hasOwn(charges,level));
      switches++;
      stats.changes++;
      events.push('fee:'+level);
      return receipt();
    },
    async back() {
      requireScreen('preview');
      screen = 'edit';
      edits++;
      stats.backs++;
      events.push('back');
    },
    async cancel() {
      assert.notEqual(screen,'home');
      screen = 'home';
      stats.cancels++;
      events.push('cancel');
    },
    async restore() {
      if (screen !== 'home') await ui.cancel();
      events.push('restore');
    },
  };
  return {
    events, stats, config, ui, now:() => events.length,
    async prepare() { requireScreen('home'); events.push('prepare'); },
    async restoreNetwork() { requireScreen('home'); events.push('restoreNetwork'); },
    async waitSnapshot(units) {
      requireScreen('home');
      assert.ok(ibc && !auditing && units >= 0n);
      funds = units;
      stats.snapshots++;
      events.push('snapshot:'+units);
    },
    fields:{
      async enter(text,method = 'type') {
        requireScreen('edit');
        assert.ok(method === 'type' || method === 'paste');
        const value = text === 'Max' ? balance : parse(text,decimals);
        assert.ok(value > 0n && value <= balance);
        input = text;
        mode = method;
        events.push('enter:'+mode+':'+text);
        return display(value,decimals);
      },
      async reject(kind,text) {
        requireScreen('edit');
        assert.equal(kind,'excess');
        const excess = parse(text,decimals) - balance;
        assert.ok(excess > 0n);
        input = undefined;
        events.push('reject:'+text);
        stats.rejects++;
        if (fault === 'extra' && line === 70 && excess >= 2n) {
          stats.faults++;
          throw Error('超额输入未禁用预览');
        }
      },
      async clean() { events.push('clean'); },
    },
    audit:{
      async begin() {
        requireScreen('home');
        assert.ok(!auditing);
        auditing = true;
        stats.starts++;
        events.push('begin');
        return balances();
      },
      async end() {
        requireScreen('home');
        assert.ok(auditing);
        auditing = false;
        stats.ends++;
        events.push('end');
        return balances();
      },
      async readBalances() { requireScreen('home'); return balances(); },
      async check() {},
      async close() { events.push('close'); },
    },
  };
}
