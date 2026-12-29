# OneKey QA - 测试用例 + 自动化执行

OneKey 钱包的 QA 工程仓库，包含两大核心能力：

## 能力一览

| 能力 | 说明 | 入口 |
|------|------|------|
| **测试用例生成** | 从 PRD 需求文档生成结构化测试用例 | [生成入口](docs/qa/SKILL.md) |
| **对话 / Slack 反馈提 Bug** | 分批收集文字、截图、录屏和日志，整理草稿或按明确指令提交 Jira Bug | `.agents/skills/slack-feedback-to-jira/` |
| **QA 规则库** | 各模块测试规则（Perps、Swap、DeFi、Wallet 等） | `docs/qa/rules/` |
| **API 用例生成** | Apifox 可导入的 API 测试用例 | `docs/skills/apifox-testcase-generator/` |
| **UI 自动化测试** | Desktop / Extension / Web 走 CDP，Android / iOS 走 Appium，均可从 Dashboard 执行 | `src/tests/` + http://localhost:5050 |
| **冒烟测试 & WS 数据验证** | 快速回归 + WebSocket 数据校验 | `docs/skills/specs/smoke-test.md` |
| **E2E Playwright 脚本生成** | Checklist → Playwright spec | `docs/skills/playwright-generator/` |
| **公共定位语义层** | 默认从 `app-monorepo` 的 `origin/x` / `x` 同步 testID，供测试生成/知识维护默认引用 | `shared/locators/` → `shared/ui-semantic-map.json` |
| **Agent 协作** | 专职 Agent 覆盖设计、录制、执行、诊断、修复、审查、报告 | `.agents/skills/`、`.claude/skills/` |
| **Pro2 固件 UI 模拟器** | firmware-pro2 main 分支的 LVGL 页面模拟器（SDL2），支持逐页截图回归 | `simulators/pro2-sim/`，构建入口 `simulators/pro2-sim-bootstrap.sh` |

## 快速开始

### 环境要求

- Node.js 22.12.0 及以上。使用 Node.js 20.x 时至少需要 20.19.0，以便 jsdom 通过 `require()` 加载 parse5 8。
- OneKey Desktop App 已安装（或浏览器插件 / Web 端 / Android 设备视测试平台而定）
- macOS（其他平台需调整 CDP 启动方式）

### 安装

```bash
npm install
```

### 配置 `.env`

```bash
# OneKey 桌面端可执行文件路径（必填，桌面端测试用）
ONEKEY_BIN=/Applications/OneKey-3.localized/OneKey.app/Contents/MacOS/OneKey

# CDP URL（可选，默认 http://127.0.0.1:9222）
CDP_URL=http://127.0.0.1:9222

# 移动端使用 Appium，按目标设备设置 MOBILE_TARGET_PLATFORM 为 android 或 ios
```

### 测试平台

每次会话首次连接 OneKey 时，先确认本批测试平台。

1. **桌面端 TF 包**（TestFlight）
2. **桌面端 MAS 包**（Mac App Store）
3. **浏览器插件端**（需 Extension ID + Chrome Profile）
4. **Web 端**
5. **移动端**（Android 或 iOS，确认目标设备）

仅插件端和常规 Web 回归扫描 Chrome Profile。[Web 冒烟与独立分析](docs/skills/specs/chrome-mcp.md)复用已授权的现有会话。

### 1. 生成或维护测试用例

拉取最新代码，在仓库中使用能读取项目规则的 AI，直接描述需求即可：

```text
根据 <需求链接或文档> 补充 Perps 搜索用例，已知 Bug 按修复后的预期写。
```

默认只交付 Markdown 用例，不生成或维护可复制 HTML；仅明确要求时提供本地可复制版。Jira 直接从 Markdown 同步富文本，保留表格与真实换行。生成后会询问是否同步 Jira：同意后按共享映射更新；无映射则询问 Test 编号或确认创建；拒绝则不写入。同步需要可用的 Jira 连接及对应权限。

