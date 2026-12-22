import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const app = process.env.APP_MONOREPO_PATH || resolve(import.meta.dirname, '../../../app-monorepo');

export async function extract(file, { className, methods = [], functions = [], constants = [] }) {
  const text = (await readFile(resolve(app, 'packages', file), 'utf8')).replaceAll('\r\n', '\n');
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const cls = ast.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === className);
  const selected = [
    ...constants.map(name => ast.statements.find(n => ts.isVariableStatement(n) &&
      n.declarationList.declarations.some(d => d.name.getText(ast) === name))),
    ...functions.map(name => ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name)),
    ...methods.map(name => cls?.members.find(n => ts.isMethodDeclaration(n) && n.name?.getText(ast) === name)),
  ];
  return selected.map(n => {
    if (!n || (!ts.isVariableStatement(n) && !n.body)) return '';
    const start = ts.getDecorators(n)?.at(-1)?.end ?? n.getStart(ast);
    return text.slice(start, n.end).trim().replace(/^export /, '');
  }).join('\n');
}

// Check fingerprints of the exact input BEFORE transpiling. Never execute changed
// local sources until the selected bodies have been reviewed again (69a579bad8).
export async function reviewed(parts, fingerprint) {
  let source;
  try {
    source = (await Promise.all(parts)).join('\n');
  } catch (error) {
    if (error.code === 'ENOENT') return { skip: '缺少 app-monorepo 客户端源码，可通过 APP_MONOREPO_PATH 指定' };
    throw error;
  }
  if (createHash('sha256').update(source).digest('hex') !== fingerprint) {
    return { skip: '客户端方法已变化，需复核后再更新离线测试指纹' };
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  });
  return { create: mocks => runInNewContext(outputText + '\nnew Subject()', mocks, {
    timeout: 500, contextCodeGeneration: { strings: false, wasm: false },
  }) };
}
