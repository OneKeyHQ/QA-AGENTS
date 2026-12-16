# OneKey Agent Test - Project Instructions

## Project Overview
Three-layer multi-agent UI automation testing system for OneKey wallet.
Connected via CDP (`http://127.0.0.1:9222`) using Playwright `connectOverCDP`.

**规则写入与索引**。先查[业务索引](docs/qa/qa-rules.md#模块规则文件索引)，按 **业务模块 → 功能 → 适用条件 → 处理规则 → 例外情况** 组织。同类规则在原功能下合并，同批更正集中确认，其他入口只引用。临时故障和修复进度只记录在报告中。具体归属和写入权限遵循[反馈归并流程](docs/qa/rules/qa-workflow-rules.md#用户纠正自动沉淀机制强制)。

## 手动用例先查模板，Review 必查（所有 AI 必须读取）

生成、补充、修改手动用例（含 PR 回归和只在对话交付）前，执行 `docs/qa/qa-rules.md` §4.1 与 §7.2.1，实际打开仓库的同类模板与相关已有用例。生成与 Review 共用同一判据，核实适用范围、最小有效步长、等号与两侧、计量单位、可见结果、资金或权限副作用及异常恢复。无依据的预期列为待确认，不能判通过。复用已有场景和共同步骤，在原用例更新差异，补齐未覆盖的验证点，按 §7.7 精简。所有 HW 转账及 DApp 签名用例在各行预期中直接列设备校验字段并加粗关键字段，参考 OK-34728 与共享 HW 模板。Review 手动用例按同一规范复查实际模板、场景重复、表述和断言完整性，发现问题修正后再通过；指定既有用例时，工作区干净也要复查。

Codex 加载 `.agents/skills/onekey-test-designer/SKILL.md` 或 `.agents/skills/onekey-qa-review/SKILL.md`。Claude 和 Cursor 使用 `.claude/skills/`、`.cursor/rules/` 的同名入口。其他 AI 从本文件进入同一共享规范。

## 手动用例交付与 Jira 同步（所有 AI 必须读取）

用例中主动加粗的关键内容，在 Jira 正文及明确要求的本地可复制版中统一使用草绿色 `#36B37E` 并保留加粗。源 Markdown 仍用 `**文本**`；生成、Review 与回读按 `docs/qa/qa-rules.md` §7.3 和 Jira 同步规则核验该样式。

新建、补充、修改手动用例时，先读 `docs/qa/qa-rules.md` §7.3 和 `docs/qa/rules/jira-test-sync-rules.md`。默认只交付 Markdown 源文件，不生成或维护可复制 HTML；仅用户明确要求时才生成本地可复制版。Jira 同步直接从 Markdown 构造富文本，保留表格与真实换行，不生成独立复制页面。Markdown 源文件、规则和 Jira 映射提交仓库；可复制 HTML 仅保存在本地 `docs/qa/testcases/copyable/`，不提交 Git 或 PR，也不使用强制添加绕过忽略。已经跟踪的可复制版应取消 Git 跟踪并保留本地文件。完成本地验证后，主动询问是否同步 Jira；用户同意本批同步后，按 `docs/qa/jira-test-mapping.json` 已核实的 Test 编号直接更新。无映射时询问用户提供已有 Test 编号或确认创建，用户拒绝则不写 Jira。此询问是交付流程的一部分，不受下文「不要再问」影响；当前会话已明确授权同一批目标时不重复询问。完整步骤、字段范围、回读验证与映射维护以同步规则为准。

## 接口每日巡检

**本地面板预览与接口核验（2026-12-15 用户确认）**。在 Codex 内置侧边栏直接打开本地预览或执行面板，优先复用已有标签页，禁止为预览另启临时 Chrome 或扩展浏览器。接口核验仅加载 `getTestRegistry('api')` 或隔离的 API 副本，不导入桌面、Web、扩展或移动端用例，不启动钱包、CDP 或 Appium。预览和离线验证均不发业务请求。只有用户另行明确要求执行对应平台的 UI 测试时，才按下文平台规则操作。

执行和维护先读 `.agents/skills/onekey-api-tester/SKILL.md`，Claude / Cursor 使用同名入口。每天上海时间 10:00 按[每日执行表](.agents/skills/onekey-api-tester/SKILL.md#每日生产巡检)跑生产 Borrow、Swap、Market 与 Perps、Wallet、DeFi 五组。Swap 按面板原条件构建，Perps 020、021 按下表执行，其他均只读。只读任务禁止申请地址和构建。已授权模块的新增只读用例按[本地每日巡检](docs/qa/rules/qa-workflow-rules.md#本地每日巡检)自动同步至面板和日巡。各模块的请求、断言和适用例外按下表定位。

| 业务模块与功能 | 适用条件 | 处理规则 | 例外情况 |
| --- | --- | --- | --- |
| Borrow 市场与储备 | 每日或单独查询 | 只读 [Kamino 目录](.agents/skills/onekey-api-tester/SKILL.md#borrow) | 不发起借贷交易 |
| Swap 询价与构建 | 盘点、维护、同步和巡检 | [执行面板 Swap API](.agents/skills/onekey-api-tester/SKILL.md#swap) 的 `full` 注册用例是最新基准，按原请求与断言执行，其他来源仅作交叉核对 | 部分构建创建真实订单。同日防重，历史订单状态未知只询价，不签名、支付或广播 |
| Market 行情 | 列表、K 线与持仓 | 按[行情专项](docs/qa/automation/Market-Perps-接口自动化.md#market)检查全量数据 | 首屏显示限制与返回条数分开核验 |
| Perps 充值 | 常规列表和每日巡检 | 按[账户历史和充值](docs/qa/automation/Market-Perps-接口自动化.md#账户历史和充值)检查记录和状态。生产授权 020 申请充值地址、021 充值询价与构建，按上海日期各自防重，禁止重试 | 无记录跳过，接口异常失败，访问受限阻塞。操作结果未知时跨日继续阻塞。不得实际充值、签名、支付或广播 |
| Wallet 网络与账户 | [生产上架主网](docs/qa/requirements/Wallet-多网络账户查询.md#生产基准与环境差异)为准，测试未上架跳过 | 按完整目录逐轮过滤，未上架直接跳过，从批量和聚合移除。已确认下线名单优先，Monero 和 Nostr 整链跳过 | 仅 Cardano 账户详情的 `balance`、`balanceParsed` 可额外返回数字 `0`。仅代币列表及批量详情的 `price` 接受 `"--"` 表示暂无报价，保留原值，照常检查其他字段 |
| 钱包 DeFi 持仓 | 按所选环境独立支持目录核对 | 按 [DeFi §10](docs/qa/rules/defi-rules.md#10-wallet-defi-持仓接口)逐链查询并按账户、地址分批，排除 B² | 奖励单价缺省按估值规则判断。DeFi 在 Wallet 之后独立执行，按服务继承 Earn 和 Wallet 暂停状态 |

## PR 预览测试

用户要求执行 `pr + 预览测试`（如 `PR #123 预览测试` 或 `<PR 链接> + 预览测试`）时，读取 `.agents/skills/onekey-pr-preview-qa/SKILL.md`；Claude 和 Cursor 分别使用同名 Skill 和 `.cursor/rules/onekey-pr-preview-qa.mdc`。使用消息中或当前对话明确指向的 PR，目标不明确时先请用户提供链接或编号。进入预览流程后可直接发送下一个 PR 链接。仅引用口令、询问用法或维护技能时，按本次请求处理。

## 根据 PR 生成回归项

用户要求按 PR 生成回归项（或在该流程中继续发 PR 链接）时，读取 `.agents/skills/onekey-test-designer/SKILL.md` 的 PR 分支及 `docs/qa/rules/pr-regression-rules.md`；Claude / Cursor 使用对应镜像。PR diff 与调用链确定范围，已确认需求确定预期，已有仓库 / Jira Test 用于复用和查漏。回归用例照常交付，回复末尾列出全部有依据的「代码审查发现」，先按用户影响排序，同级按证据强度排序。区分确认问题与需验证风险，每条含严重程度、固定 SHA 下的文件/行号、触发条件和影响。审查不完整必须说明；完整审查无发现写「未发现明确代码问题」。不自动启动实机、全面审查报告或 Jira 写入。

## 对话与 Slack 反馈提 Bug（共享技能）

用户说「开始记录 Bug」「提交 Bug」，或要求从对话、Slack 线程整理反馈、生成 Jira Bug 草稿或按编号提交时，先读取 `.agents/skills/slack-feedback-to-jira/SKILL.md`。Codex 从 `.agents/skills/` 发现技能；Claude 使用同名 `.claude/skills/` 镜像；Cursor 使用 `.cursor/rules/slack-feedback-to-jira.mdc`。维护时保持技能正文一致。

「记录」「整理」「先看草稿」只收集材料或输出草稿；用户明确授权按本技能提交本批或指定条目才创建 Jira Bug（不要求逐字说「Bug」），缺失字段按技能集中询问。本技能只创建当前项目元数据核实的「缺陷 Bug」，不因「建议」「优化」等措辞改成需求；类型不可确认时停止创建，创建后回读类型。编辑旧单、回帖 Slack 仍需用户明确指定。安装或维护技能本身不视为提交 Bug；本流程与手动 Test 用例同步、回归 Test Execution 创建分别处理，不自动启动 OneKey 或执行测试。使用 Slack/Jira 时需当前 AI 已连接相应工具并具备对应权限；工具或字段不明时发现实际能力，不把固定工具名当成已可用。

## 临时产物与上传规则（2026-11-06，用户确认）

- 手动用例交付维护 Markdown 源文件、需求、规则和必要的 Jira 映射；仓库同时维护实际可执行的自动化脚本、其使用的最小数据、公共工具及 Skills。可复制 HTML、复制页面、审查报告、复现输出及同步证据属于临时产物，不纳入 Git review、commit、PR 或仓库上传，禁止用 `git add -f` 绕过忽略规则。
- 默认不生成或维护可复制 HTML。仅用户明确要求时，在被忽略的本地 `docs/qa/testcases/copyable/` 生成并验证；报告和证据仅本地保存，验证结论可直接回复。用户要求清理临时产物时按指定范围执行。
- `.gitignore` 忽略 `docs/qa/testcases/copyable/`、`shared/reports/` 及其他 `copyable/`、带“可复制版”名称的文件。已经跟踪的旧产物通过删除变更移出版本控制；不能仅靠忽略规则隐藏。
- 上传前检查 Git diff 和暂存列表，不包含新增或修改的临时产物；移除已跟踪旧产物的删除记录允许提交。Jira 仍可直接从 Markdown 构造富文本并回读验证，保留映射中的同步时间与哈希；已删除证据路径置空并注明原因。
- 2026-11-11 用户确认默认不再生成可复制版，取代此前默认生成要求；临时产物上传禁令和 Jira 写入授权流程继续生效。

## OneKey Desktop App
- **可执行路径可配置**：通过环境变量 `ONEKEY_BIN` 指定，默认 `/Applications/OneKey-3.localized/OneKey.app/Contents/MacOS/OneKey`
- **CDP URL 可配置**：通过环境变量 `CDP_URL` 指定，默认 `http://127.0.0.1:9222`
- **Launch command**: `$ONEKEY_BIN --remote-debugging-port=9222`
- 配置方式：在 `.env` 文件中设置 `ONEKEY_BIN=/your/path/to/OneKey`

### Desktop TF Nightly 版本策略（强制）
- **默认不更新、不检测 TestFlight**：Desktop TF Nightly 巡检只读取并报告当前已安装 OneKey TF 包版本，然后直接通过 CDP 启动/连接执行 checklist。
- 即使 automation prompt 中出现「更新 OneKey TestFlight」或「只更新 6.x 版本」等旧描述，也以本规则为准：**不要打开 TestFlight，不要检测可用版本，不要尝试更新**。
- 只有用户在当前对话中明确要求「更新 TestFlight」或「检查 TestFlight 更新」时，才允许进入 TestFlight 检测/更新流程；仍必须跳过 900 开头版本。

### OneKey CDP 自动化（确认平台后自动执行，不反问用户）

```bash
# Step 1: 检查 CDP
curl -s http://127.0.0.1:9222/json/version

# Step 2: 如果无响应，自动启动（路径来自 $ONEKEY_BIN）
pkill -f "OneKey" 2>/dev/null; sleep 2
$ONEKEY_BIN --remote-debugging-port=9222 &
sleep 5

# Step 3: 再次验证
curl -s http://127.0.0.1:9222/json/version
```

**严禁行为**：
- 不要问「请先启动 OneKey」或「CDP 是否已连接」— 直接检查并自动启动
- 不要用 `open` 命令
- 不要用其他路径启动 OneKey
- 不要 spawn 第二个 OneKey 进程（先 pkill 再启动）

### 测试平台选择规则（每次会话必须询问）
- **每次会话首次需要连接 OneKey 时，必须询问用户要测试的平台**，不论 `.env` 是否已配置：
  ```
  请选择要测试的平台：
  1. 桌面端 TF 包（TestFlight）— /Applications/OneKey-3.localized/OneKey.app
  2. 桌面端 MAS 包（Mac App Store）— 请提供路径
  3. 浏览器插件端 — 请提供插件 ID（Extension ID）+ Chrome 用户目录（User Data Dir）
  4. Web 端 — 请提供要使用的 Chrome 用户目录（User Data Dir）
  ```
- **桌面端（选项 1/2）**：用户选择后，将对应路径的 `Contents/MacOS/OneKey` 写入 `.env` 的 `ONEKEY_BIN=`，通过 CDP 连接
- **插件端（选项 3）**：需要两个信息 — ①Extension ID ②Chrome Profile。自动扫描 `~/Library/Application Support/Google/Chrome/` 下的 Profile 目录，列出可选 profile 让用户选择（显示 profile 名称），然后再询问 Extension ID。Launch command: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222 --user-data-dir=<Chrome根目录> --profile-directory=<Profile N>`
- **Web 端（选项 4）**：自动扫描并列出可用 Chrome Profile 让用户选择，无需手动输入路径。Launch command: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222 --user-data-dir=<Chrome根目录> --profile-directory=<Profile N>`
- **Chrome Profile 自动扫描与选择逻辑**：
  1. 扫描 `~/Library/Application Support/Google/Chrome/` 下的所有 Profile 目录（Default、Profile N）
  2. 读取每个 Profile 的 `Preferences` 文件获取显示名称
  3. **只有 1 个 profile → 直接使用，不询问**
  4. **多个 profile → 列出编号让用户选择**：
     ```
     检测到以下 Chrome Profile：
     1. Default → 个人
     2. Profile 2 → 用户2
     3. Profile 3 → 工作
     请选择要使用的 Profile（输入编号）：
     ```
  ```bash
  # 扫描脚本
  for dir in ~/Library/Application\ Support/Google/Chrome/Profile* ~/Library/Application\ Support/Google/Chrome/Default; do
    [ -d "$dir" ] && python3 -c "
  import json, os
  prefs = json.load(open(os.path.join('$dir', 'Preferences')))
  print(f'$(basename "$dir")  →  {prefs.get(\"profile\",{}).get(\"name\",\"unnamed\")}')
  " 2>/dev/null
  done
  ```
- 用户选择后记住本次会话的平台选择，同一会话内不重复询问

## CDP & 连接规则（严格执行）
- **NEVER** use MCP Playwright (`browser_navigate`, `browser_snapshot`, etc.) to connect to OneKey. It's a separate browser instance, not the OneKey app.
- **ALWAYS** connect via CDP using `playwright-core`'s `chromium.connectOverCDP('http://127.0.0.1:9222')` in Node.js.
- **ALWAYS** auto-launch OneKey with `--remote-debugging-port=9222` before any test/recording session. Don't ask the user if CDP is ready.
- Wait ~5s after launch for the app to initialize before connecting.
- **NEVER** call `page.setViewportSize()` — 不要改变视图/窗口大小，使用用户当前的窗口尺寸。
- **CDP 无响应时必须重启指定的 OneKey app**：如果 `curl http://127.0.0.1:9222/json/version` 无响应，必须 `pkill -f "OneKey"` 后用上面的唯一路径重新启动，**严禁**连接其他浏览器或 app 实例，**严禁** spawn 第二个 OneKey 进程。
- **NEVER** use `open` command to open URLs — 不要用 `open` 打开浏览器页面，用户会自己刷新已有的标签页。

### 密码输入处理规则（强制）
- **只要遇到任何密码输入位置，都必须主动用钱包密码解锁/确认**：包括启动锁屏页、页面残留 lock layer、签名/授权/交易确认 modal、网络选择器、创建地址流程、以及任意执行中出现的 password prompt。
- 钱包密码读取优先级：`shared/runtime-config.json` 的 `walletPassword` > 环境变量 `WALLET_PASSWORD` > 默认 `1234567890-=`
- 不能只在脚本开头解锁一次；每次关键点击、打开 modal、进入新流程前后，只要检测到可见 `password-input` / `欢迎回来` / `忘记密码？`，必须先填密码并提交。
- 提交密码后必须确认可见密码框/锁屏层消失，才能继续后续操作；若仍可见，应重试或将当前用例标记为环境/解锁阻塞，**严禁**继续点击底层页面并把后续失败归因给产品或选择器。

## Architecture (Three Layers)

### Decision Layer
- `/onekey-qa-director` — **唯一入口**，总协调者。渐进式技能加载（LOAD_SKILL），节流（max N=2），回滚（patch.json），审批门禁。

### Intelligence Layer (串行固定顺序)
1. `/onekey-test-designer` — BDD → intent-only JSON（无 selector）
2. `/onekey-knowledge-builder` — 唯一知识写入者（三阶段记忆管线）
3. `/onekey-qa-manager` — 诊断 only（不改代码、不写知识）

### Execution Layer
- `/onekey-runner` — 纯函数 `run_case(test_id, platform)`
- `/onekey-recorder` — 探索工具（非生产）
- `/onekey-reporter` — 报告 + 趋势仪表盘

## Shared State Files (Exclusive Write Permissions)
| File | Writer | Description |
|------|--------|-------------|
| `shared/test_cases.json` | Test Designer | Intent-only test cases |
| `shared/preconditions.json` | — | 公共前置条件数据库 |
| `shared/knowledge.json` | Knowledge Builder | Curated patterns |
| `shared/ui-map.json` | Knowledge Builder | Current execution selector mappings |
| `shared/ui-semantic-map.json` | Knowledge Builder | Additive semantic locator registry for generation/maintenance |
| `shared/generated/app-monorepo-testid-index.json` | Knowledge Builder | Synced app-monorepo testID index |
| `shared/mem_cells.json` | Knowledge Builder | Raw memory events |
| `shared/mem_scenes.json` | Knowledge Builder | Clustered scenes |
| `shared/profile.json` | Knowledge Builder | Agent capability profile |
| `shared/diagnosis.json` | QA Manager | Failure diagnosis |
| `shared/results/<id>.json` | Runner | Execution results |
| `shared/reports/*.md` | Reporter | Quality reports |
| `shared/reports/review-*.md` | QA Reviewer | Pre-commit review reports |
| `shared/runtime-config.json` | Dashboard UI | 每个 tester 的钱包账户配置（账户1/账户2，仅 walletName + accountName，**不含地址**——地址按链由脚本运行时自动读取）。**只用于转账（Transfer）类用例**；Swap / DeFi 等其他模块未来会有各自的配置入口。**gitignored**，每人本地配一次。脚本通过 `helpers/runtime-config.mjs` 读取，`Settings ⚙️` 弹窗中编辑。 |
| `shared/checklists.json` | Dashboard UI | 回归 Checklist 合集（命名如 `Checklist-Desktop-TF包`，每条绑平台 + items[label, caseIds]）。Dashboard 左侧面板可视化新建/编辑/删除。 |

## Key Libraries & Paths
- `src/knowledge/memory-pipeline.mjs` — Three-phase memory pipeline (MemCells → MemScenes → Recall)
- `src/recorder/listen.mjs` — Desktop CDP recorder (port 3210)
- `src/recorder/listen-web.mjs` — Web recorder (port 3211)
- `src/tests/run.mjs` — CLI Runner（**正式入口**）
- `src/tests/helpers/{index,navigation,accounts,network,transfer,preconditions,components,runtime-config}.mjs`
  - `runtime-config.mjs` 暴露 `loadAccounts()` / `requireAccounts()` / `resolveTransferDirection()`，读取 `shared/runtime-config.json` 中 Dashboard 配置的钱包账户，转账脚本默认 primary→secondary，余额不足自动反向
- `src/tests/mobile/_appium.mjs` — 移动端 Appium server + WDIO 会话生命周期（Android/iOS 共用入口，`MOBILE_TARGET_PLATFORM` 决定平台）
- `src/tests/mobile/run-mobile.mjs` — `createMobileRunner()` / `runAsMain()` CLI 入口
- `src/tests/mobile/mobile-page.mjs` — `MobilePage` 基类（tap / waitFor / setValue / tapText）
- `src/tests/mobile/helpers/{index,components}.mjs` — 元素解析（`lookupTestId`）+ 步骤跟踪（`safeStep(driver, …)`）
- `src/tests/mobile/modules/<module>/{test,data,pages}/` — 移动端 POM 模块根（见下方 Mobile Test Module Contract）
- `src/schemas/*.schema.json` — JSON Schema for all shared state files
- `src/dashboard/server.ts` — 测试执行面板（http://localhost:5050）
- `src/dashboard/test-executor.ts` — Dashboard executor
- Recording output: `shared/results/recording/steps.json` + `shared/results/recording/*.png`
- **DEPRECATED**: `src/runner/index.mjs` — 已废弃，严禁引用，用 `src/tests/run.mjs`

### Memory Pipeline（三阶段记忆管线）

由 Knowledge Builder 独占管理：
1. **MemCells** (`mem_cells.json`) — 原始事件记录（点击、失败、DOM 快照）
2. **MemScenes** (`mem_scenes.json`) — 聚类相似事件为场景（如"搜索流程"）
3. **Recall** — 查询时从场景中检索相关知识

## Test Module Contract（完整模板）

Desktop / Web / Extension UI 模块使用 `src/tests/<platform>/<module>/<feature>.test.mjs`，引用路径按实际层级计算。下例以 Desktop 侧栏入口可见性演示结构，实际脚本要按确认的用例补全操作和各参数断言。移动端见下节，接口脚本和离线辅助单测按对应契约。

```javascript
// Desktop 侧栏入口展示 — SWAP-001
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  connectCDP, RESULTS_DIR, registry, dismissOverlays, unlockWalletIfNeeded,
} from '../../helpers/index.mjs';
import { runPreconditions } from '../../helpers/preconditions.mjs';
import { createStepTracker, safeStep } from '../../helpers/components.mjs';
import {
  mustStopAfterResult, redactExecutionText, runUntilRestoreFailure, summarizeCaseResults,
} from '../../helpers/execution-policy.mjs';

const SCREENSHOT_DIR = resolve(RESULTS_DIR, 'swap');
export const displayName = '兑换入口';
let _preReport = null;

export const testCases = [
  {
    id: 'SWAP-001',
    name: '已解锁时侧栏显示兑换入口',
    fn: async (page) => {
      const t = createStepTracker('SWAP-001');
      const ready = await safeStep(page, t, '前置：解锁并清理遮挡', async () => {
        await unlockWalletIfNeeded(page);
        await dismissOverlays(page);
        return '已解锁并清理遮挡';
      }, SCREENSHOT_DIR);
      if (!ready) return t.result();
      await safeStep(page, t, '核对侧栏兑换入口可见', async () => {
        const entry = await registry.resolve(page, 'global.sidebar.swap', { context: 'page' });
        if (!await entry.isVisible()) throw new Error('兑换入口不可见');
        return '侧栏显示兑换入口';
      }, SCREENSHOT_DIR);
      return t.result();
    },
  },
];

export async function setup(page) {
  await unlockWalletIfNeeded(page);
  await dismissOverlays(page);
  _preReport = await runPreconditions(page, testCases.map(tc => tc.id));
  return _preReport;
}

export async function run() {
  const { page } = await connectCDP();
  const pre = await setup(page);
  if (!pre.canRun) throw new Error('公共前置未通过');
  const results = await runUntilRestoreFailure(testCases, async tc => {
    if (pre.shouldSkip(tc.id)) {
      return { testId: tc.id, status: 'skipped', reason: '用例前置不满足' };
    }
    try {
      const result = await tc.fn(page);
      if (mustStopAfterResult(result)) {
        return { ...result, testId: tc.id, status: 'failed', fatalRestore: true };
      }
      if (!['passed', 'skipped', 'failed'].includes(result?.status)) {
        throw new Error('缺少有效执行结果');
      }
      if (result.status === 'passed' && (result.partial || !result.steps?.length ||
          result.steps.some(step => step.status !== 'passed'))) {
        throw new Error('步骤与通过状态不一致');
      }
      return { ...result, testId: tc.id };
    } catch (err) {
      return { testId: tc.id, status: 'failed', fatalRestore: Boolean(err?.fatalRestore),
        error: redactExecutionText(err?.message ?? String(err)) };
    }
  });
  const summary = summarizeCaseResults(results, testCases.length);
  for (const r of results) console.log(r.testId, r.status, r.error ?? r.reason ?? '');
  console.log(summary);
  return { ...summary, results };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().then(summary => process.exit(summary.failed ? 1 : 0)).catch(err => {
    console.error(redactExecutionText(err?.message ?? String(err)));
    process.exit(1);
  });
}
```

**关键约束**：
- `fn(page)` 只接收 `page` 一个参数 — Dashboard executor 兼容性要求（**移动端例外：见 Mobile Test Module Contract，用 `fn(driver)`**）
- 公共前置在 `setup()` 中运行并缓存到模块级 `_preReport`。每条用例另做幂等的界面准备。
- `safeStep` 捕获错误并返回布尔值。失败时停止依赖步骤，状态恢复放在 `finally` 中并回读。空步骤、跳过或部分执行不计通过，恢复失败时停止后续用例。CLI 与 Dashboard 都要核对明细，不能只看进程退出码。
- **永远不要关闭 browser** — 那是用户的 OneKey 实例
- 脚本必须连贯执行：一个用例 = 一段连续操作流，不拆成多个孤立用例

## Mobile Test Module Contract（POM · Appium）

移动端自动化走 **Appium + Page Object Model**，与桌面 CDP（Playwright `page`）分离。新脚本**必须**落在 `src/tests/mobile/modules/` 下，禁止在 `src/tests/mobile/<module>/` 根层新建扁平 `.test.mjs`。

### 目录结构

```
src/tests/mobile/
├── _appium.mjs                 # connectDriver / disconnectDriver
├── run-mobile.mjs              # createMobileRunner, runAsMain
├── mobile-page.mjs             # MobilePage 基类
├── helpers/
│   ├── index.mjs               # byTestId / tap / waitFor / setValue（走 shared/locators）
│   └── components.mjs          # createStepTracker + safeStep(driver, …)
└── modules/
    ├── <module>/               # 通用 MOBILE-* 用例（Android + iOS 复用）
    │   ├── test/*.test.mjs     # 用例编排：步骤 + 断言
    │   ├── data/*.mjs          # 用例 ID 列表 + 参数化数据
    │   └── pages/*.mjs         # Page Object：导航与元素交互（不做断言）
    ├── ios/<module>/           # IOS-* 平台特有用例（可 import 通用模块的 pages/）
    └── android/<module>/       # ANDROID-* 平台特有用例
```

### 三层职责

| 层 | 路径 | 职责 | 禁止 |
|----|------|------|------|
| **Test** | `modules/<module>/test/*.test.mjs` | `createStepTracker` + `safeStep` 编排流程；调用 Page 方法；写断言 / SKIP | 直接 `driver.$()` 定位；硬编码 testid |
| **Page** | `modules/<module>/pages/*.mjs` | 继承 `MobilePage`；封装页面导航与点击/输入；方法返回 detail 字符串 | `createStepTracker`；`throw` 业务断言（可读检查可放在 Page 的 `assert*` 辅助方法里供 test 调用） |
| **Data** | `modules/<module>/data/*.mjs` | `*_CASES` 数组（id/name/kind）；`load*Data()` 读 env / 默认参数 | UI 操作逻辑 |

跨模块复用 Page：直接 import 目标模块的 `pages/`（例：`address-book` test import `../../wallet/pages/wallet-home.mjs`）。

### 完整模板（`modules/<module>/test/<feature>.test.mjs`）

```javascript
// <测试描述> — MOBILE-<MODULE>-NNN
// 数据: ../data/<feature>.mjs

import { resolve } from 'node:path';
import { createStepTracker, safeStep } from '../../../helpers/components.mjs';
import { createMobileRunner, runAsMain } from '../../../run-mobile.mjs';
import { OnboardingPage } from '../pages/onboarding.mjs';
import { FEATURE_CASES } from '../data/<feature>.mjs';

export const platform = 'mobile';
export const displayName = '中文组名';           // 必填
// export const categoryTitle = '模块中文名';  // 可选，覆盖侧栏模块名

const screenshotDir = resolve(import.meta.dirname, '../../../../../../shared/results/mobile/<module>');

export const testCases = FEATURE_CASES.map((caseDef) => ({
  id: caseDef.id,
  name: caseDef.name,
  fn: async (driver) => {
    const t = createStepTracker(caseDef.id);
    const page = new OnboardingPage(driver);

    const ready = await safeStep(driver, t, '前置：等待引导页就绪', async () => {
      return page.waitForReady();
    }, screenshotDir);

    if (!ready) return t.result();
    await safeStep(driver, t, '核对引导页入口文案', async () => {
      // 数据层提供当前语言下已确认的入口文案。
      const label = caseDef.expectedLabel;
      if (!label || !await page.isTextVisible(label)) throw new Error('缺少预期入口文案');
      return label;
    }, screenshotDir);

    return t.result();
  },
}));

export async function setup() {
  return { shouldSkip: () => false };
}

export const { run } = createMobileRunner({ testCases, setup });
// connectOptions: { platform: 'ios' } 仅当文件需固定平台时传入

runAsMain(import.meta.url, run);
```

### Page Object 模板（`modules/<module>/pages/<page>.mjs`）

```javascript
import { MobilePage } from '../../../mobile-page.mjs';

/** 文件头注释列出涉及的 testid / 可见文案 */
export class ExamplePage extends MobilePage {
  async waitForReady(opts = {}) {
    await this.waitFor('some-testid', { timeout: opts.timeout ?? 15000 });
    return 'ready';
  }

  async tapEntry() {
    await this.tap('entry-button');       // data-testid → shared/locators
    return 'entry tapped';
  }

  async tapByLabel(label) {
    await this.tapText(label);              // 无 testid 时用可见文案
    return `tapped ${label}`;
  }
}
```

### 关键约束（移动端）

- **`fn(driver)`** 只接收 WDIO driver 一个参数 — Dashboard executor 对 mobile 文件自动走 Appium 会话
- **`safeStep(driver, t, …)`** 来自 `src/tests/mobile/helpers/components.mjs`（不是桌面 `src/tests/helpers/components.mjs`）
- **`createMobileRunner`** 替代 `connectCDP`；CLI 直跑用 `runAsMain(import.meta.url, run)`
- **定位**：Page 内通过 `MobilePage` → `helpers/index.mjs` → `lookupTestId()` 读 `shared/locators/<module>.json`；缺失时抛 `MissingTestIdError`，先补 locator 再写脚本
- **平台**：默认两端复用同一份 `MOBILE-*` 脚本；`MOBILE_TARGET_PLATFORM`（Dashboard 移动端切换器 / env）决定当前跑 Android 还是 iOS；仅平台差异拆 `IOS-*` / `ANDROID-*` 到 `modules/ios|android/<module>/test/`
- **截图目录**：`shared/results/mobile/<module>/`；仅失败步骤自动截图
- **每个 case 独立可跑**：case 内第一步必须是幂等前置（`waitForReady` / 导航 helper），不假设上一 case 留下的 UI 状态
- **不要 disconnect 以外的副作用**：`createMobileRunner` 在 finally 里断开 Appium；桌面 CDP 规则不适用

### 运行

```bash
# 单文件
node src/tests/mobile/modules/onboarding/test/create-wallet.test.mjs

# Dashboard：切换到 Mobile 平台 + 选择 Android/iOS target → 勾选用例执行
curl -s http://localhost:5050/api/mobile-target   # 查看当前 target
```

## Locator 维护流程（严格执行 ⚠️）

testid 三层结构：

| 层级 | 文件 | 是否手编辑 |
|------|------|----------|
| 外部源头 | `OneKeyHQ/app-monorepo` 仓库的 `views/<Module>/testIDs.ts` 等 | ❌（外部）|
| 同步索引 | `shared/generated/app-monorepo-testid-index.json` | ❌（generated，1478 个原始 testid）|
| **真源** ⭐ | `shared/locators/<module>.json`（17 个模块文件）| ✅ 编辑这里 |
| **构建产物** | `shared/ui-semantic-map.json` | ❌ **严禁直接改** |
| 运行时映射 | `shared/ui-map.json` | ✅ 运行时自动更新 |

模块拆分（已有 17 个）：`address-book / browser / defi / discover / discovery / global / hardware / market / network-selector / onboarding / perps / prime / referral / security / settings / swap / wallet`

每个 element 必填字段：
```json
{
  "<module>.<short-name>": {
    "primary": "[data-testid=\"<testid>\"]",
    "source_testid": "<testid>",
    "ui_display_name": "DeFi",     // 可选但强烈推荐：UI 上用户看到的中文/英文名
    "description": "中文描述",
    "page": "<page-key>",          // 如 earn-home / earn-protocol-detail / global-sidebar
    "platform": ["desktop", "web", "ext", "android", "ios"],
    "feature": ["<feature-tag>"],
    "last_verified": "YYYY-MM-DD"
  }
}
```

### Locator 命名规则（key 用 UI 显示名，primary 用 source testid）

**问题背景**：OneKey 部分 UI 名字和 source testid 不一致，例如：

| UI 显示名（用户视角）| source testid（代码视角）|
|------------------|----------------------|
| DeFi | earn |
| 合约 / Perps | perp |
| 浏览器 | discovery |
| 返佣 / 推荐 | referfriends |

**命名规则**：
- locator **key** 用 **UI 显示名**（稳定，跟用户/产品对齐）：`global.sidebar.defi` ✓
- **primary** 字段用 **source testid 真值**（OneKey 代码里实际值）：`[data-testid="earn"]`
- 另加 `ui_display_name` 字段记录 UI 中文/英文名

**禁止行为**：
- ❌ 直接拿 source testid 当 key（如 `global.sidebar.earn`）→ 写脚本时容易混淆「DeFi 入口 = earn」这种不直观映射
- ❌ 把 UI 名硬写到 `primary` 里（UI 名会改、本地化、A/B 测试，testid 才稳定）

**正确流程**：

```bash
# 1. 编辑对应 module 文件
vim shared/locators/defi.json

# 2. 重建（合并所有 module 到 ui-semantic-map.json）
node scripts/build-locator-map.mjs

# 3. （可选）CI 检漂移
node scripts/build-locator-map.mjs --check
```

**严禁行为**：
- ❌ 直接编辑 `shared/ui-semantic-map.json`（是构建产物，下次重建会被覆盖）
- ❌ 在脚本里 hardcode 没登记的 testid（要先入 `shared/locators/<module>.json`）

## Conventions
- **新建 `.test.mjs` 必须导出 `displayName`**（中文名）。Dashboard 侧栏和 Checklist 编辑器会优先用它显示分组名；不写则回退到 `ZH_LABELS` 中央映射，再回退到英文 titleized 并打 console 警告。新增用例时直接在文件顶部写 `export const displayName = '中文名';`，不要回去改中央映射表。
- Test case IDs: `<FEATURE>-<NNN>` (e.g., COSMOS-001) — **仅适用于自动化脚本 `src/tests/**/*.test.mjs` 里的 `testCases[].id`**。手动用例文档（`docs/qa/testcases/cases/**/*.md`）**不使用 ID**，表头固定 4 列 `优先级 / 场景 / 操作步骤 / 预期结果`，详见 `docs/qa/qa-rules.md` §7.3
- **移动端 ID 前缀规范**（强制）：
  | 前缀 | 含义 | 用例文件位置 |
  |------|------|----------|
  | `MOBILE-<MODULE>-<NNN>` | 两端共用的通用流程 | `src/tests/mobile/modules/<module>/test/*.test.mjs` |
  | `ANDROID-<MODULE>-<NNN>` | 仅 Android 特有（指纹、back 键、系统弹窗等） | `src/tests/mobile/modules/android/<module>/test/*.test.mjs` |
  | `IOS-<MODULE>-<NNN>` | 仅 iOS 特有（Face ID、Allow Notification 弹窗等） | `src/tests/mobile/modules/ios/<module>/test/*.test.mjs` |

  每个业务模块目录自包含 POM 三层：`modules/<module>/{test/, data/, pages/}`（详见 **Mobile Test Module Contract**）。`pages/` 只做交互，`test/` 做步骤编排与断言，`data/` 放用例 ID 与参数。iOS/Android 特有用例放 `modules/ios|android/<module>/test/`，可复用通用模块的 `pages/`。基础设施留在 `src/tests/mobile/` 根目录（`helpers/`、`mobile-page.mjs`、`_appium.mjs`、`run-mobile.mjs`）。

  默认走 `MOBILE-*`——除非真的存在平台差异（非共享 testID、非共享业务流），否则不要拆。`MOBILE_TARGET_PLATFORM`（Dashboard 移动端 target 或 env）决定当前会话跑 Android 还是 iOS。
- Result files: `shared/results/<id>.json`
- Selector strategy (current execution path): ui-map primary → fallbacks → JS evaluate emergency
- Selector reference order for new test generation / maintenance: `shared/ui-semantic-map.json` → `shared/generated/app-monorepo-testid-index.json` → `shared/ui-map.json` → runtime exploration
- **ui-map.json 三层选择器格式**：
  ```json
  {
    "perps-search-input": {
      "primary": "[data-testid=\"perps-search-input\"]",
      "fallback": "input[placeholder*=\"搜索\"]",
      "emergency": "document.querySelector('.search-container input')",
      "description": "合约搜索输入框",
      "lastVerified": "2026-03-23"
    }
  }
  ```
  | 层级 | 策略 | 说明 |
  |------|------|------|
  | primary | `data-testid` | 最稳定，首选 |
  | fallback | text/role/placeholder | testid 不可用时 |
  | emergency | JS evaluate | 最后手段，通过 `page.evaluate()` |
- Bug fixes require user approval — only diagnosis + repair proposal
- **自动积累经验（强制 · 不等用户提醒）**：每次发现问题立即按 `docs/qa/rules/qa-workflow-rules.md`「经验检索与回写」查重。已有结论复用，新增证据或纠正结论交给 Knowledge Builder 更新原条，仅独立问题新建编号。
  - **必须触发**的场景：①用户指出脚本/用例有错 ②修复了一个非显而易见的 bug ③发现 DOM 结构与预期不同 ④找到原本 testid/选择器失效的规避方案 ⑤手动操作和自动化行为不一致
  - **触发时机**：修复动作完成的同一轮对话内沉淀，不要堆到最后，不要等用户说「沉淀一下」
  - **验证**：提交前核对本批采用记录与 `git diff shared/knowledge.json`。复用无需改库。改库后执行 `node scripts/lookup-knowledge.mjs --check`，抽查新旧编号和实际场景，避免重新分配已有编号或写入凭据。
- **规则单一源（三写已由软链替代）**：`.claude/CLAUDE.md` 是**唯一真源**（source of truth）。`.cursorrules` 和 `AGENTS.md` 是软链（symlink），指向 `.claude/CLAUDE.md`。
  - **只修改 `.claude/CLAUDE.md`**，`.cursorrules` 和 `AGENTS.md` 会自动同步（通过 symlink 透明跳转）
  - **严禁**：`rm .cursorrules` 或 `rm AGENTS.md` 后写入新内容；任何直接编辑软链目标文件的操作（cat > / echo > / 重定向）
  - **验证同步**：`readlink .cursorrules` 和 `readlink AGENTS.md` 应都返回 `.claude/CLAUDE.md`
  - **Skill 镜像**。同名入口在 `.agents/skills/`、`.claude/skills/` 和 `.cursor/rules/` 保留各自元数据，正文同步。
- **QA 三线闭环流程**。手动用例、API 和 UI 自动化都按 [QA 工作流](docs/qa/rules/qa-workflow-rules.md)查当前线路。按文首「规则写入与索引」归并反馈，复核另外两条线路的影响。

- **提交前 QA 审查**：commit / PR 前自动执行 `/qa-review`（别名 `/onekey-qa-review`，触发词：`审查提交`/`审查用例`/`review 用例`/`检查提交`），检查用例、规则、脚本、Skill 的规范性、一致性和安全性。安全问题硬拦截（不可跳过），其他 block 问题软拦截（可确认跳过）。审查报告保存到 `shared/reports/review-*.md`。Claude Code 加载 `.claude/skills/onekey-qa-review/SKILL.md`；Cursor 加载 `.cursor/rules/onekey-qa-review.mdc`（两份内容保持双写一致）

### 提交内容精简（强制）

- 仓库只保留与用例、实际自动化或其必要维护直接相关的代码、规范和固定测试输入；不复制整份用例生成执行计划，不把计划或样本数量算作脚本覆盖。
- 报告、截图、录像、运行结果、临时快照、缓存和可复制 HTML 仅保存在本地，通过 `.gitignore` 排除。生成、展示和复制仍可进行，交付文件不代表允许将其加入提交。
- 每次 commit / PR 前检查 `git diff --cached --name-status`。已跟踪文件不受 `.gitignore` 影响；发现暂存的新增或修改执行产物时，自动取消该文件的暂存，保留本地文件，且不连带取消同次提交的用例或脚本。用户明确要求的历史产物删除可提交，不因清理而重新生成。
- 断言依赖的固定输入（如二维码、边界数据）属于测试源码，保留明确的忽略例外；正式 Markdown 用例可以提交，可复制 HTML 只在本地交付。无关改动不加入本次提交，例外提交产物须有用户明确要求。

### 自动化交付边界（强制）

- 根据用例生成自动化，默认维护目标平台正式 Runner 可执行的实际操作、前置、业务断言和恢复；“离线补齐”表示先写这些脚本而暂不连设备，不另建执行计划、样本库或产品源码隔离套件代替。缺环境时记录受阻子项，继续完成其余可实现内容。
- 固定输入、独立期望值及必要生成器默认只保留实际回归脚本或其必要辅助测试使用的最小集合，注明消费者路径和断言用途；只验证样本或生成器自身不算业务消费者。未接入数据、完整执行计划、独立源码套件须有用户对此类交付的明确要求。必要的脚本辅助测试仍可添加，数量不计业务覆盖。
- 代码审查中的最小源码实验及回归映射、执行证据只在本地保存。完整边界见 `docs/qa/rules/code-review-and-ui-regression.md`；不因本规则自动删除历史资产。

## Default Workflow（写新用例时必须遵循，不要再问）

### Phase 0 — 写脚本/用例前必读 knowledge + rules（强制 ⚠️ 不能跳过）

生成、补充、修改或 Review 用例与脚本时，先在仓库根目录用 CLI 检索经验和产品规则。包含仅对话交付及复查指定旧用例。

**① 执行坑知识（`shared/knowledge.json`，按 scenario）**：

```bash
# 按功能和平台找场景，再核对现行结论和实际断言
node scripts/lookup-knowledge.mjs --list --keyword Unifold --platform api
node scripts/lookup-knowledge.mjs --scenario api-perps --keyword Unifold

# 按单/多场景查（最常用）
node scripts/lookup-knowledge.mjs --scenario defi-channel-flow
node scripts/lookup-knowledge.mjs --scenario modal-flow,row-with-button

# 其他用法
node scripts/lookup-knowledge.mjs --id K-071
node scripts/lookup-knowledge.mjs --scenario modal-flow --platform desktop --brief
node scripts/lookup-knowledge.mjs --category locator --platform desktop
node scripts/lookup-knowledge.mjs --keyword "modal,confirm,signing"
node scripts/lookup-knowledge.mjs --search "DeFi 持仓"
```

**② 产品规则索引（`docs/qa/rules/` + `docs/qa/requirements/` + `docs/qa/testcases/cases/`，按 module/topic）**：

```bash
# 列出所有模块（含 rules / requirements / testcases 计数）
node scripts/lookup-rules.mjs --list

# 写用例前最常用 — 按模块 + 主题查
node scripts/lookup-rules.mjs --module wallet --topic 多地址
node scripts/lookup-rules.mjs --module swap --topic 自定义接收地址 --excerpt 400

# 只看章节树（不展开内容，先扫一遍知道在哪）
node scripts/lookup-rules.mjs --module wallet --headings

# 只看某一类
node scripts/lookup-rules.mjs --module account --kind rules
node scripts/lookup-rules.mjs --module account --kind requirements
node scripts/lookup-rules.mjs --module account --kind testcases

# 跨模块全文关键词搜（不知道在哪个模块时用）
node scripts/lookup-rules.mjs --keyword "Keyless Wallet,无私钥"
```

**触发条件（必跑 lookup-rules）**：
- 写新用例 / 修改用例 / review 用例前
- 修改 `docs/qa/rules/<module>-rules.md` 前（先看现有章节结构和措辞）
- 用户提到模块名（wallet / swap / account / market / perps / defi / hardware / prime / referral / browser / utility）时
- 不确定某个产品行为是否已有规则定义时（优先查项目文档，不凭印象编）

**常用 scenarios 速查表**：

| 写什么 | 必查 scenarios |
|--------|--------------|
| 手动用例、PR 回归项 | `manual-test-design` |
| Review 用例或脚本 | `qa-review` 及对应生成场景 |
| API 用例 | `api-boundary`，按模块加查 `api-market`、`api-perps`、`api-wallet`、`api-defi`、`api-recent-transfers` 或 `swap-quote-build` |
| 自动化脚本与执行结果 | `execution-results` |
| 授权、签名、提交或拒签 | `submit-transaction`, `hw-software-signing` |
| 经验维护 | `knowledge-maintenance` |
| DeFi 新渠道完整脚本（Pendle/Morpho/Lido/...） | `defi-channel-flow`, `defi-portfolio-manage`, `defi-apy-validation` |
| 任何含 modal 操作（签名/授权/赎回确认） | `modal-flow`, `case-prerequisites` |
| 多 row 列表里点同名按钮（管理/编辑/详情） | `row-with-button` |
| 长列表滚动 + 找列表项 | `long-list-scroll`, `rn-web-scroll-container` |
| 读输入框旁的余额/价格/USD 估值 | `anchor-relative-text` |
| OneKey 模块入口导航 | `onekey-sidebar-nav` |
| Swipe view / 横向 panel tab | `tab-swiper` |
| 链上交易历史延迟轮询 | `tx-async-history` |
| 涉及金额的用例 | `test-amount-strategy` |
| 编辑 testid 映射 | `testid-management` |
| 改 dashboard 代码 | `dashboard-restart` |

规则查询默认排除 Jira 映射中已被替代的历史用例。仅追溯差异时加 `--include-history`，沿替代路径核对现行依据。即使有命中，仍要打开模板和用例明确引用的需求。

若场景未知或未命中，改用 `node scripts/lookup-knowledge.mjs --keyword "<模块>,<测试点>" --brief` 补查。索引异常单列并检查原文件。规则索引未命中时用 `lookup-rules.mjs --keyword` 及目录检索复查。打开适用原文和专项模板。

按 `docs/qa/rules/qa-workflow-rules.md`「经验检索与回写」核对平台和现行依据。每批在报告或回复简记实际采用的编号与作用，未命中或未采用写原因。只查到编号不能算已采用。

**写用例/规则前的源码对齐（强制）**：除 knowledge.json 外，**必须查 OneKey app-monorepo 源码**确认产品实际逻辑：

- 仓库：`https://github.com/OneKeyHQ/app-monorepo/tree/x`（默认 `x` 分支为开发主干）
- 用 `gh api repos/OneKeyHQ/app-monorepo/contents/<path>?ref=x` 取文件，或 `gh pr diff <N> -R OneKeyHQ/app-monorepo --patch` 看 PR 改动
- 重点查看：**条件渲染**（feature gate / 可见性开关）、**平台差异**（`.ios.tsx` / `.android.tsx` / `.tsx`）、**状态持久化**（atom / `useSettingsPersistAtom` 是否跨端同步）、**枚举值**（`E*` 类型定义）
- **同时查 git fix 历史**：`gh search prs --repo OneKeyHQ/app-monorepo --match title "fix" | head -20`，每个 OK-XXXXX 修复都对应一个曾经出问题的边界场景，需转化为用例覆盖
- 用例 / 规则与代码实现冲突时，**优先以产品需求为准**（可主动跟用户确认），不盲目相信代码 ≡ 需求
- **需求为主、代码推导先提案后确认（强制）**：
  - 用户给的需求生成的用例是主体，预期结果用需求口径描述
  - 代码驱动的新增 / 修改场景只先写入独立审查报告，展示旧预期、当前代码事实和具体建议；用户明确确认后才更新原有或新增用例、可复制版、需求 / 业务规则及正式断言。不得以【代码推导】待确认章节提前写入用例库；确认 bug 不等于确认把错误行为写成预期。依据已确认需求生成用例仍按原授权执行，不扩大为其他推导项的确认
  - 规则 / 需求文档中的代码细节放独立的「源码实现参考」小节，不并入需求正文
  - **代码行为与需求不一致 = 疑似 bug**，必须在回复中主动报告（附源码位置 / PR 号），不得写成「需求变更」

**简单口令**：用户明确发起 `审查 <模块>` 时加载 `onekey-code-case-review`；发起 `回归 <模块>` 时加载 `onekey-ui-regression`，如 `审查 perps` / `回归 perps`，忽略模块大小写。Perps 代码审查默认 Desktop / 最新 x；UI 回归支持 `冒烟 <模块>`、`按改动回归 <模块>`、`完整回归 <模块>`。Perps 未指定平台的完整回归采用 Web 共用功能全量 + Desktop TF 差异／关键冒烟，默认直接 AI 交互，脚本维护仅在用户要求时进入；具体分工以 `docs/qa/automation/Perps-执行分组与账户前置.md` 为准。其他模块不套用 Perps 平台默认值。显式范围优先；回归仍须遵守首次平台选择、本批账户与副作用授权，真实交易 / 远端设置 / 资金操作另确认。询问用法、引用示例或修改入口时不启动流程。

**两项独立 QA 流程**：`$onekey-code-case-review` 对比最新分支与用例、交付缺陷和待确认建议，不启动实机；`$onekey-ui-regression` 基于最新已确认用例补脚本、执行实机并维护。A 不自动触发 B；B 发现业务变化同样先提案等确认。详细步骤、报告格式和覆盖率口径见 `docs/qa/rules/code-review-and-ui-regression.md`。Codex / Claude / Cursor 入口按项目 skill 镜像维护。

### 常规录制流程
0. （上面 Phase 0 已做）也读 `shared/ui-semantic-map.json` + `shared/generated/app-monorepo-testid-index.json` 找已知定位
1. 启动 OneKey 桌面端（CDP）
2. 启动录制器 `node src/recorder/listen.mjs`（有 Web 监控 UI http://localhost:3210）
3. 用户在 app 上操作，录制器自动捕获
4. 用户说"录制完了" → 停止录制，列出操作清单让用户确认
5. 确认后 → 生成测试用例 + 必要时更新 ui-semantic-map / ui-map + 写测试脚本
6. **录制或测试中发现新问题**，在本轮按「经验检索与回写」处理，复用或更新经验及相关索引。
- 正确流程：**查规则和经验 → 录制 → 更新用例及脚本 → 复用或修订经验并验证**

### 连续录制多个用例的注意事项
- 录完一个用例后，在 Monitor UI (http://localhost:3210) 点 **"New Session"** 清空步骤再录下一个
- 如果 CDP 断连，点 **"Reconnect"** 而不是重启录制器进程
- 不需要每次都重启 `listen.mjs`，录制器支持断线自动重连

## Quick Commands（触发指令 — 必须自动执行，不要反问）

以下指令被识别到时，**必须立即按步骤自动执行**，不要询问用户「是否要启动 CDP」、「是否要打开录制器」或「是否要启动 Dashboard」。

### 0. `开始测试` / `开始冒烟` / `smoke test` / `测试这个流程`

**角色**：Manual Smoke Tester — 按用户给的描述直接执行 OneKey 手工冒烟，不要求先脚本化。

适用场景：高频回归、跨模块验证、新需求快速验收。用户输入可以是 `@<用例文件>`、一句话、一段话、临时步骤、截图补充说明；**不要求**先整理成仓库用例或自动化脚本。

1. **询问测试平台**（见上方"测试平台选择规则"，每次会话首次需要连接 OneKey 时必须询问）
2. **根据选择的平台确保 CDP 就绪**（见上方 CDP 自动化）
3. 按用户提供的描述直接在对应 OneKey 实例执行测试；如信息不足以继续，只补问当前阻塞所需的最小信息
4. 结果输出固定为：**通过项 / 失败项 / 阻塞项**
5. **截图证据**：每个失败项和阻塞项必须附截图；关键通过项按需要补截图，便于回归留痕
6. 当前轮次以完成手工冒烟为第一优先；是否沉淀为脚本、用例或 checklist，可在执行完成后再建议，**不得阻塞当前测试**

### 1. `qatest` / `开始执行` / `开始执行用例` / `打开执行面板`

**角色**：QATest — 一键准备执行环境并引导执行。

1. **询问测试平台**（见上方"测试平台选择规则"，每次会话首次必须询问）
2. **根据选择的平台确保 CDP 就绪**（见上方 CDP 自动化）
3. **启动 Dashboard 执行面板（端口 5050）**：
   ```bash
   curl -s http://localhost:5050/api/status
   # 如果没运行，启动：
   npm run dashboard &
   ```
4. 输出引导：`http://localhost:5050` 勾选用例执行
5. 如果用户指定了用例 ID（如 `qatest SEARCH-001 SEARCH-002`），提示优先勾选
6. 结果查看：`shared/results/<TEST-ID>.json`

### 2. `@<用例文件> 开始录制` / `录制` / `record` / `开始录制`

**角色**：Recorder — CDP 录制器。以下两种录制入口仅用于支持录制的桌面环境。移动端按 §10 走 Appium，Android 已有的操作清单或录制资料可按 `onekey-record-to-test` 转换。

1. 如有 @ 引用用例文件，读取文件提取测试场景和操作步骤
2. **确保 OneKey CDP 就绪**
3. 启动录制器：
   ```bash
   nohup node src/recorder/listen.mjs > /tmp/recorder.log 2>&1 &
   ```
   监控 UI: http://localhost:3210
4. 输出引导：需要录制的场景/步骤清单，提示用户操作完成后说「录制完了」

**连续录制**：录完一个用例后 Monitor UI 点 **"New Session"**。CDP 断连时点 **"Reconnect"**，不需要重启 `listen.mjs`。

### 3. `@<用例文件> /onekey-record-from-file` / `发文件开始录制` / `用例开始录制`

**角色**：Record From File — 读取用例文件 → 重编排场景 → 引导录制。

> ⚠️ **Phase 1~4 顺序执行，不可跳过任何阶段。**

#### Phase 1: 读取用例与场景重编排

1.1 **强制前置读取**（不可跳过）：
- `shared/knowledge.json` — 避免重复踩坑
- `shared/ui-semantic-map.json` — 复用已有选择器
- `shared/generated/app-monorepo-testid-index.json` — 参考已知 testid

1.2 读取 @ 引用的用例文件，提取所有可录制场景

1.3 **场景重编排**（intent-only）：每个场景 = 一段连续用户操作流（操作连贯、前置条件相同、UI 上下文不切换的才可合并）。为每个场景生成 ID (`MODULE-FEATURE-NNN`) + 前置条件 + 录制步骤（只写行为意图，不写 selector）+ 关键验证点

1.4 **覆盖检查与补充建议**（强制输出）：
| 输出项 | 说明 |
|--------|------|
| 覆盖映射表 | 用例文档每条要求 → 归属场景/步骤/验证点 |
| 不稳定/难自动化点 | 保留原断言和未覆盖原因，标出需要人工核验的项目 |
| 数据建议 | 需要特定数据才能覆盖的点，给出可复用输入集 |
| **参数化覆盖清单（强制）** | 同一场景若有多个等价输入参数，必须输出 `params` 列表并标明覆盖的测试点 |

1.5 展示编排结果，等待用户确认后才进入 Phase 2

#### Phase 2: 启动环境（CDP + Recorder）
CDP 自动化 + 录制器启动（监控 UI `http://localhost:3210`）

#### Phase 3: 逐场景引导录制
对每个场景循环：告知场景 + 步骤 → 用户完成说「录完了」→ 读取 `shared/results/recording/steps.json` → 进入 Phase 4

#### Phase 4: 操作清单确认（不可跳过 ⚠️）

**强制列出所有录制步骤**，等用户确认：
```
| # | 类型 | 元素 | 内容 | selector |
|---|------|------|------|----------|
```
反馈处理：确认 → 下一场景 / 脚本生成；删步骤/改顺序/补充 → 更新清单重新展示。

#### 录制结束自动更新（强制 ⚠️）
1. 更新 `shared/locators/<module>.json` 真源（**严禁直接改 `ui-semantic-map.json` 构建产物**，详见「locator 维护流程」一节），跑 `node scripts/build-locator-map.mjs` 重建
2. 由 Knowledge Builder 查重，按需更新 `shared/knowledge.json` 与索引。
3. 生成脚本：读对应用例文档 → 逐条对照「预期结果」断言 → 脚本头部含覆盖映射表 → `createStepTracker` + `safeStep` 模式 → 参数化数据在脚本顶部定义

#### Phase 5: CDP 实探验证（已授权桌面实机回放）

只有获准实机执行时才探测目标。只做离线生成或维护时，检查结构、预期映射和可用的隔离反例，标明「实机未执行」与待验清单。不得自动启动设备或把离线通过写成回放通过。

1. **确认页面**。按已确认的平台接入，核对目标页面、账户和当前操作。不要默认取第一个上下文或标签页，不关闭用户浏览器。
2. **核实名实一致**。对照 `shared/locators/`、源码 testid 索引与现场元素。定位当前活动区域内唯一可见、未遮挡的候选，排除隐藏副本和屏外面板。见 K-134、K-274。
3. **确认可交互**。对已定位的按钮可用 Playwright 的 `await locator.click({ trial: true, timeout: 3000 })` 检查可操作性，不派发正式点击。非零矩形、固定坐标或探测通过都不证明业务动作成功。
4. **验证滚动容器**。在真实可滚动祖先内定位目标，核对活动面板、滚动进度和目标行。见 K-610 与 Lista 的 `findScrollContainerJS`。
5. **验证读值与断言**。按每个输入核对当前页面与数据归属、值、状态及副作用。仅当用例明确预期为空时才接受目标空态。断言不符合时，区分环境、脚本和产品差异，按授权处理并复核，保留未验证的范围。

#### 录制结束与回放结论

- 录制完成需核对本次会话和完整动作，逐项脱敏展示并获确认后才能据此生成脚本。
- 回放通过需按确认清单执行，核实关键定位、参数、断言和恢复。仅跑入口几个动作只能报告相应部分。

### 4. `录制完了` / `停止录制` / `录完了` / `recording done`

1. 停止录制进程（通过保存的 PID）
2. 读取 `shared/results/recording/steps.json`
3. **列出所有操作清单**（强制，不可跳过），用户反馈：
   - 确认 → 进入生成测试阶段
   - 删步骤 / 改顺序 / 补充 → 更新清单重新展示
4. 确认后：
   - 先读取对应测试用例文档（`docs/qa/testcases/cases/<module>/`）
   - 逐条对照用例文档「预期结果」编写断言（不允许软断言）
   - 生成 `.test.mjs` 脚本（头部含覆盖映射表）
   - 更新 `shared/ui-map.json` + `shared/test_cases.json`

### 5. `跑测试` / `执行用例` / `回归测试` / `@<文件> 执行测试` / `run test`

**角色**：QA Director — 测试总调度。

1. 确保 OneKey CDP 就绪
2. 确保 Dashboard 运行（端口 5050），没运行则启动
3. 前置条件检查（如脚本有 `runPreconditions()`）
4. 执行（三种方式按优先级）：
   - Dashboard API：`curl -X POST http://localhost:5050/api/run -H 'Content-Type: application/json' -d '{"cases": ["ID1"]}'`
   - CLI Runner：`node src/tests/run.mjs <module>`
   - 单文件：`node src/tests/<platform>/<module>/<name>.test.mjs`（移动端见 Mobile Test Module Contract）
5. 汇总结果（PASS/FAIL/SKIP + 通过率 + 总耗时）
6. 失败自动诊断（见 QA Manager 规则）

### 6. `设计用例` / `写用例` / `修改用例` / `补充用例` / `新增测试` / `@<需求文档> 生成用例`

**角色**：Test Designer — 生成或维护手动用例；明确要求自动化时再进入脚本流程。

1. 读取需求、执行知识、通用规范及模块规则，对齐 app-monorepo 源码。先按 `docs/qa/qa-rules.md` §4.1 与 §7.2.1 核实适用边界、同类模板和已有场景，再起草。已知 Bug 按修复后的预期写
2. 手动用例使用「优先级 / 场景 / 操作步骤 / 预期结果」四列，不分配 Test ID；仅自动化脚本使用 `FEATURE-NNN`
3. 分析前置条件，去重并检查平台范围，保存到 `docs/qa/testcases/cases/<模块目录>/`
4. 默认只交付 Markdown，不生成或维护可复制 HTML；仅用户明确要求时生成本地可复制版并验证内容、表格与真实换行
5. 按 `docs/qa/rules/jira-test-sync-rules.md` 询问是否同步 Jira；同意后按共享映射更新，无映射则询问编号或确认创建，拒绝则不写入
6. 仅明确要求录制或执行自动化时，进入对应平台连接与脚本流程

### 7. `诊断失败` / `分析结果` / `为什么失败`

**角色**：QA Manager — 只诊断不改代码。

1. 读取 `shared/results/*.json` 中的失败用例
2. 根因分类（5 类，见 QA Director 失败路由逻辑）
3. 输出诊断到 `shared/diagnosis.json`
4. 可选：通过 CDP 实时探测 DOM 对比预期 vs 实际
5. **只诊断，不改代码，不改 ui-map**

### 8. `更新选择器` / `修复选择器` / `update ui-map`

**角色**：Knowledge Builder — 唯一的知识写入者。

1. 读取 `shared/diagnosis.json` 获取失败选择器
2. 通过 CDP 探测当前 DOM，找到正确选择器
3. 更新 `shared/ui-map.json`（三层策略，见上方 Conventions）
4. 如测试脚本硬编码了选择器，同步更新脚本
5. 验证：用新选择器在 CDP 中确认匹配

### 9. `生成报告` / `测试报告` / `quality report`

**角色**：Reporter — 测试报告生成 + 趋势分析。

1. 读取 `shared/results/*.json` 所有结果
2. 生成汇总到 `shared/reports/report-<YYYY-MM-DD>.md`（概要 + 详细表 + 失败分析 + 截图路径）
3. 趋势分析：对比多次运行，关注通过率下降 / 耗时增加 / 新增跳过
4. **只读结果，不改测试代码**

### 10. 移动端测试（Appium / WDIO）

> 旧的 Midscene Android 录制器已随 PR #68 移除，移动端使用上方 Mobile Test Module Contract 的 Appium POM 流程。

**前置条件**：
- Android：设备已 USB 连接（`adb devices` 可见）；`ANDROID_HOME` 未设置时自动回退到 `~/Library/Android/sdk`
- iOS：模拟器/真机可用，`.env` 配置对应 `IOS_*` 变量
- `.env` 配置 Appium 参数：`APPIUM_PLATFORMNAME` / `APPIUM_DEVICENAME` / `APPIUM_APP` / `APPIUM_PORT`（默认 4728）

**执行方式**：
1. 用例位于 `src/tests/mobile/modules/`。两端共用 `MOBILE-*`，平台特有的在 `modules/android/`、`modules/ios/`，见「移动端 ID 前缀规范」。
2. 会话入口 `src/tests/mobile/_appium.mjs` 按需自启 Appium server 并返回 WDIO driver，测试结束自动回收
3. 运行：单文件直跑 `node src/tests/mobile/modules/<module>/test/<name>.test.mjs`（`src/tests/run.mjs` 只扫描 desktop CDP 用例，不含 mobile）
4. `MOBILE_TARGET_PLATFORM` 环境变量决定当前会话跑 Android 还是 iOS，同一份 `MOBILE-*` 用例两端复用

## 参数化覆盖规则（生成测试脚本时强制）

同一场景存在多个等价输入参数时（搜索 BTC/ETH/SOL、异常输入、特殊字符），**必须参数化并展开覆盖**：

1. 为每个场景列出 `params` 数组，说明每个参数的覆盖目的
2. 输出覆盖矩阵：用例要求 → 场景 + 参数 + 断言口径
3. 脚本循环执行参数集，复用稳定定位点
4. 不同结果、权限、副作用和恢复路径必须独立断言。按下方用例粒度规则编排，不能用同一 UI 分支推断参数等价。

## 录制与回放一致性检查

1. **Strict Replay**：空录制不回写。保留防重、取消与重试的动作次数及顺序，核实原断言和依赖完整。脚本必须按用户确认的录制清单顺序执行（允许补充不可录制的动作，但不允许替换/跳过已确认的动作）
2. **定位收敛**：每个关键动作必须落到可稳定定位的实现（`data-testid` 优先 → `role/text` → `JS evaluate`）
3. **可重复执行**。按 Phase 5 区分录制资料、离线检查和已授权的实机回放。

## Recording Rules（严格执行）
- **录制脚本后，必须将所有点击操作按顺序列出**，交给用户确认顺序是否正确、是否有遗漏。
- 未经用户确认的录制结果，不得直接用于生成测试用例或更新 ui-map。
- 列出格式示例：
  ```
  录制步骤确认：
  1. 点击 [元素描述] — selector: ...
  2. 点击 [元素描述] — selector: ...
  3. 输入 [内容] 到 [元素描述] — selector: ...
  ...
  请确认以上步骤顺序和完整性。
  ```

## Test Script Rules（严格执行）

以下桌面脚本结构、CDP 与定位要求用于 Desktop / Web / Extension。移动端按上方 Appium 契约，统一遵守覆盖、断言、脱敏和真实结果要求。

### 1:1 用例对照（最重要的规则）
- **生成脚本前必须先读取对应的测试用例文档**（`docs/qa/testcases/cases/<module>/`），逐条对照"预期结果"列编写断言
- **生成 Swap 用例前必须先读取** `docs/qa/rules/swap-network-features.md`，其中代币合约地址与账户地址为唯一维护来源（source of truth）
- **禁止使用笼统的软断言**，如 `assertHasSomeTableLikeContent(page)`（只检查"有东西"）。必须验证具体内容：
  - 用例要求"显示价格" → 断言找到价格元素且格式正确（如 `$1,234.56` 或 `¥1,234.56`）
  - 用例要求"地址格式 0x1234...abcd" → 断言正则匹配 `/^0x[\da-f]{4,6}\.{3}[\da-f]{4}$/i`
  - 用例要求"收藏后数量+1" → 断言 `afterCount === beforeCount + 1`，而非 `afterCount !== beforeCount`
  - 用例要求"状态同步" → 在所有指定入口点验证状态一致，不能只查一个
- **每个断言必须有明确的 passed/failed 判定**，不允许"软校验"（如 `skip: no stable clickable row detected` 就标 passed）

### 用例粒度规则（严格执行）
- **一个 testCase 对应用例文档的一个大标题（一级编号）**，不要把每个测试点拆成独立用例
- 例如用例文档有 8 个大标题（1. 默认指标 / 2. 指标管理 / 3. 画图工具 / ...），脚本就生成 **8 个 testCase**，不是 31 个
- 每个 testCase 内部用多个 `safeStep` / `_ssStep` 覆盖该标题下的所有子测试点
- 无法自动化的子测试点在 testCase 内部标记 `t.skip(name, '具体原因')`，不要拆成独立的 SKIP 用例
- ID 编号以文档大标题顺序为准：`<MODULE>-<FEATURE>-001` 到 `<MODULE>-<FEATURE>-00N`

### 用例编排与序号映射（录制前必须输出）
读取用例文档后，先输出 **编排计划** 再引导录制：

1. **列出所有用例序号和测试点**（从用例文档提取）
2. **分析哪些用例可以合并为一段连续录制流**（操作连贯、前置条件相同、UI 上下文不切换的用例才可合并）
3. **输出编排结果**，格式如下：
   ```
   用例编排计划（共 10 个用例 → 6 段录制流）：

   录制 1 → 用例 #1「打开 Market 页面」
     测试点：页面加载、Tab 默认选中、列表展示

   录制 2 → 用例 #2+#3+#4「搜索功能」（合并原因：连续搜索操作，无需切换页面）
     #2 测试点：输入 BTC → 显示结果、价格格式、地址格式
     #3 测试点：模糊搜索 bt → 匹配结果包含 BTC
     #4 测试点：清空搜索 → 恢复默认列表

   录制 3 → 用例 #5「异常输入」
     测试点：空字符串、特殊字符、超长输入 → 各自预期行为

   录制 4 → 用例 #6+#7+#8「收藏功能」（合并原因：收藏→验证→取消收藏是连续流程）
     #6 测试点：点击收藏 → 数量+1、星标高亮
     #7 测试点：切换到自选列表 → 验证已收藏 Token 出现
     #8 测试点：取消收藏 → 数量-1、自选列表移除

   录制 5 → 用例 #9「列表滚动加载」
     测试点：滚动到底部 → 加载更多、无重复

   录制 6 → 用例 #10「跨入口状态同步」
     测试点：在搜索/自选/详情/钱包首页验证收藏状态一致

   请确认编排方案，确认后开始逐段录制。
   ```
4. **用户确认编排后**，按录制段逐个引导录制
5. **生成脚本时**，每个 testCase 的 id 和 name 必须对应用例文档的原始序号：
   ```javascript
   // 覆盖映射：
   // 录制 2 → 用例 #2+#3+#4「搜索功能」
   //   #2 "输入 BTC 显示结果" → L45 searchAndAssertResult('BTC')
   //   #3 "模糊搜索 bt" → L52 searchAndAssertResult('bt')
   //   #4 "清空搜索恢复默认" → L58 clearAndAssertDefault()
   {
     id: 'MARKET-SEARCH-002',  // 以合并组的第一个用例编号命名
     name: '搜索功能（用例 #2+#3+#4）',
     covers: ['#2 精确搜索', '#3 模糊搜索', '#4 清空恢复'],
     fn: async (page) => { ... }
   }
   ```

### 断言编写标准
- **字段级验证**：不是"页面有内容"就行，要验证具体字段（名称、价格、数量、格式）
- **数值变化验证**：用精确的 delta 比较（`=== before + 1`），不用模糊比较（`!== before`）
- **跨入口状态验证**：用例要求"多入口状态同步"时，必须导航到每个入口逐一验证
- **边界场景验证**：用例文档中的异常输入（空字符串、特殊字符、超长字符串）必须逐个测试并验证具体行为，不是"不报错就行"
- **空状态判定**：按本次输入和已确认的前置区分空态、加载和失败。只有预期为空且本次加载结束时，空态提示才可作为通过依据。缺少必需样本时说明阻塞，已知应有结果却返回空列表则判失败。

### 脚本结构规则
- **脚本必须连贯执行**：一个用例对应录制中的一段连贯操作流程，不得把连续动作拆成多个孤立用例
- **fn(page) 签名兼容**：所有 testCases 的 fn 只接收 `page` 一个参数（dashboard executor 兼容），前置条件用模块级缓存 `_preReport`
- **setup() 包含前置条件检查**：前置条件在 `setup(page)` 中运行并缓存，不在每个 fn 中重复运行
- **每个 case 必须能独立跑（强制 ⚠️）**：Dashboard 允许用户任意勾选子集（如只勾 005 + 006，跳过 001~004）。**每个 case 开头必须有 `Step 0: 前置` 步骤**调用幂等导航 helper 确保 UI 状态符合假设；不能假设上一个 case 留下了正确页面状态。导航 helper 必须幂等：检查 URL/元素，已经在目标页就直接返回，避免重复点击。状态依赖（如输入框已填值）也必须检查 → 没有就构造。详见 K-071。
- **截图只在失败时**：正常通过的步骤不截图，截图会严重拖慢执行速度
- **Token 正则需兼容数字**：代币名可能包含数字（如 XYZ100），正则用 `/^[A-Z][A-Z0-9]{1,9}$/`
- **DOM 选择器要限定区域**：顶部行情栏的选择器必须加 `r.y < 100` 位置过滤
- **关闭弹层后验证返回位置**。核实当前可见、未遮挡的目标层和返回或关闭控件，操作一次后有界等待该层退出、预期页面恢复。区分隐藏副本、下层弹窗和仍待确认的交易，禁止连续盲点或为清场确认交易。详见 K-134、K-611、K-612。

### Dashboard 实时日志规则（强制执行）
> 所有用例必须在 Dashboard 执行面板中显示实时步骤日志。QA 能及时看到每步的执行状态和报错，不用等整个用例跑完。

1. **必须使用 `createStepTracker` + `safeStep`**
   - 每个 testCase 的 `fn(page)` 必须用 `createStepTracker(testId)` 创建步骤跟踪器
   - 每个操作步骤用 `safeStep(page, t, '步骤名', async () => { ... }, SCREENSHOT_DIR)` 包裹
   - `fn` 最后必须 `return t.result()` 返回步骤结果
   - **禁止**使用自定义 `addStep()` 或直接 `console.log` 替代

2. **步骤粒度要求**
   - 每个有意义的操作（打开页面、输入搜索、点击按钮、验证结果）都必须是一个独立 step
   - step 名称简洁描述做了什么（如 `搜索 BTC 有结果`、`点击收藏按钮`、`验证价格格式`）
   - step detail 包含关键数据（如 `3 results`、`price=$1,234.56`、`navigated`）

3. **错误和跳过必须有 detail**
   - `t.add(name, 'failed', error.message)` — 失败步骤必须带错误信息
   - `t.add(name, 'skipped', '原因')` — 跳过步骤必须说明原因
   - **禁止**空 detail 的 failed/skipped 步骤

4. **标准模板**（新用例必须遵循）
   ```javascript
   import { createStepTracker, safeStep } from '../../helpers/components.mjs';

   async function testXxx001(page) {
     const t = createStepTracker('XXX-001');
     await safeStep(page, t, '步骤 1 描述', async () => {
       // ... 操作代码
       return '可选的 detail 信息';
     }, SCREENSHOT_DIR);
     await safeStep(page, t, '步骤 2 描述', async () => {
       // ... 断言代码
       return `found ${count} items`;
     }, SCREENSHOT_DIR);
     return t.result();
   }
   ```

5. **日志机制**
   - `t.add()` 输出 `[OK|FAIL|SKIP] name — detail` 被 executor 实时拦截 → SSE 推送到 Dashboard
   - 普通 `console.log` 也会实时显示在日志面板中
   - **只要用了 `createStepTracker` 就自动有实时日志**，无需额外配置

### 弹窗/Modal 交互规则（严格执行）
> 来源：Market 搜索脚本三大 bug 的复盘总结。

1. **区分"触发元素"与"弹窗内元素"**
   - OneKey 中很多交互是：点击头部/侧栏元素 → 弹出 `APP-Modal-Screen` 弹窗 → 弹窗内有独立的输入框/按钮。
   - **严禁**对同一个触发元素反复点击来"刷新"弹窗。打开弹窗后，后续所有操作必须定位到弹窗**内部**的元素。
   - 获准连接实机时先用 CDP 探测弹窗结构，离线生成时注明待实测：`document.querySelector('[data-testid="APP-Modal-Screen"]')` 是否存在、内部有哪些可交互元素。

2. **输入方式：必须用 `locator.pressSequentially()`**
   - OneKey 基于 React，`nativeInputValueSetter` + `dispatchEvent` **无法触发 React 搜索/过滤**。
   - `page.keyboard.type()` 在 CDP 连接的 Electron 应用中也可能不生效。
   - **唯一可靠方式**：`locator.pressSequentially(value, { delay: 30~80 })`，通过 Playwright locator 逐字符分发真实按键事件。
   - 清空输入框用 `input.select()` + `Backspace`，**禁止用 `Meta+a`**（会触发 Electron 全局快捷键）。

3. **异步结果必须轮询等待**
   - 搜索/过滤结果通过 API 异步返回，固定 `sleep()` 不可靠。
   - **限时轮询本次查询的可判定结果**。核对查询词、账户或网络、加载终态及目标内容。任意价格、旧结果或空态提示不能证明本次查询通过。
   - 首次打开弹窗（冷启动）可能需要更长时间加载热门数据，重试次数不能太少。

4. **弹窗 backdrop 会拦截外部点击**
   - `APP-Modal-Screen` 打开时，`app-modal-stacks-backdrop` 覆盖全屏，拦截所有弹窗外的点击。
   - 如果需要操作弹窗外的元素（如列表页的收藏按钮），**必须先关闭弹窗**，或者用 `page.evaluate()` 在弹窗内部查找等价元素并通过 JS 点击。

5. **通知抽屉清理禁止点击通知入口**
   - 通用 overlay/modal 清理逻辑可以关闭已经打开的通知抽屉，但**禁止**点击右上角通知入口（`header-right-notification`）来切换通知抽屉状态。
   - 关闭已打开的通知抽屉只能使用 `Escape`、点击抽屉外主内容区域，或其它不触发通知入口的关闭方式。
   - 只有明确测试通知模块/通知入口本身的用例，才允许点击 `header-right-notification`；其它模块脚本不得因为清理弹窗、解除遮挡、初始化页面而点击它。

6. **Dashboard 热更新**
   - **接口用例**。`src/tests/api/` 下的已登记用例变更按[本地每日巡检](docs/qa/rules/qa-workflow-rules.md#本地每日巡检)在面板空闲时自动同步，无需为此重启服务。变更面板服务代码时仍需重启该服务。
   - **UI 脚本**。Dashboard (`src/dashboard/server.ts`) 使用 ESM `import()` 动态加载测试模块，Node.js 会缓存模块。
   - **修改 UI 测试脚本后必须重启 Dashboard**（`pkill -f "tsx src/dashboard"` 然后重新启动），否则执行的还是旧代码。
   - **每次启动 Dashboard 前必须先杀旧进程**：无论 5050 端口是否有响应，都先执行 `pkill -f "tsx src/dashboard"`，等待 1~2 秒后再启动新实例。旧进程可能残留上次的执行状态（running/卡住），导致新执行无法正常启动。

### 公共组件自动提取规则（严格执行）
> 来源：组件库建设和 Perps 图表录制过程中的经验总结。

1. **录制/写脚本时发现重复定位逻辑 → 自动提取到公共库**
   - 同一个元素定位代码出现在 2 个以上文件中 → 提取到 `components.mjs` 或对应的 Page Object
   - 不需要询问用户，直接提取并更新调用方
   - 提取后同步更新 `shared/ui-map.json`（如果是新元素）

2. **新发现的通用元素 → 自动加入 `ui-map.json` + `components.mjs`**
   - 录制过程中发现的可复用元素（侧栏 tab、弹窗按钮、设置开关等），直接加入 ui-map
   - 对应的操作函数加入 `components.mjs` 或 Page Object
   - 更新 `SIDEBAR_TAB_MAP` 等映射表

3. **TMPopover-ScrollView 必须遍历所有实例**
   - 页面有 8+ 个 TMPopover-ScrollView，`querySelector` 只返回第一个（隐藏的）
   - **必须** `querySelectorAll` 遍历找 `getBoundingClientRect().width > 0` 的
   - 公共方法：`isPopoverVisible(page)`、`dismissPopover(page)`、`FIND_VISIBLE_POPOVER_JS`

### 元素定位策略选择规则（严格执行）
> 根据元素所在的渲染层选择不同的定位和断言策略，避免卡住。

#### 策略决策树：
```
元素在哪里？
├── 主页面 DOM（有 data-testid 或文本）
│   → 用 registry.resolve() 或 page.locator()
│   → 断言：直接读 DOM 属性/文本
│
├── Electron <webview> 内（如 TradingView 图表）
│   → 用 page.evaluate → wv.executeJavaScript → iframe.contentDocument
│   → 封装为 tvEval(page, jsCode) helper
│   → DOM 可读元素（指标标签、按钮）：直接读文本
│   → Canvas 渲染内容（K线、持仓线、买卖点）：用 canvas hash 对比
│
├── TMPopover-ScrollView 弹窗
│   → 必须 querySelectorAll 遍历找可见的（width > 0）
│   → 弹窗内的 toggle 开关：读 data-state="checked"|"unchecked"
│
├── 被 overlay 拦截的按钮
│   → 先 dismissOverlays(page) / dismissPopover(page)
│   → 或用 clickWithPointerEvents(page, selector)
│   → 或用 page.evaluate 内部 JS click
│
└── 无法通过 DOM/Canvas 断言的内容
    → 标记 SKIP + 原因，不要硬编码假断言
```

#### Canvas Hash 断言规则（用于 TV 图表等 canvas 渲染内容）：
- **适用场景**：买卖点标记、持仓线/挂单线/爆仓线、画图工具绑制的图形——这些在 canvas 上渲染，DOM 不可见
- **方法**：`canvas.getContext('2d').getImageData()` 取像素数据计算 hash，开关前后对比
- **必须取 FULL canvas 尺寸**（`c.width, c.height`），不能只取 200x200 区域——持仓线可能在图表中下部
- **步长**：用 `step=100` 遍历避免 `executeJavaScript` 超时
- **等待时间**：toggle 后等 4 秒让 canvas 完成重绘
- **容错**：hash 不变可能表示当前账户无相关数据（无持仓/无交易历史），标记为 info 而非 fail

#### Webview 穿透规则（TradingView 图表）：
- Perps/Market 的 TV 图表是 Electron `<webview>`，不在 `page.frames()` 中
- 访问路径：`page.evaluate → wv.executeJavaScript → iframe.contentDocument`
- **executeJavaScript 内的代码不能太复杂**，否则会报 "Script failed to execute"，拆分为多次简单调用
- 录制器（listen.mjs）**无法捕获 webview 内部事件**，TV 图表内的操作需要用脚本直接操作
- 时间周期列表**动态获取**，不硬编码

#### 账户切换规则：
- 账户选择器（AccountSelectorTriggerBase）只在**钱包页**可见，操作前先 `clickSidebarTab(page, 'Wallet')`
- 搜索框被 overlay 拦截，用 `page.evaluate` 内部 `nativeInputValueSetter` 输入
- 搜索**只在当前选中的钱包类型内**生效，切换观察钱包需先点击「观察钱包」tab
- 公共方法：`switchToAccount(page, 'hl-99', '观察钱包')`

#### 转账 submit / LN 支付规则：
- 所有网络的转账脚本进入真实 `submit` 流程后，如果遇到钱包密码弹窗，必须自动读取钱包密码变量并输入后继续流程。
- 钱包密码读取优先级：`shared/runtime-config.json` 的 `walletPassword` > 环境变量 `WALLET_PASSWORD` > 默认 `1234567890-=`。
- 获得本批账户、金额与操作授权后，桌面端转账正向实机用例必须进入真实 `submit` / 广播流程，包括 `Max` 金额和 Lightning Network / LN；提交前必须在预览页校验接收地址是钱包内目标账户地址。
- 提交后必须按链/交易类型校验历史记录，不能复用单一字段集：LN 至少校验金额/类型/状态；普通链至少校验币种/类型/状态/接收方；有 hash 展示的链必须校验 hash；Stellar / TON 等带 memo/comment 的用例必须按链校验历史里的 memo/comment。
- 转账脚本不得硬编码钱包名或账户名。发送/接收账户必须从 `shared/runtime-config.json` 的 `walletAccounts.primary/secondary` 读取；脚本里的 `piggy`/`vault` 只能作为 primary/secondary 的角色别名。
- 负向用例（非法金额、格式错误、激活边界等）不广播，只校验 UI 拦截。

## Task Status Flow
pending → in_progress → completed | failed | blocked

## Result File Format

`shared/results/<TEST-ID>.json`:
```json
{
  "testId": "ADDR-ADD-001",
  "status": "passed",
  "duration": 12345,
  "steps": [{ "name": "...", "status": "passed", "detail": "..." }],
  "errors": [],
  "timestamp": "2026-04-14T05:30:00Z"
}
```

## CLI Runner & Dashboard API

```bash
# CLI Runner
node src/tests/run.mjs                    # 列出所有可用测试
node src/tests/run.mjs perps              # 运行整个模块
node src/tests/run.mjs settings/language  # 运行子路径
node src/tests/desktop/utility/address-book-add.test.mjs           # 单文件
node src/tests/desktop/utility/address-book-add.test.mjs ADDR-ADD-003  # 单用例
node src/tests/mobile/modules/onboarding/test/create-wallet.test.mjs   # Mobile POM 单文件

# Dashboard API
curl -s http://localhost:5050/api/status
curl -X POST http://localhost:5050/api/run \
  -H 'Content-Type: application/json' \
  -d '{"cases": ["ADDR-ADD-001", "ADDR-VALID-001"]}'
```

## QA Director 失败路由逻辑

| 根因分类 | 特征 | 路由到 | 处理方式 |
|---------|------|--------|---------|
| `selector_stale` | Element not found, selector timeout | Knowledge Builder | 更新 `ui-map.json` |
| `data_missing` | 余额为 0, Token 未添加 | Knowledge Builder | 更新 `preconditions.json` |
| `assertion_logic` | Expected X got Y, 正则不匹配 | 用户 | 提供修改建议（不自己改） |
| `environment` | ECONNREFUSED, Browser closed | 自动 | 重启 OneKey |
| `timing` | 间歇性失败, 加载中点击 | 用户 | 建议加 wait/轮询 |

## Reporter 格式规则

- 耗时格式：`MM:SS`（如 `3:45` = 3 分 45 秒）
- 通过率保留一位小数（如 `80.0%`）
- 失败用例必须附带错误信息摘要和截图路径
- 同一天多次运行覆盖同一报告文件
- 历史报告仅本地保存，不纳入仓库上传；用户明确要求清理时可以删除。

## QA 工具链扩展（手动 QA 线 / API 自动化线）

除 OneKey UI 自动化（本文档主体）外，项目还包含另外两条 QA 线的规则。任何 agent 在对应场景下必须遵守。

### 总则
- 生成任何测试用例前，必须以项目内规则文档为唯一事实来源（source of truth），禁止要求用户重复粘贴规则。
- 生成用例前**必须读取**：
  - `docs/qa/qa-rules.md`：测试用例输出规范、去重合并规则、通用维度、模块垂直映射
  - `docs/qa/rules/transfer-chain-rules.md`：转账链规则（生成转账用例必读）
  - `docs/qa/rules/swap-network-features.md`：Swap 网络特性与地址基线（生成 Swap 用例必读；代币合约地址与账户地址以该文档为准）
  - `docs/qa/requirements/`：需求文档目录（生成用例前必读对应文档）

### 需求文档规范
- **命名**：`<模块>-<功能名>.md`
- **整合**：同模块同功能的需求整合到同一文件，追加变更记录
- **版本**：App 版本（如 5.20.0），未确定则留空
- **测试端**：默认全端，仅部分端时注明
- **更新规则**：先更新需求文档，再生成用例

### 输出硬性约束
- **禁止项**：禁止输出内部推理过程（只做不说）
- **内容结构**：按 `docs/qa/qa-rules.md` 结构输出
- **表格多步骤**：必须用 `<br>` 分隔，禁止直接回车换行
- **纯文本 URL**：禁止渲染超链接样式

### 用例固定保存路径
- **目录**：`docs/qa/testcases/cases/<模块目录>/`
- **文件名**：`YYYY-MM-DD_<模块>-<测试主题>.md`
- **模块映射**按 `docs/qa/qa-rules.md` §7.0 的目录和匹配顺序。各链转账（含 HW）归 `transfer/`，合约归 `perps/`。更新现有文件保留路径与映射。
- **Checklist 目录**：`docs/skills/checklist-generator/output/`

### Web 自动化强制规则（Chrome DevTools MCP 9222）

**所有 Web 端自动化测试必须遵守：**

| 项目 | 规则 |
|------|------|
| **唯一允许** | Chrome DevTools MCP（端口 9222） |
| **禁止使用** | `user-playwright-*` 系列工具 |
| **禁止使用** | 任何会创建新浏览器窗口的工具 |

启动调试模式：
```bash
curl -s http://127.0.0.1:9222/json/version  # 检查连接
# 如未连接：
pkill -x "Google Chrome" 2>/dev/null; sleep 2
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
    --remote-debugging-port=9222 \
    --user-data-dir="$HOME/Library/Application Support/Google/Chrome-Debug" &
```

MCP 工具：`list_pages` | `navigate_page` | `take_snapshot` | `click` | `fill` | `evaluate_script` | `take_screenshot`

### 冒烟测试

| 触发指令 | 说明 |
|---------|------|
| `smoke <URL>` | 快速模式，仅 P0 |
| `smoke-full <URL>` | 完整模式，全部场景 |
| `@<用例> smoke <URL>` | 基于用例执行 |
| `@<checklist> smoke <URL>` | 基于 checklist 执行 |

双模式：**快速**（P0，日常验收）| **完整**（全部场景，发版前）

快速模式：批量操作后获取一次快照 + 中间状态用 `evaluate_script` 检查 + 只执行 `[P0]` 场景
完整模式：每次操作前后检查状态 + 执行所有场景

通用规则：
- **人工干预**：`⚠️ [需要人工操作] <内容>，完成后回复"继续"`
- **进度**：`1/6` 格式
- **性能**：Core Web Vitals
- **报告**：`docs/skills/smoke-test/reports/YYYY-MM-DD_<模块>-冒烟测试.md`

### WS 数据验证

| 触发指令 | 说明 |
|---------|------|
| `ws <URL>` | 交互式验证 |
| `@<checklist> ws <URL>` | 基于 checklist |

执行要求：
1. 使用 Chrome DevTools MCP（端口 9222）
2. 注入脚本：`docs/skills/scripts/inject/perps-data-validator.js`
3. 交互式：提示操作 → 等待「继续」→ 验证

验证场景：
| 场景 | 内容 |
|------|------|
| Token 列表 | 价格、涨跌、费率、成交量 |
| 订单簿 | 排序、累计计算 |
| K线图 | 标记价、预言机价、OHLC |
| BBO | buy1/sell1 = 订单簿第一档 |

报告：`docs/skills/smoke-test/reports/YYYY-MM-DD_<模块>-数据验证测试报告.md`

### Apifox API 测试用例生成器
- **Skill**：`docs/skills/apifox-testcase-generator/SKILL.md`
- **指令**：`/api-list` | `/api-read` | `/api-testcase` | `/api-refresh`
- **输出**：`docs/skills/apifox-testcase-generator/output/`

### Playwright E2E 脚本生成器
- **Skill**：`docs/skills/playwright-generator/SKILL.md`
- **指令**：`e2e <文件>` | `@<checklist> e2e` | `@<文件> e2e --full`
- **输出**：`e2e/tests/{模块名}-{功能名}.spec.ts`
- **运行**：`cd e2e && npx playwright test`

### 规则自维护
按文首「规则写入与索引」处理，生成用例时执行[总纲 §8](docs/qa/qa-rules.md#规则维护自动化流程必须执行)。仅对话交付、只读审查和未确认的推导不写入。

## Do / Don't 清单

### Do
- 用 `chromium.connectOverCDP()` 连接 OneKey
- 启动前检查 CDP，无响应则 pkill + 重启
- `fn(page)` 单参数签名，兼容 Dashboard executor
- `_preReport` 模块级缓存前置条件
- DOM 选择器用 `.first()` / `.nth()` 限定
- 顶部栏选择器加 `r.y < 100` 位置过滤
- Token 正则 `/^[A-Z][A-Z0-9]{1,9}$/`
- 已确认预期为空、加载已结束且内容属于本次请求时才接受空状态
- 截图只在失败时
- 脚本保持连贯执行流
- 修改 UI 脚本后重启 Dashboard，接口用例按「Dashboard 热更新」自动同步
- 录制后列出操作清单，用户确认后才生成脚本
- 提交前执行 `/onekey-qa-review`
- 移动端新脚本放 `src/tests/mobile/modules/<module>/{test,data,pages}/`，用 `fn(driver)` + `createMobileRunner`
- 移动端定位走 `MobilePage` → `shared/locators`（`lookupTestId`）

### Don't
- 不要硬编码 OneKey 路径，用 `ONEKEY_BIN` 环境变量
- 不要用 `open` 命令启动 OneKey 或打开浏览器页面
- 不要 spawn 第二个 OneKey 实例
- 不要调用 `page.setViewportSize()`
- 不要用 MCP Playwright 工具连接 OneKey
- 不要用未确认的录制结果生成用例
- 不要越权写入非指定 Writer 的 shared 文件
- 不要用 `nativeInputValueSetter` + `dispatchEvent`
- 不要在 CDP Electron 中用 `page.keyboard.type()`，用 `locator.pressSequentially()`
- 不要用 `Meta+a` 清空输入框
- 不要反复点击 Modal 触发元素
- 不要用固定 `sleep()` 等异步结果，用轮询重试
- 不要关闭 browser 连接
- 不要没有证据就猜测根因
- Bug 修复需用户审批，只输出诊断 + 修复建议
- 不要在 `src/tests/mobile/<module>/` 根层新建扁平 `.test.mjs`（必须用 `modules/` POM 结构）
- 不要在 mobile `test/` 里裸写 `driver.$()` — 交互进 `pages/`
- 不要把桌面 `src/tests/helpers/components.mjs` 的 `safeStep(page, …)` 用于 Appium driver
