# Apifox API 测试用例生成器

新增、修改与复核用例或脚本先查 `node scripts/lookup-rules.mjs --practice --module <模块>`，按 `docs/qa/rules/testing-practices.md` 选择检查与恢复路径。

> 🔧 通过 Apifox MCP 读取 API 文档，自动生成可直接导入 Apifox 的接口测试用例

---

生成或复核用例前，在仓库根目录执行 `node scripts/lookup-knowledge.mjs --scenario api-boundary --platform api`，按接口和渠道补查。按 `docs/qa/rules/qa-workflow-rules.md`「经验检索与回写」核对当前接口契约，在交付说明中记录采用编号及作用或未采用原因，不写入导入集合。

## 📋 功能概述

本 Skill 提供以下能力：
- 通过 MCP 读取 Apifox 项目的 OpenAPI 文档
- 解析接口定义，自动生成测试用例
- 包含完整的前置条件、变量、断言
- 输出 Postman Collection v2.1 格式（兼容 Apifox 导入）
- 自动生成导入说明

---

## 🎯 指令列表

| 指令 | 说明 | 示例 |
|------|------|------|
| `/api-list` | 列出所有可用的 API 接口 | `/api-list` |
| `/api-read <path>` | 读取指定接口的详细定义 | `/api-read /earn/v1/borrow/markets` |
| `/api-testcase <collection>` | 为指定接口集合生成测试用例 | `/api-testcase 5.19.0 Borrow` |
| `/api-testcase-single <path>` | 为单个接口生成测试用例 | `/api-testcase-single /earn/v1/borrow/markets` |
| `/api-refresh` | 刷新 API 文档缓存 | `/api-refresh` |

---

## 📖 详细指令说明

### `/api-list` - 列出所有 API 接口

**用途**：查看项目中所有可用的 API 接口列表

**操作步骤**：
1. 发现当前 Apifox 项目提供的工具，按 `config.json` 中的操作名匹配实际前缀和项目后缀。核对目标模块后用 `read_project_oas` 读取 OpenAPI 文档
2. 解析 `paths` 字段，提取所有接口路径
3. 按模块分组展示

**输出格式**：
```markdown
## API 接口列表

| 模块 | 接口数 | 接口路径示例 |
|------|--------|-------------|
| Earn | 53 | /earn/v1/borrow/markets |
| Wallet | 47 | /wallet/v1/account/list |
| ... | ... | ... |

总计：XXX 个接口
```

---

### `/api-read <path>` - 读取接口详情

**用途**：查看指定接口的完整定义

**参数**：
- `<path>`: 接口路径，如 `/earn/v1/borrow/markets`

**操作步骤**：
1. 在项目文档的 `paths` 中读取接口实际的 `$ref`，例如 `/paths/_earn_v1_borrow_markets.json`
2. 调用 `read_project_oas_ref_resources` 获取接口详情
3. 解析并展示接口信息

**输出格式**：
```markdown
## 接口详情：获取 Market 列表

- **路径**：GET /earn/v1/borrow/markets
- **描述**：获取支持的借贷市场列表

### 请求参数
| 参数名 | 位置 | 必填 | 类型 | 说明 |
|--------|------|------|------|------|
| X-Onekey-Request-ID | header | 是 | string | 请求ID |
| ... | ... | ... | ... | ... |

### 响应结构
...
```

---

### `/api-testcase <collection>` - 生成测试用例集合

**用途**：为指定的接口集合批量生成测试用例

**参数**：
- `<collection>`: 接口集合名称，如 `5.19.0 Borrow`、`Swap`、`Wallet`

**操作步骤**：
1. 根据集合名称匹配相关接口
2. 批量读取接口定义
3. 按 §3、§4 分别生成正常与边界用例，验证后输出 JSON 文件
4. 生成导入说明文档

**输出文件**：
```
docs/skills/apifox-testcase-generator/output/
├── {collection}-Apifox-TestCases.json    # 测试用例集合（包含所有参数）
└── {collection}-导入说明.md               # 导入指南
```

> ⚠️ **不单独生成环境变量文件**：参数直接在用例中传递，仅接口间传递的动态数据通过脚本自动写入环境变量。