不必输入特定 Skill 名称；纯手动用例维护无需启动 OneKey 或 CDP。详见 [团队使用指南](docs/qa/用例生成链路介绍.md)；共享对应关系见 [Jira 映射](docs/qa/jira-test-mapping.json)。

按模块查资料时，默认排除已登记为历史的用例和空文件。仅追溯变更时加 `--include-history`。手动用例交付前先检查业务表，再按 [QA 总纲 §4.1](docs/qa/qa-rules.md) 复查适用性和反例。表格检查不判断业务覆盖率。

```bash
node scripts/lookup-rules.mjs --practice --module transfer  # 测试方法、状态路径与已覆盖的离线样例
node scripts/lookup-rules.mjs --module transfer --topic Stellar --headings
node scripts/check-manual-cases.mjs docs/qa/testcases/cases/prime/2026-10-30_Prime-功能试用额度.md
pnpm test:practices  # 各模块代表样例与生成、评审入口检查
node --test scripts/qa/*.test.mjs
```

### 对话 / Slack 反馈提 Bug

在仓库中使用能读取项目规则的 AI，先连接有权限的 Slack / Jira 工具，再直接对话：

```text
开始记录 Bug，我会陆续发描述、截图和日志，先不要提交。
把这个 Slack 线程整理成 Jira Bug 草稿：<线程链接>
提交 Bug #1、#3，项目 OK，模块 DeFi，影响版本为 <版本>，经办人为 <姓名>。
```

也可显式使用 `$slack-feedback-to-jira`（Codex）或 `/slack-feedback-to-jira`（Claude）；Cursor 会按相关规则读取同一套流程。只记录或看草稿时不创建 Jira；明确提交后只问缺失字段，默认不查重，只有明确要求才查重。不自动回帖 Slack。

技能源文件位于 [slack-feedback-to-jira](.agents/skills/slack-feedback-to-jira/SKILL.md)，包含展示配置和图标；Claude 镜像位于 `.claude/skills/slack-feedback-to-jira/`，Cursor 镜像位于 `.cursor/rules/slack-feedback-to-jira.mdc`。其他 AI 按仓库 `AGENTS.md` 的入口读取。维护时保持三个入口的正文一致。

### 2. 运行自动化测试

```bash
# 打开面板并按授权选择平台与用例。只预览时不连接钱包或设备
/qatest 开始执行

# CLI Runner。列出后只执行已授权范围
node src/tests/run.mjs                                  # 离线列出 Desktop 测试
node src/tests/run.mjs desktop/market                   # 跑 desktop/market 全部用例
node src/tests/run.mjs desktop/market/search            # 路径不带 .test.mjs
node src/tests/desktop/market/search.test.mjs MARKET-SEARCH-002  # 跑单用例
```

### 3. 解析 BDD 或录制新用例

`npm run init` 只补建缺失的任务、消息和用例文件。显式传入 `--force` 将重置这三份文件。两种方式均不会写入 `shared/knowledge.json`。

从仓库根目录运行以下命令，将设计任务加入任务板。该命令只解析文件和创建任务，不会启动钱包。

```bash
npm test -- --scenario scenarios/cosmos-transfer.feature --platform desktop
```

每个文件支持一个英文关键字的 Feature。Background 使用 Given、And、But 描述公共前置。Scenario Outline 按每个 Examples 表逐行展开标题、前置、操作和预期，并继承对应标签。缺列、行宽错误、缺少数据或无法按 Given、When、Then 分组保序时，命令会报告行号并停止创建任务。

任务板保存路径、从 0 开始的场景序号、标题模板、标签和步骤计数。设计时用 `src/converters/bdd-to-json.ts` 的 `parseBDDFile(scenarioPath)[index]` 读取完整内容。原文件变更后重新解析。测试数据用非敏感样本，标题、路径或标签中也不要写入凭据。

从已确认的手动用例开始录制时使用以下入口。

