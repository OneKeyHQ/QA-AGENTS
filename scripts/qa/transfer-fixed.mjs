import fc from 'fast-check';
import { offlineModel } from './transfer-offline-model.mjs';
import { fixedProfiles, peerFor } from './transfer-fixed-profiles.mjs';
import { createFixedForm } from './transfer-fixed-form.mjs';
import { memoPlan } from '../../src/tests/desktop/transfer/cosmos/preview-memo-model.mjs';
import { fixedExample, fixedPlans } from '../../src/tests/shared/transfer/generative/fixed-plans.mjs';
import { initial, canApply, advance, observe } from '../../src/tests/shared/transfer/generative/fixed-state.mjs';

function plans(t) {
  const notes = t.memoLimit ? fc.record({
    short:memoPlan(66).map(p=>p.expected),
    full:memoPlan(28).map(p=>p.expected),
  }) : null;
  return fixedPlans(t,peerFor(t),notes);
}

export const {audit:auditFixed,exercise:exerciseFixed,controlled:controlledFixed} = offlineModel({
  scope:'synthetic-fixed',profiles:fixedProfiles,plans,rounds:3,example:fixedExample,
  createForm:createFixedForm,initial,canApply,advance,observe,
  // The editor sees the input, never the expected normalized address or deletion suffix.
  action(cmd) {
    if (cmd.op === 'address') return {op:cmd.op,value:cmd.value,mode:cmd.mode};
    if (cmd.op === 'erase') return {op:cmd.op};
    return cmd;
  },
});
