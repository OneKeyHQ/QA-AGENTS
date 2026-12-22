// Feed identical edited observations to the original isolated decisions and
// to the reference model. Only the addressed field changes in each probe.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { formatUnits, toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { initial, advance, observe } from '../../src/tests/shared/transfer/generative/fixed-state.mjs';
import { fixedExample } from '../../src/tests/shared/transfer/generative/fixed-plans.mjs';
import { fixedProfiles } from './transfer-fixed-profiles.mjs';
import { createFixedForm } from './transfer-fixed-form.mjs';
import { legacyFixedCases, legacyFixed } from './transfer-fixed-legacy.mjs';

function changes(t) {
  if (t.type === 'invalid-amount')
    return {control:{},missingWarning:{issues:[]},enabled:{disabled:false}};
  const plus = (value,places)=>formatUnits(toUnits(value,places)+1n,places);
  const bytes = new Uint8Array(20).fill(0xb7);
  bytes[10] ^= 1;
  return {
    control:{},amount:{amount:plus(t.amount,t.decimals)},fee:{fee:plus(t.fixed.fee,t.feeDecimals)},
    recipient:{to:encodeRecipient(t,bytes)},...(t.memo && {memo:{memo:t.memo+'x'}}),
  };
}

export async function compareFixed() {
  const results = [];
  assert.deepEqual(fixedProfiles.map(t=>t.id).sort(),Object.keys(legacyFixedCases).sort());
  for (const t of fixedProfiles) {
    const prior = legacyFixedCases[t.id];
    for (const k of ['network','token','type','amount','memo']) assert.equal(t[k],prior[k] ?? '',t.id+' '+k);
    const model = initial(), form = createFixedForm(t);
    try {
      for (const cmd of fixedExample(t)) {
        advance(model,cmd,t);
        const actual = form.perform(cmd);
        observe(model,cmd,actual);
        if (cmd.op !== 'preview') continue;
        for (const [kind,delta] of Object.entries(changes(t))) {
          const reading = structuredClone(actual);
          Object.assign(reading.receipt ?? reading,delta);
          const input = reading.receipt ?
            {...reading.receipt,balance:t.fixed.balance,expectedTo:t.to,decimals:t.decimals} :
            {disabled:reading.disabled,textMatched:reading.issues.includes('zero')};
          const before = await legacyFixed(t.id,input);
          let after = 'passed', afterReason = '';
          try { observe(model,cmd,reading); }
          catch (error) {
            if (!['Error','AssertionError'].includes(error.name)) throw error;
            after = error.blocked ? 'blocked' : 'failed';
            afterReason = error.message;
          }
          results.push({id:t.id,kind,input,layer:before.layer,before:before.status,beforeReason:before.reason,
            after,afterReason});
        }
      }
    } finally { form.close(); }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await compareFixed(),null,2));