> 💡 **不覆盖响应定义**：生成的用例不会覆盖接口的响应定义（返回响应、响应示例、响应字段说明等），这些是给前端看的参数定义，会完整保留。

> **DeFi · Pendle 专用**：生成或维护 **`provider=pendle`** 的 Earn 用例（如 `stake-protocol/detail`、`asset-list`、`transaction-confirmation`、`/earn/v2/stake` 等）时，**实际请求中的** `vault` 须为 **全小写** hex。Apifox 易将 Params 里裸填的 `0x…` 自动改为 EIP-55 混写，建议在 Collection **根级变量**（如 `pendle_vault_usde`）存小写值，用例里写 **`{{pendle_vault_usde}}`**，使 `url.raw`、`query`、`body.raw` 一致且发送时仍为小写。参考：`docs/qa/rules/defi-rules.md` §2.15、`Pendle-Swap-Quote-BuildTx-Apifox-TestCases.json`。其他 DeFi 协议用例不要求本条。

> **Swap 渠道最低金额前置确认**：生成或维护 Swap Apifox 用例前，必须先询问用户该渠道是否存在最低金额限制；已确认的最低金额必须写入 `docs/qa/rules/swap-rules.md` 并同步到 collection，不允许直接继承旧渠道金额表。

> **Swap 渠道 quote 跳过口径**：生成或维护任意 `Swap-*-Apifox-TestCases.json` 时，quote 阶段遇到 `HTTP 502 / 503 / 504`、请求超时、provider 条目 `errorMessage=Provider error / 渠道商异常 / 报价不可用`、或偶发 `data=[]`，应在结果中显式输出 `[\u7528\u4f8b\u540d] SKIP <provider> <reason>` 并停止当前 case 的 build；不要把这类上游瞬态问题直接记成硬失败。

**测试用例结构**见 [Postman 集合模板](templates/testcase-template.json)。导出时核对每条请求的必填项、变量来源和断言。Query 只写 key、value，保持 URL 与参数列表一致。

---

### `/api-testcase-single <path>` - 生成单接口测试用例

**用途**：为单个接口生成测试用例

**参数**：
- `<path>`: 接口路径

**输出**：沿用 §3、§4 的生成与自检要求，直接输出可复制的测试用例代码块

---

### `/api-refresh` - 刷新 API 文档

**用途**：从服务器重新下载最新的 API 文档

**操作步骤**：
1. 调用 `refresh_project_oas` 刷新文档
2. 显示更新时间和接口统计

---

## 🔧 测试用例生成规则

### 1. 前置脚本（Pre-request Script）

```javascript
// 标准前置脚本模板
pm.variables.set('requestId', pm.variables.replaceIn('{{$guid}}'));
console.log('开始测试: {接口名称}');

// 依赖检查（如果有前置依赖）
const requiredVar = pm.variables.get('varName');
if (typeof requiredVar !== 'string' || !requiredVar.trim()) {
    throw new Error('缺少必需的地址变量，请先执行对应前置接口');
}
```

### 2. 变量设置规则

**原则**：参数直接硬编码在请求中，只有接口间需要传递的动态数据才存入环境变量。

#### 直接传参（硬编码）

| 参数类型 | 示例值 | 说明 |
|----------|--------|------|
| 基础地址 | `https://api.onekey.so` | 直接写在 URL 中 |
| 网络ID | `sol--101` | 直接写在 Query 参数中 |
| 协议 | `kamino` | 直接写在 Query 参数中 |
| 测试金额 | `0.01` | 直接写在请求中 |
| 请求头 | `5.19.0` | 直接写在 Header 中 |

#### 动态传递（环境变量）

仅以下场景使用环境变量：

| 变量 | 来源接口 | 使用接口 | 提取方式 |
|------|---------|---------|---------|
| `marketAddress` | 获取 Market 列表 | 依赖该市场的接口 | 从 `data.markets` 按网络和协议筛选，核对唯一目标的 `marketAddress` |
| `reserveAddress` | 获取 Reserve 列表 | 存入金额校验等 | 从当前市场 `data.supply.assets` 精确选择目标的 `reserveAddress` |
| `orderId` | 交易构建接口 | 交易确认接口 | `pm.environment.set('orderId', data.orderId)` |

