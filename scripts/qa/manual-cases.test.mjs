import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const browser = 'docs/qa/testcases/cases/browser/2026-04-23_Browser-桌面端侧边栏Tab列表.md';
const prime = 'docs/qa/testcases/cases/prime/2026-10-30_Prime-功能试用额度.md';
function check(args, input) {
  return spawnSync(process.execPath, ['scripts/check-manual-cases.mjs', ...args],
    { cwd: root, input, encoding: 'utf8', timeout: 5000 });
}

const header = '| 优先级 | 场景 | 操作步骤 | 预期结果 |\n| --- | --- | --- | --- |';
const row = '| P1 | 输入含 a\\|b | 1. 输入<br>2. 清空 | 1. 显示 a\\|b<br>2. 回到空态 |';
const example = header + '\n' + row;

test('explicit automation coverage is reported separately, never an exemption for a manual case', () => {
  const mapping = 'docs/qa/testcases/cases/transfer/2026-06-08_Transfer-Tron-Polkadot-Stellar-软件钱包自动化.md';
  const result = check([mapping]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /自动化覆盖映射.*21 行/);
  assert.doesNotMatch(result.stdout, /结构检查通过/);
  const content = read(mapping);
  const mixed = check(['-'], content + '\n\n' + example);
  assert.equal(mixed.status, 0, mixed.stderr);
  assert.match(mixed.stdout, /结构检查通过，1 行/);
  for (const invalid of [
    content.replace('文档性质', '标题'), content.replace('| 自动化 ID |', '| ID |'),
    content.replace('TRON-001', 'P0'), content.replace('TRON-001', ''),
    content + '\n\n' + example.replace('P1', 'P0'),
    content + '\n\n' + example.replace('场景 |', '网络 | 场景 |'),
  ]) assert.equal(check(['-'], invalid).status, 1);
});

test('only business tables are counted, including escaped pipes, excluding examples and data', () => {
  const data = '| 币种 | 最小值 | 优先级 |\n|---|---|---|\n|USD|1|高|';
  const text = [data, '```md\n' + example + '\n```', example].join('\n\n');
  const result = check(['-'], text);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 行.*2 项/);
  for (const s of [data, header, example.replace('优先级', '编号'), example.replace('P1', 'P9'),
    example.replace('a\\|b', 'a|b'), example.replace('2. 回到空态', '3. 回到空态'),
    example.replace('1. 显示 a\\|b<br>2. 回到空态', ''), example.replace('2. 回到空态', '2. '),
    example.replace('预期结果 |', '预期结果 | 参数 |'), example.replace('--- | ---', 'x | ---'),
    example + '\n' + row.replace('P1', 'P0')]) {
    const invalid = check(['-'], s);
    assert.equal(invalid.status, 1, s);
    assert.ok(invalid.stderr.trim());
  }
});

test('the delivered Prime and Browser tables pass, including read errors in a batch', () => {
  const valid = check([prime, browser]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stdout.trim().split('\n').length, 2);
  const missing = check([prime, 'nonexistent-manual-case.md']);
  assert.equal(missing.status, 2);
});

test('upgrade and quota samples have separate observable checkpoints', () => {
  const rows = file => read(file).split('\n').filter(l => /^\| (?:❗️❗️P0❗️❗️|P[12]) /.test(l));
  const upgrades = rows(browser).filter(l => l.includes('升级'));
  assert.ok(upgrades.some(l => /旧版.*升级.*新建.*底部/.test(l)));
  const quota = rows(prime);
  for (const time of ['10 分钟', '30 分钟']) {
    const timeout = quota.find(l => l.includes(time));
    assert.match(timeout, /到期前.*到期.*到期后/);
    assert.match(timeout, /锁定.*回退/);
  }
  assert.ok(quota.some(l => /同时.*最后一次|最后一次.*同时/.test(l) && l.includes('解锁时间')));
  assert.ok(quota.some(l => /重置前.*重置.*重置后/.test(l)));
});

