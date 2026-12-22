// src/dashboard/test-executor.ts
import { join } from 'node:path';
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

// Events and CLI results are keyed by ID. Validate the entire selection before
// dispatch so one run cannot overwrite another or silently shrink the scope.
export function validateCaseIds(caseIds: string[], registry: TestGroup[]) {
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

function requiresStrictSearchTarget(filePath: string): boolean {
  return /^(desktop|web|extension)\/utility\/universal-search\.test\.mjs$/.test(filePath.replaceAll('\\', '/'));
}

function browserSessionKey(platform: string, filePath: string): string {
  return requiresStrictSearchTarget(filePath) ? `${platform}/strict-search` : platform;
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

  if (hasDesktop) {
    platformSessions = await import(`${pathToFileURL(join(TESTS_DIR, 'helpers', 'platform-session.mjs')).href}?t=${Date.now()}`);
    const helpers = await import(`${pathToFileURL(join(TESTS_DIR, 'helpers', 'index.mjs')).href}?t=${Date.now()}`);
    const sessions = new Map<string, { platform: string; strictTarget: boolean }>();
    for (const item of queue.filter(q => !isMobileFile(q.file) && !isApiFile(q.file))) {
      const platform = platformSessions.platformFromFile(item.file);
      sessions.set(browserSessionKey(platform, item.file), { platform, strictTarget: requiresStrictSearchTarget(item.file) });
    }
    for (const [key, { platform, strictTarget }] of sessions) {
      try {
        const cdp = strictTarget
          ? await platformSessions.connectPlatform(platform, { strictTarget: true })
          : await platformSessions.connectPlatform(platform);
        await ensureNoEvalSafeEvaluate(cdp.page);
        if (strictTarget) {
          strictSearchPlatform ??= await import(pathToFileURL(join(TESTS_DIR, 'shared', 'utility', 'universal-search-platform.mjs')).href);
          await platformSessions.assertStrictTargetPage(cdp.page, platform);
          await strictSearchPlatform.unlockSearchWalletIfNeeded(cdp.page);
        } else {
          await helpers.unlockWalletIfNeeded(cdp.page);
        }
        browserPages.set(key, cdp.page);
      } catch (e: any) {
        for (const item of queue) {
          if (!isMobileFile(item.file) && !isApiFile(item.file) && item.status === 'pending'
            && browserSessionKey(platformSessions.platformFromFile(item.file), item.file) === key) {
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
        if (requiresStrictSearchTarget(item.file)) {
          await platformSessions.assertStrictTargetPage(sessionHandle, platform);
          await strictSearchPlatform.assertNoSearchApproval(sessionHandle);
        } else if (!apiCase && !isMobileFile(item.file)) {
          platformSessions.assertTargetPage(sessionHandle, platform);
        }
        // If file changed, run setup (navigate to correct page)
        if (!apiCase && item.file !== setupFile && mod.setup) {
          if (!isMobileFile(item.file)) await ensureNoEvalSafeEvaluate(sessionHandle);
          setupReport = await mod.setup(sessionHandle);
          setupFile = item.file;
        }
        if (setupReport?.canRun === false) throw new Error('公共前置未通过');
      }

      const skip = tc?.fn && await setupReport?.shouldSkip?.(tc.id);
      if (stopRequested) throw new Error('__STOP_REQUESTED__');
      let result: ExecutionResult | undefined;
      if (skip) {
        result = { status: 'skipped', reason: '用例前置不满足' };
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
            const execution = apiCase
              ? (tc.readOnly ? tc.fn(stoppedApiServices) : tc.fn())
              : tc.fn(sessionHandle);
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
      if (item.error) item.error = policy.redactExecutionText(item.error);
    } catch (e: any) {
      item.duration = Date.now() - startTime;
      if (e.message === '__STOP_REQUESTED__') {
        item.status = 'failed';
        item.error = 'Stopped by user';
        emit({ event: 'fail', id: item.id, duration: item.duration, error: item.error, timestamp: new Date().toISOString() });
        // Skip remaining items
        for (let i = currentIndex + 1; i < queue.length; i++) {
          if (queue[i].status !== 'pending') continue;
          queue[i].status = 'skipped';
          queue[i].error = item.error;
          emit({ event: 'skip', id: queue[i].id, error: item.error, timestamp: new Date().toISOString() });
        }
        running = false;
        emit({ event: 'stopped', timestamp: new Date().toISOString() });
        return;
      }
      item.status = 'failed';
      item.error = e.message;
      item.fatalRestore = Boolean(e.fatalRestore) || policy.mustStopAfterResult(item);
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
      timestamp: new Date().toISOString(),
    });

    currentIndex++;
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
