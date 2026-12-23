import { offlineModel } from './transfer-offline-model.mjs';
import { feeProfiles } from './transfer-fees-profiles.mjs';
import { createFeeForm } from './transfer-fees-form.mjs';
import { feeExample,feePlans } from '../../src/tests/shared/transfer/generative/fee-plans.mjs';
import { initial,canApply,advance,observe } from '../../src/tests/shared/transfer/generative/fee-state.mjs';

export const {audit:auditFees,exercise:exerciseFees,controlled:controlledFees} = offlineModel({
  scope:'synthetic-fees',profiles:feeProfiles,rounds:3,example:feeExample,createForm:createFeeForm,
  plans:t=>feePlans(t,feeProfiles.find(p=>p.id===t.peer)),initial,canApply,advance,observe,
});
