import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { getTestRegistry } from './test-registry.js';
import { newReportId, type AndroidReports } from './android-reports.js';

const exec = promisify(execFile);
const tests = join(import.meta.dirname, '..', 'tests');
const mobile = (file: string) => import(pathToFileURL(join(tests, 'mobile', file)).href);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Library/Android/sdk');
const sdkAdb = join(sdk, 'platform-tools', 'adb');
const adb = (...args: string[]) => exec(existsSync(sdkAdb) ? sdkAdb : 'adb', args, { timeout: 5000 });

type Device = { serial: string; model: string; state: string; disposable: boolean; addressBookWrite?: boolean; managed?: boolean };
type Sandbox = { serial: string; verify(): Promise<void>; reset(): Promise<void> };
const allowContact = (serial: string) =>
  process.env.MOBILE_ADDRESS_BOOK_UDID?.split(',').some(id => id.trim() === serial) ?? false;
type Case = { id: string; name: string; category: string; onboarding: boolean; file: string; optIn?: 'external' | 'addressBookWrite' | 'preferences' };
type Step = { name: string; status: string; detail: string; time: string };
type Job = Case & {
  serial: string; model: string; status: 'pending' | 'waiting' | 'running' | 'passed' | 'failed' | 'skipped' | 'interrupted';
  steps: Step[]; started?: number; ended?: number; error?: string;
};
type Session = {
  execute(job: Job, step: (value: Step) => void, signal: AbortSignal): Promise<{
    status: string; reason?: string; errors?: string[]; fatalRestore?: boolean;
  }>;
  close(): Promise<void>;
};

export function parseDevices(output: string): Device[] {
  const devices: Device[] = [];
  for (const line of output.split(/\r?\n/)) {
    const [serial, state, ...attributes] = line.trim().split(/\s+/);
    if (!state || serial === 'List' || !/^[\w.:[\]-]+$/.test(serial)) continue;
    const model = attributes.find(s => s.startsWith('model:'))?.slice(6).replaceAll('_', ' ');
    devices.push({
      serial, state, model: model || (serial.startsWith('emulator-') ? 'Android 模拟器' : 'Android 设备'),
      addressBookWrite: allowContact(serial),
      disposable: process.env.MOBILE_ONBOARD_DISPOSABLE === '1' &&
        process.env.APPIUM_ANDROID_UDID?.trim() === serial && !process.env.APPIUM_VERBOSE,
    });
  }
  return devices;
}

export async function androidCases(): Promise<Case[]> {
  const groups = await getTestRegistry('mobile');
  return groups.flatMap(g => g.cases
    .filter(c => /^(MOBILE|ANDROID)-/.test(c.id) && !g.file.startsWith('mobile/modules/ios/'))
    .map(({ id, name, optIn }) => ({
      id, name, optIn, file: g.file, category: g.category, onboarding: g.file.includes('/onboarding/'),
    })));
}

export function plan(input: unknown, devices: Device[], cases: Case[]): Job[] {
  if (!Array.isArray(input) || !input.length || input.length > cases.length) throw Error('请选择有效的 Android 用例');
  const seen = new Set<string>();
  return input.map(item => {
    const target = devices.find(d => d.serial === item?.serial && d.state === 'device');
    const test = cases.find(c => c.id === item?.id);
    if (!target) throw Error('指派的设备已断开或未授权，请重新检测');
    if (!test || seen.has(test.id)) throw Error('包含未知或重复用例');
    if (test.onboarding !== target.disposable) {
      throw Error(test.onboarding ? '首次引导只能指派给明确配置的一次性设备' : '日常用例需要已初始化的非一次性设备');
    }
    if (test.optIn === 'addressBookWrite' && !allowContact(target.serial)) {
      throw Error('地址簿保存仅允许在 MOBILE_ADDRESS_BOOK_UDID 指定的专用测试机上执行');
    }
    seen.add(test.id);
    return { ...test, serial: target.serial, model: target.model, status: 'pending', steps: [] };
  });
}

