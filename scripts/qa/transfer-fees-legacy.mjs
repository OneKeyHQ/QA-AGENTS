// Only the checks after a ready preview. Read the ordinary case table as
// syntax and never import the transfer factory, an account or a transport.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { checkPreview } from './transfer-legacy-probe.mjs';

const file = 'shared/transfer/software-wallet/transfer.mjs';
const source = readFileSync(new URL('../../src/tests/' + file, import.meta.url), 'utf8');
const { statements } = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const catalog = statements.filter(ts.isVariableStatement).flatMap(s=>s.declarationList.declarations)
  .find(d=>d.name.getText()==='SOFTWARE_WALLET_TRANSFER_AUTOMATION_CASES').initializer;
const field = (row,key)=>row.properties.find(p=>p.name?.getText()===key)?.initializer;

function stringLiteral(node) {
  if (!node || !ts.isStringLiteral(node)) throw Error('Expected a literal legacy preview parameter');
  return node.text;
}

function textGroups(node) {
  if (!node) return Object.freeze([]);
  if (!ts.isArrayLiteralExpression(node)) throw Error('Expected a literal preview text group list');
  return Object.freeze(node.elements.map(group=>{
    if (!ts.isArrayLiteralExpression(group)) throw Error('Expected literal preview alternatives');
    return Object.freeze(group.elements.map(stringLiteral));
  }));
}

function parameters(id) {
  const cases = field(catalog,id.split('-')[0].toLowerCase());
  const rows = cases.elements.filter(c=>field(c,'id')?.text===id);
  if (rows.length!==1) throw Error('Expected one original preview for '+id);
  const get = key=>field(rows[0],key);
  const tc = {id};
  for (const key of ['network','token','amount','type']) tc[key] = stringLiteral(get(key));
  if (tc.type!=='preview' || tc.amount==='Max') throw Error('Unexpected original preview type for '+id);
  tc.optionalPreviewTextGroups = textGroups(get('optionalPreviewTextGroups'));
  tc.requiredPreviewTextGroups = textGroups(get('requiredPreviewTextGroups'));
  if (get('feeToken')) tc.feeToken = stringLiteral(get('feeToken'));
  return Object.freeze(tc);
}

const ids = ['EVM-005','EVM-006','TRON-001'];
export const legacyFeeCases = Object.freeze(Object.fromEntries(ids.map(id=>[id,parameters(id)])));

// Reuse both original text checks. Supply their passive view of the same
// synthetic preview without running the page navigation or submission code.
function declaration(name) {
  const matches = statements.filter(s=>ts.isFunctionDeclaration(s) && s.name.text===name);
  if (matches.length!==1) throw Error('Missing or ambiguous preview check '+name);
  return matches[0].getText();
}
const helpers = ['findMissingGroups','assertTextGroups','checkOptionalTextGroups'].map(declaration);
const { assertTextGroups,checkOptionalTextGroups } = runInNewContext(
  helpers.join('\n')+'\n({assertTextGroups,checkOptionalTextGroups})',
  {getVisibleText:async page=>page.text.slice(0,8000)},
);

function previewText(tc,r) {
  const parts = [r.network ?? tc.network,'Send','-'+(r.amount ?? ''),r.token ?? tc.token,'To',r.to];
  if (r.fee!=null) parts.push('Fee',r.fee,r.feeToken);
  for (const [key,label] of [['energy','Energy'],['bandwidth','Bandwidth']]) {
    const resource = r.resources?.[key];
    if (resource) parts.push(label,resource.required,resource.covered,resource.deficit,resource.rate);
  }
  return parts.join(' ');
}

export async function legacyFee(id,receipt) {
  if (!Object.hasOwn(legacyFeeCases,id)) throw Error('Unknown legacy fee case '+id);
  const tc = legacyFeeCases[id];
  const result = {id,layer:'assertPreviewPage + checkOptionalTextGroups',optionalMissing:[],warnings:[]};
  if (!receipt || typeof receipt.expectedTo!=='string' || !receipt.expectedTo.trim())
    return {...result,status:'blocked',reason:'缺少独立的原收款地址'};
  const text = previewText(tc,receipt);
  const page = {text,evaluate:async()=>({allText:text.slice(0,3000),visibleTexts:[]})};
  try {
    const preview = await checkPreview(page,{network:tc.network,token:tc.token,
      amount:receipt.expectedAmount ?? tc.amount,recipientAddress:receipt.expectedTo});
    // Warnings in the helper's return value do not fail the original caller.
    result.warnings = Array.from(preview.checks).filter(c=>c.severity==='warn').map(c=>c.field);
    await assertTextGroups(page,tc.requiredPreviewTextGroups);
    result.optionalMissing = await checkOptionalTextGroups(page,[
      ...tc.optionalPreviewTextGroups,...(tc.feeToken ? [[tc.feeToken]] : []),
    ]);
    return {...result,status:'passed',reason:''};
  } catch (error) {
    // A failed dependency or invalid harness must never count as detection.
    if (error.name!=='Error' || !/^(预览页字段校验失败|缺少预期文案)/.test(error.message)) throw error;
    return {...result,status:'failed',reason:error.message};
  }
}
