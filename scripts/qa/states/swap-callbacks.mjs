// Extract only the requested closures. Never evaluate React hooks, dependencies or module startup.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Script } from 'node:vm';
import ts from 'typescript';

const file = resolve(import.meta.dirname, '../../../../app-monorepo/packages/kit/src/views/Swap/pages/components/SwapMainLand.tsx');
const allowed = new Set(['checkNativeTokenGasToast', 'onBalanceMaxPress', 'parseQuoteResultToSteps',
  'dialogClose', 'onPreSwapClose']);
const declarations = block => block.statements.filter(ts.isVariableStatement)
  .flatMap(statement => [...statement.declarationList.declarations]);
let source;

export function loadSwapCallbacks(names) {
  assert.ok(names.length && new Set(names).size === names.length && names.every(name => allowed.has(name)));
  if (!existsSync(file)) return null;
  source ??= ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const owners = declarations(source).filter(d => d.name.getText(source) === 'SwapMainLoad');
  assert.equal(owners.length, 1, 'Swap 主组件缺失或重复');
  const owner = owners[0].initializer;
  assert.ok(owner && ts.isArrowFunction(owner) && ts.isBlock(owner.body));
  const fields = declarations(owner.body);
  const body = names.map(name => {
    const matches = fields.filter(d => d.name.getText(source) === name);
    assert.equal(matches.length, 1, 'Swap 回调缺失或重复 ' + name);
    const call = matches[0].initializer;
    assert.ok(call && ts.isCallExpression(call) && call.expression.getText(source) === 'useCallback');
    const fn = call.arguments[0];
    assert.ok(fn && ts.isArrowFunction(fn) && !fn.modifiers?.length, '预期同步回调 ' + name);
    return 'const ' + name + ' = ' + fn.getText(source) + ';';
  }).join('\n');
  const code = ts.transpileModule(body + '\n({' + names.join(',') + '})', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const script = new Script(code, { filename: file });
  return bindings => script.runInNewContext({ ...bindings }, { timeout: 1000 });
}