```bash
# 最简单（推荐）：从用例文件开始录制
@docs/qa/testcases/cases/<module>/<file>.md 开始录制

# 可选：手动启动（CDP 9222 + Recorder 3210）
$ONEKEY_BIN --remote-debugging-port=9222    # 路径来自 .env 的 ONEKEY_BIN
node src/recorder/listen.mjs                # 桌面端
node src/recorder/listen-web.mjs            # Web 端 (port 3211)
node src/recorder/listen-ext.mjs            # 浏览器插件端
```

### 4. 从录制结果生成并写回 `test_cases.json`

录制器默认输出到：

- `shared/results/recording/steps.json`
- `shared/results/recording/generated.json`

推荐流程：

```bash
# 1) review 原始录制步骤
node src/recorder/review.mjs shared/results/recording

# 2) 生成 semantic-aware route + compiled locators
node src/recorder/generate.mjs shared/results/recording

# 3) 先准备临时副本，下面两种操作任选其一
workdir=$(mktemp -d)
cp shared/test_cases.json "$workdir/test_cases.json"

# 3a) 按 caseId 精确更新已有用例
node src/recorder/generate.mjs shared/results/recording \
  --apply \
  --case-id COSMOS-001 \
  --test-cases-file "$workdir/test_cases.json"

# 3b) 追加一个新的 draft case
node src/recorder/generate.mjs shared/results/recording \
  --apply \
  --scenario-id wallet-send-token-smoke \
  --title "Wallet Send Token Smoke" \
  --id-prefix DRAFT \
  --test-cases-file "$workdir/test_cases.json"
```

`generate.mjs` 从录制目录读取 `steps.json`，编译定位信息并生成 `generated.json`。不加 `--apply` 时只生成提案。空录制可以预览，不能写回。以上两个示例分别演示更新和新增，按需选用，将示例编号替换为目标用例编号。

更新时核对顺序、动作、目标、参数和依赖。可逐步对应时保留原断言、超时、说明、前置及预期，更新录制与定位信息。缺步骤、目标不明确、断言或依赖冲突时退出码非零，原用例文件保持不变。查看 `generated.json` 的 `applyConflicts` 和 `proposedSteps`，人工核对差异后再更新。新草稿须补齐业务前置、可验证预期及未解析定位。生成器在预览和回写前拒绝标记为敏感或可识别为密码、私钥等的输入，拒绝原件与输出实际指向同一文件。原始录制、日志和未标记的普通输入仍须在本地核实并脱敏。

常用参数：

- `--apply`：重新读取录制并校验后写回目标文件，默认目标为 `shared/test_cases.json`
- `--scenario-id`：按 `scenarioId` 更新已有 case；不存在时用于新 draft case 的 `scenarioId`
- `--case-id`：按 `id` 精确更新已有 case
- `--title`：新 draft case 标题
- `--platform`：新 draft case 平台，默认 `desktop`
- `--priority`：新 draft case 优先级，默认 `P1`
- `--id-prefix`：新 draft case 编号前缀，默认 `DRAFT`
- `--test-cases-file`：指定已有的目标文件，建议先在临时副本核对差异

## 项目结构

