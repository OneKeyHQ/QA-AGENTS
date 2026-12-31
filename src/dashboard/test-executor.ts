// src/dashboard/test-executor.ts
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ApiPlan, ApiRun } from './api-plan.js';

const TESTS_DIR = join(import.meta.dirname, '..', 'tests');

interface ExecutionContext {
  testId: string;
  platform: string;
  startedAt: string;
  endedAt: string;
  version?: string;
  build?: string;
  userAgent?: string;
  generation?: Record<string, PreviewGeneration>;
}

interface PreviewTrace {
  path: string[];
  executed: number;
  state: string;
  current?: string;
}

interface PreviewGeneration {
  version: string;
  randomSeed: number;
  rowSeed: number;
  planned: number;
  completed: number;
  commands: number;
  previews: number;
  fixedPreviews: number;
  multiFee?: boolean;
  nearMax?: boolean;
  decimals?: number;
  minimum?: string;
  step?: string;
  threshold?: string;
  memoCommands?: number;
  counterexamplePath?: string;
  samples: (PreviewTrace & { memo?: PreviewTrace })[];
}

type EventType = 'queue' | 'start' | 'pass' | 'fail' | 'skip' | 'stopped' | 'done' | 'step' | 'log' | 'reset';

export interface RunEvent {
  event: EventType;
  apiRun?: ApiRun;
  id?: string;
  name?: string;
  duration?: number;
  error?: string;
  passed?: number;
  failed?: number;
  skipped?: number;
  total?: number;
  timestamp: string;
  // step event fields
  stepName?: string;
  stepStatus?: 'passed' | 'failed' | 'skipped';
  stepDetail?: string;
  stepIndex?: number;
  stepTotal?: number;
  // result summary (sent with pass/fail)
  steps?: { name: string; status: string; detail: string }[];
  summary?: { passed: number; failed: number; skipped: number; total: number };
  context?: ExecutionContext;
  partial?: boolean;
  blocked?: boolean;
  rowResults?: QueueItem['rowResults'];
}

type EventCallback = (event: RunEvent) => void;

interface QueueItem {
  id: string;
  name: string;
  file: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'skipped';
  duration?: number;
  error?: string;
  blocked?: boolean;
  evidence?: boolean;
  reason?: string;
  quote?: string;
  build?: string;
  orderUnknown?: boolean;
  requestCount?: number;
  fatalRestore?: boolean;
  rowResults?: { ids: string[]; status: string; detail: string; complete: boolean; missing: string }[];
  partial?: boolean;
  // Step-level results — accumulated during execution for SSE and state recovery
  steps?: { name: string; status: string; detail: string; time?: string }[];
  summary?: { passed: number; failed: number; skipped: number; total: number };
  context?: ExecutionContext;
}

interface TestGroup {
  file: string;
  group: string;
  platform: string;
  cases: { id: string; name: string; readOnly?: boolean }[];
}

interface SetupReport {
  canRun?: boolean;
  shouldSkip?: (id: string) => boolean | Promise<boolean>;
}

type ExecutionResult = Partial<QueueItem> & {
  reason?: string;
  errors?: string[];
  blocked?: boolean;
  passed?: number;
  failed?: number;
  skipped?: number;
  notRun?: number | unknown[];
  total?: number;
};

type Step = NonNullable<QueueItem['steps']>[number];

function isSkipped(step: Step) {
  return step.status === 'skipped' || (step.status === 'passed' && /^SKIP:/i.test(step.detail));
}

// Older modules may return only a status. When they supply evidence, it must
// agree with that status, even when the tracker swallowed a step failure.
function recordResult(item: QueueItem, result?: ExecutionResult): 'failed' | 'skipped' | 'passed' {
  item.summary = result?.summary;
  if (Array.isArray(result?.steps)) {
    // A stale result snapshot may omit failures and skips already sent over SSE.
    // Extra OK logs can come from helpers, so do not treat them as new checks.
    const key = (step: Step) => `${step.status} ${step.name}${step.detail ? ' — ' + step.detail : ''}`;
    const reported = new Set(result.steps.filter(s => s.status === 'failed' || isSkipped(s)).map(key));
    const omitted = (item.steps ?? []).filter(step =>
      (step.status === 'failed' || isSkipped(step)) && !reported.has(key(step)));
    item.steps = [...result.steps, ...omitted];
    if (omitted.length) {
      item.summary = {
        total: item.steps.length,
        passed: item.steps.filter(s => s.status === 'passed' && !isSkipped(s)).length,
        skipped: item.steps.filter(isSkipped).length,
        failed: item.steps.filter(s => s.status === 'failed').length,
      };
    }
  }
  item.context = result?.context;
  item.rowResults = result?.rowResults;
  const steps = item.steps ?? [];
  const failedStep = steps.find(step => step.status === 'failed');
  const skippedStep = steps.find(isSkipped);
  const notRun = Array.isArray(result?.notRun) ? result.notRun.length : result?.notRun;
  const incomplete = Boolean(result?.partial || result?.blocked || skippedStep || result?.summary?.skipped ||
    result?.skipped || notRun || item.rowResults?.some(row => row.complete === false || row.status === 'skipped'));
  item.partial = Boolean(result?.partial || (incomplete && (
    steps.some(step => step.status === 'passed' && !isSkipped(step)) || result?.summary?.passed
  )));

  if (item.fatalRestore || result?.status === 'failed' || result?.errors?.length || failedStep || result?.summary?.failed ||
      result?.failed || item.rowResults?.some(row => row.status === 'failed')) {
    item.error = result?.error || result?.errors?.join('; ') || failedStep?.detail || '用例或恢复步骤失败';
    return 'failed';
  }
  if (result?.status !== 'passed' && result?.status !== 'skipped') {
    item.error = result?.error || '缺少有效执行结果';
    return 'failed';
  }
  if (result.status === 'skipped' || incomplete) {
    item.error = result.error || result.reason || skippedStep?.detail || '用例未完整执行';
    return 'skipped';
  }
  const summary = result.summary;
  if ((result.steps !== undefined && !result.steps?.length) ||
      (summary && (!Number.isSafeInteger(summary.total) || summary.total <= 0 || summary.passed !== summary.total ||
        (result.steps && summary.total !== result.steps.length))) ||
      (result.total !== undefined && (!Number.isSafeInteger(result.total) || result.total <= 0 ||
        (result.passed !== undefined && result.passed !== result.total))) ||
      steps.some(step => step.status !== 'passed')) {
    item.error = '步骤为空或与通过状态不一致';
    return 'failed';
  }
  return 'passed';
}

