// Appium server + WDIO session lifecycle.
//
// Reads device config from .env (APPIUM_PLATFORMNAME, APPIUM_DEVICENAME,
// APPIUM_APP, APPIUM_PORT). Spawns an Appium server on demand and tears it
// down at the end. Returns a WDIO browser handle that test files use as
// their `driver`.

import 'dotenv/config';
import { spawn } from 'node:child_process';
import { remote } from 'webdriverio';
import { grantOnboarding, requestedOnboarding } from './helpers/onboarding-grant.mjs';

// Appium needs ANDROID_HOME in its own env. Fall back to the default macOS
// SDK location so a fresh checkout works without manual env setup.
if (!process.env.ANDROID_HOME) {
  process.env.ANDROID_HOME = `${process.env.HOME}/Library/Android/sdk`;
}

const APPIUM_PORT = parseInt(process.env.APPIUM_PORT || '4728', 10);
const APPIUM_HOST = '127.0.0.1';
let _appiumProc = null;

async function waitForAppiumReady(proc, timeoutMs = 30000) {
  let failure;
  proc.once('error', error => { failure = error; });
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (failure) throw failure;
    if (_appiumProc !== proc) throw new Error(`Appium stopped before ready (code=${proc.exitCode})`);
    try {
      const r = await fetch(`http://${APPIUM_HOST}:${APPIUM_PORT}/status`);
      if (r.ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`Appium did not become ready within ${timeoutMs}ms on port ${APPIUM_PORT}`);
}

export async function startAppium() {
  if (_appiumProc) return;
  // Check if something's already on the port
  try {
    const r = await fetch(`http://${APPIUM_HOST}:${APPIUM_PORT}/status`);
    if (r.ok) {
      console.log(`[appium] reusing existing server on :${APPIUM_PORT}`);
      return;
    }
  } catch {}

  console.log(`[appium] starting server on :${APPIUM_PORT}`);
  // WebDriver request bodies may contain test input. Keep them out of console
  // logs even when verbose diagnostics are enabled for other test suites.
  const sensitive = process.env.MOBILE_ONBOARD_DISPOSABLE === '1' || Boolean(process.env.MOBILE_SANDBOX_APK) ||
    Boolean(process.env.MOBILE_IOS_ONBOARD_UDID);
  const proc = spawn('appium', ['-a', APPIUM_HOST, '-p', String(APPIUM_PORT), '--log-level', 'warn'], {
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !key.startsWith('MOBILE_ONBOARD_') && key !== 'WALLET_PASSWORD')),
    stdio: !sensitive && process.env.APPIUM_VERBOSE ? 'inherit' : 'ignore',
  });
  _appiumProc = proc;
  proc.once('exit', () => {
    if (_appiumProc === proc) _appiumProc = null;
  });
  try {
    await waitForAppiumReady(proc);
  } catch (error) {
    await stopAppium();
    throw error;
  }
  console.log('[appium] ready');
}

export async function stopAppium() {
  if (!_appiumProc) return;
  _appiumProc.kill('SIGTERM');
  _appiumProc = null;
}

/**
 * connectDriver — start Appium (if needed) and open a WDIO session.
 * Returns a driver handle that mobile .test.mjs files use.
 *
 * Platform precedence: explicit arg > MOBILE_TARGET_PLATFORM env > 'android'.
 */
