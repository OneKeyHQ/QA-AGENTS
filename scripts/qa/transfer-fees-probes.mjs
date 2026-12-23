import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { feeProfiles } from './transfer-fees-profiles.mjs';
import { exerciseFees } from './transfer-fees.mjs';

const probes = [
  ['EVM-005','chargeAlways','open'],['EVM-006','inclusive','open'],
  ['EVM-006','quotaLeak','resolve'],['EVM-006','consume','cancel'],
  ['EVM-005','pendingEnabled','request'],['EVM-006','staleQuote','resolve'],
  ['TRON-001','ignoreEnergy','open'],['TRON-001','ignoreBandwidth','open'],
  ['TRON-001','doubleCharge','open'],['TRON-001','feeShortEnabled','balance'],
  ['EVM-005','wrongRecipient','preview'],['EVM-006','wrongAsset','preview'],
  ['TRON-001','missingResource','preview'],['TRON-001','cleanup',undefined],
];

export async function probeFees(dom=false) {
  const results = [];
  for (const [id,fault,op] of probes) {
    const profile = feeProfiles.find(t=>t.id===id);
    const {status,firstFailure,context,cleanup} = await exerciseFees(profile,{dom,fault});
    assert.equal(cleanup.faults,1,fault);
    assert.ok(cleanup.closed);
    assert.equal(status,fault==='missingResource' ? 'blocked' : 'failed',fault);
    assert.equal(firstFailure.command?.op,op,fault);
    assert.notEqual(firstFailure.phase,'evidence');
    const {counterexamplePath} = context.generation;
    if (firstFailure.phase==='generated') assert.ok(counterexamplePath);
    results.push({id,fault,status,...firstFailure,...(counterexamplePath && {counterexamplePath})});
  }
  return results;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await probeFees(true),null,2));