let queue: QueueItem[] = [];
let running = false;
let stopRequested = false;
// Stopping a legacy queue settles the race, not necessarily the Desktop
// action. Keep this count independent of queue resets and later batches.
let pendingDesktopActions = 0;
let currentIndex = 0;
let apiRun: ApiRun | undefined;
const evidence = new Map<string,unknown[]>();
const pausedServices = new Map<string,string>();
let apiSession = {};

function clearApiState() {
  apiRun=undefined;
  evidence.clear();
  pausedServices.clear();
  apiSession={};
}

export function getApiEvidence(runId:string, id:string) {
  return apiRun?.runId===runId ? evidence.get(id) : undefined;
}
let listeners: EventCallback[] = [];

function emit(event: RunEvent) {
  if (apiRun) event.apiRun={...apiRun};
  for (const cb of listeners) {
    try { cb(event); } catch {}
  }
}

export function onEvent(cb: EventCallback) {
  listeners.push(cb);
  return () => { listeners = listeners.filter(l => l !== cb); };
}

export function isRunActive() { return running; }

export function getState() {
  const hasQueue = queue.length > 0;
  const allDone = hasQueue && currentIndex >= queue.length && !running;
  return {
    running,
    ...(apiRun ? {apiRun:{...apiRun}} : {}),
    stopRequested,
    currentIndex,
    queue: queue.map(q => ({ ...q })),
    // Frontend-compatible fields
    state: running ? 'running' : allDone ? 'finished' : hasQueue ? 'stopped' : 'idle',
  };
}

const cosmosPreviewFile = 'desktop/transfer/cosmos/preview.mjs';
// Independent of the module's reported totals. Each approved chapter must
// account for all its manual rows before it can count as a full pass.
const previewChapters = new Map([
  ['COSMOS-PREVIEW-001', [27,28,29,30,31,32,33,34,35,36,37]],
  ['COSMOS-PREVIEW-002', [45,46,47,48]],
  ['COSMOS-PREVIEW-003', [56,57,58]],
  ['COSMOS-PREVIEW-004', [66,67,68,69,70,71]],
  ['COSMOS-PREVIEW-005', [77,78]],
]);

function auditPreviewRows(item: QueueItem, lines: number[]) {
  const rows = item.rowResults;
  if (item.status !== 'passed' && !rows?.some(row => row.status === 'passed')) return;
  const errors = new Set<string>();
  const invalidRow = '预览章节缺少有效的逐行检查结果';
  if (rows?.length !== lines.length) errors.add(invalidRow);
  // A partial chapter may still publish individual passes to the CLI and Dashboard.
  item.rowResults = rows?.map((row,index) => {
    if (item.status !== 'passed' && row.status !== 'passed') return row;
    const line = lines[index], key = 'L' + line;
    const valid = line !== undefined && row.status === 'passed' && row.complete === true && !row.missing &&
      Array.isArray(row.ids) && row.ids.length === 1 && row.ids[0] === key &&
      typeof row.detail === 'string' && Boolean(row.detail.trim()) && !/^\s*SKIP:/i.test(row.detail);
    if (valid && completeGeneration(line, item.context?.generation?.[key])) return row;
    const missing = valid ? key + ' 缺少有效的生成式检查结果' : invalidRow;
    errors.add(missing);
    return {...row, status:'failed', complete:false, missing};
  });
  if (errors.size) {
    item.status = 'failed';
    item.error = [item.error, ...errors].filter(Boolean).join(' · ');
  }
}

// Fixed observations and generated paths are separate completion requirements.
// Multi-network rows also have a fixed fee change if the network supports it.
const fixedPreviewCounts = new Map([
  [27,1],[28,1],[29,1],[30,2],[31,1],[32,1],[33,1],[35,1],[37,1],
  [45,4],[46,3],[47,3],[48,2],[56,2],[57,2],[58,2],[66,1],[67,1],[68,1],[69,1],[70,1],[71,1],
]);
const previewCommand = /^(?:open(?:\(R[+-]\d+\))?|Max|(?:type|paste)\(\d+(?:\.\d+)?\)|reject\(B\+\d+\)|preview|fee|back|cancel)$/;

// The receipt proof stores only synthetic labels. Independently count their
// UTF-8 bytes, without expanding repeated padding or accepting arbitrary text.
function memoAction(op: string) {
  if (op === 'clear' || op === 'shorten') return op;
  const write = /^write\((51[123])B,(a(?:×[1-9]\d{0,2})?)?([é中🚀汉🙂ßb]{3,13})(a(?:×[1-9]\d{0,2})?)?\)$/u.exec(op);
  if (!write) return '';
  const [,size,left,chars,right] = write;
  const count = (padding?: string) => !padding ? 0 : padding === 'a' ? 1 : Number(padding.slice(2));
  if (!['é','中','🚀'].every(c => chars.includes(c)) || (size === '513' && !right)) return '';
  return count(left) + Buffer.byteLength(chars) + count(right) === Number(size) ? size : '';
}

function completeMemo(line: number, memo?: PreviewTrace) {
  if (!memo || !Array.isArray(memo.path) || memo.executed !== memo.path.length ||
      memo.state !== 'valid' || memo.current !== undefined || memo.path.length > 6 ||
      !memo.path.every(op => typeof op === 'string')) return false;
  const actions = memo.path.map(memoAction);
  if (line === 32) return ['511 clear 512','512 clear 511'].includes(actions.join(' '));
  if (line === 71) return ['511 512 513 shorten','512 511 513 shorten'].includes(actions.join(' '));
  if (line !== 67) return actions.length === 1 && actions[0] === (line === 28 ? '512' : '511');
  if (actions[0] === '512') actions.shift();
  return ['513 shorten 513 clear 512','513 clear 512 513 shorten'].includes(actions.join(' '));
}

const amountCommand = /^(type|paste)\(((?:0|[1-9]\d{0,35})(?:\.\d{0,35}[1-9])?)\)$/;
function units(value: string, decimals: number) {
  const [whole,fraction=''] = value.split('.');
  return BigInt(whole + fraction.padEnd(decimals,'0'));
}

function microInput(op: string) {
  const entry = amountCommand.exec(op);
  if (!entry || (entry[2].split('.')[1]?.length ?? 0) > 6) return;
  return { mode:entry[1], value:units(entry[2],6) };
}

// Three separately cancelled forms must alternate native and IBC assets.
// Check the memo and amount progress independently of the rendered quote.
function completeOsmosis(path: string[]) {
  if (path.length !== 12) return false;
  let previous: {token:string; suffix:number; mode:string; value:bigint} | undefined;
  for (let i = 0; i < path.length; i += 4) {
    const open = /^open\((OSMO|ATOM),(onekey)?([1-9]\d{5})\)$/.exec(path[i]);
    const input = microInput(path[i+1]);
    if (!open || !input || input.value < 1n || input.value > 1000n ||
        path[i+2] !== 'preview' || path[i+3] !== 'cancel') return false;
    const token = open[1], suffix = Number(open[3]);
    if ((token === 'OSMO') !== Boolean(open[2])) return false;
    if (previous && (token === previous.token || input.mode === previous.mode ||
        suffix !== previous.suffix+1 || input.value !== previous.value+1n)) return false;
    previous = {token,suffix,...input};
  }
  return true;
}

