// 通用-地址簿-添加地址 §2：按选择的行实际保存，重新打开列表核对同一条记录。
// K-555/K-558：复用地址簿导航和切链后收起键盘；不触发观察账户导入。
import { createStepTracker, restoreStep, strictStep } from '../../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../../run-mobile.mjs';
import { WalletHomePage } from '../../../wallet/pages/wallet-home.mjs';
import { loadSaveRows, SAVE_CASES } from '../data/save.mjs';
import { SaveContactPage } from '../pages/save.mjs';

export const platform = 'mobile';
export const displayName = '地址簿保存与回读';

export function verifyContact(expected, { group, fields }) {
  const { name, address, memo } = expected;
  if (group !== expected.group.toUpperCase()) throw Error(`记录不在 ${expected.group} 展开分组中`);
  if (!fields.includes(name)) throw Error('联系人行的名称不匹配');
  const normalize = value => expected.group === 'EVM' ? value.toLowerCase() : value;
  const match = fields.find(value => normalize(value.split(' · ')[0]) === normalize(address));
  if (!match) throw Error('联系人行的完整地址不匹配');
  const note = match.split(' · ').slice(1).join(' · ');
  const short = `${memo.slice(0, 6)}...${memo.slice(-4)}`;
  if (note !== memo && !(memo.length > 10 && note === short)) throw Error('联系人行的 Memo/Tag 不匹配');
  return `${expected.group} · 名称、地址${memo ? (note === memo ? '及 Memo/Tag' : '及 Memo/Tag 首尾') : ''}一致`;
}

export const testCases = SAVE_CASES.map(def => ({
  ...def, optIn: 'addressBookWrite',
  fn: async driver => {
    const t = createStepTracker(def.id);
    const book = new SaveContactPage(driver);
    const home = new WalletHomePage(driver);
    const step = (name, fn) => strictStep(driver, t, name, fn, null);
    let rows;
    await step('前置：核对写入设备、数据集及钱包首页', async () => {
      book.requireTestDevice();
      rows = loadSaveRows();
      await home.ensureHome();
      return `本次保存 ${rows.length} 条，不修改已有记录`;
    });
    let menu;
    const enter = async () => {
      menu = await home.openMore();
      return book.openFromMore(home, menu);
    };
    const reopen = async () => {
      await book.returnToWallet(home, menu);
      return enter();
    };
    try {
      await step('打开地址簿', enter);
      for (const row of rows) {
        const key = `样本 ${row.id} · ${row.network}`;
        await step(`${key} 检查列表冲突`, () => book.assertAbsent(row));
        await step(`${key} 新增地址`, () => book.openAddForm());
        await step(`${key} 填写联系人并核对保存状态`, () => book.fillContact(row));
        try {
          await step(`${key} 保存并返回列表`, () => book.saveNew(row));
          await step(`${key} 退出后重新打开地址簿`, reopen);
          await step(`${key} 核对新记录`, async () => verifyContact(row, await book.readContact(row)));
        } finally {
          if (book.hasCreated) {
            await restoreStep(driver, t, `恢复：${key} 复核完整字段并清理本轮记录`, async () => {
              await reopen();
              return book.removeCreated();
            });
            await restoreStep(driver, t, `恢复：${key} 重进确认记录已移除`, async () => {
              await reopen();
              return book.assertAbsent(row);
            });
          }
        }
      }
    } finally {
      await restoreStep(driver, t, '恢复：退出地址簿', () => book.returnToWallet(home, menu));
    }
    return t.result();
  },
}));

export const { run, setup } = createMobileRunner({ testCases, connectOptions: { platform: 'android' } });
runAsMain(import.meta.url, run);
