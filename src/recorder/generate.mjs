// Auto-generate test case definitions from recorded steps
// Analyzes the recording, identifies flow patterns, outputs:
//   1. Proposed test case JSON (for test_cases.json)
//   2. New UI elements discovered (for ui-map.json / ui-semantic-map.json)
//   3. Step-by-step route with semantic element mapping
//   4. Compiled locator payload for stable runner replay
//
// Usage: node src/recorder/generate.mjs [recording_dir] [--apply]

import { existsSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const SHARED_DIR = resolve(REPO_ROOT, 'shared');

function readArgs() {
  const names = ['scenario-id', 'case-id', 'title', 'platform', 'priority', 'id-prefix', 'test-cases-file'];
  const { values, positionals, tokens } = parseArgs({
    allowPositionals: true, tokens: true,
    options: { apply: { type: 'boolean' }, ...Object.fromEntries(names.map(k => [k, { type: 'string' }])) },
  });
  const flags = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (flags.length !== new Set(flags).size || positionals.length > 1 ||
      [...positionals, ...Object.values(values)].some(v => typeof v === 'string' && !v.trim())) {
    throw new Error('Expected one recording directory, unique flags and non-empty values');
  }
  return { values, positionals };
}

const { values: flags, positionals } = readArgs();
const RECORDING_DIR = resolve(positionals[0] ?? resolve(SHARED_DIR, 'results/recording'));
const shouldApply = flags.apply;
const applyScenarioId = flags['scenario-id'];
const applyCaseId = flags['case-id'];
const applyTitle = flags.title;
const applyPlatform = flags.platform ?? 'desktop';
const applyPriority = flags.priority ?? 'P1';
const applyIdPrefix = (flags['id-prefix'] ?? 'DRAFT').toUpperCase();
const testCasesPath = resolve(flags['test-cases-file'] ?? resolve(SHARED_DIR, 'test_cases.json'));

const stepsFile = resolve(RECORDING_DIR, 'steps.json');
const outputPath = resolve(RECORDING_DIR, 'generated.json');
if (!existsSync(stepsFile)) {
  console.error(`No steps.json at ${stepsFile}. Run listen.mjs first.`);
  process.exit(1);
}

// Conflict reports also write generated.json. Check aliases before either the
// preview or apply path can touch an existing source, proposal or library.
const paths = new Set();
const files = new Set();
for (const file of [stepsFile, outputPath, testCasesPath]) {
  const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
  const path = stat ? realpathSync(file) : resolve(realpathSync(dirname(file)), basename(file));
  const identity = stat && `${stat.dev}:${stat.ino}`;
  if (paths.has(path) || (identity && files.has(identity))) {
    throw new Error('steps.json, generated.json and the case library must be separate files');
  }
  paths.add(path);
  if (identity) files.add(identity);
}

function readRecording() {
  const source = readFileSync(stepsFile, 'utf8');
  try {
    return JSON.parse(source);
  } catch {
    // Parser diagnostics can include the offending raw field.
    throw new Error('Invalid recording JSON in steps.json');
  }
}

const steps = readRecording();
if (!Array.isArray(steps) || steps.some(s => !s || typeof s !== 'object' || Array.isArray(s))) {
  throw new Error('steps.json must be an array of recorded actions');
}

// Inspect every edit before merging consecutive inputs, printing diagnostics
// or building a proposal. Never include recorded values in the rejection.
const sensitiveFields = [
  /password|passwd|pass[ _-]?(?:code|phrase)|mnemonic|private[ _-]?key|(?:recovery|seed)[ _-]?phrase/i,
  /secret|api[ _-]?key|(?:access|refresh)[ _-]?token|one[ _-]?time[ _-]?code|verification[ _-]?code/i,
  /(?:^|\W|_)(?:pin|otp|pwd|seed)(?:$|\W|_)|密码|密碼|私钥|私鑰|助记词|助記詞|验证码|驗證碼/i,
];
for (const [index, step] of steps.entries()) {
  const fields = [step.testid, step.placeholder, step.inputType, step.input_type, step.autocomplete,
    step.autoComplete, step.name, step.label, step.ariaLabel];
  const hasInput = step.type === 'input' || step.value != null;
  if (step.sensitive || (hasInput && fields.some(field =>
    typeof field === 'string' && sensitiveFields.some(pattern => pattern.test(field))))) {
    throw new Error(`Sensitive input at step ${index + 1}. Remove it from the source recording first.`);
  }
}
const uiMap = JSON.parse(readFileSync(resolve(SHARED_DIR, 'ui-map.json'), 'utf-8'));
const semanticMap = JSON.parse(readFileSync(resolve(SHARED_DIR, 'ui-semantic-map.json'), 'utf-8'));
const testIdIndex = JSON.parse(readFileSync(resolve(SHARED_DIR, 'generated/app-monorepo-testid-index.json'), 'utf-8'));
const existingElements = uiMap.elements || {};
const semanticElements = semanticMap.elements || {};
const indexedTestIds = testIdIndex.testIds || {};

const INTENT_RULES = [
  { testid: /ovelay-popover/, intent: 'dismiss_overlay', semanticKey: 'global.overlay.popover', uiElement: 'overlayPopover' },
  { testid: /app-modal-stacks-backdrop/, intent: 'dismiss_modal', semanticKey: 'global.modal.backdrop', uiElement: 'modalBackdrop' },
  { testid: /AccountSelectorTriggerBase/, intent: 'open_account_selector', semanticKey: 'wallet.account.selector.trigger', uiElement: 'walletSelector' },
  { testid: /account-item-index-(\d+)/, intent: 'select_account', semanticKey: 'wallet.account.selector.item_by_index', uiElement: 'accountItemByIndex', extractIndex: true },
  { testid: /account-network-trigger-button/, intent: 'open_network_selector', semanticKey: 'wallet.network.selector.trigger', uiElement: 'networkButton' },
  { testid: /nav-header-search-chain-selector|chain-selector-(?:search-bar|list-view-search-bar|section-list-search-bar)|network-selector-input|all-networks-manager-search-bar/, intent: 'search_network', semanticKey: 'wallet.network.selector.search_input', uiElement: 'chainSearchInput' },
  { testid: /Wallet-Tab-Header/, text: /发送/, intent: 'click_send', semanticKey: 'wallet.home.header', uiElement: 'walletTabHeader' },
  { testid: /Wallet-Tab-Header/, text: /接收/, intent: 'click_receive', semanticKey: 'wallet.home.header', uiElement: 'walletTabHeader' },
  { testid: /APP-Modal-Screen/, intent: 'select_in_modal', semanticKey: 'global.modal.container', uiElement: 'modal' },
  { testid: /send-recipient-amount-form/, tag: 'INPUT', intent: 'click_amount_input', semanticKey: 'wallet.send.amount_input', uiElement: 'sendAmountInput' },
  { testid: /send-recipient-amount-form/, text: /最大|Max/i, intent: 'click_max_amount', semanticKey: 'wallet.send.max_button', uiElement: 'sendMaxButton' },
  { testid: /SvgPeopleCircle|contacts/, intent: 'open_contacts', semanticKey: 'wallet.send.contacts_button', uiElement: 'contactsIcon' },
  { testid: /TMPopover-ScrollView/, intent: 'contacts_popover_action', semanticKey: 'wallet.send.contacts_popover', uiElement: 'contactsPopover' },
  { testid: /page-footer-confirm/, intent: 'click_preview_or_confirm', semanticKey: 'global.footer.confirm', uiElement: 'pageFooterConfirm' },
  { testid: /page-footer-cancel/, intent: 'click_cancel', semanticKey: 'global.footer.cancel', uiElement: 'pageFooterCancel' },
  { testid: /nav-header-back/, intent: 'nav_back', semanticKey: 'global.nav.back', uiElement: 'navBack' },
  { testid: /nav-header-close/, intent: 'nav_close', semanticKey: 'global.nav.close', uiElement: 'navClose' },
];

const semanticKeyByTestId = new Map();
for (const [semanticKey, config] of Object.entries(semanticElements)) {
  if (!config?.source_testid) continue;
  const list = semanticKeyByTestId.get(config.source_testid) || [];
  list.push(semanticKey);
  semanticKeyByTestId.set(config.source_testid, list);
}

function classifyAction(action) {
  // A control may emit clicks and edits. An edit must not compile to a click.
  if (action.type === 'scroll' || action.type === 'navigation') {
    return { intent: action.type, action, semanticKey: inferSemanticKey(action.testid, action) };
  }
  for (const rule of INTENT_RULES) {
    if (action.type === 'input' && rule.intent !== 'search_network') continue;
    if (rule.testid && !rule.testid.test(action.testid || '')) continue;
    if (rule.text && !rule.text.test(action.text || '')) continue;
    if (rule.tag && action.tag !== rule.tag) continue;

    const result = { intent: rule.intent, action, semanticKey: rule.semanticKey, uiElement: rule.uiElement };
    if (rule.extractIndex) {
      const m = (action.testid || '').match(/index-(\d+)/);
      if (m) result.index = parseInt(m[1]);
    }
    return result;
  }

  if (action.type === 'input') {
    return {
      intent: 'text_input',
      action,
      semanticKey: inferSemanticKey(action.testid, action),
      uiElement: action.testid === 'network-selector-input' ? 'chainSearchInput' : null,
    };
  }
  return { intent: 'unknown_click', action, semanticKey: inferSemanticKey(action.testid, action), uiElement: null };
}

function inferSemanticKey(testid, action = {}) {
  if (!testid) return null;
  const direct = semanticKeyByTestId.get(testid);
  if (direct?.length) return direct[0];

  if (/Wallet-No-Address-Empty|TokenDetailsViews__Wallet-No-Address-Empty/.test(testid)) return 'wallet.receive.empty_state';
  if (/Wallet-No-Token-Empty/.test(testid)) return 'wallet.assets.empty_state';
  if (/Wallet-No-Search-Empty/.test(testid)) return 'wallet.assets.search_empty_state';
  if (/Wallet-No-History-Empty/.test(testid)) return 'wallet.history.empty_state';
  if (/Wallet-No-NFT-Empty/.test(testid)) return 'wallet.nft.empty_state';
  if (/Wallet-No-Approval-Empty/.test(testid)) return 'wallet.approval.empty_state';
  if (/Wallet-No-Wallet-Empty/.test(testid)) return 'wallet.home.empty_state';
  if (/Wallet-DeFi-Empty/.test(testid)) return 'wallet.defi.empty_state';
  if (/Wallet-Page-Header-Right/.test(testid)) return 'wallet.page.header.right_actions';
  if (/Wallet-Token-List-Header/.test(testid)) return 'wallet.token_list.header';
  if (/Wallet-Approval-List-Header/.test(testid)) return 'wallet.approval.list_header';
  if (/account-selector-header/.test(testid)) return 'wallet.account.selector.header';
  if (/account-selector-address-text/.test(testid)) return 'wallet.account.selector.address_text';
  if (/add-account-button/.test(testid)) return 'wallet.account.add_account_button';
  if (/batch-create-account-button-trigger/.test(testid)) return 'wallet.account.batch_create_button';
  if (/search-input/.test(testid)) return 'browser.search.input';
  if (/browser-bar-add/.test(testid)) return 'browser.bar.add';
  if (/browser-bar-go-back/.test(testid)) return 'browser.bar.back';
  if (/browser-bar-go-forward/.test(testid)) return 'browser.bar.forward';
  if (/browser-bar-home/.test(testid)) return 'browser.bar.home';
  if (/browser-bar-options/.test(testid)) return 'browser.bar.options';
  if (/browser-bar-refresh/.test(testid)) return 'browser.bar.refresh';
  if (/browser-bar-tabs/.test(testid)) return 'browser.bar.tabs';
  if (/browser-find-close-button/.test(testid)) return 'browser.find.close_button';
  if (/browser-find-next-button/.test(testid)) return 'browser.find.next_button';
  if (/browser-find-prev-button/.test(testid)) return 'browser.find.prev_button';
  if (/browser-history-button/.test(testid)) return 'browser.history.button';
  if (/browser-shortcuts-button/.test(testid)) return 'browser.shortcuts.button';
  if (/browser-header-tabs/.test(testid)) return 'browser.header.tabs';
  if (/sidebar-browser-section/.test(testid)) return 'browser.sidebar.section';
  if (/header-right-notification/.test(testid)) return 'global.header.notification';
  if (/perp-header-settings-button/.test(testid)) return 'perps.settings.button';
  if (/perp-mobile-settings-button/.test(testid)) return 'perps.settings.mobile_button';
  if (/perp-trading-form-mobile-deposit-button/.test(testid)) return 'perps.deposit.mobile_button';
  if (/header-right-perp-trade-refresh/.test(testid)) return 'perps.header.refresh_button';
  if (/replace-tx-modal/.test(testid)) return 'wallet.send.replace_tx.modal';
  if (/tab-list-modal-close-all/.test(testid)) return 'browser.tabs.close_all';
  if (/tab-list-modal-done/.test(testid)) return 'browser.tabs.done';
  if (/all-networks-manager-search-bar/.test(testid)) return 'wallet.network.manager.search_bar';
  if (/explore-index-search-input/.test(testid)) return 'discover.search.input';
  if (/explore-index-search/.test(testid)) return 'discover.search.trigger';
  if (/address-book-search-empty/.test(testid)) return 'address_book.search.empty_state';

  if (action.text && /最大|Max/i.test(action.text) && /send-recipient-amount-form/.test(testid || '')) return 'wallet.send.max_button';
  return null;
}

function isKnownByUiMap(testid) {
  return Object.values(existingElements).some((el) =>
    (el.primary || '').includes(testid) || (el.quick_fallbacks || []).some((f) => f.includes(testid)),
  );
}

function isKnownBySemanticMap(testid) {
  return semanticKeyByTestId.has(testid) || Boolean(inferSemanticKey(testid));
}

function cloneJSON(value) {
  return value ? JSON.parse(JSON.stringify(value)) : value;
}

function compileLocatorFromSemantic(semanticKey) {
  if (!semanticKey) return null;
  const semantic = semanticElements[semanticKey];
  if (!semantic) return null;

  return {
    source: 'ui-semantic-map',
    semantic_key: semanticKey,
    primary: semantic.primary || null,
    quick_fallbacks: cloneJSON(semantic.quick_fallbacks || []),
    deep_search: cloneJSON(semantic.deep_search || null),
    source_testid: semantic.source_testid || null,
    page: semantic.page || null,
    feature: cloneJSON(semantic.feature || []),
    platform: cloneJSON(semantic.platform || []),
  };
}

function compileLocatorFromUi(uiElement) {
  if (!uiElement) return null;
  const ui = existingElements[uiElement];
  if (!ui) return null;

  return {
    source: 'ui-map',
    ui_element: uiElement,
    primary: ui.primary || null,
    quick_fallbacks: cloneJSON(ui.quick_fallbacks || []),
    deep_search: cloneJSON(ui.deep_search || null),
    tier_stats: cloneJSON(ui.tier_stats || null),
  };
}

function compileLocatorFromTestId(testid) {
  if (!testid) return null;
  const indexed = indexedTestIds[testid];
  if (!indexed) return null;

  return {
    source: 'app-monorepo-testid-index',
    raw_testid: testid,
    primary: indexed.selector || `[data-testid="${testid}"]`,
    quick_fallbacks: [],
    deep_search: null,
    files: cloneJSON(indexed.files || []),
    feature_hints: cloneJSON(indexed.featureHints || []),
    occurrences: indexed.occurrences || 0,
  };
}

function compileStepLocator(step) {
  const semanticCompiled = compileLocatorFromSemantic(step.semantic_element);
  if (semanticCompiled?.primary) {
    return {
      resolution: {
        strategy: 'semantic',
        semantic_element: step.semantic_element || null,
        ui_element: step.ui_element || null,
        raw_testid: step.raw_testid || null,
      },
      compiled_locator: semanticCompiled,
    };
  }

  const uiCompiled = compileLocatorFromUi(step.ui_element);
  if (uiCompiled?.primary) {
    return {
      resolution: {
        strategy: 'legacy-ui-map',
        semantic_element: step.semantic_element || null,
        ui_element: step.ui_element || null,
        raw_testid: step.raw_testid || null,
      },
      compiled_locator: uiCompiled,
    };
  }

  const testid = step.raw_testid;
  const indexedCompiled = compileLocatorFromTestId(testid);
  if (indexedCompiled?.primary) {
    return {
      resolution: {
        strategy: 'app-testid-index',
        semantic_element: step.semantic_element || null,
        ui_element: step.ui_element || null,
        raw_testid: step.raw_testid || null,
      },
      compiled_locator: indexedCompiled,
    };
  }

  return {
    resolution: {
      strategy: 'unresolved',
      semantic_element: step.semantic_element || null,
      ui_element: step.ui_element || null,
      raw_testid: step.raw_testid || null,
    },
    compiled_locator: null,
  };
}

function classifyNewElement(testid, info) {
  if (semanticKeyByTestId.has(testid)) {
    return 'known-semantic-source';
  }
  if (info.recommendedSemanticKey) {
    return 'semantic-candidate';
  }
  if (isKnownByUiMap(testid)) {
    return 'known-legacy-ui';
  }
  if (indexedTestIds[testid]) {
    return 'indexed-only';
  }
  return 'unresolved';
}

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'recorded-flow';
}

