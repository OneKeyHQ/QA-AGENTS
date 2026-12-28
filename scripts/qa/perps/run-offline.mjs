// Run only the QA regressions using the app's Web preset and installed dependencies.
import { existsSync, realpathSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const here = import.meta.dirname;
const app = resolve(process.env.APP_MONOREPO_PATH || resolve(here, '../../../../app-monorepo'));
const entry = join(app, 'jest.config.js');
const jest = join(app, 'node_modules/jest/bin/jest.js');
if (!existsSync(entry) || !existsSync(jest)) {
  throw Error('请将 APP_MONOREPO_PATH 指向已安装依赖的 app-monorepo 工作区');
}
const suiteById = {
  F02: 'orders',
  F03: 'orders',
  F04: 'orders',
  F05: 'orders',
  F06: 'funds',
  F08: 'funds',
  R03: 'positions',
  R06: 'history',
  R07: 'ledger',
  R08: 'order-book',
  R10: 'favorites',
  R11: 'positions',
  P01: 'chart-marks',
  P02: 'chart-marks',
};
const ids = process.argv.slice(2).map((id) => id.toUpperCase());
if (!ids.every((id) => Object.hasOwn(suiteById, id))) {
  throw Error('可选参数为 ' + Object.keys(suiteById).join(' '));
}
const root = realpathSync(app);
console.log('Perps · App 源码', root);
process.env.COREPACK_ENABLE_NETWORK = '0';
process.env.YARN_ENABLE_NETWORK = '0';
process.chdir(root);
const config = await createRequire(entry)(entry)();
const opts = {
  ...config,
  rootDir: root,
  roots: [here],
  testMatch: ids.length
    ? [...new Set(ids.map((id) => '**/' + suiteById[id] + '.test.jsx'))]
    : ['**/*.test.jsx'],
  cacheDirectory: join(tmpdir(), 'onekey-perps-jest'),
  modulePaths: [join(root, 'node_modules')],
  moduleNameMapper: {
    '^@onekeyhq/components/src/(.*)$': '<rootDir>/packages/components/src/$1',
    ...config.moduleNameMapper,
    '^@onekeyhq/(kit|kit-bg|shared|core|qr-wallet-sdk|hardware-core|ipc|wallet-core)/(.*)$':
      '<rootDir>/packages/$1/$2',
  },
  transformIgnorePatterns: config.transformIgnorePatterns.map((p) =>
    p.replace('react-native-reanimated|', 'react-native-reanimated|react-native-worklets|'),
  ),
  setupFilesAfterEnv: [...config.setupFilesAfterEnv, join(here, 'offline.cjs')],
  reporters: ['default'],
  verbose: false,
};
const args = [jest, '--config', JSON.stringify(opts), '--runInBand'];
if (ids.length) args.push('--testNamePattern', '^(' + ids.join('|') + ') ');
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