const runtime = {
  async devices() {
    try { return parseDevices((await adb('devices', '-l')).stdout); }
    catch { throw Error('无法运行 adb devices，请检查 Android SDK 和 ADB 服务'); }
  },
  async start() { await (await mobile('_appium.mjs')).startAppium(); },
  async stop() { await (await mobile('_appium.mjs')).stopAppium(); },
  async open(serial: string, systemPort: number, onboarding: boolean): Promise<Session> {
    const appPackage = process.env.APPIUM_APPPACKAGE || 'so.onekey.app.wallet';
    const { stdout } = await adb('-s', serial, 'shell', 'cmd', 'package', 'resolve-activity', '--brief', appPackage);
    const component = stdout.trim().split(/\r?\n/).at(-1);
    if (!component?.startsWith(`${appPackage}/`)) throw Error(`设备未安装可启动的 ${appPackage}`);
    const appActivity = process.env.APPIUM_APPACTIVITY || component.split('/')[1];
    const { withStepListener } = await mobile('helpers/components.mjs');
    const { connectDriver } = await mobile('_appium.mjs');
    const driver = await connectDriver({
      platform: 'android', androidSession: { serial, systemPort, onboarding, appPackage, appActivity },
    });
    const reports = new Map();
    return {
      async execute(job, step, signal) {
        // noReset preserves a background process. A live session alone does
        // not guarantee that the wallet, rather than Launcher, is in front.
        if (await driver.getCurrentPackage() !== appPackage) {
          signal.throwIfAborted();
          await driver.activateApp(appPackage);
          await driver.waitUntil(async () => await driver.getCurrentPackage() === appPackage, {
            timeout: 12000, interval: 350, timeoutMsg: 'OneKey 未进入前台，请检查设备锁屏与系统弹窗',
          });
        }
        const suite = await import(pathToFileURL(join(tests, job.file)).href);
        const tc = suite.testCases.find((c: Case) => c.id === job.id);
        if (!reports.has(job.file)) reports.set(job.file, await suite.setup?.(driver));
        if (reports.get(job.file)?.shouldSkip(job.id)) return { status: 'skipped', reason: '前置条件未满足' };
        const state = { restoreFailed: false };
        try {
          const result = await withStepListener(step, () => tc.fn(driver), signal, state);
          return state.restoreFailed ? { ...result, fatalRestore: true } : result;
        } catch (err) {
          if (state.restoreFailed && err && typeof err === 'object') Object.assign(err, { fatalRestore: true });
          throw err;
        }
      },
      async close() { await driver.deleteSession(); },
    };
  },
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 350);
const RESTORE_FAILED = '用例恢复失败，已跳过该设备剩余任务；请人工恢复设备状态后重新执行';

// A single owner manages Appium. Every device gets a serial queue and a distinct
// UiAutomator2 forwarding port. A disconnected lane is never moved to another phone.
export class AndroidBatch {
  private jobs: Job[] = [];
  private controllers = new Map<string, AbortController>();
  private waiting = new Map<string, () => void>();
  private running = false;
  private started = 0;
  private ended = 0;
  private scan?: Promise<Device[]>;
  private error = '';
  private id = '';
  private archived = false;
  private archiveError = '';
  completion: Promise<void> = Promise.resolve();

  constructor(private io = runtime, private reports?: AndroidReports, private sandbox?: Sandbox) {}

  state() {
    return {
      id: this.id, running: this.running, started: this.started, ended: this.ended, error: this.error,
      jobs: this.jobs, archived: this.archived, archiveError: this.archiveError,
    };
  }

  archive(id: string) {
    if (!this.reports || this.running || !this.ended || this.id !== id || this.archived) return;
    try {
      this.reports.save(this.state());
      this.archived = true;
      this.archiveError = '';
    } catch {
      this.archiveError = '报告未保存，请检查 shared/reports/android 的写入权限和磁盘空间，然后重试。';
    }
  }

  async detect() {
    if (!this.scan) this.scan = this.io.devices().finally(() => { this.scan = undefined; });
    const devices = (await this.scan).map(device => device.serial === this.sandbox?.serial
      ? { ...device, managed: true, disposable: true } : device);
    for (const [serial, controller] of this.controllers) {
      if (!devices.some(d => d.serial === serial && d.state === 'device')) controller.abort('设备已断开或失去授权');
    }
    return devices;
  }

  start(jobs: Job[]) {
    if (this.running) throw Error('已有 Android 批次执行中');
    if (this.archiveError) throw Error(this.archiveError);
    this.running = true;
    this.jobs = jobs;
    this.started = Date.now();
    this.id = newReportId(this.started);
    this.archived = false;
    this.ended = 0;
    this.error = '';
    for (const serial of new Set(jobs.map(j => j.serial))) this.controllers.set(serial, new AbortController());
    this.completion = this.execute();
  }

