import { config as loadDotenv } from 'dotenv';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { getTestRegistry } from './test-registry.js';
import { AndroidBatch, androidCases, plan } from './android.js';
import { AndroidReports } from './android-reports.js';
import { startAndroidSandbox } from './android-sandbox.js';
import { startRun, stopRun, resumeRun, restartRun, resetRun, getState, onEvent, type RunEvent } from './test-executor.js';

const PORT = 5050;
const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
loadDotenv({ path: join(PROJECT_ROOT, '.env') });
const SHARED_DIR = join(PROJECT_ROOT, 'shared');
const androidReports = new AndroidReports(join(SHARED_DIR, 'reports', 'android'));
const sandbox = process.env.MOBILE_SANDBOX_APK ? await startAndroidSandbox(process.env.MOBILE_SANDBOX_APK) : undefined;
if (sandbox) {
  process.env.MOBILE_ONBOARD_DISPOSABLE = '1';
  process.env.APPIUM_ANDROID_UDID = sandbox.serial;
}
const android = new AndroidBatch(undefined, androidReports, sandbox);
const RECORDINGS_DIR = join(PROJECT_ROOT, 'midscene_run', 'recordings');
const HTML_PATH = join(import.meta.dirname, 'index.html');
const RECORDER_HTML_PATH = join(import.meta.dirname, 'recorder.html');
const RUNTIME_CONFIG_PATH = join(SHARED_DIR, 'runtime-config.json');
const CHECKLISTS_PATH = join(SHARED_DIR, 'checklists.json');

function readJSONSafe(path: string): unknown {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf-8'));
  } catch { return null; }
}

function writeJSONFile(path: string, data: unknown): void {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function readBody(req: import('node:http').IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => resolveBody(body));
    req.on('error', rejectBody);
  });
}

// ── Runtime Config validation ──
// Wallet/account names only — addresses are derived per-chain by scripts at runtime.
// Used by transfer-class tests; default direction primary -> secondary, swap on insufficient balance.
type Account = { walletName: string; accountName: string };
type RuntimeConfig = {
  walletAccounts: { primary: Account; secondary: Account };
  /** 钱包密码（签名 modal 弹「输入密码」时脚本自动填入）。可在 Dashboard ⚙️ Settings 修改。 */
  walletPassword?: string;
  updatedAt?: string;
};

function normalizeAccount(input: any): Account {
  return {
    walletName:  typeof input?.walletName === 'string'  ? input.walletName.trim()  : '',
    accountName: typeof input?.accountName === 'string' ? input.accountName.trim() : '',
  };
}

function normalizeRuntimeConfig(input: any): RuntimeConfig {
  const wa = input?.walletAccounts ?? {};
  const out: RuntimeConfig = {
    walletAccounts: {
      primary: normalizeAccount(wa.primary),
      secondary: normalizeAccount(wa.secondary),
    },
    updatedAt: new Date().toISOString(),
  };
  // 密码：保留原值（不 trim，密码可能含尾部空格）；空字符串不保存（脚本会用默认值）
  if (typeof input?.walletPassword === 'string' && input.walletPassword.length > 0) {
    out.walletPassword = input.walletPassword;
  }
  return out;
}

// ── Checklists validation ──
type ChecklistItem = { label: string; caseIds: string[] };
type Checklist = {
  id: string;
  name: string;
  platform: 'desktop' | 'web' | 'extension' | 'api';
  note?: string;
  items: ChecklistItem[];
  createdAt?: string;
  updatedAt?: string;
};

const VALID_PLATFORMS = new Set(['desktop', 'web', 'extension', 'api']);

function slugify(s: string): string {
  // ASCII-only kebab-case for stable, URL-safe IDs.
  // Display names keep CJK characters; only the id is normalized.
  const ascii = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (ascii || 'checklist').slice(0, 64);
}

function normalizeChecklistItem(input: any): ChecklistItem {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  const caseIds = Array.isArray(input?.caseIds)
    ? input.caseIds.filter((s: any) => typeof s === 'string' && s.trim().length > 0).map((s: string) => s.trim())
    : [];
  return { label, caseIds };
}

