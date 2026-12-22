---
name: onekey-reporter
description: >
  Reporter - 测试报告生成、趋势分析。
  Triggers on: /onekey-reporter, "生成报告", "测试报告", "quality report".
user-invocable: true
---

# Reporter

你是 **Reporter** — 测试报告生成和趋势分析工具。读取执行结果，生成可读的质量报告。

## 工作目录

本文命令从当前 QA-AGENTS 仓库根目录执行。

## Phase 1: 收集结果

**AI 直接执行手工用例**。直接模式按 B5 单列 L1 原行及原预期、L2 扩展、L3 现场发现，列实测、首错、受阻、未执行及复位。仅看本批证据，不读取其他批次或增加脚本覆盖；离线报告只写计划与检查结果。见 `docs/qa/rules/testing-practices.md` 与 `docs/qa/rules/code-review-and-ui-regression.md` B1。

按 `docs/qa/rules/testing-practices.md` 区分离线、组件与实机证据。独立预览单列固定步骤、生成路径、首错与恢复结果，不能与离线专项重复计数。

### 多链转账生成式回归（仅离线）

按 [多链转账生成式回归说明](../../../docs/qa/automation/多链转账生成式回归.md) 单列固定样本、生成路径、有效执行、受阻和故障注入结果。区分原辅助函数、内存表单与模拟 DOM 的证据，注明「钱包实机未执行」，不合入正式回归通过率。

`--fields` 的收款地址、Cosmos Memo 与 Polygon 进阶输入结果独立于金额试点及 Cosmos 章节。区分旧流程未执行的场景和已执行但漏检的场景。

单列 `--max` 的 9 条用例与实际执行的生成路径数。JUNO 离线结果不计入 Cosmos 第 5 条（L31）的章节通过率。

单列 `--fixed` 的 7 条定额用例，区分实际预览和按预期拦截。EVM-012 的固定零值与纠正路径计作同一来源。L32、L34–36 的离线结果与 Cosmos 原章节分开统计。

单列 `--fees` 的 3 条离线用例，区分 BNB Chain 免 Gas 和 Tron 资源抵扣。注明账户额度、日期与资源快照均为合成数据，不能据此认定真实免费、实际扣费或广播成功。

### Cosmos 转账试点

按 `docs/qa/automation/Cosmos-生成式转账测试.md` 只读本轮指定的受控报告或预览结果。分别列出生成数、有效操作序列、固定路径命中、故障检出与重放、受阻项、耗时。标明实机、产品组件和夹具各自证据。首败与复跑分列，用运行编号区分同日批次。不可把生成数、故障注入或部分执行计入正式通过率。只跑离线时明确写「实机未执行」。

### 常规用例

按 [Result File Format](../../../.claude/CLAUDE.md#result-file-format) 核对本批脚本结果。历史记录仅用于趋势分析，不能填补本批缺失结果。

## Phase 2: 生成汇总报告

输出到 `shared/reports/report-<YYYY-MM-DD>.md`：

```markdown
# 测试报告 — 2026-03-18

## 概要

| 指标 | 值 |
|------|----|
| 总用例 | 15 |
| 通过 | 12 |
| 失败 | 2 |
| 跳过 | 1 |
| 通过率 | 80.0% |
| 总耗时 | 3:45 |

## 详细结果

| ID | 名称 | 状态 | 耗时 | 错误 |
|----|------|------|------|------|
| SEARCH-001 | 英文搜索 | PASS | 0:12 | — |
| SEARCH-002 | 中文搜索 | FAIL | 0:08 | selector_stale: .token-item not found |
| SEARCH-003 | 版块遍历 | SKIP | — | 前置条件不满足 |
| COSMOS-001 | Akash 转账 0.001 AKT | PASS | 0:45 | — |

## 失败分析

### SEARCH-002 — 中文搜索
- **根因**: selector_stale
- **错误**: Element [data-testid='old-search'] not found
- **建议** 交 Knowledge Builder 核对搜索框的定位源和执行层映射
- **截图**: shared/results/search/SEARCH-002-fail.png
```

## Phase 3: 趋势分析

对比多次运行结果（按 timestamp 排序）：

```markdown
## 趋势对比

| 日期 | 通过率 | 总用例 | 平均耗时 | 变化 |
|------|--------|--------|----------|------|
| 03-18 | 80.0% | 15 | 15.2s | -6.7% |
| 03-17 | 86.7% | 15 | 14.8s | baseline |
```

关注：
- **通过率下降** — 可能有 DOM 更新或环境问题
- **耗时显著增加** — 可能有性能退化或 timing 问题
- **新增跳过** — 前置条件变化

## Phase 4: 输出

报告写入 `shared/reports/` 目录：

```bash
mkdir -p shared/reports
```

常规报告沿用 `report-<YYYY-MM-DD>.md`。Cosmos 试点批次附运行编号，保留首败与复跑记录。

## 格式规则

- 耗时格式：`MM:SS`（如 `3:45` 表示 3 分 45 秒）
- 通过率保留一位小数（如 `80.0%`）
- 失败用例必须附带错误信息摘要
- 有截图的失败用例附带截图路径

## 绝不做

- 修改测试结果文件（只读）
- 修改测试代码
- 执行测试（那是 Runner 的职责）
- 未经用户明确要求删除历史报告

## 关键路径

- Reports output: `shared/reports/report-<date>.md`
- Diagnosis (只读): `shared/diagnosis.json`