Borrow 先执行 01 清除旧值并选择市场，存入金额负例再执行 03 选择储备。候选不唯一时用已确认的地址限定目标，无法确定则阻塞依赖。使用模板 `extractionExamples` 中 01、03 的 `prerequest` 和 `code` 数组分别替换完整前置和后置脚本。沿用[导出集合](output/5.19.0-Borrow-Apifox-TestCases.json)的同轮变量核对，避免环境残留。

### 3. 断言规则

#### 按场景选择断言

逐条核对接口契约指定的 HTTP 状态、业务码（若有）和关键结果。以下只示范约定 HTTP 200、业务码 0 且有 3000ms 性能要求的正例。性能阈值需有依据，客户端超时配置不能代替性能要求。负例和限流按 §4 替换整段成功断言，不套用 `templates/testcase-template.json` 的成功码或变量提取逻辑。

```javascript
// HTTP 状态码
pm.test('响应状态码为 200', function() {
    pm.response.to.have.status(200);
});

// 响应时间
pm.test('响应时间小于 3000ms', function() {
    pm.expect(pm.response.responseTime).to.be.below(3000);
});

// 业务状态码
const jsonData = pm.response.json();
pm.test('业务状态码为 0', function() {
    pm.expect(jsonData.code).to.eql(0);
});
```

#### 根据响应结构生成的断言：

| 响应类型 | 断言模板 |
|----------|---------|
| 数组 | `pm.expect(jsonData.data.xxx).to.be.an('array')` |
| 对象 | `pm.expect(jsonData.data).to.have.property('xxx')` |
| 字符串 | `pm.expect(jsonData.data.xxx).to.be.a('string')` |
| 数值 | `pm.expect(jsonData.data.xxx).to.be.a('number')` |
| 布尔 | `pm.expect(jsonData.data.xxx).to.be.a('boolean')` |
| 非空 | `pm.expect(jsonData.data.xxx.length).to.be.above(0)` |

### 3.1 标签断言规则（交易解析类接口）

#### 规则 1：前置脚本设置验证变量

先按已确认的账户历史、接收方和标签要求确定预期。每次请求先执行以下集合前置脚本，防止上一条用例的开关残留。单条导出时放在请求前置脚本开头。

```javascript
for (const key of ['FIRST_TRANSFER', 'TRANSFERRED', 'CEX', 'CONTRACT', 'CONTRACT_TAG', 'SCAM']) {
  pm.variables.set('EXPECT_' + key, false);
}
pm.variables.set('EXPECT_CEX_NAME', '');
```

请求前置脚本只开启本条必须验证的项目。例如首次转账至交易所，两项缺一不可。

```javascript
pm.variables.set('EXPECT_FIRST_TRANSFER', true);
pm.variables.set('EXPECT_CEX', true);
pm.variables.set('EXPECT_CEX_NAME', 'Binance');
```

#### 规则 2：统一后置断言脚本

以下脚本适用于约定 HTTP 200、业务码 0、存在 To 地址组件的标签接口。与[交易解析集合](output/Transaction-Parse-Apifox-TestCases.json)共用同一组预期。缺少预期、字段或任一必需标签均不能通过。普通地址和使用其他响应结构的接口另按其契约编写独立断言，禁止根据响应选择用例类型。

