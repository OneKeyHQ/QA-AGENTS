---
name: onekey-record-to-test
description: >
  Record-to-Test - 根据已有 Android 操作清单、录制资料或已确认用例生成 Appium POM 测试脚本。
  Triggers on: /onekey-record-to-test, "录制测试", "record and test", "录制到测试".
user-invocable: true
---

# 从 Android 操作资料生成移动端用例

从仓库根目录执行。已移除旧 Android 录制器。移动端不启动 CDP。按 `.claude/CLAUDE.md` 的 Mobile Test Module Contract 和 `onekey-test-designer` 使用 Appium。脚本位于 `src/tests/mobile/modules/<module>/test/`，会话入口为 `src/tests/mobile/_appium.mjs`。

## 1. 先核对输入

新增、修改与复核用例或脚本先查 `node scripts/lookup-rules.mjs --practice --module <模块>`，按 `docs/qa/rules/testing-practices.md` 选择检查与恢复路径。

- 读取 `.agents/skills/onekey-test-designer/SKILL.md` 的 Phase 0、自动化脚本及录制要求。按模块打开现行手动用例和规则。已有录制只用于还原操作，业务预期以已确认需求为准。
- 用户要现场录制时说明本仓库无内置 Android 录制器。可使用提供的录制资料、操作清单或已有用例继续。资料缺失时先列出所缺操作和验证点，不声称已录制或执行。
- 使用录制资料时，先按顺序列出脱敏的动作、参数、关键状态与断言，确认范围后生成。保留连续点击、取消、重试和恢复的次数与顺序。缺步骤或断言时报告差异，不覆盖已有用例。

## 2. 按现行移动端契约生成

- 使用 `src/tests/mobile/modules/<module>/{test,data,pages}/` 分层。默认两端复用 `MOBILE-*`。系统返回键等 Android 差异用 `ANDROID-*`，放在 `modules/android/<module>/`。
- 复用已有 Page 和已登记的定位。Test 导出中文 `displayName`，每个 `fn(driver)` 独立建立前置，使用移动端 `safeStep` 检查结果，失败停止依赖步骤。按参数把每一项预期对应到断言。仅输出屏幕内容或只完成点击不计通过。
- 采用 `createMobileRunner` 与 `runAsMain`。只要求生成时执行本地语法和可用离线检查，说明实机未执行。仅在授权执行时核实平台、设备和操作范围，用 `MOBILE_TARGET_PLATFORM=android node src/tests/mobile/modules/<module>/test/<name>.test.mjs` 运行对应文件。签名、交易和远端写入须独立核实本批授权。
- 按 `onekey-qa-review` Phase 5 复查每个参数、断言及恢复结果。跳过、未断言、部分执行和零步骤均不能作为整例通过。
