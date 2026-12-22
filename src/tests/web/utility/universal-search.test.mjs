import { resolve } from 'node:path';
import { RESULTS_DIR } from '../../helpers/constants.mjs';
import { createUniversalSearchTests } from '../../shared/utility/universal-search.mjs';
import { runUniversalSearch, runUniversalSearchAsMain } from '../../shared/utility/universal-search-cli.mjs';
import {
  openUniversalSearchTrigger, resetUniversalSearchHome,
} from '../../shared/utility/universal-search-platform.mjs';

export const displayName = '通用搜索';
export const platform = 'web';

export const { testCases, setup } = createUniversalSearchTests({
  platform,
  prefix: 'WEB-SEARCH-UTIL',
  namePrefix: 'Web-',
  screenshotDir: resolve(RESULTS_DIR, 'web-universal-search'),
  triggerFn: page => openUniversalSearchTrigger(page, platform),
  resetToHome: page => resetUniversalSearchHome(page, platform),
  // Preserve the Web 合约 ID used by dashboards and checklists.
  customTests: [
    { id: 'WEB-SEARCH-UTIL-001', name: 'Web-合约搜索', testFn: '006' },
    { id: 'WEB-SEARCH-UTIL-003', name: 'Web-代币搜索', testFn: '003' },
    { id: 'WEB-SEARCH-UTIL-004', name: 'Web-dApps 与网站搜索', testFn: '004' },
    { id: 'WEB-SEARCH-UTIL-008', name: 'Web-全部结果和分类', testFn: '008' },
    { id: 'WEB-SEARCH-UTIL-009', name: 'Web-股票搜索', testFn: '009' },
    { id: 'WEB-SEARCH-UTIL-010', name: 'Web-帮助中心搜索', testFn: '010' },
    { id: 'WEB-SEARCH-UTIL-011', name: 'Web-输入与结果更新', testFn: '011' },
  ],
});

export async function run(args = []) {
  return runUniversalSearch({ platform, testCases, setup }, args);
}

runUniversalSearchAsMain(import.meta.url, run);