// The threshold is the first whole micro-USDC amount reaching 0.01 fiat.
// Exactly five distinct amounts, including one strictly inside the small range.
function completeNoble(path: string[], record: PreviewGeneration) {
  if (record.decimals !== 6 || typeof record.threshold !== 'string' ||
      !/^[1-9]\d{0,40}$/.test(record.threshold) || path.length !== 16 || path[0] !== 'open') return false;
  const threshold = BigInt(record.threshold);
  if (threshold < 4n) return false;
  const required = new Set([1n,threshold-1n,threshold,threshold+1n]);
  let previous: string | undefined, interior = false;
  for (let i = 1; i < path.length; i += 3) {
    const input = microInput(path[i]);
    if (!input || input.mode === previous || path[i+1] !== 'preview' ||
        path[i+2] !== (i+3 === path.length ? 'cancel' : 'back')) return false;
    previous = input.mode;
    if (!required.delete(input.value)) {
      if (interior || input.value < 2n || input.value > threshold-2n) return false;
      interior = true;
    }
  }
  return required.size === 0 && interior;
}

// Only the fee rows may report explicit fiat round trips or relative edits.
// Consume whole commands so a malformed label cannot hide extra operations.
function completeFeePath(line: number, path: string[], record: PreviewGeneration) {
  let i = 0;
  function take(command: string, min = 1, max = min) {
    const start = i;
    while (path[i] === command) i++;
    return i-start >= min && i-start <= max;
  }
  if (!take('open')) return false;
  if (line === 27) {
    function principal(minFees: number, maxFees: number) {
      const entry = amountCommand.exec(path[i++]);
      if (!entry || entry[1] !== 'type' || (entry[2].split('.')[1]?.length ?? 0) > 6 ||
          !take('fiat',1,2) || !take('preview') || !take('fee',minFees,maxFees)) return;
      const value = units(entry[2],6);
      if (value >= 3n && value <= 10000n) return value;
    }
    const a = principal(2,4);
    if (a === undefined || !take('back')) return false;
    const b = principal(1,2);
    if (b === undefined || (a > b ? a-b : b-a) !== 1n) return false;
  } else {
    if (!take('Max') || !take('preview') || (record.multiFee && !take('fee',2,4))) return false;
    if (record.nearMax && (!take('back') || !/^(?:type|paste)\(Max-(?:[1-9]|1[0-6])\)$/.test(path[i++]) ||
        !take('preview'))) return false;
    for (let round = 0; round < 2; round++) {
      if (!take('back') || !take('Max') || !take('preview')) return false;
      if (path[i] !== 'back') break;
    }
  }
  return take('cancel') && i === path.length;
}

function completeFet(path: string[], precision?: number) {
  // Back to A after a different input method and adjacent B. An optional
  // second preview of B checks the same value via both input modes.
  const a = amountCommand.exec(path[1]), b = amountCommand.exec(path[4]);
  if (!a || !b || a[1] === b[1]) return false;
  if (precision === undefined || !Number.isInteger(precision) || precision < 4 || precision > 36 ||
      [a,b].some(m => (m[2].split('.')[1]?.length ?? 0) > precision)) return false;
  const x = units(a[2],precision), y = units(b[2],precision);
  if (x < 3n || y < 3n || (x > y ? x-y : y-x) !== 1n) return false;
  const other = path.length === 13 ? ['back',a[1]+'('+b[2]+')','preview'] : [];
  return path.join(' ') === ['open',a[0],'preview','back',b[0],'preview',...other,'back',a[0],'preview','cancel'].join(' ');
}

function completeTia(path: string[], {decimals,minimum,step}: PreviewGeneration) {
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 4 || decimals > 36 ||
      typeof minimum !== 'string' || typeof step !== 'string' ||
      !/^[1-9]\d{0,35}$/.test(minimum) || !/^[1-9]\d{0,35}$/.test(step) ||
      path.length !== 19 || path[0] !== 'open') return false;
  const min = BigInt(minimum), unit = BigInt(step), anchor = units('0.0002',decimals);
  const values = [];
  let previous: string | undefined;
  for (let i=1; i<path.length; i+=3) {
    const input = amountCommand.exec(path[i]);
    if (!input || input[1] === previous || (input[2].split('.')[1]?.length ?? 0) > decimals ||
        path[i+1] !== 'preview' || path[i+2] !== (i===16 ? 'cancel' : 'back')) return false;
    values.push(units(input[2],decimals));
    previous = input[1];
  }
  const [first,extra,a,b,repeated,other] = values;
  return first === min && extra >= min && extra <= anchor && (extra-min)%unit === 0n &&
    a === anchor && repeated === anchor && anchor-min >= unit && (anchor-min)%unit === 0n &&
    (b > anchor ? b-anchor : anchor-b) === unit && b+other === 2n*anchor;
}

function completeRecovery(line: number, path: string[]) {
  const reject = /^reject\((minus|zero|B\+(?:[2-9]|1[0-6]))\)$/;
  const first = path.findIndex(op => amountCommand.test(op));
  const amount = amountCommand.exec(path[first]);
  if (!amount || path[0] !== 'open' || path[first+1] !== 'preview') return false;
  const text = amount[2];
  if ((text.split('.')[1]?.length ?? 0) > 6 || units(text,6) < 3n) return false;
  const errors = path.slice(1,first).map(op => reject.exec(op)?.[1]);
  const excess = errors.find(kind => kind?.startsWith('B+'));
  const target = line === 68 ? 'minus' : excess;
  const other = line === 68 ? excess : 'minus';
  if (!target || errors.some(kind => !kind)) return false;
  if (errors[0] === other) errors.shift();
  if (errors[0] !== 'zero' || errors[1] !== target ||
      !(errors.length === 2 || (errors.length === 4 && errors[2] === 'zero' && errors[3] === other))) return false;
  const tail = path.slice(first+2,-1);
  if (!tail.length) return true;
  const next = amountCommand.exec(tail[3]);
  return tail.length === 5 && tail[0] === 'back' && tail[1] === 'reject('+target+')' &&
    tail[2] === 'reject(zero)' && next?.[1] === 'type' && (next[2].split('.')[1]?.length ?? 0) <= 6 &&
    units(next[2],6) === units(text,6)+1n && tail[4] === 'preview';
}

