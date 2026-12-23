import { offlineModel } from './transfer-offline-model.mjs';
import { requireSample } from '../../src/tests/shared/transfer/generative/model.mjs';
import { advanceMax, canApply, initialMax, observeMax } from '../../src/tests/shared/transfer/generative/max-state.mjs';
import { fixedMax, maxPlans } from '../../src/tests/shared/transfer/generative/max-plans.mjs';
import { createMaxForm } from './transfer-max-form.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';

function plans(t) {
  const peer = maxProfiles.find(p=>p.id === t.peer);
  requireSample(!t.peer || peer?.peer === t.id,'缺少配对网络');
  return maxPlans(t,peer);
}

export const {audit:auditMax,exercise:exerciseMax,controlled:controlledMax} = offlineModel({
  scope:'synthetic-max',profiles:maxProfiles,plans,example:fixedMax,createForm:createMaxForm,
  initial:initialMax,canApply,advance:advanceMax,observe:observeMax,
});