```javascript
pm.test('交易解析与本次指定的地址标签一致', function () {
  pm.expect(pm.response.code).to.eql(200);
  const res = pm.response.json();
  pm.expect(res.code).to.eql(0);
  const components = res.data?.display?.components;
  pm.expect(Array.isArray(components)).to.eql(true);
  const to = components.find(c => c?.type === 'address' && ['至', 'To'].includes(c.label));
  pm.expect(!!to, '缺少 To 地址组件').to.eql(true);

  const tags = to.tags ?? [];
  pm.expect(Array.isArray(tags)).to.eql(true);
  const has = names => tags.some(tag => typeof tag?.value === 'string' &&
    names.some(name => name.toLowerCase() === tag.value.toLowerCase()));
  const first = has(['首次转账', 'Initial Transfer']);
  const previous = has(['已转账', 'Transferred', 'Interacted before']);
  const contractTag = has(['合约', 'Contract', 'Smart Contract']);
  const exchange = pm.variables.get('EXPECT_CEX_NAME');
  const checks = {
    FIRST_TRANSFER: first && !previous,
    TRANSFERRED: previous && !first,
    CEX: has(exchange ? [exchange] : ['Binance', 'OKX', 'Bybit', 'Coinbase', 'Kraken', 'Bitget', 'Kucoin', 'Gate', 'HTX', 'Novadax']),
    CONTRACT: res.data?.parsedTx?.to?.isContract === true || contractTag,
    CONTRACT_TAG: contractTag,
    SCAM: has(['诈骗', '诈骗地址', 'Scam', 'Phishing', 'Fraud', 'Malicious']),
  };
  const expected = Object.keys(checks).filter(key => {
    const flag = pm.variables.get('EXPECT_' + key);
    pm.expect([undefined, false, true, 'false', 'true'].includes(flag), key + ' 开关格式错误').to.eql(true);
    return flag === true || flag === 'true';
  });
  pm.expect(expected.length > 0, '缺少独立的标签预期').to.eql(true);
  for (const key of expected) {
    pm.expect(checks[key], '未满足 EXPECT_' + key).to.eql(true);
  }
});
```

`EXPECT_CONTRACT` 允许以已解析的合约标记或合约标签证明身份。明确要求显示标签时开启 `EXPECT_CONTRACT_TAG`。交易所和诈骗标签必须来自 To 组件。已知交易所名称时同时填入 `EXPECT_CEX_NAME`，避免另一家交易所的标签也能通过。合约名、风险等级或 `displayType` 若有明确要求，另按确认的样本逐项核对。

#### 规则 3：用例必须使用实际入参

生成用例时**必须使用实际可用的请求参数**，不能使用占位符或虚假数据：

| 链类型 | 正确示例 | 错误示例 |
|--------|---------|---------|
| EVM | `0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B` | `0x1234...` |
| BTC | `bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq` | `bc1q123...` |
| LTC | `LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9` | `ltc1q123...` |

> **重要**：生成用例前先通过 `/api-read` 获取接口示例数据，使用示例中的实际参数。

#### 规则 4：常见标签映射

| 场景 | 标签 value | displayType |
|------|-----------|-------------|
| 首次转账 | `Initial Transfer` | `warning` |
| 已转账过 | `Transferred` / `Interacted before` | `info` |
| 交易所地址 | `Binance` / `Coinbase` / `OKX` / `Kraken` | `default` |
| 诈骗地址 | `Scam` / `Phishing` / `Malicious` | `warning` |
| 合约地址 | `Contract` / 合约名称 | `warning` |

#### 规则 5：用例结构统一

| 组成部分 | 必须 | 说明 |
|----------|------|------|
| 前置脚本 | 是 | 设置 `EXPECT_FIRST_TRANSFER` 等验证变量 |
| 统一后置脚本 | 是 | 使用上述统一断言脚本 |
| 实际入参 | 是 | 使用真实可用的请求参数 |
| 日志输出 | 推荐 | `console.log` 记录标签便于调试 |

### 4. 边界测试用例规则

单接口与批量生成均先读 [通用规则 §4.1](../../qa/qa-rules.md)、模块规则及本次方法和路径的请求、响应契约。以可用正例为基线，每次只改一个条件。上下限、是否含等号、取值单位或错误语义缺失、冲突时，在交付说明列出待确认项，不生成猜测性断言或计为已覆盖。

| 适用条件 | 取值与判定 |
|----------|------------|
| 必填、可选、可空 | 对比缺字段、JSON `null`、空串、纯空白、字符串 `"null"`。缺参从请求实际序列化位置删除，Query 同步修改 `url.raw` 与 `url.query`。Query 字符串不冒充 JSON 空值。可选字段省略时核对默认行为。 |
| 格式与范围 | 按类型、枚举及长度单位取合法与非法值。每个阈值取相邻下值、等值、相邻上值，不可表示时取最近可达值并说明。按契约决定 0、负数、空值是否合法。模板的 `invalidValues` 只是候选数据。 |
| 金额 | 用十进制字符串或最小单位整数，区分业务限额、精度和步长。按当前可用额、费用币种、预留及限额计算 Max，单测超出一步与超精度一位（末位非零）。超精度按契约验证拒绝或明确的舍入结果。 |
| 限流 | 仅在允许测试限流的环境按已知计数范围及时间窗验证。窗内允许的末次请求和窗口恢复后首个请求走正例，超额请求单独断言限流状态及错误码。仅按契约校验 `Retry-After` 的格式和范围。 |

