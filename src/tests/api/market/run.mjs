import { GROUPS } from './data/groups.mjs';
import { createMarketTestModule } from './create-market-module.mjs';

const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

let failed = 0;
let passed = 0;
let skipped = 0;

for (const group of GROUPS) {
  if (only.length && !only.includes(group.key) && !only.some((id) => id.startsWith('MARKET-'))) {
    continue;
  }
  const mod = createMarketTestModule(group);
  for (const tc of mod.testCases) {
    if (only.length && !only.includes(group.key) && !only.includes(tc.id)) continue;
    process.stdout.write(`RUN ${tc.id} ${tc.name}\n`);
    const result = await tc.fn();
    const status = result.status;
    if (status === 'failed') failed += 1;
    else if (status === 'skipped') skipped += 1;
    else passed += 1;
    console.log(`  ${status.toUpperCase()} ${tc.id}`);
  }
}

console.log(`\nmarket-api summary: ${passed} passed, ${failed} failed, ${skipped} skipped`);
process.exit(failed > 0 ? 1 : 0);
