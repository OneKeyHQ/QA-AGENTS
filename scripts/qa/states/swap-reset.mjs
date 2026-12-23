// Exercise the actual reset callback without loading the App or opening a quote stream.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Script } from 'node:vm';
import ts from 'typescript';

const file = resolve(import.meta.dirname, '../../../../app-monorepo/packages/kit/src/states/jotai/contexts/swap/actions.ts');

function loadReset() {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const fields = source.statements
    .filter(node => ts.isClassDeclaration(node) && node.name?.text === 'ContentJotaiActionsSwap')
    .flatMap(node => node.members.filter(member => member.name?.text === 'resetQuoteAction'));
  assert.equal(fields.length, 1, 'Swap 重置方法缺失或重复');
  const call = fields[0].initializer;
  assert.ok(call && ts.isCallExpression(call) && call.expression.getText(source) === 'contextAtomMethod');
  assert.ok(call.arguments.length === 1 && ts.isArrowFunction(call.arguments[0]));
  const code = ts.transpileModule('(' + call.arguments[0].getText(source) + ')(get, set)', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Script(code, { filename: file });
}

const reset = existsSync(file) ? loadReset() : null;
export const resetSwapQuote = !reset ? null : async ({ id, amount, previousQuote }) => {
  assert.ok(id != null && (amount === '' || amount === '0'), '仅适用有请求编号的清空或归零场景');
  const closed = [];
  // Seed non-empty event fields to detect missing cleanup even before the first quote.
  const state = {
    swapTypeSwitchAtom: 'swap',
    swapSelectFromTokenAtom: { symbol: 'ETH' },
    swapSelectToTokenAtom: { symbol: 'USDC' },
    swapFromTokenAmountAtom: { value: amount, isInput: true },
    swapToTokenAmountAtom: { value: previousQuote?.toAmount ?? '', isInput: false },
    swapQuoteActionLockAtom: { quoteRequestId: id, actionLock: true },
    swapQuoteListAtom: previousQuote ? [structuredClone(previousQuote)] : [],
    swapQuoteFetchingAtom: true,
    swapQuoteEventErrorAtom: { message: 'old' },
    swapQuoteCurrentEventProviderKeysAtom: ['0x'],
    swapQuoteCurrentEventReceivedCountAtom: 1,
    swapQuoteEventCompletedAtom: true,
    swapQuoteEventTotalCountAtom: { eventId: id, count: 1 },
    swapManualSelectQuoteProvidersAtom: ['0x'],
    rateDifferenceAtom: 1,
  };
  const get = key => {
    assert.ok(Object.hasOwn(state, key), '未知 Swap 状态 ' + key);
    return state[key];
  };
  const set = (key, update) => {
    const before = get(key);
    state[key] = typeof update === 'function' ? update(before) : update;
  };
  const atoms = Object.fromEntries(Object.keys(state).map(key => [key, () => key]));
  await reset.runInNewContext({
    ...atoms, get, set, ESwapTabSwitchType: { STOCK: 'stock' }, closeQuoteEvent: key => closed.push(key),
  }, { timeout: 1000 });
  const result = structuredClone(state);
  assert.deepEqual(closed, [id]);
  assert.deepEqual(result.swapQuoteActionLockAtom, { quoteRequestId: id, actionLock: false });
  assert.deepEqual(result.swapFromTokenAmountAtom, { value: amount, isInput: true });
  // Only an empty string clears the opposite amount. Zero still invalidates the quote.
  if (amount === '') assert.deepEqual(result.swapToTokenAmountAtom, { value: '', isInput: false });
  assert.deepEqual(result.swapQuoteListAtom, []);
  assert.deepEqual(result.swapQuoteEventTotalCountAtom, { count: 0 });
  assert.deepEqual(result.swapQuoteCurrentEventProviderKeysAtom, []);
  assert.equal(result.swapQuoteCurrentEventReceivedCountAtom, 0);
  assert.equal(result.swapQuoteEventCompletedAtom, false);
  assert.equal(result.swapQuoteFetchingAtom, false);
  assert.equal(result.swapQuoteEventErrorAtom, undefined);
  assert.equal(result.swapManualSelectQuoteProvidersAtom, undefined);
  assert.equal(result.rateDifferenceAtom, undefined);
  return {
    active: result.swapQuoteActionLockAtom.actionLock, input: result.swapFromTokenAmountAtom.value,
    received: result.swapToTokenAmountAtom.value, quotes: result.swapQuoteListAtom,
    count: result.swapQuoteEventTotalCountAtom.count, closed,
  };
};