function completeSnapshotPair(line: number, path: string[]) {
  const amount = line === 57 ? 'Max' : 'type(0.001)';
  if (path.length !== 8 || ![0,4].every(i => path[i+1] === amount &&
      path[i+2] === 'preview' && path[i+3] === 'cancel')) return false;
  const a = path[0], b = path[4];
  if (line === 58) return /^open\(R-(?:[2-9]|1[0-6])\)$/.test(a) && /^open\(R\+[0-8]\)$/.test(b);
  const near = /^open\(R\+[01]\)$/, above = /^open\(R\+(?:[2-9]|1[0-6])\)$/;
  return (near.test(a) && above.test(b)) || (above.test(a) && near.test(b));
}

// Validate the command order separately from the exact amounts. A balanced
// preview/cancel count alone says nothing about edits, fee changes or recovery.
function completeAmountPath(line: number, path: string[]) {
  if (path.length > 21) return false; // L48 has at most three forms with one edit each.
  const amounts: string[] = [];
  const actions = path.map(op => {
    const entry = amountCommand.exec(op);
    if (!entry) return /^reject\(B\+(?:[2-9]|1[0-6])\)$/.test(op) ? 'excess' : op;
    amounts.push(entry[2]);
    return entry[1];
  }).join(' ');
  if (line === 46) return /^open Max preview(?: fee){3,6} cancel$/.test(actions);

  // L56 uses the configured IBC precision. Of two adjacent whole units at
  // least one retains the last decimal place in canonical display text.
  const places = amounts.map(text => text.split('.')[1]?.length ?? 0);
  const precision = line === 56 ? Math.max(0,...places) : 6;
  if (places.some(n => n > precision)) return false;
  const values = amounts.map(text => units(text,precision));
  if (values.some(n => n < 3n || n > 10000n)) return false;
  const [a,b] = values;
  if (line === 45 || line === 56) {
    const pair = /^open (type|paste) preview (?:back|cancel open) (type|paste) preview cancel$/.exec(actions);
    if (!pair) return false;
    if (line === 45) return pair[1] !== pair[2] && a === b && a < 10000n;
    return pair[1] === 'type' && pair[2] === 'type' && (a > b ? a-b : b-a) === 1n;
  }
  if (line === 47) return /^open Max preview(?: fee){1,3} back (?:type|paste) preview back type preview cancel$/.test(actions) &&
    (a > b ? a-b : b-a) === 1n;
  if (line === 48) {
    const forms = actions.match(/open type preview(?: back type preview)? cancel/g) ?? [];
    return forms.length >= 2 && forms.length <= 3 && forms.join(' ') === actions &&
      values.every((value,i) => value === a + BigInt(i%2));
  }
  return line === 70 && /^open excess type preview(?: back excess type preview)? cancel$/.test(actions) &&
    a < 10000n && (values.length === 1 || b === a+1n);
}

function completeGeneration(line: number, record?: PreviewGeneration) {
  const fixed = fixedPreviewCounts.get(line);
  if (fixed === undefined) return true;
  const multi = line <= 37;
  const feePath = line === 27 || line === 29 || line === 31;
  const withMemo = [28,32,66,67,71].includes(line);
  const recovery = line === 68 || line === 69;
  if (multi && typeof record?.multiFee !== 'boolean') return false;
  if (line === 27 && !record?.multiFee) return false;
  if (line === 29 && typeof record?.nearMax !== 'boolean') return false;
  if (line === 31 && record?.nearMax !== true) return false;
  if (!record || typeof record.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(record.version) ||
      !Number.isInteger(record.randomSeed) || record.randomSeed !== (record.randomSeed | 0) ||
      record.rowSeed !== (record.randomSeed ^ Math.imul(line, 0x9e3779b1)) ||
      !Number.isInteger(record.planned) || record.planned < 1 || record.planned > 4 ||
      record.completed !== record.planned || record.fixedPreviews !== fixed + Number(multi && record.multiFee) ||
      record.counterexamplePath !== undefined || !Array.isArray(record.samples) ||
      record.samples.length !== record.planned) return false;
  let commands = 0, previews = 0, memoCommands = 0;
  for (const sample of record.samples) {
    const path = sample?.path;
    if (!Array.isArray(path) || !path.length || sample.executed !== path.length ||
        sample.state !== 'home' || sample.current !== undefined || !path.includes('preview') ||
        typeof path[0] !== 'string' || !path[0].startsWith('open') || path.at(-1) !== 'cancel') return false;
    for (const op of path) {
      if (typeof op !== 'string' || (!recovery && !feePath && line !== 33 && !previewCommand.test(op))) return false;
      commands++;
      if (op === 'preview' || op === 'fee') previews++;
    }
    if (withMemo) {
      const amount = line === 32 ? '0.01' : '0.000001';
      if (path.join(' ') !== 'open type('+amount+') preview cancel' || !completeMemo(line,sample.memo)) return false;
      memoCommands += sample.memo!.executed;
    } else if (sample.memo !== undefined) return false;
    if (feePath && !completeFeePath(line,path,record)) return false;
    if (line === 30 && !completeFet(path,record.decimals)) return false;
    if (line === 33 && !completeOsmosis(path)) return false;
    if (line === 35 && !completeTia(path,record)) return false;
    if (line === 37 && !completeNoble(path,record)) return false;
    if ([45,46,47,48,56,70].includes(line) && !completeAmountPath(line,path)) return false;
    if ((line === 57 || line === 58) && !completeSnapshotPair(line,path)) return false;
    if (recovery && !completeRecovery(line,path)) return false;
  }
  return commands === record.commands && previews === record.previews &&
    (withMemo ? memoCommands === record.memoCommands : record.memoCommands === undefined);
}

// Route mixed and mistyped pilot lists to the isolated registry as well, so
// invalid requests fail before discovering ordinary wallet scripts.
export function selectsCosmosPreview(ids: string[]) {
  return ids.some(id => /(?:^|,)\s*COSMOS-(PBT|MBT|PREVIEW)/i.test(id));
}

// Events and CLI results are keyed by ID. Validate the entire selection before
// dispatch so one run cannot overwrite another or silently shrink the scope.
export function validateCaseIds(caseIds: string[], registry: TestGroup[]) {
  const preview = selectsCosmosPreview(caseIds);
  if (preview && !caseIds.every(id => /^COSMOS-(PBT|MBT)-001$/.test(id) || previewChapters.has(id))) {
    throw new Error('Cosmos 预览只允许选择指定的预览章节或 PBT / MBT 用例');
  }
  for (const group of registry) {
    const previewGroup = group.file === cosmosPreviewFile;
    if (!preview && !previewGroup) continue;
    if (group.cases.some(c => caseIds.includes(c.id)) && (!preview || !previewGroup || group.platform !== 'desktop')) {
      throw new Error('Cosmos 预览用例来源不符');
    }
  }
  const known = new Set(registry.flatMap(group => group.cases.map(c => c.id)));
  const seen = new Set<string>();
  for (const id of caseIds) {
    if (!known.has(id)) throw new Error(`Unknown case ID: ${id}`);
    if (seen.has(id)) throw new Error(`Duplicate case ID: ${id}`);
    seen.add(id);
  }
}

