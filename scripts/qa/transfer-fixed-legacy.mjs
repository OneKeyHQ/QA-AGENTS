// Compare the old decision on one synthetic observation. The ordinary
// transfer runner is read as syntax only. No sessions, accounts or RPC.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { readCosmosPreview } from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';
import { assertAmount, blocked, formatUnits, reserveUnits, toUnits } from '../../src/tests/shared/transfer/cosmos/checks.mjs';
import { checkPreview } from './transfer-legacy-probe.mjs';

function source(file) {
  const text = readFileSync(new URL('../../src/tests/' + file, import.meta.url), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}
function declaration(scope, name) {
  const fn = scope.statements.find(s => ts.isFunctionDeclaration(s) && s.name.text === name);
  if (!fn) throw Error('Missing original declaration: ' + name);
  return fn;
}
function initializer(file, key) {
  return file.statements.filter(ts.isVariableStatement).flatMap(s => s.declarationList.declarations)
    .find(d => d.name.getText() === key).initializer;
}
const value = (row,key) => row.properties.find(p => p.name?.getText() === key)?.initializer;
const chapter = source('desktop/transfer/cosmos/preview-chapters.mjs');
const factory = source('shared/transfer/software-wallet/transfer.mjs');
const cosmos = initializer(chapter,'sections').elements.flatMap(s => s.elements[1].elements)
  .filter(ts.isObjectLiteralExpression);
const evm = value(initializer(factory,'SOFTWARE_WALLET_TRANSFER_AUTOMATION_CASES'),'evm').elements;
const ids = ['COSMOS-L32','COSMOS-L34','COSMOS-L35','COSMOS-L36','EVM-009','EVM-012','EVM-016'];

function parameters(id) {
  const line = id.startsWith('COSMOS-L') ? Number(id.slice(8)) : null;
  const rows = line ? cosmos.filter(r => value(r,'line')?.text === String(line))
    : evm.filter(r => value(r,'id')?.text === id);
  if (rows.length !== 1) throw Error('Expected one fixed case: ' + id);
  const literal = key => {
    const node = value(rows[0],key);
    if (!node || !ts.isStringLiteral(node)) throw Error(id + ' needs a literal ' + key);
    return node.text;
  };
  const type = line ? 'preview' : literal('type');
  const tc = { id, line, type, network:literal('network'), token:literal('token'), amount:literal('amount') };
  if (value(rows[0],'memo')) tc.memo = literal('memo');
  if (type !== (id === 'EVM-012' ? 'invalid-amount' : 'preview') || tc.amount === 'Max')
    throw Error('Unexpected fixed case: ' + id);
  return Object.freeze(tc);
}
export const legacyFixedCases = Object.freeze(Object.fromEntries(ids.map(id=>[id,parameters(id)])));

// Use the original zero-step callback. Only the two observations (warning
// readback and button state) are supplied by the fixture.
const callbacks = declaration(factory,'runInvalidAmountCase').body.statements.filter(ts.isExpressionStatement)
  .map(s => s.expression).filter(ts.isAwaitExpression).map(s => s.expression)
  .filter(c => ts.isCallExpression(c) && c.expression.getText() === '_ss')
  .map(c => c.arguments[1]).filter(fn => fn.getText().includes('enterAmount('));
if (callbacks.length !== 1) throw Error('Missing or ambiguous legacy amount check');

async function zero(tc,{disabled,textMatched}) {
  if (typeof disabled !== 'boolean' || typeof textMatched !== 'boolean') throw blocked('缺少零值按钮或文案读数');
  const check = runInNewContext('(' + callbacks[0].getText() + ')', {
    tc, page:{}, enterAmount() {}, sleep() {},
    isFooterConfirmDisabled:async () => disabled,
    assertTextGroups:async () => { if (!textMatched) throw Error('no zero warning'); },
  });
  return check();
}

// Isolate the old checkQuote and its exact unit and reserve helpers. The
// original passive reader still checks sender, recipient, Memo and fee lines.
const helpers = ['requireData','verify','positive','exactDisplay','reserveFor']
  .map(name => declaration(chapter,name).getText());
const quote = declaration(declaration(chapter,'executeRow').body,'checkQuote');
const checkQuote = runInNewContext(`({tc,c,balance,observation}) => {
  ${helpers.join('\n')}
  const {line,memo,token:activeToken} = tc;
  const {feeToken,decimals,feeDecimals} = c;
  const currentProof = {memo}, expectedGas = null;
  const foreign = () => activeToken !== feeToken;
  const units = text => toUnits(text,decimals), feeUnits = text => toUnits(text,feeDecimals);
  const reserve = fee => reserveFor(c,fee);
  let ceiling, observations = 0;
  ${quote.getText()}
  return checkQuote(observation, tc.amount);
}`, { Buffer, toUnits, formatUnits, assertAmount, blocked, reserveUnits });

async function cosmosQuote(tc,{
  amount, fee, feeToken = tc.token, balance = '10', ratio = '1', decimals = 6, memo,
  expectedTo = 'fixture1aaaaaaaaaaaaaaaaaaaa', to = expectedTo, network = tc.network,
}) {
  const from = 'fixture1bbbbbbbbbbbbbbbbbbbb';
  const proof = {icon:'fixture-icon',memo:tc.memo,labels:{from:['sender'],to:['receiver']}};
  const raw = { network,from,to,level:'standard',icons:[proof.icon],labels:proof.labels,memo,
    amount:'-' + amount + ' ' + tc.token, fee:fee == null ? '' : fee + ' ' + feeToken };
  const observation = await readCosmosPreview({evaluate:async () => raw}, {
    token:tc.token, network:tc.network, recipientAddress:expectedTo, senderAddress:from, proof, timeout:0,
  });
  const c = {feeToken:tc.token, decimals, feeDecimals:decimals, ratio, source:'offline fixture'};
  return checkQuote({tc,c,balance:toUnits(balance,decimals),observation});
}

async function evmQuote(tc,{
  amount, fee, feeToken = tc.token === 'USDC' ? 'POL' : 'ETH',
  expectedTo = 'fixture-recipient', to = expectedTo, network = tc.network,
}) {
  const charge = fee == null ? '' : ' Fee ' + fee + ' ' + feeToken;
  const allText = network + ' Send -' + amount + ' ' + tc.token + ' To ' + to + charge;
  const page = {evaluate:async () => ({allText,visibleTexts:[]})};
  // The ordinary preview path awaits the check and ignores its warning-only
  // return value. Network fee text groups for both originals are optional.
  await checkPreview(page,{...tc,recipientAddress:expectedTo});
}

export async function legacyFixed(id,snapshot) {
  if (!Object.hasOwn(legacyFixedCases,id)) throw Error('Unknown fixed case: ' + id);
  const tc = legacyFixedCases[id];
  const invalid = tc.type === 'invalid-amount';
  const layer = invalid ? 'runInvalidAmountCase' : tc.line ? 'readCosmosPreview + checkQuote' : 'assertPreviewPage';
  const result = (status,reason='') => ({id,layer,status,valid:status === 'passed',reason});
  try {
    if (invalid) return result('passed',await zero(tc,snapshot));
    if (tc.line) await cosmosQuote(tc,snapshot);
    else await evmQuote(tc,snapshot);
    return result('passed');
  } catch (err) {
    if (err.name !== 'Error' && err.name !== 'AssertionError') throw err;
    return result(err.blocked ? 'blocked' : 'failed',err.message);
  }
}
