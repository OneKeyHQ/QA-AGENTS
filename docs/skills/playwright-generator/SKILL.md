# Playwright E2E 脚本生成器

新增、修改与复核用例或脚本先查 `node scripts/lookup-rules.mjs --practice --module <模块>`，按 `docs/qa/rules/testing-practices.md` 选择检查与恢复路径。

## 输入与范围

`e2e <文件>` 或 `@<文件> e2e` 读取指定 Checklist 或手工稿。路径、选择器顺序、超时和默认输出按[生成配置](config.json)。默认 P0，`--full` 包含全部优先级，`--no-perf` 关闭性能项，`--output <目录>` 指定输出位置。缺省文件名为 `e2e/tests/{模块名}-{功能名}.spec.ts`。仅对话交付时不写文件。生成不启动浏览器。

## 生成与检查

1. 先核对 Checklist 对应的现行用例或需求。来源失效时按模块索引查原稿，找不到依据则列为待确认。再查同功能脚本和原预期，保留各输入对应的条件、可见结果和复位。已有检查直接复用。无法验证的步骤说明缺口，不生成空测试。
2. 使用[脚本模板](templates/spec-template.ts)。填写来源、模块、功能、时间、执行模式和 URL。用经核实的唯一就绪标识替换 `READY_TEST_ID`，无 testID 时按配置改用有作用域的角色或文案。用实际定位器定义替换整行 `// {{SELECTORS}}`，不需要则删除。按配置核对整例、导航、操作和断言超时。
3. 整行替换 `// {{TEST_SUITES}}`。每条测试带原编号，调用 `navigateToModule(page)` 后执行具体动作，逐项断言业务结果。导航和页面就绪只算前置。等待可观察变化，不用强制点击、随机延迟、自动重试或任意首个匹配项。状态变更在 `finally` 中恢复并读回。
4. 性能项单独生成，按 `codeGeneration.performanceTestTimeout` 设置该项的 `test.setTimeout`。标明起点、可观察终点与阈值依据。没有适用阈值或读数时列为待确认，不能把 DOM 加载当成业务可用或将缺失值填零。
5. 交付前检查没有残留占位符、空步骤或无效断言。在具备本地依赖的生成目录执行类型检查和 Playwright `--list`，逐项核对用例编号与数量。收集成功只代表脚本可被发现，实机验证按[执行规范](../../qa/rules/code-review-and-ui-regression.md#b3-执行前按副作用分组)另行处理。
