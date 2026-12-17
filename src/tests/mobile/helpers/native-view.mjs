import { XMLParser } from 'fast-xml-parser';
import { lookupTestId } from '../../shared/lookup-testid.mjs';
import { MissingTestIdError, platformOf } from './index.mjs';

// Keep row identity and text from the same frame during async list replacement.
// Never write the XML (it can include local account names and search history).
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false });

export function nativeId(driver, key) {
  const hit = lookupTestId(key, platformOf(driver));
  if (!hit.found) throw new MissingTestIdError(key, hit.suggestions);
  return hit.source_testid;
}

export function nativeView(xml) {
  const nodes = [];
  function walk(items, parent) {
    for (const item of items) {
      const tag = Object.keys(item).find(k => k !== ':@');
      if (!tag || !Array.isArray(item[tag])) continue;
      const a = item[':@'] ?? {};
      if (a.displayed === 'false' || a.visible === 'false') continue;
      const android = 'bounds' in a;
      const [x, y, right, bottom] = android
        ? a.bounds.match(/-?\d+/g).map(Number)
        : [+a.x, +a.y, +a.x + +a.width, +a.y + +a.height];
      const node = {
        id: (a['resource-id'] || a.name || '').replace(/^.*:id\//, ''),
        text: a.text ?? a.value ?? a.label ?? '',
        label: a['content-desc'] || a.label || '',
        x, y, right, bottom, parent, fields: [],
      };
      nodes.push(node);
      walk(item[tag], node);
      if (node.text) node.fields.unshift(node.text);
      if (parent) parent.fields.push(...node.fields);
    }
  }
  walk(parser.parse(xml));
  return nodes;
}

export async function waitForView(driver, check, description, timeout = 15000) {
  let result;
  await driver.waitUntil(async () => {
    result = check(nativeView(await driver.getPageSource()));
    return Boolean(result);
  }, { timeout, interval: 350, timeoutMsg: `未核实：${description}` });
  return result;
}
