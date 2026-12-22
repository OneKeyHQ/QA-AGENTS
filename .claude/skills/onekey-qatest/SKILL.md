---
name: onekey-qatest
description: >
  QATest - 打开或复用执行面板，按已授权的平台引导选择用例。
  Triggers on: /qatest, "/qatest 开始执行", "qatest/开始执行", "打开执行面板", "开始执行用例".
user-invocable: true
---

# QATest

## 先确认任务范围

- 离线验证和脚本维护到此停止，不启动服务或连接设备。
- 仅打开面板时直接进入面板步骤，打开后停止。接口核验按 `onekey-api-tester` 处理。两者均跳过钱包、CDP 和 Appium。
- 仅在获准实际执行 UI 用例时，按 `.claude/CLAUDE.md` 的「测试平台选择规则」确认本批目标，按 [QA Director 环境准备](../onekey-qa-director/SKILL.md#phase-1-环境准备) 核对前置。移动端走 Appium，跳过桌面 CDP。

## 打开面板

检查 `http://localhost:5050/api/run-state`，复用本仓库已有服务。确认未启动时在仓库根目录运行 `pnpm exec tsx src/dashboard/server.ts`，再核对状态。端口占用不明或队列运行中不重启。

在内置侧边栏复用或打开 `http://localhost:5050`。不调用 `open`，不另启浏览器。

## 执行与结果

仅按本批授权引导勾选用例。移动端先选择 Android 或 iOS 并核对设备。指定 ID 时逐项确认选择范围，缺项不扩大到整组。

常规脚本按 `.claude/CLAUDE.md` 的 Result File Format 核对本批所选 ID，指出对应结果与缺口。专项按各自规则读取。
