# Market 与 Perps 接口自动化

**每日生产巡检第三组**覆盖 Market 和 Perps。2026-12-16 核对的基准为 Market 92 项、Perps 25 项，其中包含两项已授权的生产操作。后续按 `npm run --silent test:api:catalog -- --json` 的 `dailyMarketPerps` 逐项核对，新增已登记只读用例自动纳入。

| 入口 | 覆盖范围 |
|---|---|
| `market` | Market 基础查询。单独生成本轮生产报告时加 `--market` |
| `market-perps` | Market 和 Perps 基础 GET 查询。命令行和面板均可选测试或生产，面板默认测试 |
| `market-perps-daily` | 生产只读。基础查询加 Perps 018、019、022–025，不申请地址或构建 |
| `market-perps-daily --with-perps-actions` | 每日生产入口。完成上述只读项后执行 Perps 020 和 021，复用本轮已查询的必要前置 |
| `perps-deposit` | 独立排查入口，复用 001、005、006、014、015，另含 018–023。020 与 021 默认关闭 |
| `perps-orders` | 只读复查 022、023，可追加 024、025。合并报告时订单状态只计一次 |

各入口有重叠，不能直接相加。另有 44 项 Perps 客户端离线回归，单独统计。

## 依据和范围

按 Apifox 项目 3790406 的 [QA 自动化场景目录](../../../src/tests/api/modules/scenarios.json)、OpenAPI 参数与响应、客户端 `69a579bad8` 和 [Market 规则](../rules/market-rules.md)、[Perps 规则](../rules/perps-rules.md) 重新设计。场景编号用于追溯业务范围。目录快照只保留名称、步骤数量和环境等元数据，本地未导入云端脚本。原场景每一步的变量、请求和断言尚未逐项比对。

- 基础查询每项只发一次登记的 GET。OneKey 接口要求 HTTP 200、数值型业务码 0 和有效业务字段。Hyperliquid 和 LI.FI 按各自的响应结构验证。业务错误、空响应体、错对象、错网络、数值异常均不能计为通过。
- 无样本可核验时按各用例约定跳过，保留原因。指定的空页或必命中样本按下表断言。HTTP 401、403、429、超时或断连时暂停该服务的后续请求，保留未执行项。Market 业务限频 20344 也暂停该服务。Market 与 Perps 在同一次专项巡检中共享暂停状态。
- 个人持仓和图表买卖点使用同一个 Solana 测试账户。充值状态和记录使用用户提供的 EVM 观察地址。不读取个人钱包、密钥或 Apifox 令牌。失败证据只保存在本地，遮盖账户地址、充值记录编号、钱包编号和交易哈希。

## Market

以下编号均带 `API-MARKET-` 前缀。主查询使用 Solana USDC，第二组资产使用以太坊 WETH。以太坊合约按地址忽略大小写，Solana 地址保留大小写。