test('generation references use supported mobile paths and asset-specific steps', () => {
  for (const file of ['.agents/skills/onekey-record-to-test/SKILL.md',
    '.agents/skills/onekey-recorder/SKILL.md', '.claude/skills/onekey-recorder/SKILL.md']) {
    const text = read(file);
    assert.doesNotMatch(text, /src\/tests\/android\/|@midscene\/android|\/Users\//);
    assert.match(text, /src\/tests\/mobile\/modules\//);
  }
  const defi = read('docs/qa/rules/defi-rules.md').split('### 质押/赎回金额参数化规则')[1].split('### 账户类型')[0];
  assert.doesNotMatch(defi, /最小−0\.01|截断\/拒绝/);
  const sample = defi.match(/0\.00000[234]/g);
  assert.deepEqual(sample, ['0.000002','0.000003','0.000004']);
  assert.ok(read('docs/qa/requirements/DeFi-EtherFi-Liquid金库.md').includes(sample.join(' / ')));
});

const transferRules = read('docs/qa/rules/transfer-chain-rules.md');
const casesPath = 'docs/qa/testcases/cases/';
const readTransfer = name => read(casesPath + 'transfer/' + name + '.md');

test('custodial invoices use exact integer thresholds for fixed and open amounts', () => {
  const hd = readTransfer('2026-04-17_Transfer-闪电网络-转账dApp-HD钱包');
  const hw = readTransfer('2026-04-17_Transfer-闪电网络-转账dApp-HW钱包');
  const spec = read('docs/qa/requirements/Wallet-闪电网络.md');
  const rule = transferRules.split('### Lightning Network')[1].split('### Starknet')[0];
  for (const document of [hd, hw, spec, rule]) {
    assert.doesNotMatch(document, /余额\s*×\s*99%|确认后上链成功|余额预留公式待确认/);
  }
  assert.match(spec, /OK-23669.*OK-24492/);
  assert.match(rule, /max\(10, ceil\(A \/ 100\)\)/);
  assert.match(hd, /指定金额发票和开放金额发票/);
  const examples = [...hd.matchAll(/^\| (\d+) \| (\d+) \| (\d+) \|$/gm)];
  assert.deepEqual(examples.map(m => Number(m[1])), [1, 999, 1000, 1001, 1100, 1101, 20000]);
  // Independent of the rounding formula, the remainder must meet both inequalities.
  const covers = (a, b) => a > 0 && b - a >= 10 && (b - a) * 100 >= a;
  for (const [, amount, min, fee] of examples) {
    const [a, b] = [Number(amount), Number(min)];
    assert.equal(b - a, Number(fee));
    assert.deepEqual([-1, 0, 1].map(d => covers(a, b + d)), [false, true, true]);
  }
  const maxRow = hd.split('\n').find(line => line.includes('Max+1'));
  const balances = maxRow.match(/准备余额 ([\d、]+) sats/)[1].split('、').map(Number);
  const max = [0, ...maxRow.match(/依次可付 \*\*([\d、]+) sats/)[1].split('、').map(Number)];
  assert.equal(balances.length, max.length);
  balances.forEach((b, i) => {
    if (max[i]) assert.ok(covers(max[i], b));
    assert.equal(covers(max[i] + 1, b), false);
  });
  for (const doc of [hd, hw]) assert.match(doc, /Max，余额 20,200 sats.*20,000 sats/);
});

test('Stellar distinguishes wallet Swap, Aqua signing, fee and trustline reserves', () => {
  const stellar = transferRules.split('### Stellar (XLM)')[1].split('### Lightning Network')[0];
  assert.match(stellar, /内置 Swap（不支持）.*Aqua Swap.*OK-52943/);
  assert.match(stellar, /型号.*固件.*未验证/);
  const hw = readTransfer('2026-01-07_Transfer-Stellar-转账dApp-HW钱包');
  const aqua = hw.split('\n').filter(line => line.startsWith('| ') && /→/.test(line));
  assert.ok(aqua.length >= 4);
  for (const line of aqua) assert.match(line.split('|').at(-2), /\*\*交易类型 Swap、合约地址\*\*/);
  assert.match(hw, /XLM Max.*尚未预留.*1\.5 XLM/);
  assert.match(hw, /拒签.*未广播、未扣费/);
  const rent = read(casesPath + 'wallet/2026-04-09_Wallet-发送-转账规则&租金.md');
  assert.match(rent, /Trustline.*0\.5 XLM.*1\.5 XLM.*3\.5 XLM/);
});
