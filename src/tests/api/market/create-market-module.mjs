import { loadMarketConfig } from './lib/config.mjs';
import { requestMarket } from './lib/client.mjs';
import { createStepTracker } from './lib/tracker.mjs';

/**
 * One Dashboard group per Market API surface.
 * categoryTitle stays "Market API" so it sits beside Swap API.
 */
async function runSpec(ctx, t, spec, label) {
  try {
    const result = await requestMarket(ctx, spec);
    t.add(label, result.status, result.detail || result.reason);
  } catch (err) {
    t.add(label, 'failed', err.message);
  }
}

export function createMarketTestModule({ displayName, cases }) {
  const ctx = loadMarketConfig();

  return {
    platform: 'api',
    categoryTitle: 'Market API',
    displayName,
    testCases: cases.map((spec) => ({
      id: spec.id,
      name: spec.name,
      network: spec.network,
      pair: spec.pair,
      fn: async () => {
        const t = createStepTracker(spec.id);
        if (spec.skip) {
          t.add(spec.name, 'skipped', spec.skip);
          return t.result();
        }
        const items = Array.isArray(spec.iterate) ? spec.iterate : null;
        if (items?.length) {
          for (const item of items) {
            const resolved = typeof spec.resolve === 'function' ? spec.resolve(item) : spec;
            const label = resolved.stepName || resolved.name || spec.name;
            await runSpec(ctx, t, { ...spec, ...resolved, iterate: undefined, resolve: undefined }, label);
          }
          return t.result();
        }
        await runSpec(ctx, t, spec, spec.name);
        return t.result();
      },
    })),
  };
}
