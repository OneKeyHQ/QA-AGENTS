// src/dashboard/test-registry.ts
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { apiSource, type ApiSource } from './api-source.js';

const TESTS_DIR = join(import.meta.dirname, '..', 'tests');

export interface TestCase {
  id: string;
  name: string;
  optIn?: 'external' | 'addressBookWrite' | 'preferences';
  readOnly?: boolean;
  apiModule?: string;
  walletGroup?: string;
  walletNetwork?: string;
  executable?: boolean;
  productionOnly?: boolean;
  perpsAction?: boolean;
  skipBuild?: boolean;
  channel?: string;
  network?: string;
  pair?: string;
  amount?: string;
  skipSteps?: string[];  // Steps that will be skipped (shown before execution)
}

export interface TestGroup {
  file: string;       // relative path from src/tests/, e.g. "perps/favorites.test.mjs"
  group: string;      // display name (Chinese), e.g. "收藏"
  category: string;   // top-level directory (Chinese), e.g. "合约"
  platform: string;   // 'desktop' | 'web' | 'extension' | 'mobile' | 'api'
  cases: TestCase[];
}

// Chinese display labels for module + feature kebab-case slugs.
// Frontend renders these directly; missing keys fall back to titleized English.
// New tests: add a slug here — keep keys lowercase kebab.
const ZH_LABELS: Record<string, string> = {
  // Top-level modules (categories)
  hardware: '硬件钱包',
  market: '市场',
  perps: '合约',
  referral: '返佣',
  settings: '设置',
  swap: '兑换',
  transfer: '转账',
  utility: '通用',
  wallet: '钱包',
  onboarding: 'Onboarding',
  'address-book': '通讯录',

  // Feature groups (file slug)
  'chart': '图表',
  'favorite': '收藏',
  'favorites': '收藏',
  'home': '首页',
  'search': '搜索',
  'token-search': '代币搜索',
  'portfolio': '投资组合',
  'bind-invite-code': '绑定邀请码',
  'currency-switch': '币种切换',
  'language-switch': '语言切换',
  'theme-switch': '主题切换',
  'cosmos': 'Cosmos',
  '0x-polygon': '0x Polygon',
  'address-book-add': '地址簿添加',
  'address-book-validation': '地址簿验证',
  'universal-search': '通用搜索',
  'create-mnemonic': '创建助记词',
  'receive-from-exchange': '从交易所接收',
};

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function titleizeSegment(seg: string) {
  // "token-search" -> "Token Search"
  return seg
    .split('-')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function zhOrFallback(slug: string, fallback: string): string {
  return ZH_LABELS[slug] || fallback;
}

// Track slugs that fell back to English so we can warn the user once per scan.
const _missingZhWarned = new Set<string>();
function warnMissingZh(scope: 'category' | 'group', slug: string, fallback: string) {
  const key = `${scope}:${slug}`;
  if (_missingZhWarned.has(key)) return;
  _missingZhWarned.add(key);
  if (scope === 'group') {
    console.warn(`[registry] No Chinese name for ${scope} "${slug}". Using "${fallback}". Add `
      + `export const displayName = '中文名';\n  to the test file, or extend ZH_LABELS.`);
  } else {
    console.warn(`[registry] No Chinese name for ${scope} "${slug}". Using "${fallback}". Add to ZH_LABELS in test-registry.ts.`);
  }
}

function findTestFiles(dir: string, base: string = dir): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      const rel = relative(base, full);
      // Discover executable suites without importing helper/self-test modules.
      // Mobile formal entries use `test/`; plural `tests/` is auxiliary.
      if (dir === base && !['desktop', 'web', 'extension', 'mobile', 'api'].includes(rel)) continue;
      // The standalone Market CLI groups are expanded and deduplicated in
      // api/modules/market.test.mjs. Loading both also collides with desktop search IDs.
      if (rel === join('api', 'market')) continue;
      if (['tests', '__tests__', 'fixtures', 'helpers'].includes(entry)) continue;
      results.push(...findTestFiles(full, base));
    } else if (entry.endsWith('.test.mjs')) {
      // Flat mobile paths are legacy CLI aliases with the same case IDs.
      const [platform, wrapper] = relative(base, full).split(sep);
      if (platform === 'mobile' && wrapper !== 'modules') continue;
      results.push(full);
    }
  }
  return results;
}