| 编号 | Apifox 场景 | 请求与数据 | 核心断言 |
|---|---|---|---|
| API-MARKET-001、API-MARKET-031 | token 列表 7549742 | `/utility/v2/market/token/list`，Solana 和以太坊均传 `page=1`、`limit=20`，按流动性降序请求 | 检查完整列表的币种与网络、同链地址唯一性、精度、价格和总数。后端返回全量数据，前端限制展示数量 |
| API-MARKET-002、API-MARKET-030 | token 详情 7549758 | `/utility/v2/market/token/detail`，USDC 和 WETH | 网络、合约、符号、6 或 18 位精度、正价格及两项 WebSocket 能力。拒绝错误代币和错链 |
| API-MARKET-003、API-MARKET-013、API-MARKET-015–API-MARKET-017、API-MARKET-019、API-MARKET-023、API-MARKET-025、API-MARKET-026 | token K 线图 7554032 | `/utility/v2/market/token/kline`，按请求时刻计算已收盘区间 | 9 个周期，时间戳单位为秒，时间递增、不重复、不越界。校验开高低收、成交量与数据格式 |
| API-MARKET-004 | 交易历史 7560813 | `/utility/v3/market/token/transactions`，最多 10 条 | 哈希、交易者、时间、游标、方向和数量。买入查 to，卖出查 from，目标只出现一次 |
| API-MARKET-005、API-MARKET-009 | holders 7560817 | `/utility/v2/market/token/top-holders`，USDC 和 WETH，均不传账户 | 业务成功且榜单为空数组时，按第三方暂无数据跳过。非空时检查持币人去重、数量为正、估值非负。amountRatio 在 0–1，percentage 在 0–100，保留小数精度 |
| API-MARKET-006、API-MARKET-008 | 搜索 7590067 | `/utility/v2/market/search`，合约与 USDC 符号两种输入 | 按已知网络和合约定位真实资产。拒绝同名错币、重复目标、错误精度或价格 |
| API-MARKET-007 | 我的持仓 7560828 | `/utility/v2/market/account/portfolio`，固定 Solana 测试账户、USDC、美元计价 | 核对账户、币种、持仓量、价格和估值。盈亏开关打开时检查四个盈亏字段，允许负数与零。关闭时占位字符串不作数值计算 |
| API-MARKET-027 | 客户端扩展 | `/utility/v2/market/basic-config`，configVersion=2 | 网络标识唯一、名称有效，刷新间隔为正，最低流动性非负。若有 perpsCategories，检查分类编号唯一、名称有效 |
| API-MARKET-032 | 搜索推荐 | `/utility/v2/market/trending`，无参数 | 按网络与地址去重，区分原生币和合约币。校验各项报价与流动性，无正价样本单列跳过 |
| API-MARKET-033 | 钱包首页 | `/utility/v1/market/asset/list`，top_coins、USD、第一页、limit=3 | 资产 ID 唯一，核对价格、成交量、市值、涨跌和走势，不固定热门排名 |
| API-MARKET-034 | 聚合资产 | `/utility/v1/market/asset/detail`，assetId=btc、USD | 核对 BTC 身份、报价、市值及选中或可选网络中的 btc--0 原生币，拒绝同一变体指向不同资产 |
| API-MARKET-035、API-MARKET-036 | 股票行情与选择器 | `/utility/v1/stocks` 按市值降序请求，`/utility/v1/stocks/search` 查 aapl，均 limit=20 | 检查 stockId 去重、资产类型、USD 及已返回的行情。搜索核对 AAPL 的编号、代码和股票类型 |
| API-MARKET-037 | 图表买卖点 | `/utility/v2/market/account/token/transactions`，Solana USDC、USD，查询最近 7 天 | 按请求时的秒级窗口校验时间、账户和资产回显、买卖方向、交易哈希、双方数量及游标。无记录单列跳过 |

**K 线周期**按客户端「全部时间周期」顺序请求 `1m`、`5m`、`15m`、`30m`、`1H`、`4H`、`1D`、`1W`、`1M`。对应编号依次为 013、015、016、017、003、019、023、025、026。保留原编号，区分分钟 `1m` 和自然月 `1M`。月线使用自然月，允许稀疏成交产生空档。接口未指定分桶时区，本地分别检验 UTC 和 UTC+8 两种边界，整组须符合一致的时区与周期。长字段十进制文本和客户端紧凑数值各自校验，禁止混用及四舍五入后比较。

实现见 [Market 查询](../../../src/tests/api/modules/market.mjs)、[资产与股票](../../../src/tests/api/modules/market-discovery.mjs)、[K 线](../../../src/tests/api/modules/market-kline.mjs)。离线反例见 [行情与持仓](../../../scripts/qa/api-market.test.mjs)、[资产与搜索](../../../scripts/qa/api-market-discovery.test.mjs)、[K 线跨月、错位与精度](../../../scripts/qa/api-market-kline.test.mjs)。

