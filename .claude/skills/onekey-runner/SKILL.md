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