function normalizeChecklist(input: any, existing?: Checklist): Checklist | { error: string } {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name) return { error: 'name required' };
  const platform = typeof input?.platform === 'string' ? input.platform : '';
  if (!VALID_PLATFORMS.has(platform)) return { error: `platform must be one of ${[...VALID_PLATFORMS].join(', ')}` };
  const items = Array.isArray(input?.items) ? input.items.map(normalizeChecklistItem).filter((it: ChecklistItem) => it.label) : [];
  const now = new Date().toISOString();
  const id = (typeof input?.id === 'string' && input.id.trim()) ? input.id.trim() : slugify(name);
  return {
    id,
    name,
    platform: platform as Checklist['platform'],
    note: typeof input?.note === 'string' ? input.note : undefined,
    items,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
}

function readChecklists(): { checklists: Checklist[] } {
  const raw = readJSONSafe(CHECKLISTS_PATH) as { checklists?: Checklist[] } | null;
  return { checklists: Array.isArray(raw?.checklists) ? raw!.checklists! : [] };
}

function getResultFiles(): unknown[] {
  const dir = join(SHARED_DIR, 'results');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => readJSONSafe(join(dir, f)))
    .filter(Boolean);
}

function getSummaryFiles(): { filename: string; content: string }[] {
  const dir = join(SHARED_DIR, 'results');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.endsWith('.md') && !f.includes('snapshot'))
    .map(f => ({ filename: f, content: readFileSync(join(dir, f), 'utf-8') }));
}

function getRecordingSessions(): { name: string; session: unknown }[] {
  if (!existsSync(RECORDINGS_DIR)) return [];
  return readdirSync(RECORDINGS_DIR)
    .filter(d => {
      const p = join(RECORDINGS_DIR, d);
      return statSync(p).isDirectory() && existsSync(join(p, 'session.json'));
    })
    .sort().reverse()
    .map(d => ({
      name: d,
      session: readJSONSafe(join(RECORDINGS_DIR, d, 'session.json')),
    }));
}

function buildAPIResponse() {
  return {
    timestamp: new Date().toISOString(),
    tasks: readJSONSafe(join(SHARED_DIR, 'tasks.json')),
    mailbox: readJSONSafe(join(SHARED_DIR, 'mailbox.json')),
    knowledge: readJSONSafe(join(SHARED_DIR, 'knowledge.json')),
    testCases: readJSONSafe(join(SHARED_DIR, 'test_cases.json')),
    results: getResultFiles(),
    summaries: getSummaryFiles(),
  };
}