// A checklist or previous run may contain Swap builds even when the operator
// has filtered the page to queries. Only trust the server's own registry.
export function isReadOnlySelection(
  selected: (string | {id: string; file: string})[], registry: TestGroup[] | null,
) {
  if (!registry || !Array.isArray(selected) || !selected.length) return false;
  const files = new Map<string, string | null>();
  for (const group of registry) {
    for (const tc of group.cases) {
      const permitted = !files.has(tc.id) && group.platform === 'api' &&
        group.file.startsWith('api/modules/') && tc.readOnly === true;
      files.set(tc.id, permitted ? group.file : null);
    }
  }
  return selected.every(item => typeof item === 'string'
    ? !!files.get(item)
    : !!item?.file && files.get(item.id) === item.file);
}

// Direct dispatch has no production confirmation or daily build ledger.
function requireSwapTestEnvironment() {
  const base = process.env.SWAP_API_BASE;
  if ((base && !/^https:\/\/swap\.onekeytest\.com\/?$/.test(base)) || process.env.SWAP_API_COOKIE?.trim()) {
    throw new Error('通用 CLI 的 Swap 仅支持无 Cookie 的测试环境。生产请使用接口面板或每日巡检。');
  }
}

export async function startRun(caseIds: string[], registry: TestGroup[]) {
  if (running) throw new Error('Already running');
  validateCaseIds(caseIds, registry);
  if (pendingDesktopActions && selectsCosmosPreview(caseIds)) {
    throw new Error('先前的 Desktop 操作尚未结束，请等待结束后重新选择 Cosmos 预览');
  }
  const selected = new Set(caseIds);
  if (registry.some(g => g.file.startsWith('api/swap/') && g.cases.some(c => selected.has(c.id)))) {
    requireSwapTestEnvironment();
  }
  clearApiState();

  // Build queue from registry
  queue = [];
  for (const id of caseIds) {
    for (const group of registry) {
      const c = group.cases.find(c => c.id === id);
      if (c) {
        queue.push({ id: c.id, name: c.name, file: group.file, status: 'pending' });
        break;
      }
    }
  }

  for (const item of queue) {
    emit({ event: 'queue', id: item.id, name: item.name, timestamp: new Date().toISOString() });
  }

  running = true;
  stopRequested = false;
  currentIndex = 0;

  // Run async — don't await so the API call returns immediately
  executeQueue().catch(err => {
    console.error('[executor] Fatal:', err);
    running = false;
    emit({ event: 'done', ...getSummary(), timestamp: new Date().toISOString() });
  });
}

export function stopRun() {
  if (!running) return;
  stopRequested = true;
}

export function resumeRun() {
  if (queue.some(item => item.file === cosmosPreviewFile)) throw new Error('请在 Cosmos 预览入口重新选择');
  if (apiRun) throw new Error('接口队列需要重新预览确认');
  if (running) return;
  if (currentIndex >= queue.length) return;
  running = true;
  stopRequested = false;
  executeQueue().catch(err => {
    console.error('[executor] Fatal:', err);
    running = false;
    emit({ event: 'done', ...getSummary(), timestamp: new Date().toISOString() });
  });
}

export function resetRun() {
  if (running) return;
  clearApiState();
  queue = [];
  currentIndex = 0;
  stopRequested = false;
  emit({ event: 'reset', timestamp: new Date().toISOString() });
}

export function restartRun() {
  if (queue.some(item => item.file === cosmosPreviewFile)) throw new Error('请在 Cosmos 预览入口重新选择');
  if (apiRun) throw new Error('接口队列需要重新预览确认');
  if (running) return;
  for (const item of queue) {
    item.status = 'pending';
    item.duration = undefined;
    item.error = undefined;
    item.steps = undefined;
    item.summary = undefined;
    item.context = undefined;
    item.partial = undefined;
    item.rowResults = undefined;
    item.fatalRestore = undefined;
  }
  currentIndex = 0;
  running = true;
  stopRequested = false;

  for (const item of queue) {
    emit({ event: 'queue', id: item.id, name: item.name, timestamp: new Date().toISOString() });
  }
  executeQueue().catch(err => {
    console.error('[executor] Fatal:', err);
    running = false;
    emit({ event: 'done', ...getSummary(), timestamp: new Date().toISOString() });
  });
}

interface ApiOutcome {
  id: string;
  status: 'passed'|'failed'|'blocked'|'skipped';
  reason: string;
  steps: Step[];
  evidence: boolean;
  requestCount: number;
  orderUnknown?: boolean;
  quote?: string;
  build?: string;
}

// Only the server calls this entry after consuming a preview. CLI and device
// suites keep their existing interfaces. No wallet setup runs on this path.
type ApiRunner = (plan:ApiPlan, options:{
  offset:number; shouldStop:()=>boolean; onStart:(id:string)=>void; onResult:(row:ApiOutcome)=>void;
  evidence:Map<string,unknown[]>; stopped:Map<string,string>; session:object;
})=>Promise<unknown>;
export function startApiRun(plan:ApiPlan, action:'run'|'resume'|'restart', runner:ApiRunner) {
  if (running) throw new Error('已有任务在执行');
  if (action!=='run' && (plan.mode==='manual' || apiRun?.mode!==plan.mode ||
      apiRun?.environment!==plan.environment || queue.length!==plan.items.length ||
      plan.items.some((tc,i)=>tc.id!==queue[i].id || tc.file!==queue[i].file))) {
    throw new Error('原执行队列已变化或不可重放');
  }
  if (action==='resume') {
    if (plan.runId!==apiRun?.runId || currentIndex>=queue.length) throw new Error('没有可继续的用例');
  } else {
    clearApiState();
    queue=plan.items.map(({id,name,file})=>({id,name,file,status:'pending'}));
    currentIndex=0;
  }
  apiRun={mode:plan.mode,environment:plan.environment,runId:plan.runId,version:plan.version};
  running=true;
  stopRequested=false;
  if (action!=='resume') {
    for (const item of queue) emit({event:'queue',id:item.id,name:item.name,timestamp:new Date().toISOString()});
  }
  void executeApiQueue(plan,runner);
}

