import { connectPage, selectedCases } from './common.mjs';
import { runImport } from './01-import.mjs';
import { runDefault } from './02-default-addresses.mjs';
import { runPaths } from './03-path-addresses.mjs';

const stage = (process.argv[2] && !/^\d+$/.test(process.argv[2])) ? process.argv[2] : 'all';
const cases = selectedCases(process.argv.slice(stage === 'all' ? 2 : 3));
const stages = {
  import: runImport,
  default: runDefault,
  path: runPaths,
};

if (stage !== 'all' && !stages[stage]) {
  console.log('usage: node replay-all.mjs [all|import|default|path] [12 15 18 21 24]');
  process.exit(1);
}

const { page } = await connectPage();
try {
  const order = stage === 'all' ? ['import', 'default', 'path'] : [stage];
  const results = {};
  for (const name of order) {
    console.log('STAGE', name, cases.map((item) => item.label).join(','));
    results[name] = await stages[name](page, cases);
  }
  console.log('RESULT', JSON.stringify(results, null, 2));
} catch (error) {
  console.log('FATAL', error.stack || error.message);
  process.exitCode = 1;
}
process.exit(process.exitCode || 0);
