import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { fixedProfiles } from './transfer-fixed-profiles.mjs';
import { exerciseFixed } from './transfer-fixed.mjs';

const faults = [
  ['COSMOS-L32','memoClearsAddress','memo'], ['COSMOS-L32','memoResidue','memo'],
  ['COSMOS-L34','recipientResidue','address'], ['COSMOS-L35','precisionEnabled','enter'],
  ['COSMOS-L36','splitEmoji','erase'], ['EVM-009','wrongAsset','preview'],
  ['EVM-009','feeShortEnabled','balance'], ['EVM-012','zeroHint','enter'],
  ['EVM-016','manualDrift','resolve'], ['EVM-016','staleQuote','resolve'],
  ['COSMOS-L35','wrongFee','preview'], ['EVM-009','missingFee','preview'],
  ['EVM-012','cleanup',undefined],
];

export async function probeFixed(dom=false) {
  const probes = [];
  for (const [id,fault,op] of faults) {
    const t = fixedProfiles.find(p=>p.id === id);
    const {status,firstFailure,cleanup,context} = await exerciseFixed(t,{dom,fault});
    assert.ok(cleanup.closed);
    assert.equal(cleanup.faults,1,fault);
    assert.equal(status,fault === 'missingFee' ? 'blocked' : 'failed',fault);
    assert.equal(firstFailure.command?.op,op,fault);
    assert.notEqual(firstFailure.phase,'evidence');
    const {counterexamplePath} = context.generation;
    if (firstFailure.phase === 'generated') assert.ok(counterexamplePath);
    probes.push({id,fault,status,...firstFailure,...(counterexamplePath && {counterexamplePath})});
  }
  return probes;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await probeFixed(true),null,2));