限流模板的 `retryAfterSeconds` 省略或为 `false` 时不检查该响应头，`true` 表示只查非负整数秒。已确认范围时传入 `{min, max}`，两端均包含，均为非负安全整数。固定值使用相同的上下限。开区间按相邻整秒换算。若契约采用日期格式，改用对应日期断言。

使用 [边界模板](templates/boundary-tests.json) 时逐项检查：

1. **确定判据**。缺参和非法值须同时匹配指定 HTTP 状态、业务码、目标字段及原因。模板以 `error.field/reason` 为例，按实际响应结构取值。仅返回消息时匹配契约中明确对应字段和原因的文本。无业务码的接口按契约校验等价的结构化错误。空数据、任意非零码、无关消息、鉴权失败、限流或服务异常不能证明参数校验生效。Swap 报价遇上游瞬态问题沿用专用跳过规则，不计通过。
2. **匹配响应类型**。`validParamValue` 核对具体业务字段与值。`amountBoundary` 适用返回 `data.result` 的金额校验接口，拒绝时还要匹配指定告警码。若由参数层拒绝，改用 `invalidParamValue`。限流模板只用于拒绝阶段。其他响应形态按契约调整字段路径及断言。
3. **填入实值**。从契约填入 `status`、`code` 及对应的 `field/reason`、`field/value`、`reason` 或 `retryAfterSeconds`。将 `event.test` 作为后置脚本行数组，逐行执行 `line.replace('"{{contract}}"', () => JSON.stringify(contract))`。保留原值类型，不从待测响应反推预期。名称与金额标记也须替换为实值，导出前检查引用及语法，只保留有来源的运行时变量。
4. **验证**。每类断言用匹配样本和错码、错字段等反例验证。分批生成时不得因 `maxBoundaryTestsPerParam` 截掉独立分支。维护模板及导出集合时运行 `node --test scripts/qa/apifox*.test.mjs`。缺少部分契约时照常检查已确认的必要条件。负例遇到成功放行、服务异常或空响应时判失败。仅缺少具体拒绝原因的依据时将归因标为未验证，运行环境不能表达跳过时明确阻塞。详见 [Borrow E01–E04](output/5.19.0-Borrow-导入说明.md)。

### 5. Swap 模块 API 测试规则

生成 **Swap 相关**接口（询价、构建等）的 Apifox 用例时，必须遵守以下规则。**来源**：`docs/qa/rules/swap-rules.md`、`docs/qa/rules/swap-network-features.md`。

#### 5.1 生成前必读

- **必须先阅读** `docs/qa/rules/swap-rules.md` 中的：**渠道与网络支持矩阵**、**兑换类型覆盖**、**多链测试覆盖原则**、**代币合约地址规则（不同网络维护的 USDC/USDT 等合约地址表）**。
- **网络特性与地址来源（强制）**：生成 Swap 用例时必须先读取 `docs/qa/rules/swap-network-features.md`；代币合约地址与账户地址以该文档为唯一维护来源（source of truth）。
- 历史 JS 脚本中维护的代币地址、网络 ID（如 `scripts/swap-quote-sse/CHANNEL_CONFIG.js`）仅作**辅参考**，**以 `swap-rules.md` / `swap-network-features.md` 为最终准则**。

#### 5.2 询价接口（GET /swap/v1/quote）

§5.2 至 §5.7 约束正常请求。参数负例从完整请求只改目标字段，按 §4 判断，不继续构建交易。

