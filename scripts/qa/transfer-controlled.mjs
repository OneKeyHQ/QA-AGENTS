// Explicitly offline. No normal test registry, account loader, or wallet driver.
import { pathToFileURL } from 'node:url';
import { runGenerated, runRecord, runSequence, requireSample } from '../../src/tests/shared/transfer/generative/model.mjs';
import { fixedInputs, inputPlans, scenarioSeed } from '../../src/tests/shared/transfer/generative/inputs.mjs';
import { auditRow, bindEditor, checkHome } from '../../src/tests/shared/transfer/generative/observations.mjs';
import { createForm } from './transfer-offline-form.mjs';
import { profiles } from './transfer-profiles.mjs';
import { recipientProfiles } from './transfer-recipient-plans.mjs';
import { maxProfiles } from './transfer-max-profiles.mjs';
import { fixedProfiles } from './transfer-fixed-profiles.mjs';
import { feeProfiles } from './transfer-fees-profiles.mjs';

const defaultSeed = 20261221;

// Only used by local checks for synthetic failures and fixture mutations.
// The public command has no switches for changing drivers, rules or faults.
export async function exercise(t, {seed = defaultSeed, dom = false, fault, stop = () => {}} = {}) {
  const rowSeed = scenarioSeed(seed, t);
  const generation = runRecord(seed, rowSeed, 2);
  const fixed = runRecord(seed, rowSeed, 1);
  const row = {id:t.id, status:'blocked', layer:dom ? 'local-dom' : 'memory',
    context:{rules:t, fixed, generation}, cleanup:{restored:false, closed:false}};
  let form;
  function fail(error) {
    const sample = (fixed.completed ? generation : fixed).samples.at(-1);
    row.firstFailure ??= {phase:fixed.completed ? 'generated' : 'fixed',
      command:sample?.current, reason:error.message};
    row.status = error.blocked ? 'blocked' : 'failed';
  }
  try {
    stop();
    const {arbitrary, select} = inputPlans(t);
    form = createForm(t, {fault, dom});
    const driver = bindEditor(t, form);
    await runSequence(fixedInputs(t), driver, fixed, stop);
    fixed.completed++;
    await runGenerated(arbitrary, driver, generation, stop, select);
  } catch (error) {
    fail(error);
  } finally {
    if (form) {
      try {
        form.restore();
        row.cleanup.home = form.home();
        checkHome(row.cleanup.home, t);
        row.cleanup.restored = true;
      } catch (error) {
        row.cleanup.error = error.message;
        row.firstFailure ??= {phase:'cleanup', reason:error.message};
        row.status = 'failed';
      } finally {
        form.close();
        row.cleanup.closed = true;
        row.stats = {...form.stats};
      }
    }
  }
  if (!row.firstFailure) {
    try {
      row.status = 'passed';
      auditRow(row, t);
    } catch (error) {
      fail(error);
      row.firstFailure.phase = 'evidence';
    }
  }
  return row;
}

export async function controlled({id, seed = defaultSeed, dom = true, fields = false, max = false, fixed = false, fees = false} = {}) {
  requireSample([fields,max,fixed,fees].filter(Boolean).length <= 1,'--fields、--max、--fixed、--fees 互斥');
  if (fees) {
    const {controlledFees} = await import('./transfer-fees.mjs');
    return controlledFees({id,seed,dom});
  }
  if (fixed) {
    const {controlledFixed} = await import('./transfer-fixed.mjs');
    return controlledFixed({id,seed,dom});
  }
  if (max) {
    const {controlledMax} = await import('./transfer-max.mjs');
    return controlledMax({id,seed,dom});
  }
  if (fields) {
    const {controlledFields} = await import('./transfer-recipient.mjs');
    return controlledFields({id,seed,dom});
  }
  const selected = profiles.filter(t => id === undefined || id === t.id);
  requireSample(selected.length > 0, '仅支持 6 个离线试点场景，须精确指定单个编号');
  const rowResults = [];
  for (const t of selected) {
    const row = await exercise(t, {seed, dom});
    rowResults.push(row);
    if (!row.cleanup.restored || !row.cleanup.closed) break;
  }
  const passed = rowResults.length === selected.length && rowResults.every(r => r.status === 'passed');
  return {scope:'synthetic-offline', seed, passed, requested:selected.length, rowResults};
}

export function parseArgs(argv) {
  const options = {};
  const modes = new Map([['--max',maxProfiles],['--fields',recipientProfiles],
    ['--fixed',fixedProfiles],['--fees',feeProfiles]]);
  const choices = argv.filter(flag=>modes.has(flag));
  requireSample(choices.length <= 1,'--fields、--max、--fixed、--fees 互斥且只能指定一次');
  const catalog = modes.get(choices[0]) ?? profiles;
  for (let i = 0; i < argv.length;) {
    const flag = argv[i++];
    if (modes.has(flag)) {
      options[flag.slice(2)] = true;
      continue;
    }
    const value = argv[i++];
    requireSample(['--id','--seed'].includes(flag) && value && !Object.hasOwn(options, flag.slice(2)),
      '仅接受一次 --id 或 --seed，须提供值');
    if (flag === '--id') {
      requireSample(catalog.some(t => t.id === value), '不支持此离线试点编号');
      options.id = value;
    } else {
      requireSample(/^-?\d{1,10}$/.test(value) && (Number(value) | 0) === Number(value), '种子越界');
      options.seed = Number(value);
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await controlled(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
