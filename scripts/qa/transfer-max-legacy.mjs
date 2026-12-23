// Compare amount decisions only. Read ordinary cases as syntax, never import
// their runner. No page, account, transaction or live fee lookup is needed.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { assertAmount, blocked, formatUnits, reserveUnits, toUnits } from '../../src/tests/shared/transfer/cosmos/checks.mjs';
import { checkPreview } from './transfer-legacy-probe.mjs';

function source(file) {
  const text = readFileSync(new URL('../../src/tests/' + file, import.meta.url), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}

function initializer(file, key) {
  return file.statements.filter(ts.isVariableStatement).flatMap(s => s.declarationList.declarations)
    .find(d => d.name.getText() === key).initializer;
}
const value = (row, key) => row.properties.find(p => p.name?.getText() === key)?.initializer;
const catalog = initializer(source('shared/transfer/software-wallet/transfer.mjs'), 'SOFTWARE_WALLET_TRANSFER_AUTOMATION_CASES');
const chapter = source('desktop/transfer/cosmos/preview-chapters.mjs');
const juno = 'COSMOS-L31';
const ids = ['EVM-002', 'EVM-008', 'EVM-010', 'EVM-011', 'EVM-013', 'EVM-014', 'EVM-015', 'TRON-004', juno];

function parameters(id) {
  const rows = id === juno
    ? initializer(chapter, 'sections').elements.flatMap(section => section.elements[1].elements)
      .filter(row => ts.isObjectLiteralExpression(row) && value(row, 'line')?.text === '31')
    : value(catalog, id.split('-')[0].toLowerCase()).elements.filter(row => value(row, 'id')?.text === id);
  if (rows.length !== 1) throw Error('Expected one Max case for ' + id);
  function literal(key) {
    const node = value(rows[0], key);
    if (!node || !ts.isStringLiteral(node)) throw Error(id + ' needs a literal ' + key);
    return node.text;
  }
  const type = id === juno ? 'preview' : literal('type');
  const tc = { id, network: literal('network'), token: literal('token'), type, amount: literal('amount') };
  if (type !== 'preview' || tc.amount !== 'Max') throw Error('Not a Max preview: ' + id);
  return Object.freeze(tc);
}

export const legacyMaxCases = Object.freeze(Object.fromEntries(ids.map(id => [id, parameters(id)])));

// L31 already verifies the exact outgoing amount. Isolate the original nested
// assertion and its pure dependencies, with fresh closure state per quote.
function declaration(scope, name) {
  const fn = scope.statements.find(s => ts.isFunctionDeclaration(s) && s.name.text === name);
  if (!fn) throw Error('Missing Cosmos declaration: ' + name);
  return fn;
}
const helpers = ['requireData', 'verify', 'positive', 'exactDisplay', 'reserveFor']
  .map(name => declaration(chapter, name).getText());
const quote = declaration(declaration(chapter, 'executeRow').body, 'checkQuote');
const checkJuno = runInNewContext(`({c,balance,held,observation}) => {
  ${helpers.join('\n')}
  const {feeToken, feeDecimals, decimals} = c;
  const activeToken = feeToken, line = 31, expectedGas = null, memo = undefined;
  const units = text => toUnits(text, decimals), feeUnits = units, foreign = () => false;
  const reserve = fee => {
    if (c.ratio === undefined) return held;
    const calculated = reserveFor(c, fee);
    requireData(calculated === held, '预留与独立倍率不一致');
    return calculated;
  };
  let ceiling, observations = 0;
  ${quote.getText()}
  return checkQuote(observation, 'Max');
}`, { toUnits, formatUnits, assertAmount, blocked, reserveUnits });

function junoQuote({ balance, reserve, fee, amount, ratio, referenceFee }) {
  if (balance == null || reserve == null) throw blocked('缺少独立余额或预留');
  const c = {
    feeToken: legacyMaxCases[juno].token, decimals: 6, feeDecimals: 6, ratio,
    source: 'offline fixture', multiFee: false, referenceFee,
  };
  checkJuno({
    c, balance: toUnits(balance, 6), held: toUnits(reserve, 6),
    observation: { amount, fee, level: 'standard' },
  });
}

export async function legacyMax(id, snapshot) {
  if (!Object.hasOwn(legacyMaxCases, id)) throw Error('Unknown Max case: ' + id);
  const tc = legacyMaxCases[id];
  const layer = id === juno ? 'executeRow.checkQuote' : 'assertPreviewPage';
  const result = (status, fields, reason = '') => ({ id, status, valid: status === 'passed', fields, reason, layer });
  try {
    if (id === juno) {
      junoQuote(snapshot);
      return result('passed', ['fee', 'amount', 'reserve']);
    }
    const { amount, fee, feeToken = tc.token === 'USDC' ? (tc.network === 'Polygon' ? 'POL' : 'ETH') : tc.token } = snapshot;
    const allText = tc.network + ' Send -' + amount + ' ' + tc.token + ' Fee ' + fee + ' ' + feeToken;
    const page = { evaluate: async () => ({ allText, visibleTexts: [] }) };
    const response = await checkPreview(page, tc);
    return result(response.valid ? 'passed' : 'failed', Array.from(response.checks, c => c.field));
  } catch (err) {
    // A broken harness or missing dependency is never a detected defect.
    if (err.name !== 'Error' && err.name !== 'AssertionError') throw err;
    return result(err.blocked ? 'blocked' : 'failed', [], err.message);
  }
}
