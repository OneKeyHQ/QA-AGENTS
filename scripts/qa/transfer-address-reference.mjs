// Read-only, local cross-check of the exact validation functions. Neither
// the wallet nor any SDK entry point for transactions is instantiated.
import { controlledFields } from './transfer-recipient.mjs';
import { controlledFixed } from './transfer-fixed.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';

const app = join(import.meta.dirname,'../../../app-monorepo');
const core = join(app, 'packages/core/src/chains');
const evmFile = join(core, 'evm/sdkEvm/index.ts');
const cosmosFile = join(core, 'cosmos/sdkCosmos/address.ts');
const tronFile = join(app, 'packages/kit-bg/src/vaults/impls/tron/Vault.ts');
const ts = createRequire(evmFile)('typescript');

function extract(file, name, dependency, symbol) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const matches = source.statements.filter(node =>
    (ts.isFunctionDeclaration(node) && node.name?.text === name) ||
    (ts.isVariableStatement(node) && node.declarationList.declarations.length === 1 &&
      node.declarationList.declarations[0].name.getText() === name));
  const other = source.statements.find(s => ts.isImportDeclaration(s) &&
    s.moduleSpecifier.text === dependency && s.importClause?.namedBindings?.elements?.some(e => e.name.text === symbol));
  if (matches.length !== 1 || !other) throw Error('Cannot isolate validator ' + name);
  const code = ts.transpileModule(matches[0].getText(source), {
    compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  const impl = createRequire(file)(dependency)[symbol];
  if (!impl) throw Error('Missing validation library ' + symbol);
  return runInNewContext(code + '\nexports.' + name, {exports:{}, [symbol]:impl}, {filename:file});
}
const evm = extract(evmFile, 'validateEvmAddress', '@ethersproject/address', 'getAddress');
const cosmos = extract(cosmosFile, 'isValidAddress', 'bech32', 'bech32');

// Load only the static address utility used by Vault.validateAddress.
const req = createRequire(tronFile);
const tron = req(join(dirname(req.resolve('tronweb')), 'utils/address.js'));
const vault = readFileSync(tronFile, 'utf8');
if (!vault.includes('TronWeb.utils.address.isAddress(address)') ||
    !vault.includes('TronWeb.utils.address.fromHex(address)')) throw Error('Unexpected Tron validation path');

export async function reference(chain, text, prefix='cosmos') {
  if (typeof text !== 'string') throw TypeError('Expected a raw address string');
  if (chain === 'evm') {
    const {isValid, normalizedAddress} = await evm(text);
    return {valid:isValid, normalized:normalizedAddress};
  }
  if (chain === 'cosmos') {
    const valid = cosmos(text, prefix);
    return {valid, normalized:valid ? text : ''};
  }
  if (chain === 'tron') {
    const valid = tron.isAddress(text);
    return {valid, normalized:valid ? tron.fromHex(text) : ''};
  }
  throw RangeError('Unexpected chain');
}

// Deliberately separate from the portable offline suite. A missing checkout
// or changed function signature must be reported, never treated as parity.
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--fixed'))
  throw Error('地址对照只接受可选的 --fixed 参数');
const runSuite = args.length ? controlledFixed : controlledFields;
const results = {}, unique = {};
for (const seed of [20261221,...Array.from({length:32}, (_,i)=>i)]) {
  const run = await runSuite({seed,dom:false});
  if (!run.passed) throw Error('收款专项未通过 ' + seed);
  for (const row of run.rowResults) {
    const {fixed,generation,rules:{chain,prefix}} = row.context;
    const stats = results[chain] ??= {valid:0, invalid:0, different:0};
    const inputs = unique[chain] ??= new Set();
    for (const s of [...fixed.samples,...generation.samples]) {
      for (const {cmd,actual} of s.observations) {
        if (cmd.op !== 'address') continue;
        const result = await reference(chain,cmd.value,prefix);
        inputs.add(JSON.stringify([prefix,cmd.value]));
        stats[result.valid ? 'valid' : 'invalid']++;
        if (result.valid !== (actual.to !== null) || result.normalized !== (actual.to ?? '')) {
          stats.different++;
          console.error(row.id,seed,cmd.kind ?? cmd.mode,'收款地址格式或归一化结果不同');
          process.exitCode = 1;
        }
      }
    }
  }
}
for (const [chain,stats] of Object.entries(results)) stats.unique = unique[chain].size;
console.log(JSON.stringify(results,null,2));
