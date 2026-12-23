// Pure unit and display arithmetic. Callers must supply both asset precisions.
import assert from 'node:assert/strict';

function scale(decimals) {
  assert.ok(Number.isInteger(decimals) && decimals >= 0 && decimals <= 36, '币种精度无效');
  return 10n ** BigInt(decimals);
}

export function toUnits(text, decimals) {
  const unit = scale(decimals);
  assert.ok(typeof text === 'string' && text.length <= 120 && /^\d+(?:\.\d+)?$/.test(text),
    '金额必须是完整十进制字符串');
  const [whole, fraction = ''] = text.split('.');
  assert.ok(!/[1-9]/.test(fraction.slice(decimals)), '超出最小有效单位');
  return BigInt(whole) * unit + BigInt(fraction.slice(0, decimals).padEnd(decimals, '0'));
}

export function formatUnits(units, decimals) {
  const unit = scale(decimals);
  assert.ok(typeof units === 'bigint' && units >= 0n);
  const fraction = String(units % unit).padStart(decimals, '0').replace(/0+$/, '');
  return String(units / unit) + (fraction ? '.' + fraction : '');
}

export function maxUnits(balance, reserve) {
  assert.ok(typeof balance === 'bigint' && typeof reserve === 'bigint' && balance >= 0n && reserve >= 0n);
  return balance > reserve ? balance - reserve : 0n;
}

export function assertAmount(expectedText, actualText, decimals) {
  const expected = formatUnits(toUnits(expectedText, decimals), decimals);
  const actual = formatUnits(toUnits(actualText, decimals), decimals);
  assert.equal(actual, expected, '金额不一致，预期 ' + expected + '，实际 ' + actual);
}

export function blocked(message) {
  return Object.assign(new Error(message), { blocked: true });
}

export function decimal(value) {
  const places = typeof value === 'string' ? (value.split('.')[1] ?? '').length : 0;
  const n=toUnits(value, places);
  if (!n) throw Error('金额或单价必须为正数');
  return {n,places};
}

// Compare both the rounded value beneath the input and the converted editable
// value. The former may show "< $0.01" while the latter retains more digits.
export function fiatExpectation(quantity, terms) {
  if (!terms || !/^[A-Z]{3}$/.test(terms.currency ?? '') ||
      !Number.isInteger(terms.decimals) || terms.decimals<0 || terms.decimals>12)
    throw blocked('缺少本次法币币种或显示精度');
  let price;
  try { price=decimal(terms.price); } catch { throw blocked('缺少本次独立核实的正数单价'); }
  const qty=decimal(quantity);
  const places=qty.places+price.places;
  if (places>36) throw blocked('法币换算超出支持精度');
  const units=qty.n*price.n, den=10n**BigInt(places);
  const scaled=units*10n**BigInt(terms.decimals);
  const small=scaled<den;
  const display=small ? 1n : (2n*scaled+den)/(2n*den);
  const symbol=new Intl.NumberFormat('en-US',{style:'currency',currency:terms.currency})
    .formatToParts(0).find(p=>p.type==='currency')?.value;
  return {display,small,symbol:terms.symbol || symbol,exact:formatUnits(units,places)};
}
