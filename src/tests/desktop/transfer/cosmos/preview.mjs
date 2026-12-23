// Explicit opt-in only. This module never imports a transfer submit routine.
import { randomUUID } from 'node:crypto';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { requireAccounts } from '../../../helpers/runtime-config.mjs';
import { summarizeCaseResults } from '../../../helpers/execution-policy.mjs';
import {
  blocked, defaultSeed, previewAmounts, previewPaths, reserveUnits, toUnits, verifyPreview,
} from '../../../shared/transfer/cosmos/checks.mjs';
import { createAkashPreviewDriver } from './preview-ui.mjs';
import { chapters, runChapter } from './preview-chapters.mjs';
import { createChapterSession, selectedLines } from './preview-session.mjs';

export const displayName = 'Cosmos 转账 · 仅预览';
const PBT = 'COSMOS-PBT-001';
const MBT = 'COSMOS-MBT-001';
let stopRequested = () => false;
export function setStopCheck(fn) { stopRequested = fn ?? (() => false); }
function stop() {
  if (stopRequested()) throw new Error('__STOP_REQUESTED__');
}

const single = ['preview', 'cancel'];
const switchFee = ['preview', 'fee', 'back', 'preview', 'cancel'];

// Scenario → actual UI event → independently checked value. A "blocked" condition
// never supplies missing evidence, and a failed step terminates that case.
export async function runPreview(id, driver) {
  if (id !== PBT && id !== MBT) throw new Error('不支持的 Cosmos 预览编号');
  const t = createStepTracker(id);
  const context = {testId:id, runId:randomUUID(), platform:'desktop', startedAt:new Date().toISOString(),
    layer:'preview', randomSeed:defaultSeed, paths:[], generated:0};
  let interrupted = false;
  let started = false;
  let stopped = false;
  async function step(name, action) {
    stop();
    try {
      const detail = await action();
      t.add(name, 'passed', detail || '');
    } catch (error) {
      if (error.message === '__STOP_REQUESTED__') throw error;
      if (error.blocked) {
        t.skip(name, error.message);
        interrupted = true;
      } else {
        await safeStep(null, t, name, async () => { throw error; });
      }
      throw error;
    }
  }
  async function scenario(label, initial, actions, baseline) {
    let amount = initial, balance, quote, reserve;
    const requireBalance = amount === 'Max' || baseline !== undefined;
    await step(label + (requireBalance ? ' · 校验账户和可用余额' : ' · 校验账户'), async () => {
      const observed = await driver.open({ requireBalance });
      if (requireBalance && observed == null) throw blocked('缺少本次扣费前可用余额');
      if (requireBalance) balance = toUnits(observed);
      if (baseline && balance !== baseline.balance) throw blocked('可用余额变化，样本已失效');
      return 'Akash / AKT';
    });
    for (const action of actions) {
      await step(label + ' · ' + action, async () => {
        if (action === 'cancel') return driver.cancel();
        if (action === 'back') {
          await driver.back();
          amount = '0.001';
          return;
        }
        if (action === 'zero') return driver.rejectZero();
        if (action === 'fee') {
          const previous = quote;
          quote = await driver.changeFee(previous);
          if (!previous.level || !quote.level || quote.level === previous.level) throw blocked('未观察到费用档位切换');
          if (!quote.fee || toUnits(quote.fee) === toUnits(previous.fee)) throw blocked('切换档位后没有观察到网络费用变化');
        } else if (action === 'preview') {
          quote = await driver.preview(amount);
        } else throw new Error('未声明的预览事件');
        if (amount === 'Max' || baseline) {
          if (!quote?.fee) throw blocked('缺少当前网络费');
          reserve = reserveUnits('AKT', quote.fee);
          if (baseline && reserve !== baseline.reserve) throw blocked('手续费预留变化，样本已失效');
        }
        verifyPreview(quote, { amount, balance, reserve });
        return 'AKT ' + quote.amount + '，网络费 ' + quote.fee;
      });
    }
    context.paths.push(label);
    return {balance, reserve};
  }

  try {
    await step('Step 0: 前置', () => driver.home());
    started = true;
    if (id === PBT) {
      await scenario('固定金额', '0.001', single);
      await scenario('零金额拦截', '0', ['zero','cancel']);
      await scenario('最小单位', '0.000001', single);
      const terms = await scenario('Max', 'Max', single);
      for (const amount of previewAmounts(terms)) {
        await scenario('输入 ' + amount, amount, single, terms);
        context.generated++;
      }
    } else {
      await scenario('M1 Max', 'Max', single);
      await scenario('M2 切档返回编辑', 'Max', switchFee);
      const seen = new Set([single.join(','), switchFee.join(',')]);
      for (const path of previewPaths()) {
        if (seen.has(path.join(','))) continue;
        await scenario(path.join(' → '), '0.000001', path);
        context.generated++;
      }
    }
  } catch (error) {
    if (error.message === '__STOP_REQUESTED__') {
      stopped = true;
      throw error;
    }
    if (!t.errors.length && !interrupted) throw error;
  } finally {
    if (started && !stopped && !stopRequested()) await safeStep(null, t, '恢复钱包原页面并回读', () => driver.restore());
  }
  const result = t.result();
  context.endedAt = new Date().toISOString();
  return {
    ...result, context, blocked:interrupted,
    reason: t.steps.find(s => s.status === 'skipped')?.detail,
    fatalRestore: t.steps.at(-1)?.status === 'failed' && t.steps.at(-1)?.name.startsWith('恢复'),
  };
}

let _preReport;
export async function setup(page) {
  stop();
  try {
    const { primary, secondary } = requireAccounts();
    const names = ({ walletName, accountName }) => ({ walletName, accountName });
    _preReport = {page, accounts: {primary:names(primary), secondary:names(secondary)}};
  } catch {
    _preReport = {page, reason:'请先在 Dashboard 配置两个测试账户'};
  }
}

async function current(page, id) {
  if (!_preReport || _preReport.page !== page) await setup(page);
  const chapter = chapters.find(c=>c.id===id);
  if (chapter) {
    const {accounts,reason} = _preReport;
    return runChapter(id,spec=>{
      if (reason) throw blocked(reason);
      return createChapterSession(page,accounts,spec,stop);
    },stop,selectedLines(chapter));
  }
  if (_preReport.reason) {
    const t = createStepTracker(id);
    t.skip('Step 0: 前置', _preReport.reason);
    return {...t.result(),blocked:true,reason:_preReport.reason};
  }
  return runPreview(id, createAkashPreviewDriver(page, _preReport.accounts, stop));
}
export const testCases = [
  {id:PBT, name:'Akash 金额属性 · 仅预览', fn:page => current(page, PBT)},
  {id:MBT, name:'Akash 费用切换与取消 · 仅预览', fn:page => current(page, MBT)},
  ...chapters.map(({id,name})=>({id,name,fn:page=>current(page,id)})),
];

// No implicit CDP connection or auto-launch. Dashboard and CLI own the session.
export async function run(page, ids) {
  if (!page || !Array.isArray(ids) || !ids.length || new Set(ids).size!==ids.length ||
      ids.some(id=>!testCases.some(c=>c.id===id)))
    throw new Error('仅接受预览专用 Desktop 会话与明确的预览编号');
  await setup(page);
  const rows = [];
  for (const id of ids) {
    const row = await current(page, id);
    rows.push(row);
    if (row.status !== 'passed' || row.fatalRestore) break;
  }
  return summarizeCaseResults(rows, ids.length);
}