export async function getTestRegistry(only?: 'api' | 'mobile' | 'cosmos-preview', source?: ApiSource): Promise<TestGroup[]> {
  // This opt-in module intentionally has no .test.mjs suffix. Discovery, folder
  // runs and desktop "select all" must never add preview cases implicitly.
  if (only === 'cosmos-preview') return [{
    file: 'desktop/transfer/cosmos/preview.mjs', platform: 'desktop', category: '转账', group: 'Cosmos 仅预览',
    cases: [
      { id: 'COSMOS-PBT-001', name: 'Akash 金额属性 · 仅预览' },
      { id: 'COSMOS-MBT-001', name: 'Akash 费用切换与取消 · 仅预览' },
      { id: 'COSMOS-PREVIEW-001', name: '多网络转账参数 · 仅预览' },
      { id: 'COSMOS-PREVIEW-002', name: 'Akash 金额与操作顺序 · 仅预览' },
      { id: 'COSMOS-PREVIEW-003', name: 'Osmosis 代币与网络费 · 仅预览' },
      { id: 'COSMOS-PREVIEW-004', name: '备注与金额拦截及恢复 · 仅预览' },
      { id: 'COSMOS-PREVIEW-005', name: 'Akash 耗时与重复进入 · 仅预览' },
    ],
  }];
  // Some legacy UI modules treat a missing entry filename (stdin / node -e)
  // as permission to start their standalone runner at import time.
  if (!process.argv[1] && only !== 'api' && only !== 'mobile') {
    throw new Error('全平台注册表需要独立脚本入口。仅查看接口请用 getTestRegistry("api")');
  }
  const scanDir = only === 'mobile' ? join(TESTS_DIR, 'mobile', 'modules') : only ? join(TESTS_DIR, only) : TESTS_DIR;
  const files = findTestFiles(scanDir, TESTS_DIR);
  const groups: TestGroup[] = [];
  if (only==='api' && files.length && !source) source=apiSource();

  for (const file of files) {
    try {
      const api=file.startsWith(join(TESTS_DIR,'api') + '/');
      const mod = api && source ? await source.load(file)
        : await import(pathToFileURL(file).href + (only === 'mobile' ? '' : `?t=${api ? statSync(file).mtimeMs : Date.now()}`));
      if (!mod.testCases || !Array.isArray(mod.testCases)) continue;

      const rel = relative(TESTS_DIR, file);
      const parts = rel.replace(/\.test\.mjs$/, '').split('/');
      const knownPlatforms = ['desktop', 'web', 'extension', 'mobile', 'api'];
      const platform = knownPlatforms.includes(parts[0]) ? parts[0] : 'desktop';

      // Normalize path: "{platform}/[{wrapper}/]{module}/{feature...}"
      // mobile/modules/onboarding/create-wallet → module=onboarding, feature=create-wallet
      const isPlatformDir = knownPlatforms.includes(parts[0]);
      const WRAPPER_SEGMENTS = new Set(['modules']);
      let pathSegs = isPlatformDir ? parts.slice(1) : [...parts];
      while (pathSegs.length > 0 && WRAPPER_SEGMENTS.has(pathSegs[0])) {
        pathSegs = pathSegs.slice(1);
      }
      // mobile/modules/ios/wallet/test/... belongs under 钱包, not "Ios".
      if (platform === 'mobile' && ['android', 'ios'].includes(pathSegs[0])) {
        pathSegs = pathSegs.slice(1);
      }
      const moduleSeg = pathSegs[0] ?? '';
      const featureSeg = pathSegs.slice(1).join('/') || pathSegs[1] || '';

      // Resolution priority for category / group display names:
      //   1. mod.categoryTitle / mod.displayName  (test file owns its own name — preferred for new tests)
      //   2. ZH_LABELS[slug]                      (centralized fallback for legacy/shared slugs)
      //   3. titleized English                    (last resort + console warn)
      const moduleFallback = moduleSeg ? capitalize(moduleSeg) : 'Other';
      const featureFallback = featureSeg ? titleizeSegment(featureSeg) : (moduleFallback);

      let category: string;
      if (typeof mod.categoryTitle === 'string' && mod.categoryTitle.trim()) {
        category = mod.categoryTitle.trim();
      } else if (moduleSeg && ZH_LABELS[moduleSeg]) {
        category = ZH_LABELS[moduleSeg];
      } else {
        category = moduleFallback;
        if (moduleSeg) warnMissingZh('category', moduleSeg, moduleFallback);
      }

      let group: string;
      if (typeof mod.displayName === 'string' && mod.displayName.trim()) {
        group = mod.displayName.trim();
      } else if (featureSeg && ZH_LABELS[featureSeg]) {
        group = ZH_LABELS[featureSeg];
      } else {
        group = featureFallback;
        if (featureSeg) warnMissingZh('group', featureSeg, featureFallback);
      }

      const swap = rel.startsWith('api/swap/');
      const channels = swap && mod.testCases.some((c:any)=>c.channel)
        ? (source ? await source.load(join(TESTS_DIR,'api/swap/data/channels.mjs'))
          : await import(pathToFileURL(join(TESTS_DIR,'api/swap/data/channels.mjs')).href)).CHANNELS
        : null;
      groups.push({
        file: rel,
        group,
        category,
        platform,
        cases: mod.testCases.map((c: any) => ({
          id: c.id,
          name: c.name,
          ...(platform === 'mobile' && c.optIn ? { optIn: c.optIn } : {}),
          ...(platform === 'api' ? { apiModule: swap ? 'swap' : c.apiModule || moduleSeg,
            executable:typeof c.fn==='function',
            ...(c.apiModule==='wallet' ? {walletGroup:c.walletGroup,walletNetwork:c.walletNetwork} : {}),
            ...(c.productionOnly ? {productionOnly:true} : {}),
            ...(c.perpsAction ? {perpsAction:true,readOnly:false} : {}),
            ...(channels?.[c.channel] ? {skipBuild: !!channels[c.channel].skipBuild} : {}) } : {}),
          ...(platform === 'api' && c.readOnly === true ? { readOnly: true } : {}),
          ...(c.skipSteps?.length > 0 ? { skipSteps: c.skipSteps } : {}),
          ...(c.channel ? { channel: c.channel } : {}),
          ...(c.network ? { network: c.network } : {}),
          ...(c.fromNetwork ? { fromNetwork: c.fromNetwork } : {}),
          ...(c.toNetwork ? { toNetwork: c.toNetwork } : {}),
          ...(c.pair ? { pair: c.pair } : {}),
          ...(c.amount ? { amount: c.amount } : {}),
        })),
      });
    } catch (e) {
      if (only==='api') throw new Error('无法加载接口用例 '+relative(TESTS_DIR,file));
      console.error(`[registry] Failed to load ${file}:`, (e as Error).message);
    }
  }

  // New read-only modules registered in the shared case list need no second
  // test file. Existing wrappers remain checked against their real exports.
  if (source && groups.some(g=>g.platform==='api')) {
    const dir=join(TESTS_DIR,'api/modules');
    const [{cases},{createModuleCases}]=await Promise.all([
      source.load(join(dir,'index.mjs')),source.load(join(dir,'dashboard.mjs')),
    ]);
    for (const module of new Set<string>(cases.map((tc:TestCase & {module:string})=>tc.module))) {
      if (groups.some(g=>g.file==='api/modules/'+module+'.test.mjs')) continue;
      groups.push({platform:'api',file:'api/modules/index.mjs',category:module,group:module,
        cases:createModuleCases(module).map(({id,name,apiModule,fn}:TestCase & {fn:unknown})=>({
          id,name,apiModule,readOnly:true,executable:typeof fn==='function',
        }))});
    }
  }
  return groups.sort((a, b) => a.file.localeCompare(b.file));
}
