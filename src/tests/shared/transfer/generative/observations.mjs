// Normalized editor observations. The same checks run on each fresh reading
// and on the serialized result before it can count as complete.
import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import { assertAmount, fiatExpectation, toUnits } from './amounts.mjs';
import { checkRejection, invalidInput, label, requireSample, verify } from './model.mjs';
import { fixedInputs, inputPlans, limits, scenarioSeed } from './inputs.mjs';
import { verifyReceipt } from './receipt.mjs';

function matches(actual, expected) {
  for (const [field, value] of Object.entries(expected)) {
    requireSample(actual?.[field] != null, '缺少读数 ' + field);
    verify(actual[field] === value, field + ' 预期 ' + value + '，实际 ' + actual[field]);
  }
}

function checkIdentity(actual, t) {
  const {networkId, assetId, from, to, available: balance} = t;
  matches(actual, {networkId, assetId, from, to, balance});
}

export function checkHome(actual, t) {
  checkIdentity(actual, t);
  matches(actual, {history:0, submitted:false, previewOpen:false, feeBalance:t.feeBalance});
}

function checkStep(event, t, input) {
  const {op, actual} = event;
  switch (op) {
    case 'open':
      checkHome(event.before, t);
      checkIdentity(actual, t);
      matches(actual, {input:''});
      break;
    case 'invalid':
      checkRejection(actual, event.kind, event.value);
      break;
    case 'enter':
      matches(actual, {disabled:false, zero:false, insufficient:false});
      requireSample(typeof actual.value === 'string', '缺少合法金额回读');
      assertAmount(event.value, actual.value, t.decimals);
      break;
    case 'fiat': {
      const {exact, small, display} = fiatExpectation(input, {price:t.price, currency:'USD', decimals:2});
      const estimate = (small ? '<' : '') + '$' + display / 100n + '.' + String(display % 100n).padStart(2,'0');
      matches(actual, {value:input, converted:exact, estimate});
      break;
    }
    case 'preview':
      verifyReceipt(actual, {...t, amount:input});
      break;
    case 'back':
      matches(actual, {value:input, previewOpen:false});
      break;
    case 'cancel':
      checkHome(actual, t);
      break;
    default: throw Error('未允许的表单动作');
  }
}

// The form is synchronous and local. No page, confirmation or submit handle
// is made available to the generator. Record the observation before asserting.
export function bindEditor(t, form) {
  const {available, step} = limits(t);
  let sample, formIndex = 0;
  function observe(op, actual, detail = {}, input) {
    const event = {op, form:formIndex, ...detail, actual};
    sample.observations.push(event);
    checkStep(event, t, input);
    return actual;
  }
  return {
    token:t.token, assetId:t.assetId, decimals:t.decimals, step,
    open(cmd, current) {
      sample = current;
      sample.observations ??= [];
      const before = form.home();
      checkHome(before, t);
      formIndex++;
      observe('open', form.open(), {before});
      return {balance:available};
    },
    enter(value, mode) { observe('enter', form.enter(value, mode), {mode, value}); },
    reject(value, kind) { return observe('invalid', form.reject(value, kind), {kind, value}); },
    fiat(input) { observe('fiat', form.fiat(), {}, input); },
    observe(model) {
      observe('preview', form.preview(), {}, model.input);
      return false;
    },
    back(input) { observe('back', form.back(), {}, input); },
    cancel() {
      form.cancel();
      observe('cancel', form.home());
    },
  };
}

// Regenerate expected commands purely from the recorded version and seed.
// Never execute the editor again, even when a required reading is absent.
export function auditRow(row, t) {
  const {step, available, ceiling} = limits(t);
  const need = (ok, field) => requireSample(ok, '记录不完整或不匹配 ' + field);
  need(row?.status === 'passed' && row.context && ['local-dom','memory'].includes(row.layer) &&
    !('firstFailure' in row) && row.cleanup && typeof row.cleanup === 'object' &&
    !('error' in row.cleanup), '结果或证据层');
  const {generation:g, fixed, rules} = row.context;
  need(Array.isArray(g?.samples) && Array.isArray(fixed?.samples), '样本列表');
  need(row.id === t.id && isDeepStrictEqual(rules, t), '场景或规则');
  need(g?.version === fc.__version && g.rowSeed === scenarioSeed(g.randomSeed, t) &&
    g.planned === 2 && g.completed === 2 && g.samples?.length === 2, '种子与轮次');
  need(fixed?.completed === 1 && fixed.samples?.length === 1 && fixed.planned === 1 &&
    fixed.version === g.version && fixed.rowSeed === g.rowSeed && fixed.randomSeed === g.randomSeed &&
    !('counterexamplePath' in fixed) && !('counterexamplePath' in g), '固定样本');
  const {arbitrary, select} = inputPlans(t);
  const draws = fc.sample(arbitrary, {seed:g.rowSeed, numRuns:g.planned});
  let forms = 0, backs = 0, fiats = 0;
  for (const [record, paths] of [[fixed,[fixedInputs(t)]],[g,draws.map(select)]]) {
    let commands = 0, previews = 0;
    for (const [index, path] of paths.entries()) {
      const sample = record.samples[index];
      const events = sample?.observations;
      need(Array.isArray(events) && events.length === path.length && sample.state === 'home' &&
        !('current' in sample) && sample.executed === path.length && Array.isArray(sample.path) &&
        sample.path.length === path.length, '逐步证据或终态');
      let input;
      for (const [i, cmd] of path.entries()) {
        const event = events[i];
        if (cmd.op === 'open') forms++;
        need(event?.op === cmd.op && event.form === forms && sample.path[i] === label(cmd), '动作或表单轮次');
        if (cmd.op === 'enter') {
          input = cmd.value;
          const n = toUnits(input, t.decimals);
          need(n > 0n && n < ceiling && n % step === 0n &&
            event.value === input && event.mode === cmd.mode, '手填或粘贴金额');
        }
        if (cmd.op === 'invalid') {
          need(event.kind === cmd.kind && event.value === invalidInput(cmd, available, t.decimals, step), '非法金额');
          input = undefined;
        }
        if (cmd.op === 'preview') previews++;
        if (cmd.op === 'back') backs++;
        if (cmd.op === 'fiat') fiats++;
        checkStep(event, t, input);
        if (['cancel','open','back'].includes(cmd.op)) input = undefined;
        commands++;
      }
    }
    need(record.previews === previews && record.commands === commands, '有效预览与命令数');
  }
  need(row.cleanup.restored === true && row.cleanup.closed === true && row.stats?.closes === 1 &&
    row.stats.faults === 0 && row.stats.backs === backs && row.stats.fiats === fiats &&
    row.stats.opens === forms && row.stats.cancels === forms &&
    row.stats.previews === g.previews + fixed.previews, '表单清理与计数');
  checkHome(row.cleanup.home, t);
  return true;
}
