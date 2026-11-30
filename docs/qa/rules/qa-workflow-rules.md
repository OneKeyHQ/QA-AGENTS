# QA 项目工作流规则

> 本文档定义 QA-AGENTS 项目中三条 QA 线的完整闭环流程。
> 适用于所有参与用例编写、自动化脚本开发、测试执行的人和 AI 工具。
> **本文档是流程规范，`docs/qa/qa-rules.md` 是手动用例格式规范，两者互补。**

---

## 项目全局规则

### 核心原则

1. **规范先行**：任何生成、修改、review 操作，必须先读取对应的规范文件，不可凭记忆替代
2. **沉淀闭环**：每次操作中发现的新规则、新问题，必须回写到项目文档，不存 AI 私有记忆
3. **三线联动**：手动用例、API 用例、UI 脚本之间有引用关系，修改一方时需检查对另外两方的影响

### 三条 QA 线总览

| 线路 | 入口规范 | 输出位置 | 沉淀位置 |
|------|---------|---------|---------|
| ① 手动 QA 用例 | `docs/qa/qa-rules.md` | `docs/qa/testcases/cases/<module>/` | `docs/qa/rules/<module>-rules.md` |
| ② API 自动化用例 | 本地/Jenkins：`src/tests/api/<module>/`；Apifox 导入：`docs/skills/apifox-testcase-generator/SKILL.md` | 本地：`src/tests/api/` + JUnit `shared/results/api/`；Apifox：`docs/skills/apifox-testcase-generator/output/` | `docs/qa/rules/swap-network-features.md` 等 |
| ③ UI 自动化脚本 | `.claude/CLAUDE.md` §Test Script Rules | `src/tests/<platform>/<module>/` | `shared/knowledge.json`、`shared/ui-map.json` |

### 三线引用关系

```
① 手动用例 ──────→ ② API 用例（接口验证下沉）
     │                    │
     │                    ↓
     └──────→ ③ UI 脚本（1:1 对照用例文档编写断言）
                         │
                         ↓
              shared/knowledge.json（执行中发现的经验回写）
                         │
                         ↓
              docs/qa/rules/（经验沉淀为规则，反哺 ① 和 ②）
```

---

## PR 输入：回归项与简短代码审查

用户要求根据 PR 生成回归项时，优先执行 [PR 回归项与简短代码审查](pr-regression-rules.md)：固定比较起止提交并读取完整 diff 与必要调用链，读取需求、仓库用例及可用的相关 Jira Test。用例照常输出，回复末尾按影响列出全部有证据的发现，区分确认问题和需验证风险。完整审查无发现时仅写结论，资料不足时说明审查缺口。此分支不默认生成全面审查报告，不启动实机回归，不授权 Jira 写入；独立审查与实机回归仍按下节执行。

## 代码审查与实机回归的独立入口

