import { resolve } from 'node:path';
import { RESULTS_DIR } from '../../helpers/constants.mjs';
import { createUniversalSearchTests } from '../../shared/utility/universal-search.mjs';
import { runUniversalSearch, runUniversalSearchAsMain } from '../../shared/utility/universal-search-cli.mjs';
import {
  openUniversalSearchTrigger, resetUniversalSearchHome,
} from '../../shared/utility/universal-search-platform.mjs';

export const displayName = '通用搜索';
export const platform = 'extension';

export const { testCases, setup } = createUniversalSearchTests({
  platform,
  prefix: 'EXT-SEARCH-UTIL',
  namePrefix: 'Ext-',
  screenshotDir: resolve(RESULTS_DIR, 'ext-universal-search'),
  triggerFn: page => openUniversalSearchTrigger(page, platform),
  resetToHome: page => resetUniversalSearchHome(page, platform),
});

export async function run(args = []) {
  return runUniversalSearch({ platform, testCases, setup }, args);
}

runUniversalSearchAsMain(import.meta.url, run);
