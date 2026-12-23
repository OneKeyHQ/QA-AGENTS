# QA 测试用例生成

输入 `@<需求文档> 生成测试用例` 或直接描述需求。用例编写及评审遵循[用例总纲](qa-rules.md)，协作流程见[团队指南](用例生成链路介绍.md)。

1. 查 `node scripts/lookup-rules.mjs --practice --module <模块>` 选择[测试方法](rules/testing-practices.md)。再用 `node scripts/lookup-rules.mjs --module <模块> --topic <功能>` 定位现行需求和已有场景。模块及别名见 `--list` 与[总纲 §10](qa-rules.md#模块规则文件索引)。
2. 按总纲 §4.1、§7.2.1 打开实际模板，先复用再补缺。按 §7.3、§7.7、§9 核对四列、独立断言与合并范围。仅对话交付不落盘，需保存时按 §7.0 选目录。
3. 获准维护规则时按[总纲 §8](qa-rules.md#规则维护自动化流程必须执行)归并。定位器维护见 `.claude/CLAUDE.md` 的 Locator 维护流程。

AI 直接执行手工用例见[直接回归 B1](rules/code-review-and-ui-regression.md#b1-固定最新用例与执行模式)。其他工具见[专项指令](../skills/SKILL.md)。
