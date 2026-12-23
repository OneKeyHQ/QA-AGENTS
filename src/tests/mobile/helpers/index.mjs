// Mobile test helpers — thin facade over WebDriverIO + Appium.
// Same contract as src/tests/helpers (page → driver substitution).
//
// Element resolution always goes through lookupTestId so locator changes flow
// from shared/locators/*.json without touching test code.

import { lookupTestId } from '../../shared/lookup-testid.mjs';

const DEFAULT_WAIT = 8000;

/**
 * platformOf(driver) — extracts 'android' | 'ios' from a live WDIO session.
 */
export function platformOf(driver) {
  const caps = driver?.capabilities || {};
  const name = (caps.platformName || caps['appium:platformName'] || '').toLowerCase();
  if (name.includes('ios')) return 'ios';
  if (name.includes('android')) return 'android';
  throw new Error('Cannot determine platform from driver.capabilities.platformName');
}

/**
 * byTestId — primary element resolver. Tries every selector form the platform
 * supports (resource-id, content-desc, accessibility-id) in order.
 *
 * Throws MissingTestIdError if the element is not in shared/locators or the
 * testID index — caller should surface this so the user can either fix the
 * locator file or fall back to recording.
 */
export class MissingTestIdError extends Error {
  constructor(name, suggestions) {
    super(`No locator for "${name}". Suggestions: ${(suggestions || []).map(s => s.name).join(', ') || 'none'}`);
    this.name = 'MissingTestIdError';
    this.elementName = name;
    this.suggestions = suggestions;
  }
}

// Native views can be replaced between two frames. Resolve anew on every
// poll; never turn a broken session or an unknown locator into "not visible".
export async function firstVisible(driver, selector, accept) {
  try {
    for (const el of await driver.$$(selector)) {
      if (await el.isDisplayed() && (!accept || await accept(el))) return el;
    }
  } catch (error) {
    if (!/stale element reference/i.test(error.message)) throw error;
  }
  return null;
}

export async function waitVisible(driver, find, description, { timeout = DEFAULT_WAIT } = {}) {
  let element;
  await driver.waitUntil(async () => {
    element = await find();
    return Boolean(element);
  }, { timeout, interval: 300, timeoutMsg: `未等到可见元素：${description}` });
  return element;
}

export async function findByTestId(driver, name) {
  const platform = platformOf(driver);
  const r = lookupTestId(name, platform);
  if (!r.found) throw new MissingTestIdError(name, r.suggestions);

  const sel = r.selector;
  if (platform === 'android') {
    const suffix = sel.resourceIdEndsWith;
    return firstVisible(driver, `//*[@resource-id="${sel.resourceId}" or ` +
      `substring(@resource-id, string-length(@resource-id) - ${suffix.length - 1}) = "${suffix}" or ` +
      `@content-desc="${sel.contentDesc}"]`);
  }
  return firstVisible(driver, `~${sel.accessibilityId}`);
}

export async function byTestId(driver, name) {
  const el = await findByTestId(driver, name);
  if (!el) throw new Error(`未找到可见元素：${name}`);
  return el;
}

export async function clickEnabled(el, name) {
  if (!await el.isEnabled()) throw new Error(`控件不可用：${name}`);
  await el.click();
}

/**
 * tap — wait + click. Mirrors desktop's page.locator().click() ergonomics.
 */
export async function tap(driver, nameOrElement) {
  const el = typeof nameOrElement === 'string' ? await waitFor(driver, nameOrElement) : await nameOrElement;
  await clickEnabled(el, typeof nameOrElement === 'string' ? nameOrElement : '点击目标');
}

/**
 * setValue — focused input. RN inputs accept text via setValue.
 */
export async function setValue(driver, nameOrElement, value) {
  const el = typeof nameOrElement === 'string' ? await waitFor(driver, nameOrElement) : await nameOrElement;
  await clickEnabled(el, '输入框');
  await el.setValue(value);
}

export async function waitFor(driver, name, opts = {}) {
  // Resolve the registry before waitUntil, which would otherwise retry typos.
  const hit = lookupTestId(name, platformOf(driver));
  if (!hit.found) throw new MissingTestIdError(name, hit.suggestions);
  return waitVisible(driver, () => findByTestId(driver, name), name, opts);
}

/**
 * byText — find an element by its visible label / accessibility text.
 * Use for elements that don't carry a testID, e.g. localized bottom-nav tabs.
 * Match exact labels only, never placeholders or partial substrings.
 */
function literal(text) {
  if (!text.includes('"')) return `"${text}"`;
  return `concat("${text.split('"').join(`", '"', "`)}")`;
}

export async function findByText(driver, text, accept) {
  const attrs = platformOf(driver) === 'android' ? ['text', 'content-desc'] : ['label', 'name'];
  const matches = [text].flat().flatMap(label => attrs.map(attr => `@${attr}=${literal(label)}`));
  return firstVisible(driver, `//*[${matches.join(' or ')}]`, accept);
}

export async function byText(driver, text) {
  const el = await findByText(driver, text);
  if (!el) throw new Error(`未找到可见文案：${text}`);
  return el;
}

export async function isTextVisible(driver, text) {
  return Boolean(await findByText(driver, text));
}

export async function isDisplayed(driver, name) {
  return Boolean(await findByTestId(driver, name));
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
