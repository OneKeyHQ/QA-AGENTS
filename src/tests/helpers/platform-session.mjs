// Connect only to the selected platform. Web/extension never launch Desktop.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { promisify } from 'node:util';
import { chromium as defaultChromium } from 'playwright-core';
import { ONEKEY_BIN } from './constants.mjs';
import { connectCDP } from './index.mjs';

const execFileAsync = promisify(execFile);
const extensionMainDocuments = new Set(['/ui-expand-tab.html', '/ui-popup.html', '/ui-side-panel.html']);
export function platformFromFile(file) {
  const prefix = file.replaceAll('\\', '/').split('/')[0];
  return ['desktop', 'web', 'extension', 'mobile'].includes(prefix) ? prefix : 'desktop';
}
const hasSelectedExtension = env => /^[a-p]{32}$/.test(env.ONEKEY_EXT_ID || '');

export function assertTargetPage(page, platform, env = process.env) {
  const url = new URL(page.url());
  let valid = false;
  if (platform === 'desktop') valid = url.protocol === 'file:';
  else if (platform === 'web') {
    const expected = new URL(env.WEB_URL || 'https://app.onekeytest.com');
    valid = /^https?:$/.test(url.protocol) && url.origin === expected.origin;
  } else if (platform === 'extension') {
    if (!hasSelectedExtension(env)) throw Error('Extension target requires the selected ONEKEY_EXT_ID');
    valid = url.protocol === 'chrome-extension:' && url.hostname === env.ONEKEY_EXT_ID;
  } else throw Error(`Unsupported CDP platform: ${platform}`);
  if (!valid) throw Error(`Wrong target platform ${platform}: ${url.protocol}//${url.host}${url.pathname}`);
  return true;
}

export async function assertStrictTargetPage(page, platform, env = process.env) {
  if (page.isClosed?.()) throw Error(`${platform} target page closed`);
  assertTargetPage(page, platform, env);
  const url = new URL(page.url());
  if (platform === 'extension' && !extensionMainDocuments.has(url.pathname)) {
    throw Error('Expected a main OneKey extension UI document');
  }
  if (platform === 'desktop') {
    // Electron can rewrite the address to a same-document SPA route.
    const entry = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.name);
    const shell = entry ? new URL(entry) : null;
    const supportedShell = shell?.pathname === '/index.html'
      || /\/onekey-bundle\/[^/]+\/build\/index\.html$/.test(shell?.pathname ?? '');
    if (url.host || shell?.protocol !== 'file:' || shell.host || !supportedShell
      || url.searchParams.get('render') === 'tray' || shell.searchParams.get('render') === 'tray') {
      throw Error('Expected the main OneKey desktop shell navigation entry');
    }
  }
  return true;
}

async function readDesktopExecutable(pid) {
  const { stdout } = await execFileAsync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'comm='], { timeout: 2000 });
  return stdout.trim();
}

async function verifyDesktopBrowser(browser, env, desktopExecutable) {
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    const pid = processInfo.find(process => process.type === 'browser')?.id;
    if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Cannot identify the Desktop CDP browser process');
    const runningExecutable = realpathSync(await desktopExecutable(pid));
    if (runningExecutable !== realpathSync(env.ONEKEY_BIN || ONEKEY_BIN)) {
      throw Error('Desktop CDP is not running the selected OneKey executable');
    }
  } finally {
    await session.detach().catch(() => {});
  }
}

// Strict mode connects to one matching page on the platform's existing endpoint.
export async function connectPlatform(platform, {
  env = process.env, chromium = defaultChromium, desktopConnect = connectCDP, strictTarget = false,
  desktopExecutable = readDesktopExecutable,
} = {}) {
  if (platform === 'desktop' && !strictTarget) {
    const session = await desktopConnect();
    assertTargetPage(session.page, platform, env);
    return session;
  }
  const endpoints = {
    desktop: env.CDP_URL || 'http://127.0.0.1:9222',
    web: env.WEB_CDP_URL || (!strictTarget && env.CDP_URL) || 'http://127.0.0.1:9223',
    extension: env.EXT_CDP_URL || (!strictTarget && env.CDP_URL) || 'http://127.0.0.1:9224',
  };
  if (!Object.hasOwn(endpoints, platform)) throw Error(`Unsupported CDP platform: ${platform}`);
  if (platform === 'extension' && (!env.ONEKEY_EXT_ID || (strictTarget && !hasSelectedExtension(env)))) {
    throw Error('Select extension profile and set ONEKEY_EXT_ID before connecting');
  }
  const endpoint = endpoints[platform];
  if (strictTarget && platform === 'desktop' && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(endpoint).hostname)) {
    throw Error('Strict Desktop CDP requires a loopback endpoint for process verification');
  }
  const browser = await chromium.connectOverCDP(endpoint);
  if (strictTarget && platform === 'desktop') await verifyDesktopBrowser(browser, env, desktopExecutable);
  const openPages = browser.contexts().flatMap(context => context.pages());
  const matching = (await Promise.all(openPages.map(async page => {
    try {
      if (strictTarget) await assertStrictTargetPage(page, platform, env);
      else assertTargetPage(page, platform, env);
      return page;
    } catch {
      return null;
    }
  }))).filter(Boolean);
  const perpsPages = strictTarget ? [] : matching.filter(page => /(?:\/|#\/)perps?(?:[/?#]|$)/.test(page.url()));
  const candidates = perpsPages.length ? perpsPages : matching;
  if (candidates.length !== 1) throw Error(`Expected one matching ${platform} target page, found ${candidates.length}; refusing to borrow or navigate another page`);
  return { browser, page: candidates[0] };
}
