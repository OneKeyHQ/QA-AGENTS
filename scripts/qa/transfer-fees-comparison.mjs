// Only the original three amounts are baseline controls. Each probe mutates
// one fact in the same synthetic receipt, without calling the transfer runner.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { checkFeeReceipt } from '../../src/tests/shared/transfer/generative/fee-state.mjs';
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { feeProfiles } from './transfer-fees-profiles.mjs';
import { createFeeForm } from './transfer-fees-form.mjs';
import { legacyFee,legacyFeeCases } from './transfer-fees-legacy.mjs';

function changes(t) {
  const probes = {
    control:()=>{},
    amount:r=>{r.amount = ({'EVM-005':'0.000002','EVM-006':'0.100001','TRON-001':'0.000201'})[t.id];},
    recipient:r=>{r.to = encodeRecipient(t,new Uint8Array(20).fill(0x19));},
    fee:r=>{r.fee = r.fee==='0' ? t.fixed.quote.baseFee : '0';},
    feeToken:r=>{r.feeToken = t.token;},
    missingFee:r=>{delete r.fee;},
  };
  if (t.policy==='resources') {
    for (const field of ['energy','bandwidth']) {
      probes[field] = r=>{r.resources[field].covered = '0';};
      probes['missing-'+field] = r=>{delete r.resources[field];};
    }
  }
  return probes;
}

export async function compareFees() {
  const results = [];
  assert.deepEqual(feeProfiles.map(t=>t.id).sort(),Object.keys(legacyFeeCases).sort());
  for (const t of feeProfiles) {
    const prior = legacyFeeCases[t.id];
    for (const k of ['network','token','type','amount']) assert.equal(t[k],prior[k]);
    const editor = createFeeForm(t);
    try {
      editor.perform({op:'open',snapshot:t.fixed});
      const {receipt} = editor.perform({op:'preview'});
      editor.perform({op:'cancel'});
      checkFeeReceipt(t,t.fixed,receipt);
      for (const [kind,change] of Object.entries(changes(t))) {
        const input = structuredClone(receipt);
        change(input);
        const before = await legacyFee(t.id,{...input,expectedTo:t.fixed.to});
        let after = 'passed', afterReason = '';
        try { checkFeeReceipt(t,t.fixed,input); }
        catch (error) {
          if (!['AssertionError','Error'].includes(error.name)) throw error;
          after = error.blocked ? 'blocked' : 'failed';
          afterReason = error.message;
        }
        results.push({id:t.id,kind,input,before:before.status,beforeReason:before.reason,
          optionalMissing:before.optionalMissing,after,afterReason});
      }
    } finally { editor.close(); }
  }
  return results;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await compareFees(),null,2));
