// Optional, read-only checks against the adjacent App checkout. Compile only
// the requested pure declarations, never the imports, UI or startup code.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const app = resolve(import.meta.dirname, '../../../../app-monorepo');

const sharedSources = new Set([
  'packages/shared/types/swap/types.ts',
  'packages/shared/src/routes/swap.ts',
  'packages/shared/src/utils/swapQuoteSortUtils.ts',
  'packages/shared/src/utils/swapEntryUtils.ts',
]);

export function appFunctions(relativePath, names, { bigNumber = false, bindings = {}, expose = [] } = {}) {
  const file = resolve(app, relativePath);
  if (!sharedSources.has(relativePath) && (!file.startsWith(app + '/packages/kit/src/') || !file.endsWith('.ts')))
    throw Error('无效的组件路径');
  const modelName = process.env.QA_STATE_MODEL;
  if ((modelName && !modelName.endsWith('-app')) || !existsSync(file)) return null;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const selected = source.statements.filter(node =>
    (ts.isFunctionDeclaration(node) || ts.isEnumDeclaration(node)) && names.includes(node.name?.text));
  for (const name of names) {
    if (selected.filter(node => node.name.text === name).length !== 1)
      throw Error('组件声明缺失或重复 ' + name);
  }
  const context = { ...bindings, exports: {} };
  if (bigNumber) {
    if (!source.statements.some(s => ts.isImportDeclaration(s) &&
      s.moduleSpecifier.text === 'bignumber.js' && s.importClause?.name?.text === 'BigNumber'))
      throw Error('BigNumber 数值依赖发生变化');
    const require = createRequire(file);
    try { require.resolve('bignumber.js'); }
    catch (e) { if (e.code === 'MODULE_NOT_FOUND') return null; throw e; }
    context.BigNumber = require('bignumber.js');
  }
  // Only explicitly selected private functions can be exposed to a local test.
  if (expose.some(name => !selected.some(s => ts.isFunctionDeclaration(s) && s.name.text === name)))
    throw Error('未选中对应的组件函数');
  const body = selected.map(s => s.getText(source)).join('\n') +
    (expose.length ? '\nexport { ' + expose.join(', ') + ' };' : '');
  const code = ts.transpileModule(body, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, context, { filename: file, timeout: 1000 });
  return context.exports;
}
