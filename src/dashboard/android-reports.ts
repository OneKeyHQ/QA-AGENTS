import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AndroidBatch } from './android.js';

type Batch = ReturnType<AndroidBatch['state']>;
const validId = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const terminal = new Set(['passed', 'failed', 'skipped', 'interrupted']);
export const newReportId = (started: number) => `${started}-${randomUUID()}`;

// Take a snapshot of business results, not the runtime object, device UDIDs,
// test configuration, WebDriver command payloads or raw onboarding errors.
function snapshot(batch: Batch) {
  const { id, started, ended, jobs } = batch;
  if (!validId.test(id) || batch.running || !ended || !jobs.length || jobs.some(j => !terminal.has(j.status))) {
    throw Error('仅归档已结束的 Android 批次');
  }
  const serials = [...new Set(jobs.map(j => j.serial))];
  const secrets = Object.entries(process.env)
    .filter(([key, value]) => value && /^(MOBILE_ONBOARD_(TEST_|WATCH_ADDRESS|EXPECTED_)|WALLET_PASSWORD)/.test(key))
    .map(([,value]) => value!);
  const clean = (value = '') => {
    let text = value.split(/\n|Request body:|with args:|with body:/i)[0];
    for (const sensitive of [...secrets, ...serials]) text = text.replaceAll(sensitive, '[已隐藏]');
    return text.slice(0, 350);
  };
  return {
    version: 1, id, started, ended, error: clean(batch.error),
    jobs: jobs.map(j => ({
      id: j.id, name: j.name, category: j.category, started: j.started, ended: j.ended,
      status: j.status, device: `设备 ${serials.indexOf(j.serial) + 1} · ${j.model || 'Android'} · 尾号 ${j.serial.slice(-4)}`,
      error: j.onboarding && j.error && j.status === 'failed' ? '首次引导失败，原始错误已隐藏，请检查前置条件及失败步骤。' : clean(j.error),
      steps: j.steps.map(s => ({
        name: s.name, status: s.status, time: s.time,
        detail: j.onboarding && s.status !== 'passed' ? '敏感步骤的原始错误已隐藏' : clean(s.detail),
      })),
    })),
  };
}
type Report = ReturnType<typeof snapshot>;

export class AndroidReports {
  constructor(private directory: string) {}

  save(batch: Batch) {
    const report = snapshot(batch);
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const target = join(this.directory, `${report.id}.json`);
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx', flush: true });
      renameSync(temp, target);
    } finally {
      rmSync(temp, { force: true });
    }
  }

  read(id: string): Report | null {
    if (!validId.test(id)) return null;
    try {
      const data: Report = JSON.parse(readFileSync(join(this.directory, `${id}.json`), 'utf8'));
      if (data.version !== 1 || data.id !== id || !data.ended || !Array.isArray(data.jobs) ||
          !data.jobs.length || !data.jobs.every(j => terminal.has(j.status) && Array.isArray(j.steps))) return null;
      return data;
    } catch { return null; }
  }

  list(before = '') {
    const limit = 20;
    let files: string[];
    try { files = readdirSync(this.directory); }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw Error('无法读取本地报告目录');
      files = [];
    }
    const ids = files.filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
      .filter(id => validId.test(id) && (!before || id < before)).sort().reverse();
    const items = [];
    let count = 0;
    for (const id of ids) {
      count++;
      const report = this.read(id);
      if (!report) continue;
      const { started, ended, jobs } = report;
      items.push({
        id, started, ended, total: jobs.length, passed: jobs.filter(j => j.status === 'passed').length,
        failed: jobs.filter(j => j.status === 'failed').length, error: Boolean(report.error),
        devices: new Set(jobs.map(j => j.device)).size,
      });
      if (items.length === limit) break;
    }
    return { items, next: count < ids.length ? ids[count-1] : null };
  }
}
