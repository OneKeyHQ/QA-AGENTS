// Structural checks for AI-led manual runs. Only reads local files. No App or runner.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readManualCases } from '../check-manual-cases.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const effects = ['read', 'input', 'preview'];
const filled = v => typeof v === 'string' && !!v.trim() && !/^(?:-|todo|tbd|n\/a|待填|待补)$/i.test(v.trim());
function requireField(ok, message) {
  if (!ok) throw new Error(message);
}

function snapshot(text, { module, platform, mode, section = '' }) {
  requireField(filled(module) && filled(platform) && (mode === 'offline' || effects.includes(mode)), '缺少模块、平台或执行范围');
  const cases = readManualCases(text, section).map(({ line, source, scenario, steps, expected }, i) => ({
    id: String(i + 1).padStart(2, '0'), line, fingerprint: hash(source), scenario, steps, expected,
    need: '', boundary: '', flow: '',
  }));
  return { module, platform, mode, section, sourceHash: hash(text), cases, history: '', extra: [] };
}

export function init(text, scope) {
  return { batchId: randomUUID(), ...snapshot(text, scope) };
}

// Compare presentation only. Keep literal inputs, the source and its fingerprint intact.
function comparisonText(value) {
  return value.split(/(`[^`]*`)/).map((part, i) => i % 2 ? part : part
    .replace(/<br\s*\/?>/gi, '\n').replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^[ \t]*\d+\.[ \t]+/gm, '').replace(/\s+/g, ' ')).join('').trim();
}

function review(text, plan, explore = []) {
  requireField(typeof plan.batchId === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(plan.batchId), '缺批次编号');
  const source = snapshot(text, plan);
  requireField(plan.sourceHash === source.sourceHash && plan.cases?.length === source.cases.length,
    '原稿或范围变化，请重新读取');
  const originals = new Set();
  const seen = new Set();
  const signatures = new Map();
  function unique(id, need, action, expected) {
    const key = JSON.stringify([need, action, expected].map(comparisonText));
    const first = signatures.get(key);
    if (!first) signatures.set(key, id);
    else requireField(originals.has(id), id + ' 与 ' + first + ' 重复，请引用已有检查');
  }
  source.cases.forEach(({ id, line, fingerprint, scenario, steps, expected }, i) => {
    const c = plan.cases[i];
    requireField(c?.id === id && c.line === line && c.fingerprint === fingerprint && c.steps === steps &&
      c.scenario === scenario && isDeepStrictEqual(c.expected, expected), id + ' 原行或预期被删改');
    requireField(filled(c.need), id + ' 缺执行条件或停止点');
    expected.forEach((item, n) => {
      const ref = id + '.' + (n + 1);
      originals.add(ref);
      unique(ref, c.need, steps, item);
    });
  });
  requireField(filled(plan.history), '缺经验检索结果或未采用原因');
  const decisions = { boundary: 0, flow: 0, reused: 0, pending: 0, excluded: 0 };
  requireField(Array.isArray(plan.extra) && Array.isArray(explore), '扩展清单须为数组');
  function extend(x, live) {
    const pattern = live ? /^E[1-9]\d*$/ : /^[BSH][1-9]\d*$/;
    requireField(typeof x.id === 'string' && pattern.test(x.id) && !seen.has(x.id), '扩展编号无效或重复');
    requireField(originals.has(x.from), x.id + ' 缺原预期来源');
    requireField(effects.includes(x.effect) &&
      (plan.mode === 'offline' || effects.indexOf(x.effect) <= effects.indexOf(plan.mode)), x.id + ' 超出扩展范围');
    for (const k of ['action', 'expected', 'basis', 'need', 'restore'])
      requireField(filled(x[k]), x.id + ' 缺 ' + k);
    unique(x.id, x.need, x.action, x.expected);
    seen.add(x.id);
  }
  for (const x of plan.extra) extend(x, false);
  const linked = new Set();
  for (const c of plan.cases) {
    for (const key of ['boundary', 'flow']) {
      requireField(filled(c[key]), c.id + ' 缺 ' + key);
      const [ref, ...reason] = c[key].trim().split(/\s+/);
      requireField(filled(reason.join(' ')), c.id + ' 缺选点理由');
      if (ref === '待确认') decisions.pending++;
      else if (ref === '不适用') decisions.excluded++;
      else {
        const refs = ref.split(',');
        requireField(new Set(refs).size === refs.length, c.id + ' 重复引用 ' + key);
        for (const target of refs) {
          if (originals.has(target)) decisions.reused++;
          else {
            requireField(seen.has(target), c.id + ' 未知引用 ' + key);
            linked.add(target);
          }
        }
      }
      decisions[key]++;
    }
  }
  for (const id of seen)
    requireField(id.startsWith('H') || linked.has(id), id + ' 未关联边界或状态判断');
  for (const x of explore) extend(x, true);
  return { originals, decisions };
}

export function check(text, plan) {
  const { originals, decisions } = review(text, plan);
  return { planId: hash(JSON.stringify(plan)), mode: plan.mode, cases: plan.cases.length,
    L1: originals.size, L2: plan.extra.length, decisions, executed: 0 };
}

// Carry over a user-selected baseline without carrying any results, permission or history.
export function reuse(text, previous, mode = 'offline') {
  check(text, previous);
  const next = init(text, { ...previous, mode });
  next.cases.forEach((entry, i) => {
    const { need, boundary, flow } = previous.cases[i];
    Object.assign(entry, { need, boundary, flow });
  });
  next.extra = previous.extra.map(({ id, from, effect, action, expected, basis, need, restore }) =>
    ({ id, from, effect, action, expected, basis, need, restore }));
  return next;
}

// The plan is fixed before interacting. New observations can only append E items.
export function finish(text, plan, report) {
  requireField(plan.mode !== 'offline', '离线演练不能登记实机结果');
  requireField(report.planId === hash(JSON.stringify(plan)), '执行清单已变化，请按原批次核对');
  const { originals } = review(text, plan, report.explore);
  const levels = new Map([...originals].map(id => [id, 'L1']));
  for (const x of plan.extra) levels.set(x.id, 'L2');
  const byId = new Map();
  requireField(Array.isArray(report.items) && Array.isArray(report.explore), '缺结果或现场探索清单');
  // One batch represents one execution queue, in actual execution order.
  let stopped = false;
  const triggers = new Map(report.explore.map(x => [x.id, x.trigger]));
  for (const item of report.items) {
    originals.delete(item.id);
    if (levels.get(item.id) === 'L2' && ['pass', 'fail'].includes(item.status))
      requireField(!originals.size, '请先记录全部原项，再执行扩展');
    if (triggers.has(item.id)) {
      const ref = triggers.get(item.id);
      const trigger = byId.get(ref);
      requireField(levels.has(ref) && ['pass', 'fail'].includes(trigger?.status) && !trigger.restoreFailed,
        '探索缺本批已观察的触发项');
    }
    requireField(!stopped || ['blocked', 'unexecuted'].includes(item.status), '恢复失败后仍在执行');
    if (item.restoreFailed !== undefined) {
      requireField(typeof item.restoreFailed === 'boolean' && (!item.restoreFailed || item.status === 'fail'),
        '恢复失败必须记为失败');
      if (item.restoreFailed) stopped = true;
    }
    requireField(!byId.has(item.id), '重复结果');
    byId.set(item.id, item);
  }
  for (const x of report.explore) levels.set(x.id, 'L3');
  const summary = { L1: {}, L2: {}, L3: {} };
  const missing = /^(?:(?:skip(?:ped)?|blocked|unexecuted)\b|未执行|未验证|未实测|未测试|待验证|待确认|无证据|跳过|受阻)/i;
  for (const [id, level] of levels) {
    const item = byId.get(id);
    requireField(item && ['pass', 'fail', 'blocked', 'unexecuted'].includes(item.status), id + ' 缺明确结论');
    if (['pass', 'fail'].includes(item.status)) {
      for (const k of ['action', 'actual', 'evidence', 'restore']) {
        requireField(filled(item[k]), id + ' 缺 ' + k);
        requireField(!missing.test(item[k].trim()), id + ' ' + k + ' 未执行或缺证据');
      }
      if (/^(?:恢复失败|复位失败|未能恢复|未能复位)/.test(item.restore.trim()))
        requireField(item.restoreFailed === true, id + ' 恢复失败须标记 restoreFailed 并停队列');
    } else requireField(filled(item.reason), id + ' 缺阻塞或未执行原因');
    summary[level][item.status] = (summary[level][item.status] ?? 0) + 1;
  }
  requireField(levels.size === byId.size, '结果含未登记的检查');
  return summary;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [cmd, file, ...args] = process.argv.slice(2);
  const read = path => readFileSync(path, 'utf8');
  const json = path => JSON.parse(read(path));
  try {
    let result;
    if (cmd === 'init' && [3, 4].includes(args.length)) {
      const [module, platform, mode, section] = args;
      result = init(read(file), { module, platform, mode, section });
    } else if (cmd === 'reuse' && [1, 2].includes(args.length)) result = reuse(read(file), json(args[0]), args[1]);
    else if (cmd === 'check' && args.length === 1) result = check(read(file), json(args[0]));
    else if (cmd === 'finish' && args.length === 2) result = finish(read(file), json(args[0]), json(args[1]));
    else throw Error('用法见 docs/qa/rules/testing-practices.md 的 AI 直接执行');
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(e instanceof SyntaxError || e instanceof TypeError ? '清单格式无效' : e.message);
    process.exitCode = 1;
  }
}
