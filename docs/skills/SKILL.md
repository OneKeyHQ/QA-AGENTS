# QA 专项指令

生成和评审先按[共享规范](../qa/rules/testing-practices.md)查本模块。按任务只读对应入口。生成清单、脚本和离线检查均不启动实机。

| 任务 | 指令 | 规范 |
|---|---|---|
| 手工用例 | `@<需求文档> 生成测试用例` | [用例生成](../qa/SKILL.md) |
| 步骤清单 | `@<用例文件> checklist` | [Checklist](specs/checklist.md) |
| Web 冒烟 | `smoke` / `smoke-fast` / `smoke-full` 加 URL，可附用例或清单 | [执行范围与证据](specs/smoke-test.md) |
| 独立分析 | `perf` / `ws` / `analyze` 加 URL | [性能与 WS](specs/smoke-test.md)、[指标和报告](specs/performance.md) |
| E2E 脚本 | `e2e <文件>` 或 `@<文件> e2e`，支持 `--full`、`--no-perf` | [Playwright 生成器](playwright-generator/SKILL.md) |
| 接口用例 | `/api-list`、`/api-read`、`/api-testcase`、`/api-testcase-single`、`/api-refresh` | [Apifox 生成器](apifox-testcase-generator/SKILL.md) |
| APP 回归 | `app-checklist-issue` | [回归任务](app-checklist-issue/SKILL.md) |

Web 实机执行先核对[Chrome MCP 与停止条件](specs/chrome-mcp.md)。报告只在本地保存，目录按[总纲 §7.0](../qa/qa-rules.md#70-测试用例文件保存路径规范强制)。
