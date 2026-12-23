# OneKey QA-AGENTS 使用教程

## 按任务选择入口

- 生成或评审手工用例见[用例生成](qa/SKILL.md)。AI 直接测试见[操作与证据](qa/rules/code-review-and-ui-regression.md#b1-固定最新用例与执行模式)。离线演练只到清单校验。
- 下面以 Desktop 录制和脚本回归为例。先确认平台、安装包、账户、可执行范围及停止点。涉及资金、权限或不可逆动作时，遵守[执行规范](qa/rules/code-review-and-ui-regression.md#b3-执行前按副作用分组)。
- Android、iOS 使用 Appium 和页面对象模型。移动端入口见 `.claude/CLAUDE.md` 的 Mobile Test Module Contract。

## 1. 录制用例（从用例文档到测试脚本）

### 1.1 启动录制

在 Claude Code 对话中输入：

```
@docs/qa/testcases/cases/market/xxx.md 开始录制，录制桌面端
```

**AI 会自动完成：**
- 读取用例文件，分析测试场景
- 在授权范围内核实 OneKey CDP 连接，断开时保留首错并检查会话
- 启动录制器（监控页面 `http://localhost:3210`）
- 根据用例编排录制计划，列出要录制的场景清单
- 引导你操作第一个场景

### 1.2 录制操作

按 AI 的引导在 OneKey App 上操作。录制器会自动捕获每次点击和输入。

**录制监控页面**（`http://localhost:3210`）实时显示：
- **CDP 状态**：绿点 = 连接正常，红点 = 断开
- **录制器状态**：Recording / Disconnected
- **操作列表**：每一步的元素、选择器、坐标
- **Reconnect 按钮**：断开时一键重连

### 1.3 确认步骤

操作完一个场景后，回复 AI：**"录完了"**

AI 会列出录制到的所有操作步骤：

```
录制步骤确认（场景①：观察列表收藏）：

| # | 操作 | 说明 |
|---|------|------|
| 1 | 点击「市场」侧栏 | data-testid="Desktop-AppSideBar-..." |
| 2 | 点击星标 ⭐ | 收藏第一个 Token |
| 3 | 点击「自选」tab | 验证收藏列表 |
| ... | | |

请确认顺序和完整性是否正确？
```

### 1.4 你可以做的事

- **确认**：回复"对"、"正确"、"确认"→ 继续下一个场景
- **纠正**：说明哪一步不对，AI 会修正
- **补充断言**：说明需要额外验证什么（如"这里需要验证网络没有变"）
- **补充条件**：说明变量条件（如"如果已连接就跳过连接步骤"）

### 1.5 全部录制完毕

按 [录制转脚本](../.agents/skills/onekey-record-from-file/SKILL.md) 确认步骤、断言与参数，再按需求生成或更新脚本。无法观察的第三方交互、硬件物理操作和验证码需单列条件。离线校验与获准后的实机回放分开记录。

## 2. 执行用例（回归测试）

### 2.1 打开执行面板

在 Claude Code 对话中输入：

```
qatest 开始执行
```

仅在授权范围内准备执行环境。
- 按所选平台核对连接
- 启动 Dashboard（`http://localhost:5050`）

### 2.2 在面板中执行

打开 `http://localhost:5050`：

1. **切换平台**：顶部 tab —— 桌面端 / Web端 / 插件端
2. **勾选用例**：左侧树形列表，可勾选单个用例或整个分类
3. **开始执行**：点击 **▶ 开始执行**
4. **查看结果**：右侧实时显示每个用例的执行状态，失败可点击查看详情

### 2.3 CLI 直接执行

`node src/tests/run.mjs` 无参数只列出 Desktop 路径。带参数会执行。示例与平台目录见[项目说明](../README.md#快速开始)。结果按 `.claude/CLAUDE.md` 的 Result File Format 核对。

## 3. 常用资料

- [安装与命令](../README.md)、[专项工具](skills/SKILL.md)、[iOS 真机配置](ios-appium-wda-real-device-setup.md)
- [录制器](../.agents/skills/onekey-recorder/SKILL.md)、[脚本规范与恢复](qa/rules/code-review-and-ui-regression.md)、[失败诊断](../.agents/skills/onekey-qa-manager/SKILL.md)

录制中断时，先核对监控页的会话和最后一步。允许恢复后再连接并回读当前状态。不要把未录到的动作或已中断的执行计作成功。