日常只需发送 `审查 perps` 或 `回归 perps`，分别加载下述两个独立技能；完整默认范围与授权边界见[简单触发口令](code-review-and-ui-regression.md#简单触发口令)。询问用法和引用示例不启动流程。

用 `$onekey-code-case-review` 发起用例与最新分支代码审查；用 `$onekey-ui-regression` 发起基于最新已确认用例的脚本生成、实机回归与维护。两者独立交付，不自动串联，完整步骤、报告字段及统计口径见 [代码用例审查与实机回归](code-review-and-ui-regression.md)。提交前 `/onekey-qa-review` 保持原用途。

**代码驱动的用例维护必须先确认**：先在独立报告列出代码事实、原预期、疑似 bug、拟新增 / 拟修改内容，得到用户对具体建议的确认后才更新原有或新增用例。确认前不把【代码推导】章节提前写入用例库，也不修改可复制版、需求 / 业务规则正文或正式自动化预期。观察到实现变化和确认产品需求变化是不同决定。直接依据用户已确认需求编写用例仍按原授权执行；不得扩大为批准其他源码推导项。

---

## 线路 ① 手动 QA 用例

### 必读规范

| 顺序 | 文件 | 读取内容 |
|------|------|---------|
| 1 | `docs/qa/qa-rules.md` | §7.2.1 模板与复用、§7.3 表格格式、§7.7 精简自检，以及优先级和文件路径 |
| 2 | `docs/qa/rules/<module>-rules.md` | 当前模块业务规则 |
| 3 | 本文档 | 流程规范 |
| 4 | `docs/qa/rules/jira-test-sync-rules.md` + `docs/qa/jira-test-mapping.json` | Jira 同步询问、Test 编号映射、更新与回读规则 |

### 闭环流程

```
①读规范 → ②读上下文 → ③生成 → ④自检 → ⑤沉淀 → ⑥进化 → ⑦询问 Jira 同步
```

**① 读规范**：读 qa-rules.md，确认格式要求。不读不写。

**② 读上下文**：
- 读用户需求（PRD / 截图 / 口述）
- 读 app-monorepo 源码（理解实现逻辑；**源码是参考不是需求**，见 ③ 代码推导标注规则）
- 读 git bug 修复历史（`git log x --oneline --grep="fix" -- packages/kit/src/views/<Module>/ -20`）
- 起草前按 §7.2.1 打开专项模板和相关已有用例，逐项判断复用、原处修改或新增。

**③ 生成**：严格按 qa-rules.md 输出（4 列表头、❗️❗️P0❗️❗️ 标记、禁止词检查、参数化消冗余）
- **需求为主**：用户给的需求生成的用例是正式章节，预期结果用需求口径描述
- **代码推导先提案**：源码反推的场景只放在独立审查报告的「代码推导建议（待用户确认）」中，列出拟新增 / 拟替换内容与依据。确认前不写入正式用例文件或可复制版，即使标了【代码推导】也不例外；用户明确确认后只应用确认范围。
- **不一致即疑似 bug**：代码行为与需求不一致的，在回复中主动报告（源码位置 / PR 号），不写成需求变更

**④ 自检**：
- 按 §7.2.1 和 §7.7 对照模板，检查等价参数、重复的前置和步骤，以及精简后的断言完整性。在交付说明或报告简记参考和变更依据。
- 回复中列出全部代码推导待确认项与疑似 bug，记录用户对具体建议的决定；只有确认维护的项才入库，确认 bug 不代表同意改成错误实现的预期
- 预期结果列扫描禁止词（正常/成功/合理/符合预期/尝试）
- 同文件格式一致性（不能新旧格式混合）
- 按 `docs/qa/qa-rules.md` §7.3 默认只交付 Markdown，不生成或维护可复制 HTML。仅用户本批明确要求时生成本地版，并校验表格、内容和真实换行；HTML 仍不提交 Git 或 PR。
- 标题与目录匹配
- P0 占比不超过 30%

**⑤ 沉淀**：
- 已确认的新业务规则 → 回写 `docs/qa/rules/<module>-rules.md`；未确认代码行为只保留提案
- 已确认新需求 → 检查/创建 `docs/qa/requirements/`；不以代码或测试通过代替需求确认
- 接口可验证的逻辑 → 标注「接口自动化覆盖」，通知线路 ②

**⑥ 进化**：
- 格式问题 → 检查 qa-rules.md 是否已覆盖，未覆盖则补充
- 业务问题 → 补充 module-rules.md
- 流程问题 → 补充本文档

**⑦ 询问 Jira 同步**：完成 Markdown 源文件验证后（仅用户要求可复制版时追加复制验证），展示本批文件、已映射 Test 编号和差异，主动询问是否同步；已明确授权本批目标时不重复询问。用户同意后更新已记录编号，未映射项询问提供已有 Test 编号或确认创建；用户拒绝则本批不写 Jira。逐项回读验证后才记同步时间。完整规则见 `jira-test-sync-rules.md`，共享映射见 `docs/qa/jira-test-mapping.json`；不因工具缺少 Xray 能力而把描述更新冒称为结构化 Steps 更新。

---

## 线路 ② API 自动化用例

### 必读规范

| 顺序 | 文件 | 读取内容 |
|------|------|---------|
| 1 | 本地/Jenkins 跑：`src/tests/api/swap/README.md`；仅当用户要求导入 Apifox 时读 `docs/skills/apifox-testcase-generator/SKILL.md` | 运行方式与输出格式 |
| 2 | `docs/qa/rules/<module>-rules.md` | 业务规则（如合约地址、网络特性） |
| 3 | `docs/qa/rules/swap-network-features.md` | Swap 相关的网络特性、代币合约地址（source of truth） |

### 两条产出（不要混用）

| 产出 | 何时用 | 路径 |
|------|--------|------|
| **本地 Node 用例（Jenkins / Dashboard）** | 用户要求可本地跑、后续上传 Jenkins、不要导入 Apifox | `src/tests/api/swap/`，CLI `node src/tests/api/swap/run.mjs`；Dashboard 顶栏「接口」勾选执行；JUnit `shared/results/api/swap-junit.xml` |
| **Apifox Collection** | 用户明确要求导入 Apifox | `docs/skills/apifox-testcase-generator/output/` |

### 闭环流程

```
①读规范 → ②读接口定义 → ③生成 → ④自检 → ⑤验证 → ⑥沉淀
```

**① 读规范**：本地/Jenkins 读 `src/tests/api/swap/README.md` + swap-rules；Apifox 导入才读 SKILL.md + 模板文件

**② 读接口定义**：通过已有成功口径（swap-rules / 既有 collection）或 Apifox MCP 读取 OpenAPI spec

**③ 生成**：本地/Jenkins 写 `src/tests/api/<module>/` Node 用例；Apifox 路径才输出 Collection JSON

**④ 自检**：
- 请求参数完整性：必填字段是否都有值，地址格式是否正确（如 EVM 全小写、Cosmos bech32）
- 断言覆盖：每个接口至少断言状态码 + 关键响应字段，不能只断言 `status: 200`
- 测试数据来源：合约地址/账户地址是否引用了 `swap-network-features.md` 等 source of truth，而非硬编码
- 边界值覆盖：涉及金额/数量的接口是否有 0 / 负数 / 超大值 / 精度极限场景
- 重复检查：同一接口同一参数组合不出现多条用例

**⑤ 验证**：本地/Jenkins 用 `node src/tests/api/swap/run.mjs --suite smoke` 实跑；Apifox 路径才导入 Apifox 执行

**⑥ 沉淀**：
- 新发现的接口行为 → 回写 module-rules.md
- 手动用例中标注了「接口自动化覆盖」的场景 → 确认已覆盖
- 合约地址/网络参数变更 → 更新 swap-network-features.md

### 与线路 ① 的联动

- 手动用例中纯服务端逻辑（过滤、排序、去重、条数上限）应下沉到 API 用例
- 手动用例顶部标注「接口自动化覆盖」说明，表格中不重复展开
- API 用例发现的接口行为不一致 → 反馈差异和维护建议，用户确认后才更新手动用例预期，不能直接按接口现状改写

---

## 线路 ③ UI 自动化脚本

### 必读规范

| 顺序 | 文件 | 读取内容 |
|------|------|---------|
| 1 | `.claude/CLAUDE.md` §Test Script Rules | 脚本结构、断言标准、Dashboard 日志、弹窗规则、元素定位策略 |
| 2 | `docs/qa/testcases/cases/<module>/` | 对应手动用例文档（1:1 对照编写断言） |
| 3 | `shared/knowledge.json` | 已知的坑（选择器失效、CDP 断连、时序问题） |
| 4 | `shared/ui-semantic-map.json` + `shared/generated/app-monorepo-testid-index.json` | 可用选择器 |

### 闭环流程

```
①读规范 → ②读用例文档 → ③录制/生成 → ④自检 → ⑤执行验证 → ⑥沉淀
```

**① 读规范**：读 CLAUDE.md Test Script Rules + knowledge.json

**② 读用例文档**：逐条对照手动用例的「预期结果」列编写断言

**③ 录制/生成**：
- 录制器捕获操作 → 用户确认步骤清单 → 生成脚本
- 脚本使用 `createStepTracker` + `safeStep`
- 每个 testCase 对应用例文档一个大标题

**④ 自检**：
- 用例映射：testCase 数量与用例文档大标题数量一致，id/name 对应
- 断言质量：每个 safeStep 有具体断言，无软断言（如 `assertHasSomeContent`）；数值用精确 delta（`=== before + 1`）
- 步骤完整：每个有意义操作独立一个 safeStep，名称描述具体动作，failed/skipped 有非空 detail
- 选择器来源：优先用 ui-semantic-map / app-monorepo-testid-index / ui-map，相同定位逻辑出现 2 次以上已提取到公共库
- 硬编码检查：无硬编码地址/金额/账户名（应引用规则文档或配置）
- fn 签名：所有 fn 只接收 `page` 一个参数，末尾有 `return t.result()`

**⑤ 执行验证**：Dashboard 实时日志，确认 passed/failed/skipped

**⑥ 沉淀**：
- 选择器失效/时序问题 → 自动追加 `shared/knowledge.json`
- 新可复用元素 → 提取到 `components.mjs` + 更新 `ui-map.json`
- 用例文档与实际行为不一致 → 向线路 ① 提交差异、疑似 bug 与用例变更提案，确认前保持原验收预期

### 与线路 ① 的联动

- 脚本断言必须 1:1 对照用例文档的预期结果列
- 用例文档更新后，脚本的 id/name 必须同步更新
- 执行中发现用例描述疑似有误 → 先交付修改建议，确认后更新手动用例文档 + module-rules.md；脚本按既有预期修复不需要再次确认业务预期

---

## 用户纠正自动沉淀机制（强制）

> AI 必须主动识别用户的纠正行为，并主动询问是否写入规范。这是保证规范持续进化的关键机制。

### 触发条件

当用户在会话中做了以下任何一种行为时触发：
- 手动修改了 AI 生成的用例内容（格式、术语、结构、措辞）
- 口头纠正了 AI 的做法（"不要这样写"、"改成 XX"、"太啰嗦了"）
- 指出了格式或内容上的问题（"这里不对"、"按规范来"）
- 确认了某种非显而易见的写法（"对，就这样写"）

### AI 必须执行的动作

**步骤 1：识别纠正点**
在任务完成后（或用户纠正后），AI 逐条列出本次会话中被用户纠正或确认的具体内容。

**步骤 2：按线路分类 + 检查规范覆盖**
对每条纠正点，先判断属于哪条线路，再检查对应规范文件是否已覆盖：

#### 线路 ① 手动用例 — 沉淀目标映射

| 纠正类型 | 示例 | 沉淀目标文件 |
|---------|------|------------|
| 表格格式/列数/标记 | "不要自动化层级这列"、"P0 要用 ❗️❗️" | `docs/qa/qa-rules.md` §7.3 |
| 预期结果措辞 | "不要写正常/成功" | `docs/qa/qa-rules.md` §7.5 禁止词表 |
| 术语/命名 | "叫 Keyless Wallet 不叫无私钥钱包" | `docs/qa/qa-rules.md` §7.45 术语统一表 |
| 写作风格 | "前置条件太啰嗦"、"不用逐一列举路径" | `docs/qa/qa-rules.md` §7.45 精简规则 |
| 软硬件侧重 | "硬件用例不需要验 App 确认页" | `docs/qa/qa-rules.md` §7.45 / §7.3.1 |
| 业务规则 | "观察账户不显示在账户 Tab" | `docs/qa/rules/<module>-rules.md` |
| 文件组织 | "Cosmos 转账应该放 transfer/ 不是 wallet/" | `docs/qa/qa-rules.md` §7.0 模块映射表 |

#### 线路 ② API 自动化 — 沉淀目标映射

| 纠正类型 | 示例 | 沉淀目标文件 |
|---------|------|------------|
| JSON 结构/格式 | "断言要放 tests 数组里不是 events" | `docs/skills/apifox-testcase-generator/SKILL.md` 或模板文件 |
| 断言逻辑 | "状态码要断言 200 不是 2xx" | `docs/skills/apifox-testcase-generator/templates/assertions-library.json` |
| 请求参数 | "vault 地址要全小写" | `docs/qa/rules/<module>-rules.md`（如 defi-rules.md §2.15） |
| 合约地址/网络参数 | "用这个合约地址" | `docs/qa/rules/swap-network-features.md` |
| 测试数据 | "用这个账户/这条链测" | `docs/skills/apifox-testcase-generator/SKILL.md` 测试数据章节 |
| 覆盖范围 | "这个接口也要覆盖边界值" | `docs/skills/apifox-testcase-generator/templates/boundary-tests.json` |

#### 线路 ③ UI 自动化 — 沉淀目标映射

| 纠正类型 | 示例 | 沉淀目标文件 |
|---------|------|------------|
| 脚本结构 | "fn 只接收 page 一个参数" | `.claude/CLAUDE.md` §Test Script Rules → 脚本结构规则 |
| 断言写法 | "不要用软断言" | `.claude/CLAUDE.md` §Test Script Rules → 断言编写标准 |
| 步骤粒度 | "每个操作独立一个 safeStep" | `.claude/CLAUDE.md` §Dashboard 实时日志规则 |
| 选择器策略 | "弹窗里要定位弹窗内部元素" | `.claude/CLAUDE.md` §弹窗/Modal 交互规则 |
| 输入方式 | "用 pressSequentially 不用 fill" | `.claude/CLAUDE.md` §弹窗/Modal 交互规则 |
| 运行时经验 | "这个元素要等 4 秒重绘" | `shared/knowledge.json`（K-NNN 条目） |
| 可复用组件 | "这个定位逻辑提取到公共库" | `src/tests/helpers/components.mjs` + `shared/ui-map.json` |
| 录制流程 | "录完要列步骤让我确认" | `.claude/CLAUDE.md` §Recording Rules |

**步骤 3：主动询问**
对于尚未写入规范的纠正点，AI 必须主动向用户确认：

```
本次会话中发现以下纠正点尚未写入规范：

线路 ①（手动用例）：
1. [具体纠正内容] → 建议写入 [目标文件 + 章节]

线路 ③（UI 自动化）：
2. [具体纠正内容] → 建议写入 [目标文件 + 章节]

是否需要将这些写入规范文件？这样下次生成时会自动遵循。
```

**步骤 4：用户确认后写入**
- 用户确认 → 写入对应规范文件 + 更新变更记录
- 用户拒绝 → 不写入，本次纠正仅在当前会话生效
- 涉及 `.claude/CLAUDE.md` 的修改 → `.cursorrules` / `AGENTS.md` 是软链，自动同步，**无需手动双写**。修改后用 `readlink .cursorrules AGENTS.md` 验证软链依然指向 `.claude/CLAUDE.md`

### 禁止行为

- 识别到纠正点但不询问，默默忽略
- 把纠正点存到 AI 私有记忆而不写入项目文档
- 在用户没确认的情况下自行写入规范
- 只更新一条线路的规范，忽略对其他线路的影响

---

## 跨线路修改影响检查

当修改任一线路的文件时，检查是否影响其他线路：

| 修改内容 | 检查影响 |
|---------|---------|
| 修改 `docs/qa/rules/<module>-rules.md` | ① 对应用例是否需更新？② API 用例的断言是否需调整？③ UI 脚本的断言是否需调整？ |
| 修改手动用例文档 | ③ UI 脚本是否需同步更新 id/name/断言？ |
| 修改 `swap-network-features.md` 合约地址 | ② API 用例的请求参数是否需更新？ |
| UI 脚本执行发现行为变化 | ① 先列差异与待确认提案，用户确认后再维护手动用例与规则，不能把当前行为直接作为新预期 |
| 新增模块规则 | `qa-rules.md` 的模块映射表是否需补充？ |

---

## 变更记录

| 日期 | 变更内容 |
|------|---------|
| 2026-11-18 | 增加 PR 输入分支：改动界定范围、需求决定预期、已有用例复用；回归输出末尾按影响列出全部有依据的代码发现，完整性与确认状态分开说明 |
| 2026-11-11 | 用户确认默认只交付 Markdown，不再生成或维护可复制版；仅明确要求时生成本地版，Jira 由 Markdown 直接同步富文本并验证表格与换行 |
| 2026-11-09 | 用户确认可复制 HTML 仅本地生成/交付/验证，不提交 Git 或 PR；清理历史跟踪，Markdown、规则与 Jira 映射仍版本化 |
| 2026-11-03 | 代码用例审查与用例驱动实机回归分成独立 skill；代码推导只先交付报告提案，用户确认后才更新原有 / 新增用例及业务预期，取代此前允许先放用例待确认章节的规则 |
| 2026-10-28 | 手动用例交付后增加 Jira 同步询问、共享 Test 编号映射、用户拒绝跳过及更新后回读验证流程；同步 Codex / Claude / Cursor 入口 |
| 2026-04-11 | 初始版本：沉淀「读代码和 bug 历史」与「用例后同步更新规则文档」 |
| 2026-04-11 | 重构为三线闭环架构：手动用例 / API 自动化 / UI 自动化各有独立流程 + 跨线路联动规则 |
| 2026-08-28 | 线路 ① 新增「需求为主、代码推导需标注确认」规则：源码反推场景单列【代码推导】章节待确认；代码与需求不一致按疑似 bug 报告（来源：用户纠正，Perps K 线布局用例） |