```
├── docs/
│   ├── qa/
│   │   ├── requirements/           # PRD 需求文档
│   │   ├── testcases/cases/        # 手工测试用例（按模块分类）
│   │   │                           # account/ browser/ defi/ hardware/ market/ perps/
│   │   │                           # prime/ referral/ swap/ transfer/ utility/ wallet/
│   │   ├── rules/                  # QA 规则库（按业务和专项索引）
│   │   ├── qa-rules.md             # 规则总览
│   │   └── 用例生成链路介绍.md       # 用例生成流程说明
│   └── skills/SKILL.md             # Checklist、冒烟、WS、Apifox、E2E 等专项入口
├── src/
│   ├── tests/                      # 自动化测试脚本（按平台分层）
│   │   ├── run.mjs                 #   Desktop 路径执行入口
│   │   ├── desktop/                #   桌面端（TF/MAS 包）
│   │   │   ├── defi/               #     DeFi
│   │   │   ├── market/             #     Market 行情
│   │   │   ├── perps/              #     Perps 合约
│   │   │   ├── swap/               #     Swap 兑换
│   │   │   ├── transfer/           #     Transfer 转账
│   │   │   ├── wallet/             #     Wallet 钱包
│   │   │   ├── settings/           #     Settings 设置
│   │   │   ├── referral/           #     Referral 推荐
│   │   │   └── utility/            #     地址簿等通用工具
│   │   ├── extension/              #   浏览器插件端
│   │   ├── web/                    #   Web 端（app.onekey.so）
│   │   ├── mobile/                 #   Android / iOS（Appium + POM）
│   │   └── helpers/                #   公共工具（CDP 连接、导航、断言、转账、运行时配置）
│   ├── dashboard/                  # 测试执行面板 (port 5050)
│   ├── recorder/                   # 录制器：桌面 (3210) / Web (3211) / Extension
│   ├── knowledge/                  # 三阶段记忆管线（MemCells → MemScenes → Recall）
│   ├── cli/                        # CLI 命令（status/init/preflight/report 等）
│   ├── converters/                 # 数据格式转换
│   ├── core/                       # 核心逻辑
│   ├── schemas/                    # JSON Schema 定义
│   ├── types/                      # TypeScript 类型
│   └── utils/                      # 通用工具
├── shared/
│   ├── test_cases.json             # 测试用例定义（Test Designer 写入）
│   ├── preconditions.json          # 前置条件数据库
│   ├── ui-map.json                 # 执行期选择器映射（三层：primary/fallback/emergency）
│   ├── ui-semantic-map.json        # 从 locators/ 构建，禁止手改
│   ├── knowledge.json              # 经验沉淀（K-NNN 编号）
│   ├── mem_cells.json              # 记忆单元（原始事件）
│   ├── mem_scenes.json             # 聚类场景
│   ├── profile.json                # Agent 能力画像
│   ├── diagnosis.json              # QA Manager 失败诊断
│   ├── runtime-config.json         # Dashboard 钱包账户配置（gitignored，每人本地配）
│   ├── checklists.json             # Dashboard 回归 Checklist 集合
│   ├── tasks.json                  # 任务队列
│   ├── generated/                  # app-monorepo x 分支同步产物（testID 索引等）
│   ├── results/                    # 执行结果（<TEST-ID>.json）
│   └── reports/                    # Reporter 输出报告 + Review 报告
├── scripts/
│   ├── clean.mjs                   # 项目产物清理（npm run clean）
│   ├── build-locator-map.mjs       # 构建定位器映射
│   ├── sync-app-monorepo-selectors.mjs  # 同步 app-monorepo testID
│   └── start-chrome-debug.sh       # 带 CDP 启动 Chrome
├── .agents/skills/                 # Codex 技能入口
├── .claude/
│   ├── CLAUDE.md                   # Claude Code 项目规则（**唯一真源**）
│   └── skills/                     # Claude 技能入口
├── AGENTS.md                       # → symlink → .claude/CLAUDE.md（Codex/Zed/通用 agent 入口）
└── .cursorrules                    # → symlink → .claude/CLAUDE.md（Cursor AI 入口）
```

## Agent 协作

三层架构：决策层 → 智能层（串行）→ 执行层。

| Agent | 触发指令 | 职责 |
|-------|---------|------|
| **QA Director** | `/onekey-qa-director`、`跑测试`、`/onekey-test` | 总调度 — 启动执行、前置检查、汇总结果、失败路由 |
| **QATest** | `/qatest`、`开始执行` | 按平台引导面板执行，移动端使用 Appium |
| **Test Designer** | `/onekey-test-designer`、`写用例` | 用例设计 — PRD 分析 → BDD intent-only |
| **Recorder** | `/onekey-recorder`、`录制` | CDP 捕获用户操作（桌面/Web/Extension） |
| **Record From File** | `/onekey-record-from-file`、`发文件开始录制` | 用例文件 → 场景重编排 → 引导录制 → 生成脚本 |
| **Record to Test (Android)** | `/onekey-record-to-test` | 根据已确认的 Android 操作清单或录制资料生成 Appium POM 脚本，仓库无内置 Android 录制器 |
| **Knowledge Builder** | `/onekey-knowledge-builder`、`更新选择器` | 唯一知识写入者 — ui-map / preconditions / 三阶段记忆 |
| **QA Manager** | `/onekey-qa-manager`、`诊断失败` | 失败诊断 — 根因分类、修复建议（不改代码） |
| **QA Review** | `/qa-review`、`/onekey-qa-review`、`审查提交` | 提交前审查 — 用例 / 规则 / 脚本 / Skill 规范性 |
| **Runner** | `/onekey-runner`、`执行测试` | 执行器 — Dashboard 或 CLI 执行（`src/tests/run.mjs`） |
| **Reporter** | `/onekey-reporter`、`生成报告` | 报告 — 结果汇总、趋势分析 |
| **App Checklist Issue** | `app-checklist-issue` | APP 回归 Test Execution 快速生成器 |

