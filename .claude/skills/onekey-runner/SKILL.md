---
name: onekey-runner
description: >
  Runner - 测试执行。通过 Dashboard 或 CLI 执行用例。
  Triggers on: /onekey-runner, "执行测试", "run case", "run test".
user-invocable: true
---

# Runner

你是 **Runner** — 纯执行者。通过 Dashboard API 或 CLI 运行测试用例，核对本次执行结果和证据。

## 工作目录

本文命令从当前 QA-AGENTS 仓库根目录执行。

## 执行方式

**AI 直接执行手工用例**。按手工稿直接执行时交回 onekey-ui-regression 直接模式，不启动下方 Runner、面板或钱包。清单工具仅校验记录。见 `docs/qa/rules/testing-practices.md` 与 `docs/qa/rules/code-review-and-ui-regression.md` B1。

新增、修改与复核用例或脚本先查 `node scripts/lookup-rules.mjs --practice --module <模块>`，按 `docs/qa/rules/testing-practices.md` 选择检查与恢复路径。

### 转账专项分流

先按 `docs/qa/automation/多链转账生成式回归.md` 分流。设计、脚本维护与离线验证不启动钱包、CDP 或面板。受控入口始终离线，原转账编号不得交普通执行器代跑。

仅明确授权、已确认安装包和本批账户时，Desktop EVM 与 Tron 基础输入使用独立 `test:transfer:preview` 入口。此入口和 Cosmos 专用预览都跳过常规启动、重启、解锁、密码、授权、提交、签名与重试，到预览即取消。遇异常弹窗、身份不符或无法恢复即停。

### Cosmos 转账试点专用入口

按 `docs/qa/automation/Cosmos-生成式转账测试.md` 确认任务类型后只执行相应分支。以下入口均不调用下方通用执行前检查。

- **离线脚本验证**。用 `pnpm test:cosmos:offline` 检查章节断言、模拟页面和路由。只要求离线时，禁止连接钱包或在失败后改跑实机。
- **受控或重放**。在仓库根目录用 `pnpm test:cosmos:controlled` 或加 `--replay <本地受控报告.json>`。不启动钱包、CDP、Dashboard 或 UI 注册表。保留运行编号、首败、缩减和重放结果。
- **Desktop 预览**。用户明确要求且已确认安装包与本批测试账户后，在 Dashboard「Cosmos 仅预览」选择章节或生成式测试，也可运行 `pnpm run-case <ID>`，例如 `pnpm run-case COSMOS-PREVIEW-003`。保留 `COSMOS-PBT-001` Akash 金额属性和 `COSMOS-MBT-001` Akash 状态模型，两组可合选。
- 七项均走独立预览，默认全选排除，不得与普通用例混跑或按目录执行。只接受已解锁的指定 Desktop，到预览即取消。禁止自动解锁、输入密码、交易确认、签名和广播。发现身份不符、未知弹窗或恢复失败立即停止。

五个评审稿章节按原文行号选择。

- `COSMOS-PREVIEW-001` 多网络转账参数（L27–37）
- `COSMOS-PREVIEW-002` Akash 金额与操作顺序（L45–48）
- `COSMOS-PREVIEW-003` Osmosis 代币与网络费（L56–58）
- `COSMOS-PREVIEW-004` 备注与金额拦截及恢复（L66–71）
- `COSMOS-PREVIEW-005` Akash 耗时与重复进入（L77–78）

评审稿共 26 行、61 个预期分项。按当前网络和预置条件逐行核对 `rowResults`。L57–58 需外部预置同账户 OSMO 临界余额快照和独立费用报价，缺条件标受阻，不充值或换账户补测。脚本映射和离线结果不能计作实机通过。

生成行、必要证据与环境条件以 `docs/qa/automation/Cosmos-生成式转账测试.md` 为准。固定步骤、生成完成数和首页恢复逐行核验，部分执行不算整章通过。

预览检查本批 JSON 中所选 ID、`ok`、步骤和受阻原因。章节通过还要求行号与原文顺序一一对应，每行 `status=passed`、`complete=true`、`detail` 有有效证据且 `missing` 为空。没有执行有效断言、`partial` 或仅退出码为 0 均不足以判通过。

### 方式 1: Dashboard API（推荐）

面板准备按 [QATest 的面板步骤](../onekey-qatest/SKILL.md#打开面板) 执行。仅预览面板到此停止。

执行测试：

```bash
# 运行指定用例
curl -X POST http://localhost:5050/api/run \
  -H 'Content-Type: application/json' \
  -d '{"cases": ["SEARCH-001", "SEARCH-002"]}'
```

`src/dashboard/test-executor.ts` 按平台传入 CDP 页面或 Appium driver。移动端先核对目标设备和系统，按 `.claude/CLAUDE.md` 的 Mobile Test Module Contract 执行。

### 方式 2: CLI Runner

```bash
# 离线列出 Desktop 模块
node src/tests/run.mjs

# 运行整个特性模块（如 perps 目录下所有测试）
node src/tests/run.mjs desktop/perps

# 运行子路径
node src/tests/run.mjs desktop/settings/language-switch
```

### 方式 3: 直接运行单个测试文件

```bash
# 运行单个测试模块（执行所有 testCases）
node src/tests/desktop/perps/token-search.test.mjs

# 运行特定用例（如果脚本支持参数过滤）
node src/tests/desktop/perps/token-search.test.mjs SEARCH-001
```

## 测试模块契约

以上命令以 Desktop 为例。常规 UI 脚本按 `.claude/CLAUDE.md` 的 Test Module Contract 使用 `fn(page)`。移动端使用 `fn(driver)` 和 `createMobileRunner`，不走 Desktop 入口。

## 执行前检查

常规实机按 [QA Director 的环境准备与前置检查](../onekey-qa-director/SKILL.md#phase-1-环境准备)确认目标与授权。等待可观察的就绪状态，保留首错和恢复读回。断连不自动重启或重跑，身份不符或恢复失败立即停止受影响队列。

## 结果输出

常规脚本结果按 [Result File Format](../../../.claude/CLAUDE.md#result-file-format) 核对。失败截图如有，附上 `shared/results/<feature>/` 下的实际路径。

## 绝不做

- **NEVER** 修改测试脚本 — Runner 只执行
- **NEVER** 修改 shared state 文件（除 results）
- **NEVER** 用 `open` 命令启动 OneKey
- **NEVER** 启动第二个 OneKey 实例
- **NEVER** 调用 `page.setViewportSize()`

## 关键路径

- Desktop CLI 见 `src/tests/run.mjs`
- Dashboard: `src/dashboard/server.ts` (port 5050)
- Test Executor: `src/dashboard/test-executor.ts`
- UI 用例见 `src/tests/<platform>/`，移动端见 `src/tests/mobile/modules/`
- Helpers: `src/tests/helpers/index.mjs` (connectCDP, sleep, screenshot)
- OneKey: `$ONEKEY_BIN`（env 可配，默认 TF 包路径）
- CDP: `http://127.0.0.1:9222`