async function executeApiQueue(plan:ApiPlan,runDashboard:ApiRunner) {
  let start=Date.now();
  const timestamp=()=>new Date().toISOString();
  function onStart(id:string) {
    const item=queue[currentIndex];
    if (item?.id!==id) throw new Error('执行顺序异常');
    item.status='running';
    start=Date.now();
    emit({event:'start',id,name:item.name,timestamp:timestamp()});
  }
  function onResult(row:ApiOutcome) {
    const item=queue[currentIndex];
    if (item?.id!==row.id) throw new Error('执行结果编号异常');
    const status=row.status==='blocked' ? 'skipped' : row.status;
    const summary={total:row.steps.length,passed:0,failed:0,skipped:0};
    for (const step of row.steps) {
      if (step.status==='passed') summary.passed++;
      else if (step.status==='failed') summary.failed++;
      else summary.skipped++;
    }
    Object.assign(item,row,{status,blocked:row.status==='blocked',summary,
      duration:Date.now()-start,error:status==='passed' ? undefined : row.reason});
    currentIndex++;
    emit({...item,event:status==='passed'?'pass':status==='failed'?'fail':'skip',timestamp:timestamp()});
  }
  try {
    await runDashboard(plan,{offset:currentIndex,shouldStop:()=>stopRequested,onStart,onResult,
      evidence,stopped:pausedServices,session:apiSession});
  } catch (err) {
    let reason='面板执行或结果保存异常，请核对本轮记录，勿重复提交';
    if (err instanceof Error) {
      if (err.message.includes('巡检锁已占用')) reason='巡检锁已占用，本轮未发送请求';
      if (err.message.startsWith('确认后已跨上海日期')) reason='确认后已跨上海日期，本轮未发送请求，请重新预览';
      if (err.message.startsWith('Swap 用例配置已变化')) reason='Swap 用例配置已变化，本轮未执行，请重启面板后重新预览';
    }
    if (apiRun) apiRun.warning=reason;
    emit({event:'log',error:reason,timestamp:timestamp()});
    while (currentIndex<queue.length) {
      const item=queue[currentIndex];
      const unknown=item.status==='running' && (plan.mode==='manual'||plan.items[currentIndex]?.perpsAction===true||item.file.startsWith('api/swap/'));
      onResult({id:item.id,status:'blocked',reason,orderUnknown:unknown,requestCount:0,
        evidence:false,steps:[{name:item.name,status:'blocked',detail:reason}]});
    }
  } finally {
    running=false;
    if (currentIndex<queue.length) emit({event:'stopped',timestamp:timestamp()});
    else {
      apiSession={};
      emit({event:'done',...getSummary(),timestamp:timestamp()});
    }
  }
}

function isMobileFile(filePath: string): boolean {
  // Registry passes paths relative to src/tests/ (e.g. "mobile/modules/wallet/x.test.mjs"),
  // so we match on the "mobile/" segment without requiring a leading slash.
  return /(^|[\\/])mobile[\\/]/.test(filePath);
}

function isApiFile(filePath: string): boolean {
  return /(^|[\\/])api[\\/]/.test(filePath);
}

function requiresStrictTarget(filePath: string): boolean {
  const file = filePath.replaceAll('\\', '/');
  return /^desktop\/market\/(home|search|favorite|chart|detail)\.test\.mjs$/.test(file) ||
    /^(desktop|web|extension)\/utility\/universal-search\.test\.mjs$/.test(file);
}

function browserSessionKey(platform: string, filePath: string): string {
  return requiresStrictTarget(filePath) ? `${platform}/strict-search` : platform;
}

let noEvalModulePromise: Promise<any> | null = null;

async function getNoEvalModule() {
  if (!noEvalModulePromise) {
    const helperUrl = pathToFileURL(join(TESTS_DIR, 'helpers', 'no-eval-cdp.mjs')).href;
    noEvalModulePromise = import(`${helperUrl}?t=${Date.now()}`).catch((error) => {
      noEvalModulePromise = null;
      throw error;
    });
  }
  return noEvalModulePromise;
}

async function ensureNoEvalSafeEvaluate(page: any) {
  if (!page || typeof page.url !== 'function') return false;
  const url = page.url();
  if (!url.startsWith('chrome-extension://')) return false;
  const noEval = await getNoEvalModule();
  return noEval.installNoEvalSafeEvaluate(page);
}

