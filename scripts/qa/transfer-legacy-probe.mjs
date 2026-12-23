// Read only the original input literals and two isolated checks. Never import
// the ordinary transfer factory: its positive path can submit transactions.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function source(file) {
  const text = readFileSync(new URL('../../src/tests/' + file, import.meta.url), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}

const helper = source('helpers/transfer.mjs');
const factory = source('shared/transfer/software-wallet/transfer.mjs');
const catalog = factory.statements.filter(ts.isVariableStatement)
  .flatMap(s => s.declarationList.declarations)
  .find(d => d.name.getText() === 'SOFTWARE_WALLET_TRANSFER_AUTOMATION_CASES').initializer;
const value = (node, key) => node.properties.find(p => p.name.getText() === key)?.initializer;

function parameters(id) {
  const group = value(catalog, id.split('-')[0].toLowerCase());
  const rows = group.elements.filter(row => value(row, 'id')?.text === id);
  if (rows.length !== 1) throw Error('Expected exactly one legacy case: ' + id);
  const get = key => value(rows[0], key);
  const literal = key => {
    if (!get(key) || !ts.isStringLiteral(get(key))) throw Error(id + ' needs a literal ' + key);
    return get(key).text;
  };
  return Object.freeze({
    id, network: literal('network'), token: literal('token'), type: literal('type'),
    amount: get('amount') ? literal('amount') : null,
    verifyFiat: get('verifyFiat')?.kind === ts.SyntaxKind.TrueKeyword,
  });
}

const ids = ['EVM-001', 'EVM-003', 'EVM-004', 'EVM-007', 'TRON-002', 'TRON-003'];
export const legacyCases = Object.freeze(Object.fromEntries(ids.map(id => [id, parameters(id)])));

function declaration(file, name) {
  const node = file.statements.find(s => ts.isFunctionDeclaration(s) && s.name.text === name);
  if (!node) throw Error('Missing legacy check: ' + name);
  return node;
}

export const checkPreview = runInNewContext(
  '(' + declaration(helper, 'assertPreviewPage').getText().replace(/^export /, '') + ')',
  { console: { log() {} } },
);

// Collect the actual answer, even when a snapshot with a known fault passes.
// Broken mocks and missing dependencies must not look like detected faults.
async function observe(check) {
  try {
    return await check();
  } catch (err) {
    if (err.name !== 'Error' && err.name !== 'AssertionError') throw err;
    return { valid: false, reason: err.message };
  }
}

async function amountProbe(id, probe, actual, fee) {
  const tc = legacyCases[id] ?? parameters(id); // EVM-002 is a Max probe only.
  const allText = tc.network + ' Send -' + actual + ' ' + tc.token + ' Fee ' + fee + ' ' + tc.token;
  const page = { evaluate: async () => ({ allText, visibleTexts: [] }) };
  const result = await observe(() => checkPreview(page, tc));
  return {
    id, probe, expected: tc.amount, actual, fee, valid: result.valid,
    fields: Array.from(result.checks ?? [], c => c.field), reason: result.reason ?? '',
  };
}

// Select just the validation callback. Stub the two observations independently
// so that a disabled button can be tested without the required error message.
const invalid = declaration(factory, 'runInvalidAmountCase');
const callbacks = invalid.body.statements.filter(ts.isExpressionStatement)
  .map(s => s.expression).filter(ts.isAwaitExpression)
  .map(s => s.expression).filter(c => ts.isCallExpression(c) && c.expression.getText() === '_ss')
  .map(c => c.arguments[1]).filter(fn => fn.getText().includes('enterAmount('));
if (callbacks.length !== 1) throw Error('Missing or ambiguous legacy amount check');

async function zeroProbe(id, textMatched, disabled) {
  const check = runInNewContext('(' + callbacks[0].getText() + ')', {
    tc: legacyCases[id], page: {}, enterAmount() {}, sleep() {},
    isFooterConfirmDisabled: async () => disabled,
    assertTextGroups: async () => { if (!textMatched) throw Error('no zero warning'); },
  });
  const result = await observe(async () => ({ valid: true, reason: await check() }));
  return { id, textMatched, disabled, ...result };
}

// Run the old three-input sequence with the expected warning text. Only
// the enabled state changes between the control and mutant snapshots.
async function excessProbe(disabled) {
  const inputs = [];
  const field = {
    isVisible: async () => true, click() {}, fill(text) { if (text) inputs.push(text); },
    pressSequentially(text) { inputs.push(text); }, inputValue: async () => '',
  };
  const footer = {textContent:'资金不足', disabled};
  const context = {sleep() {}, document:{body:{textContent:'无法发送 0'}, querySelector:() => footer}};
  const check = runInNewContext('(' + declaration(helper, 'verifyInvalidAmounts')
    .getText().replace(/^export /, '') + ')', context);
  const result = await observe(async () => {
    await check({locator:() => ({first:() => field}), evaluate:fn => fn()});
    return {valid:true};
  });
  return {id:'EVM-003', inputs, disabled, ...result};
}

export async function probeLegacy() {
  return {
    scope: 'isolated legacy checks with synthetic observations only',
    amounts: await Promise.all([
      amountProbe('EVM-001', 'correct', '0.000001', '0.003'),
      amountProbe('EVM-001', 'wrong', '0.000002', '0.003'),
      amountProbe('EVM-001', 'feeOnly', '0.000002', '0.000001'),
      amountProbe('EVM-007', 'zero', '0', '0.003'),
      amountProbe('EVM-002', 'maxZero', '0', '0.003'),
      amountProbe('TRON-002', 'correct', '0.001', '0.001'),
      amountProbe('TRON-002', 'feeOnly', '0.002', '0.001'),
    ]),
    excess: await Promise.all([excessProbe(true), excessProbe(false)]),
    invalid: await Promise.all(['EVM-004', 'TRON-003'].flatMap(id => [
      zeroProbe(id, true, true), zeroProbe(id, false, true), zeroProbe(id, true, false),
    ])),
  };
}
