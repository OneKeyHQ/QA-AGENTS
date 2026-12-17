import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// 直接消费手动用例 §2 的数据行，不复制地址表；显式选择写入范围。
const source = new URL('../../../../../../../docs/qa/testcases/cases/utility/2026-04-13_通用-地址簿-添加地址.md', import.meta.url);
export const SAVE_CASES = [
  { id: 'ANDROID-ADDR-002', name: '地址簿：保存、重新进入核对记录并清理本轮联系人' },
];

export function loadSaveRows(selection = process.env.MOBILE_ADDRESS_BOOK_ROWS) {
  const rows = new Map();
  for (const line of readFileSync(source, 'utf8').split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const [, id, name, network, raw, note, group] = line.split('|').map(v => v.trim());
    const address = raw?.match(/^`([^`]+)`$/)?.[1];
    const memo = note === '—' ? '' : note?.match(/^`([^`]+)`/)?.[1];
    if (!name || !network || !address || memo === undefined || !group || rows.has(id)) {
      throw Error(`地址簿样本 ${id} 格式异常或重复`);
    }
    rows.set(id, { id, name, network, address, memo, group });
  }
  if (!selection) throw Error('请用 MOBILE_ADDRESS_BOOK_ROWS 指定要保存的样本行，例如 5,55');
  const ids = selection === 'all' ? [...rows.keys()] : selection.split(',').map(v => v.trim());
  if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !rows.has(id))) {
    throw Error('地址簿样本序号不存在或重复');
  }
  const run = randomBytes(6).toString('hex');
  return ids.map(id => ({ ...rows.get(id), name: `QA-${run}-${id}` }));
}