### 协作流程

```
新功能用例：PRD → Test Designer 设计 → Record From File 录制 → 生成 .test.mjs
            → Knowledge Builder 更新 ui-map + knowledge → /qa-review 审查 → 提交
日常回归：  /qatest → 勾选用例 → Dashboard 执行 → Reporter 报告
失败处理    保留首错 → QA Manager 诊断 → 按根因分派 → 在授权范围内验证修复
```

## QA 规则库

从[业务模块与功能索引](docs/qa/qa-rules.md#模块规则文件索引)进入各模块主规则、关联需求和接口专项。按[反馈归并流程](docs/qa/rules/qa-workflow-rules.md#用户纠正自动沉淀机制强制)原位维护，跨模块只引用。当前检索默认过滤历史，追溯时用 `--include-history`。

```bash
node scripts/lookup-rules.mjs --list
node scripts/lookup-rules.mjs --module perps --keyword configVersion
node scripts/lookup-rules.mjs --module wallet --topic DeBank --headings
```

## 每日接口巡检

每天上海时间 10:00 运行项目 3790406 的「正式环境」16919759。先执行 `npm run test:api:offline` 和 `npm run test:api:catalog` 离线核对。通过后依次运行以下五组，分别记录退出码，授权和例外见[每日执行表](.agents/skills/onekey-api-tester/SKILL.md#每日生产巡检)。

- `npm run test:api:daily -- --production borrow` 只查 Solana Kamino 市场和储备。
- `npm run test:api:daily -- --production swap-panel` 按执行面板全量逐条询价和条件构建。**部分渠道会生成真实换汇订单。** 不签名、不支付、不广播。按上海日与用例编号在本地记录构建尝试，遇到断连或返回未知不重发。不要清除 `shared/results/api/daily/swap-panel-production-YYYY-MM-DD.jsonl` 来重跑。
- `npm run test:api:daily -- --production market-perps-daily --with-perps-actions --daily-since="$T"` 检查 Market 和 Perps，含账户历史、充值订单、到账核对以及已授权的地址申请和充值询价与构建。两项按上海日期各自防重，禁重试。若本轮 Swap 服务已暂停，在本条命令末尾加 `--pause-swap`。
- `npm run test:api:daily -- --production wallet --daily-since="$T"` 只读查询 Wallet，起点沿用首组前的 `T`。若第三组输出 `walletPaused=true`，在本条命令末尾加 `--pause-wallet`，保留预设跳过，其余项标为阻塞且不再访问该服务。
- `npm run test:api:daily -- --production defi --daily-since="$T"` 按同一起点只读查询 Earn 和钱包持仓。Borrow 输出 `earnPaused=true` 时加 `--pause-earn`，第三或第四组输出 `walletPaused=true` 时加 `--pause-wallet`，分别阻塞对应服务。

首组请求前用 `T=$(node -p "new Date().toISOString()")` 记录起点。五组结束后运行 `node src/tests/api/report.mjs --since "$T" --with-market-perps --with-wallet --with-defi --with-perps-actions --preview`，在 `shared/reports/api/` 查看六个模块共用的环形图和单页 HTML。模块统计和失败详情默认折叠。点击失败用例即可查看实际请求参数、失败原因及脱敏响应。HTML 与失败证据只在本地保存。每日任务只向已授权的 QA 频道发送脱敏概览图和标题。预览图使用本机 Chrome 离线生成，未安装时仍可打开 HTML。仅需逐条明细时加 `--details`。同日有单独复查询价时加 `--with-requotes`。生成报告不会发起接口请求。

如仅复查原三渠道和 Borrow，可用 `--production swap` 或 `--production all`。以下为测试环境命令。

| 范围 | 命令 |
| --- | --- |
| Swap 面板全量，含条件构建 | `npm run test:api:daily -- --test swap-panel` |
| Swap 只读询价，0x、1inch、OKX | `npm run test:api:daily -- --test swap` |
| Borrow 市场与储备目录，Kamino / Solana | `npm run test:api:daily -- --test borrow` |
| 原三渠道只读询价与 Borrow | `npm run test:api:daily -- --test all` |
| 钱包、市场、浏览器、合约、DeFi、返佣健康检查 | `npm run test:api:daily -- --test modules` |
| [Wallet 多网络账户查询](http://localhost:5050/?platform=api&module=wallet)，589 项只读用例 | `npm run test:api:daily -- --test wallet` |
| 其他单模块，例如市场 | `npm run test:api:daily -- --test market`，可换成 `browser`、`perps`、`defi`、`rebate` |

### Wallet 多网络账户查询

日巡第四组与[执行面板](http://localhost:5050/?platform=api&module=wallet)共用[多网络账户规则](docs/qa/requirements/Wallet-多网络账户查询.md)。按[本轮有效目录](docs/qa/requirements/Wallet-多网络账户查询.md#本轮可查网络)自动过滤未上架的网络，单链跳过，批量与聚合同步移除。当前登记 589 项，Monero、Nostr 各 5 项预设跳过。无其他限制时发出 579 次主请求，额外健康检查单独统计。

单独复测的命令与同环境报告见[单独执行与报告](docs/qa/requirements/Wallet-多网络账户查询.md#单独执行与报告)。

### Wallet DeFi 持仓查询

[面板 DeFi 模块](http://localhost:5050/?platform=api&module=defi)是日巡第五组，含 4 项 Earn 和 54 项钱包 DeFi 只读检查。搜索「钱包 DeFi」选择[支持链和持仓查询](docs/qa/requirements/Wallet-DeFi持仓查询.md)。`npm run test:api:daily -- --test defi` 另含 Earn 查询。持仓来源、缓存、空仓和奖励估值按 [DeFi §10](docs/qa/rules/defi-rules.md#10-wallet-defi-持仓接口)核对。

### Market 与 Perps 专项

单独检查 Market 与 Perps 的基础 GET 查询时使用 `--test market-perps`，已获生产授权时使用 `--production market-perps`，生产专项报告加 `--market-perps`。只读检查含账户历史和到账记录时用 `--production market-perps-daily`，报告加 `--market-perps-daily`，均不带 `--with-perps-actions`。详见[专项用例、样本和授权范围](docs/qa/automation/Market-Perps-接口自动化.md)。

### 在执行面板运行接口

通用 CLI 的 Swap 单条和套件只允许无 Cookie 的测试环境。生产询价或条件构建通过执行面板或日巡入口确认并共用防重记录。独立的 `npm run test:api:market` 保留原分组，面板和日巡共用展开去重后的 Market 用例，见[请求与编号对应关系](docs/qa/automation/Market-Perps-接口自动化.md#主分支-market-api-增量)。

运行 `npm run dashboard`，在 Codex 侧边栏打开[接口页](http://localhost:5050/?platform=api)。直达链接仅加载 API 用例。默认测试环境，选择生产只影响当前面板队列，不会写入 `.env`。点击「预览执行」核对环境、模块和编号后再确认。关掉页面不会终止已提交任务，需要停止时点「停止」。

| 入口 | 执行范围 |
|---|---|
| 全部用例 | 按模块、执行类型、名称或编号筛选。测试环境禁选仅生产项。「只读查询」排除充值地址申请与构建 |
| [Swap](http://localhost:5050/?platform=api&module=swap) | 同链或跨链 → 交易对和网络 → 渠道 → 用例。全选仅包含筛选结果。三渠道只读抽查复用原编号 |
| 每日巡检 · 生产 | 在本机复跑与日巡相同的清单，顺序为 Borrow、Swap、Market、Perps、Wallet、DeFi。储备随本轮市场展开。Browser、返佣单独选择。面板执行不修改定时任务 |
| [Perps](http://localhost:5050/?platform=api&module=perps) | 020 申请充值地址、021 充值询价与构建在常规生产列表中，可与其他项一起预览。构建可能生成真实待支付订单。前次结果未知时，跨日仍阻塞该项 |

**自动同步**。按[接口工作流](docs/qa/rules/qa-workflow-rules.md#本地每日巡检)登记本地只读用例后，面板空闲时自动同步。清单有变化时重新选择并预览，运行中的队列保持原样。已授权模块的新增只读用例自动加入日巡，新模块不自动获得生产巡检权限。用 `npm run --silent test:api:catalog -- --json` 核对 `dashboard.regular`、`dashboard.daily` 和 `dashboard.dailyIds`，数量以当前登记为准。

测试与生产分别确认。面板和巡检共用运行锁及生产防重记录。当天已明确完成构建的 Swap 用例只复查询价，结果未知不得自动补发。报告按模块、状态与原因汇总，点击失败或阻塞项查看脱敏请求和响应。面板分段结果保存在 `shared/results/api/daily/dashboard/`，不会覆盖每日巡检的最新报告。追加模块的生产命令行报告仍使用 `--with-production-modules`。

`npm run test:api:catalog` 可离线查看云端场景快照和本地集合，添加 `-- --json` 查看原编号、目录、步骤状态、相关本地用例及未执行原因。关联只表明查询范围有交集。云端脚本、环境和导出集合均不会被自动执行。

本地查询不依赖 Apifox 管理令牌或钱包私钥。生产服务需要允许当前执行环境访问，遇到 403 按环境受阻报告。可在进程环境中指定 `BORROW_MARKET_ADDRESS` 和 `BORROW_RESERVE_ADDRESS` 锁定已有测试目标。动态目录每轮重取，目标丢失时保留首次证据，最多复查一次。只读入口不调用交易构建。结果保存在 `shared/results/api/daily/latest-<环境>-<范围>.json` 及同目录独立历史文件，退出码 0 表示全通过，1 表示存在失败，2 表示阻塞或覆盖不完整。详见[接口巡检 Skill](.agents/skills/onekey-api-tester/SKILL.md)。

## npm Scripts

```bash
npm run dashboard       # 启动测试执行面板 (port 5050)
npm test -- --scenario scenarios/cosmos-transfer.feature --platform desktop  # 解析并创建设计任务
npm run status          # 查看状态
npm run preflight       # 前置检查
npm run report          # 生成报告
npm run sync:selectors  # 从 app-monorepo 同步 testID
npm run build:locators  # 构建定位器映射
npm run clean           # 清理产物（dist + 录制截图 + Android session + DS_Store）
```

## 测试工具

| 工具 | 说明 | 路径 |
|------|------|------|
| 助记词 OCR | SLIP39 助记词图片识别 | `html-test/Mnemonic OCR.html` |
| Web 冒烟 | 仅检查本批授权的现有会话 | [连接与操作](docs/skills/specs/chrome-mcp.md) |
| 独立 Chrome 调试 | 可能关闭正在运行的 Chrome 并复制配置，禁止用于冒烟或离线验证 | `scripts/start-chrome-debug.sh` |
| Apifox 用例生成 | API 测试用例 → Postman Collection | `docs/skills/apifox-testcase-generator/` |
| Playwright E2E 生成 | Checklist → `e2e/tests/*.spec.ts` | `docs/skills/playwright-generator/` |
| 冒烟测试 | 快速 P0 / 完整模式 | `docs/skills/specs/smoke-test.md` |
| 项目清理 | 释放录制/编译产物 | `npm run clean` |