async function executeQueue() {
  // Share access denials across the same service in this run only.
  const stoppedApiServices = new Map<string, string>();
  const policy = await import(pathToFileURL(join(TESTS_DIR, 'helpers', 'execution-policy.mjs')).href);
  // Lazy session handles — only the platforms actually used get initialized.
  const browserPages = new Map<string, any>();
  let platformSessions: any = null;
  let strictSearchPlatform: any = null;
  let mobileDriver: any = null;
  let appiumModule: any = null;

  // Pre-decide which platforms appear in this run so connection failures fail
  // only the cases that need them, not the whole queue.
  const hasDesktop = queue.some(q => !isMobileFile(q.file) && !isApiFile(q.file));
  const hasMobile = queue.some(q => isMobileFile(q.file));
  const hasApi = queue.some(q => isApiFile(q.file));
  const preview = queue.some(q => q.file === cosmosPreviewFile);
  function skipPreviewRemainder(reason: string) {
    for (const item of queue.slice(currentIndex)) {
      if (item.status !== 'pending') continue;
      item.status = 'skipped';
      item.blocked = true;
      item.error = reason;
      emit({ event:'skip', id:item.id, blocked:true, error:reason, timestamp:new Date().toISOString() });
    }
  }

  if (preview && !isAbsolute(process.env.ONEKEY_BIN || '')) {
    skipPreviewRemainder('请用 ONEKEY_BIN 指定本批已确认的 Desktop 安装包绝对路径，未执行 Cosmos 预览');
  } else if (hasDesktop) {
    platformSessions = await import(`${pathToFileURL(join(TESTS_DIR, 'helpers', 'platform-session.mjs')).href}?t=${Date.now()}`);
    const helpers = preview ? null : await import(`${pathToFileURL(join(TESTS_DIR, 'helpers', 'index.mjs')).href}?t=${Date.now()}`);
    const sessions = new Map<string, { platform: string; strictTarget: boolean }>();
    for (const item of queue.filter(q => !isMobileFile(q.file) && !isApiFile(q.file))) {
      const platform = platformSessions.platformFromFile(item.file);
      sessions.set(browserSessionKey(platform, item.file), { platform, strictTarget: requiresStrictTarget(item.file) });
    }
    for (const [key, { platform, strictTarget }] of sessions) {
      try {
        const cdp = strictTarget || preview
          ? await platformSessions.connectPlatform(platform, { strictTarget: true })
          : await platformSessions.connectPlatform(platform);
        await ensureNoEvalSafeEvaluate(cdp.page);
        if (preview) {
          // An unknown prompt may be a transfer confirmation. Never auto-unlock
          // or dismiss the modal; the preview module checks its own preconditions.
          await platformSessions.assertStrictTargetPage(cdp.page, platform);
        } else if (strictTarget) {
          strictSearchPlatform ??= await import(pathToFileURL(join(TESTS_DIR, 'shared', 'utility', 'universal-search-platform.mjs')).href);
          await platformSessions.assertStrictTargetPage(cdp.page, platform);
          await strictSearchPlatform.unlockSearchWalletIfNeeded(cdp.page);
        } else {
          await helpers!.unlockWalletIfNeeded(cdp.page);
        }
        browserPages.set(key, cdp.page);
      } catch (e: any) {
        for (const item of queue) {
          if (!isMobileFile(item.file) && !isApiFile(item.file) && item.status === 'pending'
            && browserSessionKey(platformSessions.platformFromFile(item.file), item.file) === key) {
            if (preview) {
              item.status = 'skipped';
              item.blocked = true;
              item.error = '无法确认桌面测试钱包，未执行 Cosmos 预览';
              emit({ event:'skip', id:item.id, blocked:true, error:item.error, timestamp:new Date().toISOString() });
              continue;
            }
            item.status = 'failed';
            item.error = `${platform} CDP connection failed: ${e.message}`;
            emit({ event: 'fail', id: item.id, error: item.error, timestamp: new Date().toISOString() });
          }
        }
      }
    }
  }

  if (hasMobile) {
    try {
      appiumModule = await import(`${pathToFileURL(join(TESTS_DIR, 'mobile', '_appium.mjs')).href}?t=${Date.now()}`);
      // Platform comes from MOBILE_TARGET_PLATFORM env (set by the Dashboard
      // mobile-target picker via /api/mobile-target). Defaults to 'android'.
      mobileDriver = await appiumModule.connectDriver();
    } catch (e: any) {
      for (const item of queue) {
        if (isMobileFile(item.file) && item.status === 'pending') {
          item.status = 'failed';
          item.error = 'Appium connection failed: ' + e.message;
          emit({ event: 'fail', id: item.id, error: item.error, timestamp: new Date().toISOString() });
        }
      }
    }
  }

  if (!browserPages.size && !mobileDriver && !hasApi) {
    if (preview) currentIndex = queue.length;
    running = false;
    emit({ event: 'done', ...getSummary(), timestamp: new Date().toISOString() });
    return;
  }

  // Track which file module is loaded — cache cleared each run for fresh code
  let setupFile = '';
  let setupReport: SetupReport | undefined;
  const moduleCache = new Map<string, any>();
  // Note: moduleCache is local to each executeQueue() call, so each run gets fresh imports

  while (currentIndex < queue.length) {
    if (stopRequested) {
      if (preview) skipPreviewRemainder('用户停止预览，未执行');
      running = false;
      emit({ event: 'stopped', timestamp: new Date().toISOString() });
      return;
    }

    const item = queue[currentIndex];
    if (item.status !== 'pending') { currentIndex++; continue; }
    item.status = 'running';
    item.error = undefined;
    item.fatalRestore = false;
    item.rowResults = undefined;
    item.partial = false;
    item.steps = [];
    item.summary = undefined;
    item.context = undefined;
    emit({ event: 'start', id: item.id, name: item.name, timestamp: new Date().toISOString() });

    const startTime = Date.now();
    try {
      // A failed switch to another file can still have changed the UI.
      if (item.file !== setupFile) {
        setupReport = undefined;
        setupFile = '';
      }
      const filePath = join(TESTS_DIR, item.file);
      const fileUrl = pathToFileURL(filePath).href;
      // Bust ESM cache with timestamp query param — ensures latest code is loaded after edits
      if (!moduleCache.has(item.file)) {
        moduleCache.set(item.file, await import(`${fileUrl}?t=${Date.now()}`));
      }
      const mod = moduleCache.get(item.file)!;
      // Recheck after loading module configuration, including on resume.
      if (item.file.startsWith('api/swap/')) requireSwapTestEnvironment();

      // Strategy 1: testCases has fn property (e.g. perps)
      const tc = mod.testCases?.find((c: any) => c.id === item.id);
      if (preview) {
        if (typeof tc?.fn !== 'function' || typeof mod.setup !== 'function' || typeof mod.setStopCheck !== 'function') {
          throw new Error('Cosmos 预览模块缺少指定用例或安全检查');
        }
        mod.setStopCheck(() => stopRequested);
      }

      const apiCase = isApiFile(item.file);
      if (item.file.startsWith('api/modules/') && (tc?.readOnly !== true || typeof tc.fn !== 'function')) {
        throw new Error('只读用例定义变化，请刷新用例后再执行');
      }
      const platform = isMobileFile(item.file) ? 'mobile' : apiCase ? 'api' : platformSessions.platformFromFile(item.file);
      const sessionHandle = isMobileFile(item.file) ? mobileDriver : apiCase ? null : browserPages.get(browserSessionKey(platform, item.file));
      if (!apiCase && mod.platform && mod.platform !== platform) throw new Error(`Registered platform mismatch: ${mod.platform} vs ${platform}`);
      if (isMobileFile(item.file) && !mobileDriver) {
        item.status = 'failed';
        item.error = 'Mobile driver not available';
        item.duration = Date.now() - startTime;
        emit({ event: 'fail', id: item.id, error: item.error, timestamp: new Date().toISOString() });
        currentIndex++;
        continue;
      }
      if (!apiCase && !isMobileFile(item.file) && !sessionHandle) {
        item.status = 'failed';
        item.error = `${platform} page not available`;
        item.duration = Date.now() - startTime;
        emit({ event: 'fail', id: item.id, error: item.error, timestamp: new Date().toISOString() });
        currentIndex++;
        continue;
      }

      if (tc?.fn) {
        if (preview) {
          await platformSessions.assertStrictTargetPage(sessionHandle, platform);
        } else if (requiresStrictTarget(item.file)) {
          await platformSessions.assertStrictTargetPage(sessionHandle, platform);
          await strictSearchPlatform.assertNoSearchApproval(sessionHandle);
        } else if (!apiCase && !isMobileFile(item.file)) {
          platformSessions.assertTargetPage(sessionHandle, platform);
        }
        // If file changed, run setup (navigate to correct page)
        if (!apiCase && (preview || item.file !== setupFile) && mod.setup) {
          if (!isMobileFile(item.file)) await ensureNoEvalSafeEvaluate(sessionHandle);
          setupReport = await mod.setup(sessionHandle);
          setupFile = item.file;
        }
        if (setupReport?.canRun === false) {
          if (preview) throw Object.assign(new Error('Cosmos 预览前置未通过'), { blocked:true });
          throw new Error('公共前置未通过');
        }
      }

      const skip = tc?.fn && await setupReport?.shouldSkip?.(tc.id);
      if (stopRequested) throw new Error('__STOP_REQUESTED__');
      let result: ExecutionResult | undefined;
      if (skip) {
        if (preview) item.blocked = true;
        result = { status: 'skipped', reason: '用例前置不满足' };
      } else if (preview) {
        // Cooperative cancellation keeps the queue locked until cleanup has
        // finished. A timeout race would abandon a running action in the wallet.
        result = policy.redactExecutionValue(await tc.fn(sessionHandle));
        if (stopRequested) throw new Error('__STOP_REQUESTED__');
        if (result?.status === 'passed' && !result.steps?.length) throw new Error('预览缺少步骤证据');
        item.blocked = result?.blocked;
      } else if (tc?.fn) {
        // Intercept console.log to capture step-level output and emit as events
        const origLog = console.log;
        const stepRegex = /^\s*\[(OK|FAIL|SKIP)\]\s+(.+?)(?:\s+—\s+(.*))?$/;
        console.log = (...args: any[]) => {
          origLog.apply(console, args);
          const msg = args.map(String).join(' ');
          const match = msg.match(stepRegex);
          if (match) {
            const [, status, stepName, detail] = match;
            const stepStatus = status === 'OK' ? 'passed' : status === 'FAIL' ? 'failed' : 'skipped';
            // Persist step into queue item so getState() can return them on reconnect
            if (!item.steps) item.steps = [];
            item.steps.push({ name: stepName, status: stepStatus, detail: detail || '' });
            emit({
              event: 'step',
              id: item.id,
              stepName,
              stepStatus,
              stepDetail: detail || '',
              timestamp: new Date().toISOString(),
            });
          } else if (msg.includes('[ui]') || msg.startsWith('  ')) {
            // Emit other log lines as generic log events
            emit({
              event: 'log',
              id: item.id,
              stepDetail: msg.trim(),
              timestamp: new Date().toISOString(),
            });
          }
        };

        try {
          // Race between test execution and stop signal (poll every 2s)
          let clearStopChecker: (() => void) | undefined;
          const stopChecker = new Promise<never>((_, reject) => {
            const iv = setInterval(() => {
              if (stopRequested) { clearInterval(iv); reject(new Error('__STOP_REQUESTED__')); }
            }, 2000);
            clearStopChecker = () => clearInterval(iv);
          });
          try {
            if (!apiCase && !isMobileFile(item.file)) await ensureNoEvalSafeEvaluate(sessionHandle);
            if (stopRequested) throw new Error('__STOP_REQUESTED__');
            let execution = apiCase
              ? (tc.readOnly ? tc.fn(stoppedApiServices) : tc.fn())
              : tc.fn(sessionHandle);
            if (platform === 'desktop') {
              execution = Promise.resolve(execution);
              pendingDesktopActions++;
              const settled = () => { pendingDesktopActions--; };
              void execution.then(settled, settled);
            }
            result = await Promise.race([execution, stopChecker]);
          } finally {
            clearStopChecker?.();
          }
        } finally {
          console.log = origLog;
        }
      } else if (mod.run) {
        // Strategy 2: call run() — file-level execution
        result = await mod.run();
      } else {
        throw new Error('No executable function found');
      }
      item.duration = Date.now() - startTime;
      item.fatalRestore = policy.mustStopAfterResult(item) || policy.mustStopAfterResult(result);
      item.status = recordResult(item, result);
      const lines = previewChapters.get(item.id);
      if (preview && lines) auditPreviewRows(item, lines);
      if (item.error) item.error = policy.redactExecutionText(item.error);
    } catch (e: any) {
      item.duration = Date.now() - startTime;
      if (e.message === '__STOP_REQUESTED__') {
        item.status = 'failed';
        item.error = 'Stopped by user';
        emit({ event: 'fail', id: item.id, duration: item.duration, error: item.error, timestamp: new Date().toISOString() });
        // Skip remaining items
        if (preview) {
          skipPreviewRemainder('用户停止预览，未执行');
        } else {
          for (let i = currentIndex + 1; i < queue.length; i++) {
            if (queue[i].status !== 'pending') continue;
            queue[i].status = 'skipped';
            queue[i].error = item.error;
            emit({ event: 'skip', id: queue[i].id, error: item.error, timestamp: new Date().toISOString() });
          }
        }
        running = false;
        emit({ event: 'stopped', timestamp: new Date().toISOString() });
        return;
      }
      item.fatalRestore = Boolean(e.fatalRestore) || policy.mustStopAfterResult(item);
      const blocked = preview && e.blocked === true && !item.fatalRestore;
      if (blocked) item.blocked = true;
      item.status = blocked ? 'skipped' : 'failed';
      item.error = preview ? policy.redactExecutionText(e.message) : e.message;
    }

    emit({
      event: item.status === 'passed' ? 'pass' : item.status === 'skipped' ? 'skip' : 'fail',
      id: item.id,
      name: item.name,
      duration: item.duration,
      error: item.error,
      steps: item.steps,
      summary: item.summary,
      context: item.context,
      partial: item.partial,
      blocked: item.blocked,
      ...(preview && item.rowResults ? {rowResults:item.rowResults} : {}),
      timestamp: new Date().toISOString(),
    });

    currentIndex++;
    // A lock, approval prompt or changed account invalidates the entire pilot.
    // Do not touch that page again until a new explicit selection.
    if (preview && item.status !== 'passed') {
      skipPreviewRemainder(`前序用例 ${item.id} 未通过，已停止预览，本项未执行`);
      currentIndex = queue.length;
      break;
    }
    if (item.fatalRestore) {
      for (let i = currentIndex; i < queue.length; i++) {
        if (queue[i].status !== 'pending') continue;
        queue[i].status = 'skipped';
        queue[i].error = `前序用例 ${item.id} 恢复失败，状态基线不可信，未执行`;
        emit({ event: 'skip', id: queue[i].id, error: queue[i].error, timestamp: new Date().toISOString() });
      }
      currentIndex = queue.length;
      if (mobileDriver && appiumModule) {
        try { await appiumModule.disconnectDriver(mobileDriver); } catch {}
      }
      running = false;
      emit({ event: 'stopped', ...getSummary(), timestamp: new Date().toISOString() });
      return;
    }
  }

  // Tear down mobile session (desktop CDP belongs to the user — leave open).
  if (mobileDriver && appiumModule) {
    try { await appiumModule.disconnectDriver(mobileDriver); } catch {}
  }

  running = false;
  emit({ event: 'done', ...getSummary(), timestamp: new Date().toISOString() });
}

function getSummary() {
  const passed = queue.filter(q => q.status === 'passed').length;
  const failed = queue.filter(q => q.status === 'failed').length;
  const skipped = queue.filter(q => q.status === 'pending' || q.status === 'skipped').length;
  return { passed, failed, skipped, total: queue.length };
}