  stop() {
    for (const controller of this.controllers.values()) controller.abort('用户停止执行');
  }

  resume(serial: string) {
    const proceed = this.waiting.get(serial);
    if (!proceed) throw Error('该设备当前没有等待恢复的任务');
    proceed();
  }

  private async execute() {
    const timer = setInterval(() => {
      this.detect().catch(() => {
        for (const ctrl of this.controllers.values()) ctrl.abort('ADB 检测失败，已停止当前设备队列');
      });
    }, 3000);
    try {
      await this.io.start();
      await Promise.all(Array.from(this.controllers, ([serial, ctrl], index) =>
        this.lane(serial, ctrl.signal, 8300 + index)));
    } catch (err) {
      this.error = message(err);
      this.jobs.filter(j => j.status === 'pending').forEach(j => {
        j.status = 'skipped';
        j.error = 'Appium 启动失败';
      });
    } finally {
      clearInterval(timer);
      this.controllers.clear();
      try { await this.io.stop(); } catch (err) { this.error = message(err); }
      this.ended = Date.now();
      this.running = false;
      this.archive(this.id);
    }
  }

  private async lane(serial: string, signal: AbortSignal, port: number) {
    const queue = this.jobs.filter(j => j.serial === serial);
    const sandbox = this.sandbox?.serial === serial ? this.sandbox : undefined;
    let session: Session | undefined;
    let reason = '';
    const close = async () => {
      const current = session;
      session = undefined;
      if (current) await current.close().catch(() => {});
    };
    try {
      for (const job of queue) {
        if (signal.aborted) break;
        if (job.onboarding && !sandbox && job !== queue[0]) {
          // Externally supplied devices always require manual restoration.
          job.status = 'waiting';
          await new Promise<void>(resolve => {
            const proceed = () => {
              this.waiting.delete(serial);
              signal.removeEventListener('abort', proceed);
              resolve();
            };
            this.waiting.set(serial, proceed);
            signal.addEventListener('abort', proceed, { once: true });
          });
          if (signal.aborted) break;
        }
        job.status = 'running';
        job.started = Date.now();
        let verified = false;
        try {
          if (sandbox) {
            await sandbox.verify();
            verified = true;
          }
          session ??= await this.io.open(serial, port, job.onboarding);
          signal.throwIfAborted();
          const result = await session.execute(job, step => job.steps.push(step), signal);
          job.status = result?.status === 'passed' ? 'passed' : result?.status === 'skipped' ? 'skipped' : 'failed';
          if (job.status !== 'passed') job.error = result?.reason || result?.errors?.[0] || '未取得通过结果';
          if (result?.fatalRestore) {
            job.status = 'failed';
            job.error = result.errors?.at(-1) || RESTORE_FAILED;
            reason = RESTORE_FAILED;
          }
        } catch (err) {
          job.status = 'failed';
          job.error = message(err);
          if (!session) reason = '设备会话创建失败';
          if ((err as { fatalRestore?: boolean })?.fatalRestore) reason = RESTORE_FAILED;
        } finally {
          if (signal.aborted) {
            job.status = 'interrupted';
            job.error = reason === RESTORE_FAILED ? RESTORE_FAILED : signal.reason;
          }
          if (job.onboarding) await close();
          if (job.onboarding && sandbox && verified) {
            const name = '回收临时模拟器中的本轮钱包';
            try {
              await sandbox.reset();
              job.steps.push({ name, status: 'passed', detail: '已清除隔离实例的 OneKey 数据', time: new Date().toISOString() });
            } catch {
              reason = '无法确认临时实例已清理，已停止该队列';
              job.steps.push({ name, status: 'failed', detail: reason, time: new Date().toISOString() });
              job.status = 'failed';
              job.error = reason;
            }
          }
          job.ended = Date.now();
        }
        if (reason) break;
      }
    } finally {
      for (const job of queue) {
        if (job.status === 'pending' || job.status === 'waiting') {
          job.status = 'skipped';
          job.error = signal.reason || reason;
        }
      }
      this.controllers.delete(serial);
      await close();
    }
  }
}
