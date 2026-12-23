---
name: onekey-code-case-review
description: Use when the user says “审查 perps” / “审查 模块名”, or compares OneKey manual cases with the latest x branch for bugs and differences. 不用于提交前格式审查或实机回归。
---

# 代码与用例审查

入口：`$onekey-code-case-review`；Claude / Cursor 可用 `/onekey-code-case-review`。参数用自然语言提供模块、平台、用例文件、分支和可选历史基线，例如“Perps，Desktop，最新 x”。在当前仓库根目录执行，不使用旧技能中的历史绝对路径。

## 简单口令

新增、修改与复核用例或脚本先查 `node scripts/lookup-rules.mjs --practice --module <模块>`，按 `docs/qa/rules/testing-practices.md` 选择检查与恢复路径。

用户直接输入 **`审查 perps`** 即触发本 skill，不需要写 `$`、`/` 或长名称。也支持 `审查 <模块>`；模块名不区分大小写。Perps 未另指定范围时默认 Desktop 全部适用用例与远端最新 x，先交付 bug、实现差异和用例维护提案，用户确认后才维护用例。显式的平台、分支和文件范围优先。

询问“怎么触发”、引用口令作为例子或要求修改入口，不算执行审查的指令。不要因说明文字中出现另一口令而串联流程。

先读[独立流程规范](../../../docs/qa/rules/code-review-and-ui-regression.md)的共同约束、流程 A 与报告契约，以及 `docs/qa/rules/qa-workflow-rules.md`、`docs/qa/qa-rules.md`。执行 `node scripts/lookup-rules.mjs --module <module> --headings`，再按主题读取命中文档；通过 `node scripts/lookup-knowledge.mjs --keyword '<主题>'` 查相关经验。按工作流「经验检索与回写」核对现行编号与适用条件，在审查结果中简记采用情况。

## 核心边界

源码是实现证据，不是需求。**本入口默认只写审查报告和待确认变更建议，不直接维护原有或新增用例。** 即便加“代码推导 / 待确认”标签，也不能先写进用例目录、用例可复制版、业务规则、需求正文或正式自动化预期。

每项建议先展示旧预期、代码实际行为、触发条件、影响和拟修改内容；得到用户针对该建议的明确确认后，才进入本技能的“确认后维护”分支。“继续审查 / 开始吧 / 代码是这样的”不视为确认用例改动；已有明确授权且内容未变的项目不重复询问。更改确认过的内容时重新列差异。

源码隔离仅用于验证具体缺陷假设的最小实验，默认临时保存在仓库外的系统临时目录；不自动扩展或提交独立测试套件、样本库、生成器与完整用例执行计划。用户明确要求这类交付时再按该范围处理。审查报告与实验不折算 UI 自动化覆盖，详见[交付与入库边界](../../../docs/qa/rules/code-review-and-ui-regression.md#交付与入库边界)。

## 审查步骤

1. 固定用例路径、文件指纹、场景与预期子项，标明本次平台适用范围。读取已确认需求与变更依据。缺失需求保留未知，不能反向用实现证明需求正确。
2. 核验远端 `OneKeyHQ/app-monorepo` 的 `x`（或用户指定分支）精确 SHA 与查询时间，再读取该 SHA 的源码。可用本地仓库 `git ls-remote origin refs/heads/x` + `git show <sha>:<path>`，或 `gh api` 读取固定提交。远端不可用时明确“缓存快照 / 未核验最新”；不伪称最新，也不切换或覆盖用户工作区。
3. 逐项对照前置条件、用户操作和每个预期，沿调用链检查条件渲染、平台/权限、校验顺序、数据来源、状态持久化、账户隔离、异步竞态和异常恢复。变更文件列表只用于定位，不能代替审查；全量请求还要覆盖未变的关联代码。
4. 分开列出需求冲突、疑似缺陷、已确认功能变更、待确认功能变更、用例缺口和一致项。证据须说明可达条件和用户影响；“新引入”须有历史基线与引入提交证据，缺失则写“引入时间未确定”。源码隔离实验可辅助验证，但不计实机结果。
5. 用 Reporter 职责交付独立 Markdown / HTML 审查报告及变更清单（字段见规范）。逐项列出建议，等待用户确认；其余可独立审查的范围继续完成。未审范围和不确定性直接列出，不冒称全量完成。

## 确认后维护

只应用用户确认的建议集合，记录确认消息、建议编号、用例基线与具体新预期。用 Test Designer 职责按四列表格维护用例；默认只交付 Markdown，不生成或维护可复制版；仅用户明确要求时生成并验证本地版，保存在被忽略的 `docs/qa/testcases/copyable/`，不提交 Git 或 PR；未确认项仍留在报告。同步检查规则、需求、API / UI 断言的影响，业务变化未确认不写入；Jira 写入按独立授权处理。更新结果回链到原审查报告。

本任务不启动 OneKey、CDP、TestFlight、Recorder 或自动化 Runner，不修改产品代码；不统计 TF 通过率。审查和已确认的文档维护交付后结束，**不自动触发 `$onekey-ui-regression`**。
