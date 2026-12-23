// Desktop ETH → USDC. Only the two field callbacks run, without rendering or reading the clipboard.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Script } from 'node:vm';
import ts from 'typescript';
import { appFunctions } from './app.mjs';

const swap = resolve(import.meta.dirname, '../../../../app-monorepo/packages/kit/src/views/Swap');
const validation = appFunctions('packages/kit/src/utils/validateAmountInput.ts', ['validateAmountInput']);
const types = appFunctions('packages/shared/types/swap/types.ts', ['ESwapTabSwitchType']);

function extract(path, select) {
  const file = resolve(swap, path);
  if (!existsSync(file)) return null;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const matches = [];
  function visit(node) {
    const callback = select(node);
    if (callback) matches.push(callback);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(matches.length, 1, 'Swap 金额回调缺失或重复 ' + path);
  const [fn] = matches;
  assert.ok(ts.isArrowFunction(fn) && !fn.modifiers?.length);
  const code = ts.transpileModule('(' + fn.getText() + ')', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Script(code, { filename: file });
}

const from = validation && extract('pages/components/SwapQuoteInput.tsx', node => {
  if (!ts.isJsxSelfClosingElement(node) || node.tagName.getText() !== 'SwapInputContainer') return;
  const attr = key => node.attributes.properties.find(a => a.name?.text === key)?.initializer?.expression;
  if (attr('direction')?.getText() === 'ESwapDirectionType.FROM') return attr('onAmountChange');
});
const to = from && types && extract('hooks/useSwapPro.ts', node => {
  if (!ts.isCallExpression(node) || node.expression.getText() !== 'useEffect') return;
  const owner = ts.findAncestor(node, ts.isFunctionDeclaration);
  if (owner?.name?.text !== 'useSwapLimitPriceCheck') return;
  const effect = node.arguments[0];
  if (effect.getText().includes('swapQuoteCurrentSelect') && effect.getText().includes('setToInputAmount')) return effect;
});

export const swapFields = !to ? null : {
  pay({ amount, typed, fromToken }) {
    const writes = [];
    const change = from.runInNewContext({ ...validation, fromToken, setFromInputAmount: v => writes.push(v) });
    const inputs = typed && amount ? Array.from(amount, (_, i) => amount.slice(0, i + 1)) : [amount];
    for (const value of inputs) change(value);
    assert.equal(writes.length, inputs.length);
    assert.ok(writes.every((v, i) => v.isInput === true && v.value === inputs[i]));
    return writes.at(-1).value;
  },
  receive({ fromToken, toToken, quote, equalTokenNoCaseSensitive }) {
    const writes = [];
    const sync = to.runInNewContext({
      ...types, swapTypeSwitchValue: types.ESwapTabSwitchType.SWAP,
      fromToken, toToken, swapQuoteCurrentSelect: quote, equalTokenNoCaseSensitive,
      checkWrappedTokenPair: () => false, setToInputAmount: v => writes.push(v),
    });
    sync();
    assert.equal(writes.length, 1);
    assert.ok(writes[0].isInput === false && typeof writes[0].value === 'string');
    return writes[0].value;
  },
};