// An Android batch owns one server and multiple independent WDIO sessions.
// Only the batch owner may stop the server; each session has its own ADB port.
export async function connectDriver({ platform, androidSession } = {}) {
  platform = platform || process.env.MOBILE_TARGET_PLATFORM || 'android';
  if (!['android', 'ios'].includes(platform)) {
    throw new Error(`Unsupported mobile platform: ${platform}. Set MOBILE_TARGET_PLATFORM=android|ios`);
  }
  // UiAutomator2 ignores deviceName for target selection. Never let a first-run
  // test pick an arbitrary USB phone when an emulator is also connected.
  const androidUdid = androidSession?.serial ?? process.env.APPIUM_ANDROID_UDID?.trim();
  const onboarding = requestedOnboarding(platform, { androidSession });
  const disposable = platform === 'android' && Boolean(onboarding);
  if (onboarding && !onboarding.udid) {
    throw new Error('首次引导必须通过 APPIUM_ANDROID_UDID 绑定一次性 Android 设备');
  }
  if (!androidSession) await startAppium();

  const caps = platform === 'android'
    ? {
        platformName: 'Android',
        'appium:automationName': 'UiAutomator2',
        ...(androidUdid ? { 'appium:udid': androidUdid } : {}),
        ...(androidSession ? { 'appium:systemPort': androidSession.systemPort } : {}),
        // The animated welcome screen may never become idle. The page objects
        // still poll for each visible target and verify the destination.
        ...(disposable ? {
          'appium:settings[waitForIdleTimeout]': 500,
          // Fresh emulators install UiAutomator2 and cold-start OneKey on first use.
          'appium:uiautomator2ServerInstallTimeout': 60000,
          'appium:adbExecTimeout': 60000,
        } : {}),
        'appium:deviceName': process.env.APPIUM_DEVICENAME || 'Android Device',
        'appium:appPackage': androidSession?.appPackage ?? process.env.APPIUM_APPPACKAGE,
        'appium:appActivity': androidSession?.appActivity ?? process.env.APPIUM_APPACTIVITY,
        'appium:app': androidSession ? undefined : process.env.APPIUM_APP,
        'appium:noReset': true,
        'appium:fullReset': false,
      }
    : {
        // iOS config uses APPIUM_IOS_* namespace so iOS + Android can both
        // be configured in the same .env without colliding on shared keys
        // (APPIUM_DEVICENAME, APPIUM_APP, etc.).
        platformName: 'iOS',
        'appium:automationName': 'XCUITest',
        'appium:platformVersion': process.env.APPIUM_IOS_PLATFORMVERSION,
        'appium:udid': process.env.APPIUM_IOS_UDID,
        'appium:bundleId': process.env.APPIUM_IOS_BUNDLEID,
        ...(process.env.APPIUM_IOS_APP ? { 'appium:app': process.env.APPIUM_IOS_APP } : {}),
        ...(process.env.APPIUM_IOS_XCODEORGID ? {
          'appium:xcodeOrgId': process.env.APPIUM_IOS_XCODEORGID,
          'appium:xcodeSigningId': 'iPhone Developer',
        } : {}),
        'appium:noReset': true,
        'appium:fullReset': false,
        'appium:showXcodeLog': false,
        // Reuse an already-installed WDA on subsequent runs so we don't
        // rebuild + reinstall it every session (saves ~30s per run).
        'appium:usePrebuiltWDA': false,
        'appium:useNewWDA': false,
      };

  try {
    const driver = await remote({
      hostname: APPIUM_HOST,
      port: APPIUM_PORT,
      path: '/',
      logLevel: 'silent',
      ...(androidSession ? { connectionRetryCount: 0, connectionRetryTimeout: disposable ? 180000 : 90000 } : {}),
      capabilities: caps,
    });
    const actualCaps = driver.capabilities;
    const actual = actualCaps.deviceUDID ?? actualCaps['appium:deviceUDID'] ?? actualCaps['appium:udid'] ?? actualCaps.udid;
    if (androidSession && actual !== androidUdid) {
      await driver.deleteSession().catch(() => {});
      throw new Error('Android 会话设备与指派不一致，已拒绝执行');
    }
    if (onboarding) {
      if (actual !== onboarding.udid) {
        await driver.deleteSession().catch(() => {});
        throw new Error('会话设备与首次引导授权的一次性实例不一致，已拒绝执行');
      }
      grantOnboarding(driver, onboarding);
    }
    console.log(`[appium] session ready (${platform})`);
    return driver;
  } catch (error) {
    if (!androidSession) await stopAppium();
    throw error;
  }
}

export async function disconnectDriver(driver) {
  try {
    if (driver) await driver.deleteSession();
  } catch (e) {
    console.warn('[appium] session close failed:', e.message);
  } finally {
    await stopAppium();
  }
}