function titleFromScenarioId(value) {
  return String(value || 'Recorded Flow')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function nextCaseId(cases, prefix) {
  const nums = cases
    .map((c) => c.id || '')
    .filter((id) => id.startsWith(`${prefix}-`))
    .map((id) => Number(id.slice(prefix.length + 1)))
    .filter((n) => Number.isFinite(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${prefix}-${String(next).padStart(3, '0')}`;
}

function buildDraftCase({ cases, recordingDir, proposedSteps, rawStepsCount }) {
  const recordingBase = basename(recordingDir);
  const scenarioId = applyScenarioId || slugify(recordingBase);
  const caseId = applyCaseId || nextCaseId(cases, applyIdPrefix);
  const title = applyTitle || titleFromScenarioId(scenarioId);

  const preconditions = [
    '录制流程对应页面已打开',
    '执行前请补充准确的业务前置条件',
  ];
  const expected = [
    '请根据业务目标补充预期结果',
  ];

  return {
    id: caseId,
    scenarioId,
    title,
    platform: applyPlatform,
    priority: applyPriority,
    tags: ['draft', 'recorded'],
    preconditions,
    steps: proposedSteps.map((step) => ({
      ...step,
      description: step.description || `Auto-generated from recording: ${step.action}`,
    })),
    expected,
    recording: {
      source: relative(REPO_ROOT, resolve(recordingDir, 'steps.json')),
      generated: relative(REPO_ROOT, resolve(recordingDir, 'generated.json')),
      date: new Date().toISOString().slice(0, 10),
      rawSteps: String(rawStepsCount),
      applyMode: 'auto-generated-draft',
    },
  };
}

// ─── Step 1: Merge consecutive inputs ───
const actions = [];
let inputBuffer = null;
for (const step of steps) {
  if (step.type === 'input') {
    if (inputBuffer && step.testid && inputBuffer.testid === step.testid &&
        inputBuffer.placeholder === step.placeholder && inputBuffer.frameOrigin === step.frameOrigin) {
      inputBuffer.value = step.value;
      inputBuffer.rawSteps.push(step.step);
    } else {
      if (inputBuffer) actions.push(inputBuffer);
      inputBuffer = { ...step, rawSteps: [step.step] };
    }
  } else {
    if (inputBuffer) { actions.push(inputBuffer); inputBuffer = null; }
    actions.push({ ...step, rawSteps: [step.step] });
  }
}
if (inputBuffer) actions.push(inputBuffer);

const classified = actions.map(classifyAction);

// ─── Step 3: Group into flow segments ───
const flows = [];
let currentFlow = [];

for (const c of classified) {
  currentFlow.push(c);

  if (['click_cancel', 'nav_back', 'nav_close'].includes(c.intent)) {
    flows.push([...currentFlow]);
    currentFlow = [];
  }
}
if (currentFlow.length > 0) flows.push(currentFlow);

// ─── Step 4: Identify new testids not in known maps ───
const allTestids = new Set();
const newTestids = new Map();
for (const s of steps) {
  if (!s.testid) continue;
  allTestids.add(s.testid);
  const known = isKnownByUiMap(s.testid) || isKnownBySemanticMap(s.testid);
  if (!known && !newTestids.has(s.testid)) {
    newTestids.set(s.testid, {
      tag: s.tag,
      text: s.type === 'input' ? '' : (s.text || '').substring(0, 40),
      count: 0,
      recommendedSemanticKey: inferSemanticKey(s.testid, s),
    });
  }
  if (newTestids.has(s.testid)) newTestids.get(s.testid).count++;
}

console.log('');
console.log('  ╔═══════════════════════════════════════════════════════╗');
console.log('  ║        Recording Analysis & Script Generation         ║');
console.log('  ╚═══════════════════════════════════════════════════════╝');
console.log('');

console.log(`  Raw steps: ${steps.length}  →  Actions: ${actions.length}  →  Flows: ${flows.length}`);
console.log(`  Semantic map loaded: ${Object.keys(semanticElements).length} elements`);
console.log(`  App testid index loaded: ${Object.keys(indexedTestIds).length} elements`);
console.log('');

flows.forEach((flow, fi) => {
  console.log(`  ── Flow ${fi + 1} (${flow.length} actions) ──`);
  for (const c of flow) {
    const a = c.action;
    const tid = a.testid ? `[${a.testid}]` : '';
    const detail = a.type === 'input' ? '[input]' : (a.text ? `"${a.text.substring(0, 30)}"` : '');
    const semantic = c.semanticKey ? ` → ${c.semanticKey}` : '';
    console.log(`    ${c.intent.padEnd(28)} ${tid} ${detail}${semantic}`);
  }
  console.log('');
});

console.log('  ── Proposed Test Case Steps ──');
console.log('');

const proposedSteps = [];
let stepOrder = 0;

for (const c of classified) {
  stepOrder++;
  const a = c.action;
  let step = null;

  switch (c.intent) {
    case 'navigation':
      step = { order: stepOrder, action: 'navigation', target: a.url };
      break;
    case 'scroll':
      step = { order: stepOrder, action: 'scroll', raw_testid: a.testid, deltaX: a.deltaX, deltaY: a.deltaY };
      break;
    case 'dismiss_overlay':
      step = { order: stepOrder, action: 'dismiss_overlays', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'dismiss_modal':
      step = { order: stepOrder, action: 'dismiss_overlays', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'open_account_selector':
      step = { order: stepOrder, action: 'open_account_selector', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'select_account':
      step = { order: stepOrder, action: 'select_account', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, param: `index-${c.index}` };
      break;
    case 'open_network_selector':
      step = { order: stepOrder, action: 'open_network_selector', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'search_network':
      step = { order: stepOrder, action: 'search_network', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, value: a.value ?? a.text ?? '' };
      break;
    case 'click_send':
      step = { order: stepOrder, action: 'click_send', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, text: '发送' };
      break;
    case 'click_receive':
      step = { order: stepOrder, action: 'click_receive', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, text: '接收' };
      break;
    case 'select_in_modal':
      step = { order: stepOrder, action: 'select_token', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, param: a.text };
      break;
    case 'open_contacts':
      step = { order: stepOrder, action: 'open_contacts', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'contacts_popover_action':
      step = { order: stepOrder, action: 'select_from_contacts', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, text: a.text };
      break;
    case 'click_amount_input':
      step = { order: stepOrder, action: 'focus_amount', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'text_input':
      step = {
        order: stepOrder,
        action: c.semanticKey === 'wallet.network.selector.search_input' ? 'search_network' : 'input_text',
        semantic_element: c.semanticKey,
        ui_element: c.uiElement,
        value: a.value,
        raw_testid: a.testid,
      };
      break;
    case 'click_max_amount':
      step = { order: stepOrder, action: 'click_max', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'click_preview_or_confirm':
      // Preview and final submission share the same footer. Never infer the
      // non-submitting action solely from its test ID.
      step = { order: stepOrder, action: /^(预览|preview)$/i.test(a.text?.trim()) ? 'click_preview' : c.intent,
        semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid, raw_text: a.text };
      break;
    case 'click_cancel':
      step = { order: stepOrder, action: 'click_cancel', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'nav_back':
      step = { order: stepOrder, action: 'nav_back', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    case 'nav_close':
      step = { order: stepOrder, action: 'nav_close', semantic_element: c.semanticKey, ui_element: c.uiElement, raw_testid: a.testid };
      break;
    default:
      step = {
        order: stepOrder,
        action: c.intent,
        semantic_element: c.semanticKey,
        ui_element: c.uiElement,
        raw_testid: a.testid,
        raw_text: a.text,
      };
  }

  if (a.frameOrigin) step.frameOrigin = a.frameOrigin;
  if (a.type === 'input' && a.placeholder) step.placeholder = a.placeholder;
  const compiled = compileStepLocator(step);
  step.resolution = compiled.resolution;
  step.compiled_locator = compiled.compiled_locator;

  proposedSteps.push(step);
  const semanticStr = step.semantic_element ? ` semantic="${step.semantic_element}"` : '';
  const resolutionStr = step.resolution?.strategy ? ` via=${step.resolution.strategy}` : '';
  const uiStr = step.ui_element ? ` ui="${step.ui_element}"` : (step.raw_testid ? ` raw="${step.raw_testid}"` : '');
  const paramStr = step.param ? ` param="${step.param}"` : (step.value ? ' [input]' : (step.text ? ` text="${step.text}"` : ''));
  console.log(`    ${String(step.order).padStart(3)}.  ${step.action.padEnd(24)}${semanticStr}${uiStr}${paramStr}${resolutionStr}`);
}

console.log('');

const compiledStats = {
  semantic: proposedSteps.filter((s) => s.resolution?.strategy === 'semantic').length,
  legacyUiMap: proposedSteps.filter((s) => s.resolution?.strategy === 'legacy-ui-map').length,
  appTestidIndex: proposedSteps.filter((s) => s.resolution?.strategy === 'app-testid-index').length,
  unresolved: proposedSteps.filter((s) => s.resolution?.strategy === 'unresolved').length,
};

console.log('  ── Compiled Locator Summary ──');
console.log('');
console.log(`    semantic:        ${compiledStats.semantic}`);
console.log(`    legacy-ui-map:   ${compiledStats.legacyUiMap}`);
console.log(`    app-testid-index:${compiledStats.appTestidIndex}`);
console.log(`    unresolved:      ${compiledStats.unresolved}`);
console.log('');

const newElements = Object.fromEntries(newTestids);
const newElementBuckets = {
  semanticCandidates: {},
  indexedOnly: {},
  unresolved: {},
};
for (const [tid, info] of Object.entries(newElements)) {
  const bucket = classifyNewElement(tid, info);
  if (bucket === 'semantic-candidate') newElementBuckets.semanticCandidates[tid] = info;
  else if (bucket === 'indexed-only') newElementBuckets.indexedOnly[tid] = info;
  else newElementBuckets.unresolved[tid] = info;
}

if (newTestids.size > 0) {
  console.log('  ── New Elements (not in ui-map.json / ui-semantic-map.json) ──');
  console.log('');
  for (const [tid, info] of newTestids) {
    const suggested = info.recommendedSemanticKey ? `  suggested=${info.recommendedSemanticKey}` : '';
    const bucket = classifyNewElement(tid, info);
    console.log(`    ${tid}  (${info.tag}, ${info.count}x)  text="${info.text}"  bucket=${bucket}${suggested}`);
  }
  console.log('');
}

const output = {
  generatedAt: new Date().toISOString(),
  sourceRecording: RECORDING_DIR,
  rawSteps: steps.length,
  actions: actions.length,
  flows: flows.length,
  semanticMapElements: Object.keys(semanticElements).length,
  appTestIdIndexElements: Object.keys(indexedTestIds).length,
  compiledStats,
  proposedSteps,
  newElements,
  newElementBuckets,
  route: classified.map((c) => ({ intent: c.intent, semanticKey: c.semanticKey || null, testid: c.action.testid || null })),
};

// A failed serialization or interrupted write must not truncate the old case library.
function writeJSON(path, data) {
  const tmp = resolve(dirname(path), '.recording-' + randomUUID());
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2), {
      flag: 'wx', mode: existsSync(path) ? statSync(path).mode & 0o777 : 0o600,
    });
    renameSync(tmp, path);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}

function rejectApply(...reasons) {
  // Report positions and field names, never raw input values.
  output.applyConflicts = reasons;
  writeJSON(outputPath, output);
  console.error(`Not applied. Review ${outputPath}:\n${reasons.join('\n')}`);
  process.exit(1);
}

function validateRecording() {
  if (!steps.length) rejectApply('Empty recording: no actions to apply');
  const ambiguous = proposedSteps.find(step => step.action === 'click_preview_or_confirm');
  if (ambiguous) rejectApply(`Step ${ambiguous.order}: verify footer action before applying`);
  const sequenceKeys = ['step', 'order'].filter(key => steps.some(s => Object.hasOwn(s, key)));
  for (const [index, step] of steps.entries()) {
    if (sequenceKeys.some(key => step[key] !== index + 1)) rejectApply(`Invalid recording order at step ${index + 1}`);
    if (!['click', 'input', 'navigation', 'scroll'].includes(step.type) ||
        (step.type === 'input' && typeof step.value !== 'string') ||
        (step.type === 'navigation' && !step.url) ||
        (step.type === 'scroll' && !Number.isFinite(step.deltaX) && !Number.isFinite(step.deltaY))) {
      rejectApply(`Unsupported or incomplete recording at step ${index + 1}`);
    }
  }
}

function mergeSteps(existing) {
  const before = existing.steps;
  if (!Array.isArray(before) || before.length !== proposedSteps.length) {
    rejectApply(`Step count changed: ${before?.length ?? 0} → ${proposedSteps.length}. Check omitted assertions and dependencies.`);
  }
  const hasText = value => typeof value === 'string' && !!value.trim();
  const hasChecks = items => Array.isArray(items) && items.some(hasText);
  const draft = Array.isArray(existing.tags) && existing.tags.includes('draft');
  if (!draft && !hasChecks(existing.expected) &&
      !before.some(s => hasText(s?.assertion) || hasChecks(s?.assertions))) {
    rejectApply('Existing case has no usable assertions or expected results');
  }

  const conflicts = [];
  let offset = 0;
  const merged = proposedSteps.map((next, i) => {
    const old = before[i];
    const count = actions[i].rawSteps.length;
    const raw = steps.slice(offset, offset + count);
    offset += count;
    const conflict = field => conflicts.push(`Step ${i + 1}: missing, changed or ambiguous ${field}`);
    if (!old || old.order !== next.order || old.action !== next.action) {
      conflict('order/action');
      return;
    }

    // The recorder does not emit business assertions. Preserve them on verified
    // one-to-one matches only. Neither order alone nor a shared button is an ID.
    const keys = ['raw_testid', 'semantic_element', 'ui_element'];
    const anchors = keys.filter(key => hasText(old[key]));
    for (const key of anchors) if (old[key] !== next[key]) conflict(key);
    const explicitNavigation = next.action === 'navigation' && hasText(old.target) && old.target === next.target;
    if (!anchors.length && !explicitNavigation &&
        (!draft || ['unknown_click', 'input_text', 'scroll', 'click_preview'].includes(next.action))) {
      conflict('target');
    }
    for (const key of ['target', 'param', 'value', 'text', 'raw_text', 'frameOrigin', 'deltaX', 'deltaY']) {
      if ((old[key] ?? null) !== (next[key] ?? null)) conflict(key);
    }
    if (old.placeholder && old.placeholder !== next.placeholder) conflict('placeholder');
    if (old.compiled_locator?.primary && !next.compiled_locator?.primary) conflict('compiled_locator');
    for (const item of raw) {
      for (const key of ['target', 'param', 'dependsOn', 'depends_on', 'dependencies', 'preconditions', 'assertion', 'assertions', 'expected']) {
        if (Object.hasOwn(item, key) && !isDeepStrictEqual(item[key], old[key])) conflict(key);
      }
    }
    return { ...old, ...next };
  });
  if (conflicts.length) rejectApply(...conflicts);
  return merged;
}

if (shouldApply) {
  validateRecording();
  const original = readFileSync(testCasesPath, 'utf8');
  const library = JSON.parse(original);
  const cases = library?.cases;
  if (!Array.isArray(cases)) rejectApply('Case library must have a cases array');

  function match(key, value) {
    if (!value) return undefined;
    const found = cases.filter(c => c[key] === value);
    if (found.length > 1) rejectApply(`Ambiguous ${key}: more than one case`);
    return found[0];
  }
  const byId = match('id', applyCaseId);
  const byScenario = match('scenarioId', applyScenarioId);
  if (applyCaseId && !byId) rejectApply('Case not found for --case-id');
  if (applyCaseId && applyScenarioId && byId !== byScenario) {
    rejectApply('--case-id and --scenario-id must refer to the same existing case');
  }
  const existing = byId ?? byScenario;
  if (existing) {
    if (flags.platform && flags.platform !== existing.platform) rejectApply('Platform differs from original case');
    existing.steps = mergeSteps(existing);
    existing.recording = {
      ...existing.recording,
      source: relative(REPO_ROOT, stepsFile),
      generated: relative(REPO_ROOT, outputPath),
      date: new Date().toISOString().slice(0, 10),
      rawSteps: String(steps.length),
      applyMode: 'updated-from-recording',
    };
  } else {
    const draft = buildDraftCase({ cases, recordingDir: RECORDING_DIR, proposedSteps, rawStepsCount: steps.length });
    if (match('id', draft.id) || match('scenarioId', draft.scenarioId)) {
      rejectApply('Draft already exists. Specify --case-id or a unique --scenario-id.');
    }
    cases.push(draft);
  }

  library.lastUpdated = new Date().toISOString();
  writeJSON(outputPath, output);
  if (readFileSync(testCasesPath, 'utf8') !== original) rejectApply('Case library changed during generation');
  writeJSON(testCasesPath, library);
  console.log(existing ? `  Updated existing case: ${existing.id}` : `  Appended draft case: ${cases.at(-1).id}`);
} else {
  writeJSON(outputPath, output);
}
console.log(`  Generated: ${outputPath}`);

console.log('');
console.log('  Selector compile order:');
console.log('    1. shared/ui-semantic-map.json');
console.log('    2. shared/ui-map.json');
console.log('    3. shared/generated/app-monorepo-testid-index.json');
console.log('    4. unresolved → human review');
console.log('');
console.log('  Complete pipeline:');
console.log('    1. node src/recorder/listen.mjs    # Record your clicks');
console.log('    2. node src/recorder/review.mjs    # Review steps + screenshots');
console.log('    3. node src/recorder/generate.mjs  # Generate semantic-aware compiled route');
console.log('    4. node scripts/lookup-rules.mjs --practice --module <module>  # Review expected results and recovery before accepting generated.json');
console.log('');
