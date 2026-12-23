// Swap 09. Only extract the synchronous startup failure handler and the three
// reset writes from quoteAction. Neither the App nor its quote service is loaded.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Script } from 'node:vm';
import ts from 'typescript';

const file = resolve(import.meta.dirname, '../../../../app-monorepo/packages/kit/src/states/jotai/contexts/swap/actions.ts');

function loadHandlers() {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const fields = source.statements.filter(n => ts.isClassDeclaration(n) && n.name?.text === 'ContentJotaiActionsSwap')
    .flatMap(n => [...n.members]);
  function body(name) {
    const matches = fields.filter(n => n.name?.text === name);
    assert.equal(matches.length, 1, 'Swap 方法缺失或重复 ' + name);
    const call = matches[0].initializer;
    assert.ok(call && ts.isCallExpression(call) && call.expression.getText(source) === 'contextAtomMethod');
    const fn = call.arguments[0];
    assert.ok(ts.isArrowFunction(fn) && ts.isBlock(fn.body));
    return fn.body.statements;
  }
  const statements = body('runQuoteEvent');
  // Check the wiring without ever evaluating the transport.
  const transport = statements.filter(n => ts.isTryStatement(n) && n.tryBlock.statements.some(s => {
    if (!ts.isExpressionStatement(s) || !ts.isAwaitExpression(s.expression)) return false;
    const call = s.expression.expression;
    return ts.isCallExpression(call) && call.expression.getText(source) === 'backgroundApiProxy.serviceSwap.fetchQuotesEvents';
  }));
  assert.equal(transport.length, 1, '询价请求入口变化');
  assert.ok(transport[0].catchClause?.block.statements.some(s => ts.isExpressionStatement(s) &&
    s.expression.getText(source) === 'handleQuoteRequestFailure()'), '请求失败未接入当前处理器');
  const declarations = statements.filter(ts.isVariableStatement)
    .flatMap(n => [...n.declarationList.declarations]);
  const handlers = ['isActiveQuoteRequest', 'handleQuoteRequestFailure'].map(name => {
    const selected = declarations.filter(n => n.name.getText(source) === name);
    assert.equal(selected.length, 1, 'Swap 回调缺失或重复 ' + name);
    const fn = selected[0].initializer;
    assert.ok(fn && ts.isArrowFunction(fn) && !fn.modifiers?.length);
    return 'const ' + name + ' = ' + fn.getText(source) + ';';
  });
  const resetKeys = ['swapQuoteEventErrorAtom', 'swapQuoteEventCompletedAtom', 'swapShouldRefreshQuoteAtom'];
  const resets = body('quoteAction').filter(ts.isExpressionStatement).filter(({ expression: call }) =>
    ts.isCallExpression(call) && call.expression.getText(source) === 'set' &&
    resetKeys.some(key => call.arguments[0]?.getText(source) === key + '()'));
  assert.equal(resets.length, resetKeys.length, '重试状态清理入口变化');
  const code = handlers.join('\n') + '\n({ fail: handleQuoteRequestFailure, reset: () => {\n' +
    resets.map(n => n.getText(source)).join('\n') + '\n} })';
  return new Script(ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, { filename: file });
}

const handlers = existsSync(file) ? loadHandlers() : null;
export const failSwapRequest = !handlers ? null : ({ id }) => {
  assert.ok(typeof id === 'string' && id);
  const closed = [];
  const state = {
    swapQuoteActionLockAtom: { quoteRequestId: id, actionLock: true },
    swapQuoteEventCompletedAtom: false, swapQuoteFetchingAtom: true,
    swapShouldRefreshQuoteAtom: false, swapQuoteEventErrorAtom: undefined,
  };
  const read = () => ({
    refresh: state.swapShouldRefreshQuoteAtom, active: state.swapQuoteActionLockAtom.actionLock,
    complete: state.swapQuoteEventCompletedAtom, fetching: state.swapQuoteFetchingAtom,
  });
  const atoms = Object.fromEntries(Object.keys(state).map(key => [key, () => key]));
  const { fail, reset } = handlers.runInNewContext({
    ...atoms, quoteRequestId: id, closeQuoteEvent: key => closed.push(key),
    get: key => state[key],
    set(key, value) {
      assert.ok(Object.hasOwn(state, key));
      state[key] = typeof value === 'function' ? value(state[key]) : value;
    },
  }, { timeout: 1000 });
  fail();
  const failed = read();
  assert.deepEqual(failed, { refresh: true, active: false, complete: true, fetching: false });
  fail(); // Duplicate failure after unlock must not close twice.

  // A startup rejection does not supply a UI message. Seed a prior error to
  // check that a subsequent request also clears any stale message.
  state.swapQuoteEventErrorAtom = { message: 'old' };
  reset();
  assert.equal(state.swapQuoteEventErrorAtom, undefined);
  assert.equal(state.swapShouldRefreshQuoteAtom, false);
  assert.equal(state.swapQuoteEventCompletedAtom, false);
  state.swapQuoteActionLockAtom = { quoteRequestId: id + '-retry', actionLock: true };
  state.swapQuoteFetchingAtom = true;
  fail(); // Late rejection of the first request during retry.
  assert.deepEqual(read(), { refresh: false, active: true, complete: false, fetching: true });
  assert.deepEqual(closed, [id]);
  return failed;
};