### 主分支 Market API 增量

本地原有 26 项保留。按 [PR #155 的 7 个分组](https://github.com/OneKeyHQ/QA-AGENTS/blob/c418aac3610f999f58e497db7592357640506d84/src/tests/api/market/data/groups.mjs)展开 32 条用例的 68 个输入，去掉两次重复查询，新增 66 项。每个独立请求单独判定，避免同组某条通过掩盖其他链失败或跳过。下表的编号省略 `API-MARKET-`。

| 检查 | 新增编号 | 补充前 → 补充后 | 请求和预期 |
|---|---|---:|---|
| 代币列表 | 101–115 | 2 → 17 | 9 链各查一次，第 110 项发送空 `networkId=` 查全链，111 按面板预期核对 Solana 第 2 页空列表，112–115 分别按 liquidity、mc、v24hUSD、v24hChangePercent 降序请求。均传 limit=20、type=trending、timeFrame=4、currency=usd、minLiquidity=5000。核对首项 10 个字段，逐项校验数据与同链地址去重 |
| 代币详情 | 201–209 | 2 → 11 | Solana TRUMP、BSC ASTER、Ethereum SHIB、Polygon WMATIC、Base AERO、Arbitrum AAVE、Avalanche JOE、Optimism VELO、Sui SUI。核对网络、目标合约、符号、精度、价格、原生标记及订阅能力 |
| K 线 | 301–318 | 9 → 27 | 7 链 13 个小时线样本，加 TRUMP 其余 5 档。TRUMP 1H 同时对应 MARKET-KLINE-001 和 MARKET-KLINE-INT-003。保留主分支查询跨度，每次按已收盘窗口取数，沿用上文 9 档的校验逻辑 |
| 公开成交 | 401 | 1 → 2 | TRUMP 的 `/utility/v2/market/token/transactions` 走 offset 分页，省略可选 limit 和 offset，校验成交方向、时间、金额和标的。原 v3 仍要求分页游标和 limit=10 |
| 公开持币榜 | 501–504 | 2 → 6 | 追加 TRUMP、ASTER、SHIB 和 AERO。合法空榜跳过，列表缺失、错链、重复地址、异常金额或占比失败 |
| 关键词与合约搜索 | 601–609、611–617、619–620 | 2 → 20 | 9 个中英文关键词和 9 个独立合约。ASTER 合约在主分支第 2、8 项相同，均指向 612。按链匹配地址，核验币种、精度、正价格及重复命中。面板未提供链的两个 EVM 合约按 EVM 网络类型及合约核验 |
| 热门推荐 | 701 | 1 → 2 | 另查 `/utility/v2/market/token/trending`，与原 `/utility/v2/market/trending` 分开核对。空对象失败，合法空数组跳过 |
| 其他 | 保留 007、027、033–037 | 7 → 7 | 我的持仓、基础配置、Top Coins、BTC 详情、股票列表、股票搜索和买卖点 |

**样本依据**。6 个合约精度见 `simulators/testdata/builtin-tokens/`，Polygon 同一合约兼容旧 WMATIC 和 [WPOL](https://polygonscan.com/address/0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270)。SUI 的原生标记和精度参考客户端及 Sui SDK。[VELO](https://optimistic.etherscan.io/token/0x9560e827af36c94d2ac33a39bce1fe78631088db) 与 [JOE](https://snowtrace.io/address/0x6e84a6216eA6dACC71eE8E6b0a5B7322EEbC0fDd?chainid=43114) 各按对应网络的代币合约核验。上游 JOE 样本与 [LFJ 的 Avalanche JoeToken](https://developers.lfj.gg/amm/contracts) 不符，207 和 310 共用修正后的合约。禁止根据待测响应自动替换合约。

**追溯与复测**。在 `npm run --silent test:api:catalog -- --json` 的 `marketPanel` 中查 `panelRefs`，后缀 `#n` 是从 1 开始的遍历序号。跨分组重复的来源均保留。参见[主分支增量](../../../src/tests/api/modules/market-panel.mjs)、[搜索样本](../../../src/tests/api/modules/market-panel-search.mjs)、[请求对照和异常回归](../../../scripts/qa/api-market-panel.test.mjs)。请求对照忽略动态时间，另测各档跨度和截止时间。

## Perps

以下编号均带 `API-PERPS-` 前缀。基础查询覆盖配置、行情、资产目录和指定观察地址的 Unifold 充值信息。

| 编号 | 来源 | 请求与数据 | 核心断言 |
|---|---|---|---|
| API-PERPS-001 | Hyperliquid 7642500 相关 | `/utility/v1/perp-config`，assetTypeVersion=3 | 推荐配置、TTL、费率、标签、别名和功能开关。configVersion 接受有限数字或非空文本。逐网络检查已配置的充值代币标识、精度、原生和默认标记 |
| API-PERPS-002–API-PERPS-004、API-PERPS-007–API-PERPS-013、API-PERPS-016、API-PERPS-017 | 客户端行情扩展 | `/utility/v2/market/perps/token-list`，assetTypeVersion=3，每类一次 | 核对分类参数和可选回显、更新时间、完整名称唯一性、标记价、杠杆、成交量、未平仓量、前日价格、涨跌幅和资金费率。保留 DEX 前缀，允许负费率和负涨跌幅 |
| API-PERPS-005、API-PERPS-006 | [充值支持资产规则 §9](../rules/perps-rules.md) | `/wallet/v1/perp/unifold/supported-assets`，HyperCore 1337，分别指定永续和现货 USDC | 目标回显、来源链与代币组合、币种标记、精度、最低存款金额、预计时间和滑点。只查目录，不申请地址 |
| API-PERPS-014 | 充值 7642511 相关 | `/wallet/v1/perp/unifold/activation-status`，仅 recipientAddress | 账户存在、赞助和受限标记须为布尔值。激活费为非负十进制字符串。通过只说明响应有效 |
| API-PERPS-015 | 充值 7642511 相关 | `/wallet/v1/perp/unifold/deposit-executions`，仅 recipientAddress | 编号去重、收款人匹配、终态与状态一致、目标交易哈希列表及已提供的精度与金额。可空字段保留缺省语义。空列表跳过 |

行情编号 002–004 对应 `all`、`hot`、`crypto`，007–013 对应 `newList`、`stocks`、`metals`、`indices`、`commodities`、`pre-ipo`、`forex`，016、017 对应 `pre-launch`、`etfs`。分类由客户端读取 Market 基础配置。维护时核对实际分类和自选使用的 `all`，新增分类先核实再登记。接口没有回显分类时，仅验证请求参数和行情内容，不能据此证明每个标的的分类归属。

[充值状态与记录](../../../src/tests/api/modules/perps-unifold.mjs)按客户端契约区分等待、处理中和延迟（waiting、pending、delayed）与已结束（succeeded、failed、refunded）。历史上某笔存款失败或退款，只要状态和数据一致，查询可以通过。记录是否存在与账户是否有余额分开判断。

### 账户历史和充值

按客户端 `428cbae14a` 的[账户历史](../../../src/tests/api/modules/perps-ledger.mjs)、[Unifold 地址选择](../../../src/tests/api/modules/perps-address.mjs)和[钱包充值](../../../src/tests/api/modules/perps-wallet-deposit.mjs)分别核对。015 为空只说明 Unifold 暂无执行记录。查看存款和转账要查 018，确认历史交易到账再核对 024 和 025。

| 编号 | 接口或数据来源 | 核心断言 |
|---|---|---|
| API-PERPS-018 | Hyperliquid `POST /info`，`userNonFundingLedgerUpdates` | 只读查询近 730 天账本。验证时间窗口、哈希及已知类型的金额和费用。按客户端过滤后取最新 200 条，再按哈希去重 |
| API-PERPS-019 | Hyperliquid `POST /info`，`userAbstraction` | 只读查询收款账户模式。`unifiedAccount` 对应 HyperCore 现货 USDC，其他已支持模式对应永续 USDC。未知模式阻止地址申请 |
| API-PERPS-020 | **生产地址申请** `POST /wallet/v1/perp/unifold/deposit-address` | 按 019 选定一个到账目标，申请一次。核对会话、收款账户、目标、默认地址和钱包列表。按来源链类型匹配钱包，优先主钱包，再按 005 或 006 逐项检查代币与网络组合。缺钱包判失败，未知地址格式单列跳过 |
| API-PERPS-021 | **生产询价与构建** `POST /swap/v1/perp-deposit-quote` | 样本为 Ethereum 20 USDC。核对输入、预计到账额、渠道、[HyperCore 1337 永续 USDC](https://li.quest/v1/tokens?chains=1337) 的合约和 6 位精度，以及返回的交易结构。无 `tx` 时构建未验证 |
| API-PERPS-022、API-PERPS-023 | `GET /swap/v1/perp-deposit-order-status` | 分别查询 Arbitrum 原生 USDC 直充与 Swap 跨链充值。核对来源链、交易、状态和可选回显。有跨链来源交易但缺少原订单号时，每日跳过 023，仍可核对 025。手动复查若返回 `Tx-State invalid orderId`，记录订单查询受阻 |
| API-PERPS-024 | Hyperliquid 账本 | 复用本轮 018。接口正常且无对应直充记录时跳过。有记录时核对来源、`deposit` 类型与金额格式 |
| API-PERPS-025 | LI.FI `GET /v1/status` 与 Hyperliquid 账本 | 复用本轮 018。核对状态、双端哈希、链、账户、目标资产及金额格式。无对应记录且无字段冲突时跳过。合法空账本仍需检查 LI.FI 接口 |

**生产操作与防重**。Perps 的地址申请和充值询价与构建已获每日生产授权，面板、日巡和独立命令共用 `shared/results/api/daily/` 下的防重记录。

| 适用条件 | 处理规则 | 例外情况 |
| --- | --- | --- |
| 生产执行 020 或 021 | 核验本轮配置、账户模式和收款资格。020 还要核验对应的支持资产目录，021 要核验已配置的来源 USDC。通过后才发送 | 前置不满足、服务暂停、已停止或跨上海日期时不发该操作。只读模式和测试环境均不允许这两项 |
| 发送前 | 按用例编号和上海日期分别登记。每项每天最多发送一次，禁止重试，不能通过重启、重跑或更换入口绕过防重 | 020 和 021 分别判定。任何一项结果未知、只有发送登记或记录损坏时，跨日仍阻塞该项，先核实服务端原操作 |
| 结果核对 | 按上表验证地址和构建结果。021 可能创建真实待支付订单，构建成功不等于到账 | 不签名、不支付、不广播、不实际充值或转账，不使用新订单替代历史样本 |

**历史与到账**。面板和每日巡检只验证记录查询接口是否正常，记录缺失、接口错误和访问受限分别显示跳过、失败和阻塞。单跑 024、025 会按需读账本，有对应样本即可检查，无需真实入金。只有明确要求用历史样本严格复核时才用 CLI 的 `perps-orders --verify-receipts` 校验完成状态和精确到账金额。

订单查询与[到账核对](../../../src/tests/api/modules/perps-receipts.mjs)各自保留结果。目标交易哈希或新报价订单号都不能代替历史订单号。地址组合通过只说明当前目录中每个来源都匹配到有效格式的钱包，未实际向这些地址转账。

### 客户端离线回归

[离线测试工具](../../../scripts/qa/perps-client-fixture.mjs) 选取本地 app-monorepo 已审核的方法，在内存中替换账户、签名与网络服务。默认使用相邻仓库，也可通过 `APP_MONOREPO_PATH` 指定。缺少源码或方法指纹变化时明确跳过对应组。涉及精度计算的测试还会校验客户端的 bignumber.js。

| 关联场景 | 离线测试 | 尚未联调 |
|---|---|---|
| [Perps 充值 7642511](../../../scripts/qa/api-perps-sensitive.test.mjs) | 5 项。资格检查、切换账户、异常中断、目标与收款人回显不匹配、空地址和业务失败不自动补发 | 新申请地址的真实入金、延迟与分次入账 |
| 签名测试 7647825 | 4 项。账户与网络、结构化消息、一次性读取、无地址、取消和异常返回 | 原场景签名协议逐步核验、设备确认、真实签名及提交 |
| [成交历史](../../../scripts/qa/api-perps-orders.test.mjs) | 6 项。缓存与强刷、两年窗口与时间对齐、REST 和推送合并去重、切账户、断连 | 真实成交与推送重连 |
| [订单参数](../../../scripts/qa/api-perps-orders.test.mjs) | 6 项。目标账户、标的身份与 DEX、限价有效方式、市价路径、止盈止损方向和只减仓、异常不重发 | 实际滑点换算、签名、撮合与成交 |
| [反手](../../../scripts/qa/api-perps-reverse.test.mjs) | 9 项。多空反向两倍数量、8% 滑点参数、10 美元最低金额与最大可交易量相邻值、精度、切换账户与仓位变化、重复确认和失败恢复 | 界面渲染、真实订单与成交后的持仓 |
| [分时委托](../../../scripts/qa/api-perps-twap.test.mjs) | 14 项。5–10080 分钟、100 USDC 与精度、四种进阶参数组合、行情越价、只减仓与现货、权限、中断、撤单、估算、事件去重及计时 | 脚本在 SDK 调用处截断，不验证真实提交、撮合及到账 |

实现见 [Perps 查询](../../../src/tests/api/modules/perps.mjs)、[配置和资产反例](../../../scripts/qa/api-perps.test.mjs)。不将客户端离线测试计入生产执行数，也不将目录查询算作充值成功。

**SDK 单独核对**。客户端 `69a579bad8` 锁定 @nktkas/hyperliquid 0.33.3 和 Valibot 1.4.2。离线核对时，对照原包与应用 `patches/@nktkas+hyperliquid+0.33.3.patch` 后的 TwapOrderActionSchema。原包上限 1440 分钟，补丁后应接受 1441、10080，拒绝 4、5.5、10081。分别核对无进阶参数、仅触发、仅停止、两者均有。此项独立于上述 44 项，不能用本机旧版 SDK 或模拟回调推断真实安装包已应用补丁。

## 运行与查看

[执行面板](http://localhost:5050/?platform=api&module=perps) 按模块选择。Perps 018–025 均在生产常规列表中，测试环境不能勾选。其中 020、021 可与其他用例一起预览确认，选择「只读查询」时排除。面板只执行所选项及必要只读前置。点开环形图的失败或阻塞项可查看本轮脱敏证据。

先执行 `npm run test:api:offline` 和 `npm run test:api:catalog`。单模块可用 `npm run test:api:daily -- --test market` 或 `npm run test:api:daily -- --test perps`。

**每日生产巡检**按[每日执行表](../../../.agents/skills/onekey-api-tester/SKILL.md#每日生产巡检)在第三组运行 `npm run test:api:daily -- --production market-perps-daily --with-perps-actions --daily-since="$T"`。使用首组前记录的 `T`。若本轮 Swap 服务暂停则加 `--pause-swap`，不调用 021。输出 `walletPaused` 供后续 Wallet 与 DeFi 继承。包含生产操作的日报必须带 `--with-perps-actions`，只核对本组时报告参数为 `--market-perps-daily --with-perps-actions`。

**只读复测含历史和到账查询**时用 `--production market-perps-daily`，报告加 `--market-perps-daily`。两条命令均不带 `--with-perps-actions`，不能将这批结果计作已覆盖 020、021。

单独复测 Market 时先记录起点 `T=$(node -p "new Date().toISOString()")`，运行 `npm run test:api:daily -- --production market`，再用 `node src/tests/api/report.mjs --since "$T" --market --preview` 生成单模块报告。

**单独检查基础查询**时，已获生产只读授权可运行以下命令。

```bash
T=$(node -p "new Date().toISOString()")
npm run test:api:daily -- --production market-perps
node src/tests/api/report.mjs --since "$T" --market-perps --preview
```

**手动核对历史充值**时，来源样本保存在本地 `shared/results/api/perps-deposit-orders.local.json`。使用 JSON 数组，直充和跨链各至多一条，每条含 `networkId`、来源交易哈希 `txId`、布尔值 `isArbUSDCToken` 和可选的原 `orderId`。每日跨链核对还读取同目录 `perps-deposit-target.local.json` 的 `destinationHash`。仅使用已核实的历史交易，样本不提交。

```bash
T=$(node -p "new Date().toISOString()")
npm run test:api:daily -- --production perps-deposit --check-orders
node src/tests/api/report.mjs --since "$T" --perps-deposit --preview
```

复查本轮订单时运行 `npm run test:api:daily -- --production perps-orders`。两条来源交易齐备且已将 HyperCore 目标哈希设为环境变量 `PERPS_DESTINATION_TX` 时，可加 `--verify-receipts` 核对到账。沿用原起点运行 `node src/tests/api/report.mjs --since "$T" --perps-deposit --with-order-check --preview`。报告保留首轮原因，不重新申请地址或构建。

**单独使用 `perps-deposit` 执行写操作**时，取得本次授权后才可增加 `--request-address` 或 `--deposit-quote`，并传 `--approval-id=<本次授权编号>`。编号为 1–48 位小写字母、数字或短横线。按操作分别在发送前记录授权编号和上海日期，任一重复都不补发。询价与构建可能生成待支付订单。响应不明时先核对原请求，保留防重记录，不签名、不付款、不广播。

测试命令退出码 0 表示全部通过，1 表示存在失败，2 表示有跳过或阻塞且无失败。即使测试返回非零也要生成当轮报告。报告默认只展示环形图、主要失败及跳过原因，模块汇总可展开。需要逐条复核时再加 `--details`。测试结果和报告均保存在本地。

### 排查失败

打开本地 HTML 的「失败详情」，再点选具体用例。按请求顺序查看方法、路径、脱敏参数、HTTP 状态、耗时、失败原因和脱敏响应。触发阻塞的请求也会保留证据，未发出的请求没有响应。超时、超限、历史未采集或证据校验失败时显示缺失说明，不补发请求。原始 JSON 数值精度保留，凭据、账号地址、订单和签名等字段已遮盖。单次响应超过 512 KiB 或该批证据超过 12 MiB 时对相应记录标记省略。

## 设计依据与验证限制

- `api-boundary` 采用 K-608 核对参数错误归因，K-620 复核小数与相邻边界，K-623 核对实际请求范围。K-626 记录行情周期与时间边界，K-627 记录持仓盈亏开关。
- K-628 按 [Market 规则 §2.2](../rules/market-rules.md#22-列表功能) 核对全量返回。离线验证第 21 条价格异常、末条错链和跨展示范围重复地址均能检出。公开交易历史仅原 v3 的 004 项限定每次最多 10 条。
- K-629 从 Top Coins 独立核实 BTC 详情的资产编号。K-630 对照线上分类和客户端入口登记 Perps 查询。K-631 复核分时委托的 SDK 版本与补丁，客户端传参和 SDK 接受分开验证。
- 不把持币榜空列表解释为个人无余额，不把无成交区间记为 OHLCV 通过。充值报价、地址申请、订单状态和资金到账分别判断，不以新转账补测试样本。