| 规则 | 说明 |
|------|------|
| **Query 必须完整** | 请求必须带齐所有服务端要求的 Query 参数；缺参会导致 422 无效参数。 |
| **Apifox 使用 url.query** | 除 `url.raw` 外，必须显式写 `url.query` 数组（每项 `key`、`value`），保证 Apifox 的「Query 参数」面板有默认参数，避免 Params 为空报错。 |
| **必含参数** | fromTokenAddress、toTokenAddress、fromTokenAmount、fromNetworkId、toNetworkId、protocol、userAddress、slippagePercentage、autoSlippage、receivingAddress、kind、toTokenAmount、**denySingleSwapProvider**（可为 `""`）。 |
| **protocol** | 与现有 Swap 用例保持一致（如小写 `swap`）。 |
| **断言** | HTTP 200；业务码 `code === 0`；`data` 中含对应渠道报价（如 0x 用例需含 provider 含 `0x`）。询价/构建的 **provider 断言**与下方 5.5 写法一致。 |

#### 5.3 兑换类型维度

- **同链**：主币<>代币、代币<>主币、代币<>代币（3 种必须覆盖）。
- **跨链**：主币<>主币、主币<>代币、代币<>主币、代币<>代币（4 种）。
- 按渠道生成时，每个渠道至少覆盖上述兑换类型；按「类型」维度生成时，每种类型下用变量（如 testCases 数组）覆盖多网络。
- **例外：1inch Fusion** 仅支持 ERC20<>ERC20，同链只生成「代币<>代币」用例（主币<>代币、代币<>主币不生成 Fusion 用例）。

#### 5.4 渠道与网络

- 按 `swap-rules.md` 的**渠道与网络支持矩阵**生成用例（0x、1inch、1inch Fusion、Jupiter、CowSwap、OKX、Panora 等各支持网络不同）。
- 网络 ID 格式：EVM 为 `evm--<chainId>`（如 `evm--1`、`evm--43114`），其他链见 swap-network-features.md。
- 各网络使用该渠道支持的代币地址（主币填空字符串 `""`）。

#### 5.5 构建接口（POST /swap/v1/build-tx）与 provider 写法

- **路径**：`POST /swap/v1/build-tx`（不是 `/swap/v1/build`）。
- Body 为 JSON，需包含：fromTokenAddress、toTokenAddress、fromTokenAmount、**toTokenAmount**（必填，可为预估收到数量或任意值如 `"1"`）、fromNetworkId、toNetworkId、protocol、**provider**、userAddress、receivingAddress、**slippagePercentage**（**必须为 number**，如 `0.5`，不能为字符串 `"0.5"`）、kind（如 `"sell"`）、**walletType**（如 `hd`）。**不要**传 `autoSlippage`（构建接口不需要）。
- **provider 统一写法**（每个渠道一致）：首字母大写 `Swap` + 渠道名，如 `Swap0x`、`Swap1inch`、`SwapJupiter`、`CowSwap`、`SwapOKX`、`SwapPanora`。构建请求与询价断言中的 provider 均按此规范。
- 断言：HTTP 200；业务码 `code === 0`；**`data.tx` 存在且非空**（响应结构为 `data.tx`，不是 `data.result`）。

#### 5.6 集合组织方式

- **按渠道与兑换类型**：每个渠道下 3 条（主币<>代币、代币<>主币、代币<>代币），每条为单请求 + 单次断言。
- **按兑换类型 + 多网络**：每条用例为一种兑换类型，用例内用脚本循环多网络（testCases 数组 + runCase），请求 URL 与脚本中 params 保持一致（含 denySingleSwapProvider），且主请求的 `url.query` 填默认参数。

#### 5.7 渠道生成前探测（强制）

- 生成渠道用例前，必须先用目标参数调用 `/swap/v1/quote` 做可用性探测，再落地用例。
- **Exodus**：仅保留命中 `SwapExodusBridge` 且返回 `quoteResultCtx` 的组合。
- **1inch Fusion**：仅保留命中 `Swap1inchFusion` 且返回 `quoteResultCtx` 的组合；仅生成 ERC20<>ERC20。
- **Jupiter**：仅保留 Solana 网络组合，且 build 阶段必须验证返回 `data.tx`。
- 探测失败（空路由/缺关键上下文）的组合，单独归档为预期失败，不混入成功用例。

---

## 📁 输出文件格式

### 测试用例 JSON 格式