// Registry cache — null means needs refresh. Reset on each server start.
let registryCache: Awaited<ReturnType<typeof getTestRegistry>> | null = null;

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json',
  '.html': 'text/html; charset=utf-8',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const cors = { 'Access-Control-Allow-Origin': '*' };

  // ── Test Execution APIs ──

  if (['/android', '/android/', '/android/reports', '/android/reports/'].includes(url.pathname)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" });
    res.end(readFileSync(join(import.meta.dirname, 'android.html')));
    return;
  }
  if (url.pathname.startsWith('/api/android/')) {
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    // Local-only device controls; do not inherit the legacy dashboard's wildcard CORS.
    const host = req.headers.host;
    if (!host || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') ||
        ![`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`].includes(host) ||
        (req.headers.origin && req.headers.origin !== `http://${host}`) ||
        (req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json'))) {
      json(403, { error: '请从本机 Dashboard 操作' });
      return;
    }
    try {
      const action = url.pathname.slice('/api/android/'.length);
      if (req.method === 'GET' && action === 'cases') json(200, await androidCases());
      else if (req.method === 'GET' && action === 'devices') json(200, await android.detect());
      else if (req.method === 'GET' && action === 'state') json(200, android.state());
      else if (req.method === 'GET' && action === 'reports') {
        json(200, androidReports.list(url.searchParams.get('before') || ''));
      } else if (req.method === 'GET' && action.startsWith('reports/')) {
        const report = androidReports.read(action.slice('reports/'.length));
        if (report) json(200, report);
        else json(404, { error: '报告不存在或无法读取，请选择其他批次' });
      } else if (req.method === 'POST' && action === 'archive') {
        const { id } = JSON.parse(await readBody(req));
        android.archive(id);
        json(200, android.state());
      }
      else if (req.method === 'POST' && action === 'run') {
        const body = JSON.parse(await readBody(req));
        const [devices, cases] = await Promise.all([android.detect(), androidCases()]);
        if (getState().running) throw Error('原执行面板正在运行，请等待结束');
        android.start(plan(body.assignments, devices, cases));
        json(202, android.state());
      } else if (req.method === 'POST' && action === 'stop') {
        android.stop();
        json(200, android.state());
      } else if (req.method === 'POST' && action === 'resume') {
        const { serial } = JSON.parse(await readBody(req));
        await android.detect();
        android.resume(serial);
        json(200, android.state());
      } else json(404, { error: '未找到操作' });
    } catch (err) {
      json(400, { error: (err as Error).message });
    }
    return;
  }

  if (android.state().running && ['/api/run', '/api/restart', '/api/resume'].includes(url.pathname)) {
    res.writeHead(409, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Android 多设备批次运行中，请等待结束' }));
    return;
  }

  if (url.pathname === '/api/cdp-status') {
    // 桌面 / Web 端口固定（我们自己启动）；插件端用户自己启 Chrome，端口不定 → 扫进程取真实端口
    let extPort = 9224;
    try {
      const { detectChromeCdpPort } = await import('../tests/helpers/extension-cdp.mjs');
      extPort = detectChromeCdpPort() ?? 9224;
    } catch {
      // fallback 9224
    }
    const cdpPorts: Record<string, number> = { desktop: 9222, web: 9223, extension: extPort };
    const results: Record<string, { ok: boolean; browser?: string; port: number }> = {};
    await Promise.all(
      Object.entries(cdpPorts).map(async ([name, port]) => {
        try {
          const resp = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) });
          if (resp.ok) {
            const info = await resp.json() as { Browser?: string };
            results[name] = { ok: true, browser: info.Browser, port };
          } else {
            results[name] = { ok: false, port };
          }
        } catch {
          results[name] = { ok: false, port };
        }
      }),
    );
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(results));
    return;
  }

  // ── Mobile target platform (android | ios) ─────────────────────────────
  // Session-scoped: stored in process.env.MOBILE_TARGET_PLATFORM so the
  // executor's call to connectDriver() picks it up. Persists for the
  // lifetime of the Dashboard process, not across restarts.
  if (url.pathname === '/api/mobile-target' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ platform: process.env.MOBILE_TARGET_PLATFORM || 'android' }));
    return;
  }
  if (url.pathname === '/api/mobile-target' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const { platform } = JSON.parse(body || '{}') as { platform?: string };
        if (!['android', 'ios'].includes(platform || '')) {
          res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
          res.end(JSON.stringify({ error: 'platform must be android or ios' }));
          return;
        }
        process.env.MOBILE_TARGET_PLATFORM = platform!;
        res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ ok: true, platform }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/api/tests') {
    // Always re-scan to pick up code changes (skipSteps etc.)
    registryCache = await getTestRegistry();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(registryCache));
    return;
  }

  // ── Runtime Config (wallet accounts) ──
  if (url.pathname === '/api/runtime-config' && req.method === 'GET') {
    const cfg = readJSONSafe(RUNTIME_CONFIG_PATH) ?? normalizeRuntimeConfig({});
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(cfg));
    return;
  }

  if (url.pathname === '/api/runtime-config' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const parsed = JSON.parse(body);
      const normalized = normalizeRuntimeConfig(parsed);
      writeJSONFile(RUNTIME_CONFIG_PATH, normalized);
      res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ ok: true, config: normalized }));
    } catch (e: any) {
      res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── Checklists (regression sets) ──
  if (url.pathname === '/api/checklists' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(readChecklists()));
    return;
  }

  if (url.pathname === '/api/checklists' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const parsed = JSON.parse(body);
      const store = readChecklists();
      const incomingId = typeof parsed?.id === 'string' ? parsed.id.trim() : '';
      const existing = incomingId ? store.checklists.find(c => c.id === incomingId) : undefined;
      const result = normalizeChecklist(parsed, existing);
      if ('error' in result) {
        res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ error: result.error }));
        return;
      }
      // Preserve old updatedAt when content is semantically identical — avoids spurious commits
      // when user clicks save without actually editing anything.
      if (existing) {
        const stripTs = (c: Checklist) => JSON.stringify({ ...c, updatedAt: '', createdAt: '' });
        if (stripTs(existing) === stripTs(result)) result.updatedAt = existing.updatedAt;
      }
      // Resolve ID collision: if no incoming id and slug already used, suffix -2, -3 ...
      if (!incomingId) {
        let candidate = result.id;
        let n = 2;
        while (store.checklists.some(c => c.id === candidate)) {
          candidate = `${result.id}-${n++}`;
        }
        result.id = candidate;
      }
      const idx = store.checklists.findIndex(c => c.id === result.id);
      if (idx >= 0) store.checklists[idx] = result;
      else store.checklists.push(result);
      writeJSONFile(CHECKLISTS_PATH, store);
      res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ ok: true, checklist: result }));
    } catch (e: any) {
      res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (url.pathname === '/api/checklists' && req.method === 'DELETE') {
    const id = url.searchParams.get('id');
    if (!id) {
      res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ error: 'id query param required' }));
      return;
    }
    const store = readChecklists();
    const before = store.checklists.length;
    store.checklists = store.checklists.filter(c => c.id !== id);
    if (store.checklists.length === before) {
      res.writeHead(404, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ error: 'checklist not found' }));
      return;
    }
    writeJSONFile(CHECKLISTS_PATH, store);
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/run-state') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(getState()));
    return;
  }

  if (url.pathname === '/api/run' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const { cases } = JSON.parse(body);
        if (!registryCache) registryCache = await getTestRegistry();
        if (android.state().running) throw Error('Android 多设备批次运行中，请等待结束');
        await startRun(cases, registryCache);
        res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ ok: true }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json', ...cors });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/api/stop' && req.method === 'POST') {
    stopRun();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/resume' && req.method === 'POST') {
    resumeRun();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/restart' && req.method === 'POST') {
    restartRun();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/reset' && req.method === 'POST') {
    resetRun();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      ...cors,
    });
    res.write(':\n\n');

    // Send periodic keepalive to maintain connection
    const keepalive = setInterval(() => { res.write(':\n\n'); }, 15000);

    const unsubscribe = onEvent((event: RunEvent) => {
      res.write(`event: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`);
    });

    req.on('close', () => { unsubscribe(); clearInterval(keepalive); });
    return;
  }

  // ── Existing APIs ──

  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(buildAPIResponse()));
    return;
  }

  if (url.pathname === '/api/file' && url.searchParams.get('path')) {
    const relPath = url.searchParams.get('path')!;
    const absPath = join(PROJECT_ROOT, relPath);
    if (!absPath.startsWith(PROJECT_ROOT) || !existsSync(absPath)) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const content = readFileSync(absPath, 'utf-8');
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(content);
    return;
  }

  // ── Recording APIs ──

  if (url.pathname === '/api/recordings') {
    const sessions = getRecordingSessions();
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(sessions));
    return;
  }

  if (url.pathname === '/api/recording' && url.searchParams.get('session')) {
    const sessionName = url.searchParams.get('session')!;
    const sessionDir = join(RECORDINGS_DIR, sessionName);
    const sessionFile = join(sessionDir, 'session.json');
    if (!sessionDir.startsWith(RECORDINGS_DIR) || !existsSync(sessionFile)) {
      res.writeHead(404); res.end('Session not found'); return;
    }
    const session = readJSONSafe(sessionFile);
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(session));
    return;
  }

  // Serve recording screenshots: /recordings/{session}/{filename}.png
  if (url.pathname.startsWith('/recordings/')) {
    const relPath = url.pathname.replace('/recordings/', '');
    const absPath = join(RECORDINGS_DIR, relPath);
    if (!absPath.startsWith(RECORDINGS_DIR) || !existsSync(absPath)) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = extname(absPath);
    const mime = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, ...cors, 'Cache-Control': 'no-cache' });
    res.end(readFileSync(absPath));
    return;
  }

  // ── Pages ──

  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    res.end(readFileSync(HTML_PATH, 'utf-8'));
    return;
  }

  if (url.pathname === '/recorder') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    res.end(readFileSync(RECORDER_HTML_PATH, 'utf-8'));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

if (sandbox) {
  let closing = false;
  const shutdown = async (code = 0) => {
    if (closing) return;
    closing = true;
    server.close();
    android.stop();
    await android.completion;
    await sandbox.close();
    process.exit(code);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
  server.once('error', err => { console.error(err.message); void shutdown(1); });
}

server.listen(PORT, () => {
  console.log(`\n  OneKey Agent Dashboard: http://localhost:${PORT}`);
  console.log(`  Android devices:       http://localhost:${PORT}/android`);
  console.log(`  Recorder Monitor:      http://localhost:${PORT}/recorder`);
  console.log(`  Press Ctrl+C to stop\n`);
});
