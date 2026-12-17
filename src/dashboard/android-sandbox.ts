import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const pkg = 'so.onekey.app.wallet';

// Only the process that created this temporary AVD can reset it. A reused
// emulator port, a user-supplied serial or a disconnected transport is not proof.
export async function startAndroidSandbox(apk: string) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Library/Android/sdk');
  const image = process.env.MOBILE_AVD_IMAGE || 'system-images/android-36.1/google_apis_playstore/arm64-v8a';
  const port = 5576;
  const serial = `emulator-${port}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.startsWith('MOBILE_ONBOARD_') && key !== 'WALLET_PASSWORD'));
  const adb = async (...args: string[]) => (await exec(join(sdk, 'platform-tools/adb'), args, { timeout: 60000, env })).stdout.trim();
  await access(resolve(apk));
  await access(join(sdk, image, 'system.img'));
  if ((await adb('devices')).split('\n').some(line => line.startsWith(serial))) throw Error(`${serial} 已占用`);
  if (process.env.APPIUM_VERBOSE || (process.env.APPIUM_APPPACKAGE && process.env.APPIUM_APPPACKAGE !== pkg)) {
    throw Error('隔离模式仅支持 OneKey 正式包名，请关闭 APPIUM_VERBOSE');
  }
  const root = await mkdtemp(join(tmpdir(), 'onekey-qa-'));
  const name = `OneKeyQA_${root.slice(-6)}`;
  const dir = join(root, `${name}.avd`);
  const clean = () => rm(root, { recursive: true, force: true });
  const start = async () => {
    await mkdir(dir);
    await writeFile(join(root, `${name}.ini`), `avd.ini.encoding=UTF-8\npath=${dir}\ntarget=${image.split('/')[1]}\n`);
    const abi = image.split('/').at(-1);
    await writeFile(join(dir, 'config.ini'), [
      `AvdId=${name}`, `avd.ini.displayname=${name}`, `image.sysdir.1=${image}/`, `abi.type=${abi}`,
      `hw.cpu.arch=${abi === 'arm64-v8a' ? 'arm64' : abi}`, 'hw.cpu.ncore=4', 'hw.ramSize=3072',
      // Keep a 411dp phone layout without rendering a full 1080p surface on CPU.
      'hw.lcd.width=720', 'hw.lcd.height=1600', 'hw.lcd.density=280', 'hw.keyboard=yes',
      'hw.camera.back=none', 'hw.camera.front=none', 'disk.dataPartition.size=6G', '',
    ].join('\n'));
    return spawn(join(sdk, 'emulator/emulator'), ['-avd', name, '-port', String(port), '-no-window',
      '-no-snapshot', '-no-audio', '-gpu', 'swiftshader', '-no-boot-anim'], {
      env: { ...env, ANDROID_HOME: sdk, ANDROID_AVD_HOME: root }, stdio: 'ignore',
    });
  };
  const proc = await start().catch(async err => { await clean(); throw err; });
  const exited = once(proc, 'exit').catch(() => {});
  const close = async () => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
    await exited;
    await clean();
  };
  const interrupt = () => { void close().finally(() => process.exit(130)); };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    const deadline = Date.now() + 150000;
    while (await adb('-s', serial, 'shell', 'getprop', 'sys.boot_completed').catch(() => '') !== '1') {
      if (!proc.pid || proc.exitCode !== null || Date.now() > deadline) throw Error('临时模拟器未就绪');
      await delay(1000);
    }
    const transport = (await adb('devices', '-l')).split('\n').find(line => line.startsWith(`${serial}\t`) ||
      line.startsWith(`${serial} `))?.match(/transport_id:(\d+)/)?.[1];
    if (!transport) throw Error('无法确认临时模拟器连接');
    const owned = async (...args: string[]) => {
      if (proc.exitCode !== null || proc.signalCode !== null ||
          (await adb('-s', serial, 'emu', 'avd', 'name')).split(/\r?\n/)[0] !== name) {
        throw Error('临时模拟器身份已变更');
      }
      return adb('-t', transport, ...args);
    };
    if (!(await owned('install', resolve(apk))).endsWith('Success') ||
        !(await owned('shell', 'pm', 'path', pkg)).startsWith('package:')) throw Error('临时模拟器安装 OneKey 失败');
    return {
      serial, close,
      async verify() {
        if (await owned('get-state') !== 'device') throw Error('临时模拟器已断开');
      },
      async reset() {
        if (await owned('shell', 'pm', 'clear', pkg) !== 'Success') throw Error('临时钱包未清理');
      },
    };
  } catch (err) {
    await close();
    throw err;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}
