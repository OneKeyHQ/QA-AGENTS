// Negative controls for the isolated editor. No fault switches are exposed
// on the regression command. Missing data and cleanup are counted separately.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { exerciseMax } from './transfer-max.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';

const faults = [
  ['COSMOS-L31','minusOne','preview'], ['EVM-002','zeroReceipt','preview'],
  ['EVM-008','pendingEnabled','request'], ['COSMOS-L31','manualDrift','resolve'],
  ['EVM-010','foreignDeduct','max'], ['EVM-014','feeShortEnabled','balance'],
  ['EVM-011','staleQuote','resolve'], ['EVM-013','switchResidue','switch'],
  ['EVM-015','doubleL1','max'], ['TRON-004','ignoreActivation','resolve'],
  ['EVM-015','fiatDrift','fiat'], ['EVM-013','wrongNetwork','preview'],
  ['TRON-004','residue','open'], ['EVM-010','missingFee','preview'],
  ['EVM-002','cleanup',undefined],
];

export async function probeMax(dom=false) {
  const probes = [];
  for (const [id,fault,op] of faults) {
    const t = maxProfiles.find(t=>t.id === id);
    const {status,firstFailure,cleanup,context} = await exerciseMax(t,{dom,fault});
    assert.equal(cleanup.faults,1,fault);
    assert.ok(cleanup.closed);
    assert.equal(status,fault === 'missingFee' ? 'blocked' : 'failed',fault);
    assert.equal(firstFailure.command?.op,op,fault);
    assert.notEqual(firstFailure.phase,'evidence');
    const {counterexamplePath} = context.generation;
    if (firstFailure.phase === 'generated') assert.ok(counterexamplePath);
    probes.push({id,fault,status,...firstFailure,...(counterexamplePath && {counterexamplePath})});
  }
  return probes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await probeMax(true),null,2));
}
