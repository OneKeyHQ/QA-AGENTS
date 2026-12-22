// Unified mobile test runner — mirrors desktop/run-software-wallet-transfer.mjs.
import { pathToFileURL } from 'node:url';

export function createMobileRunner({
  testCases,
  setup,
  connectOptions = {},
}) {
  const defaultSetup = async () => ({ shouldSkip: () => false });

  async function run(ids = []) {
    const unknown = ids.filter(id => !testCases.some(tc => tc.id === id));
    if (unknown.length) throw new Error(`未知移动端用例：${unknown.join(', ')}`);
    const selected = ids.length ? testCases.filter(tc => ids.includes(tc.id)) : testCases;
    if (!selected.length) throw new Error('没有可执行的移动端用例');
    const { connectDriver, disconnectDriver } = await import('./_appium.mjs');
    const driver = await connectDriver(connectOptions);
    let failed = false;
    let skipped = false;
    let restoreFailed = false;
    try {
      const pre = await (setup ?? defaultSetup)(driver);
      for (const tc of selected) {
        if (restoreFailed) {
          skipped = true;
          console.log(`  SKIP  ${tc.id}  上一用例恢复失败，请人工恢复设备状态后重新执行`);
          continue;
        }
        if (pre.shouldSkip(tc.id)) {
          skipped = true;
          console.log(`  SKIP  ${tc.id}  ${tc.name}`);
          continue;
        }
        console.log(`  RUN   ${tc.id}  ${tc.name}`);
        const start = Date.now();
        try {
          const result = await tc.fn(driver);
          if (result?.fatalRestore) {
            failed = restoreFailed = true;
            console.log(`  FAIL  ${tc.id}  恢复失败：${result.errors?.at(-1) ?? ''}`);
            continue;
          }
          if (result?.status === 'skipped') {
            skipped = true;
            console.log(`  SKIP  ${tc.id}  ${result.reason || tc.name}`);
            continue;
          }
          const ok = result?.status === 'passed';
          if (!ok) failed = true;
          console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${tc.id}  ${((Date.now() - start) / 1000).toFixed(1)}s`);
        } catch (err) {
          failed = true;
          if (err?.fatalRestore) restoreFailed = true;
          console.log(`  FAIL  ${tc.id}  ${((Date.now() - start) / 1000).toFixed(1)}s  ${err.message}`);
        }
      }
    } finally {
      await disconnectDriver(driver);
    }
    if (failed) process.exitCode = 1;
    else if (skipped && !process.exitCode) process.exitCode = 2;
  }

  return {
    testCases,
    setup: setup ?? defaultSetup,
    run,
  };
}

export function runAsMain(importMetaUrl, run) {
  const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === importMetaUrl;
  if (isMain) {
    run(process.argv.slice(2)).catch((e) => {
      console.error(e);
      process.exit(1);
    });
  }
}