按 [Postman Collection v2.1 模板](templates/testcase-template.json) 组织，完整实例见 [Borrow 集合](output/5.19.0-Borrow-Apifox-TestCases.json)。保留请求方式、必需请求头和前后置脚本。GET 使用查询参数，不追加同名请求体。

Borrow 的 `GET /earn/v1/borrow/check-amount` 正例必须带齐 `networkId`、`provider`、`marketAddress`、`reserveAddress`、`accountAddress`、`action`、`amount`。从同一市场和账户的有效请求只改变目标参数，保留可核对的输入差异。导出前检查请求数量和每个脚本，不能把空响应定义当成成功契约。

---

## 🚀 使用示例

### 示例 1：生成 Borrow 模块测试用例

```
用户: /api-testcase 5.19.0 Borrow

AI: 正在为 5.19.0 Borrow 接口集合生成测试用例...

✅ 已生成以下文件：
- docs/skills/apifox-testcase-generator/output/5.19.0-Borrow-Apifox-TestCases.json (23 个用例)
- docs/skills/apifox-testcase-generator/output/5.19.0-Borrow-导入说明.md

导入步骤：
1. 打开 Apifox → 设置 → 导入数据
2. 选择 Postman Collection v2 格式
3. 上传 TestCases.json 文件
```

### 示例 2：查看单个接口详情

```
用户: /api-read /earn/v1/borrow/markets

AI: ## 接口详情：获取 Market 列表

- **路径**：GET /earn/v1/borrow/markets
- **描述**：获取支持的借贷市场列表
...
```

### 示例 3：为单个接口生成用例

```
用户: /api-testcase-single /earn/v1/borrow/check-amount

AI: 为 check-amount 接口生成的测试用例：

{
  "name": "金额校验",
  "event": [...],
  "request": {...}
}
```

---

## ⚙️ 配置项

### 默认配置

在生成测试用例时使用的默认值：

```yaml
# 基础配置
baseUrl: https://api.onekey.so
responseTimeout: 3000  # 响应超时时间 (ms)

# Solana 网络默认值
networkId: sol--101
provider: kamino
# marketAddress 由 01 在当前运行中提取，缺失时不得沿用默认地址

# 请求头默认值
X-Onekey-Request-Currency: usd
X-Onekey-Request-Locale: en
X-Onekey-Request-Theme: light
X-Onekey-Request-Platform: android-apk
X-Onekey-Request-Version: 5.19.0
X-Onekey-Request-Build-Number: 2000000000
```

### 自定义配置

可通过指令参数覆盖默认配置：

```
/api-testcase 5.19.0 Borrow --network=eth--1 --version=5.20.0
```

---

## 📚 相关资源

- [Apifox 导入文档](https://apifox.com/help/api-docs/import)
- [Postman Collection 格式](https://schema.postman.com/)
- [项目 QA 规则](../../qa/qa-rules.md)
- [Swap 模块测试规则](../../qa/rules/swap-rules.md)（生成 Swap API 用例前必读）
- [Swap 网络特性](../../qa/rules/swap-network-features.md)

---

## 🔄 版本历史

| 版本 | 日期 | 更新内容 |
|------|------|---------|
| 1.4.1 | 2026-12-14 | 交易解析按请求预期核验标签，限流校验约定的等待秒数范围，未确认的历史负例不计通过 |
| 1.4.0 | 2026-12-14 | 区分参数错误、合法边界、金额校验与限流，按接口契约核验状态和具体原因 |
| 1.3.0 | 2026-02-28 | 新增 5. Swap 模块 API 测试规则：询价必含 query/denySingleSwapProvider、url.query 显式、兑换类型与渠道网络矩阵、构建接口 body、集合组织方式 |
| 1.2.0 | 2026-02-02 | 重构断言方案：前置脚本+统一后置脚本，支持 CEX/合约/诈骗场景自动识别 |
| 1.1.1 | 2026-02-02 | 修正 displayType 映射（warning/default），精简代码示例 |
| 1.1.0 | 2026-02-02 | 新增 3.1 标签断言规则，规范交易解析类接口的标签验证 |
| 1.0.0 | 2026-01-05 | 初始版本，支持基础测试用例生成 |
