# 通用搜索实际回归脚本

功能基于2026-12-04维护的37条正式用例（Desktop适用36条）。本工作区仅保留功能自动化，正式埋点用例文档不变。实际功能流程在 `universal-search.mjs`，通过三端正式 `.test.mjs` 入口执行。辅助检查只验证脚本，不算实机通过或手动用例覆盖率。

| 平台 | 功能分组 |
| --- | --- |
| Desktop | 001 地址、002 账户名、003 代币、004 dApps、005 我的资产、006 合约、007 设置、008 全部、009 股票、010 帮助、011 输入与恢复、012–016 地址专项、017 输入边界、018 最近记录 |
| Extension | 001–011与 Desktop 同号；不支持的设置入口明确跳过；本批012–018不注册 |
| Web | 保留旧 001 合约；003 代币、004 dApps、008 全部、009 股票、010 帮助、011 输入与恢复 |
| Android / iOS | MOBILE-UTILITY-001：发现 DeFi→搜索 Uniswap→新标签→目标站点→恢复 |

运行前按项目规则选平台、核实实例独占；从可读的主 Tab 首页开始。主窗口、域名或插件 ID 不唯一时拒绝连接；不会启动另一浏览器、复制 Chrome Profile、调整窗口或关闭用户实例。待签名/交易审批、锁屏外密码框会停止本批，只有已识别的钱包锁屏允许解锁。

```sh
node src/tests/run.mjs desktop/utility/universal-search
```

单项直跑支持传注册 ID，例如 `node src/tests/desktop/utility/universal-search.test.mjs SEARCH-UTIL-003`；实际 ID 以入口的 `testCases` 为准。Web 用 `WEB_CDP_URL`（默认 9223）、`WEB_URL`；插件用 `EXT_CDP_URL`（默认 9224）、本批 `ONEKEY_EXT_ID`；Desktop 用选定 `ONEKEY_BIN` 与 `CDP_URL`（默认 9222）。

公开市场集合从本批观察到的公开 API 原点独立读取；也可配置 `UNIVERSAL_SEARCH_UTILITY_API_URL` / `UNIVERSAL_SEARCH_WALLET_API_URL`，通用兜底为 `UNIVERSAL_SEARCH_API_URL`。不要提供任意第三方地址。帮助文章使用实际请求的 locale；无法观察时设置与应用一致的 `UNIVERSAL_SEARCH_LOCALE`。不可取得独立数据时记缺样本，不从页面制造预期。

账户范围执行时重新确认本批目标，设置 `UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH=1`，并把最少的独立预期放在仓库外的 JSON，通过 `UNIVERSAL_SEARCH_FIXTURES=/absolute/local.json` 读取：

- `accounts`：每项 `walletId/walletName/accountId/accountName/address/network:{id,name}`；跨网络派生 ID 可用 `accountIds:{networkId:accountId}`。`accountInventoryComplete:true` 表示已独立整理全部名称匹配账户，包含用例所要求的钱包类型。
- `networks`：`{id,name,aggregate}`，准备单链、全部网络及 BTC/LTC 聚合范围。
- `assets`：每项 `accountId/networkId/address/symbol/name`，两账户均有正向 USDT 样本，且资产身份集合在被测关键词/网络下不同，并各有正向单链数据，不能用全空集合证明隔离。
- `noPriceTokenQuery`：当前确实没有报价的代币；`stockPagingQuery`：超过一页的股票查询；`previewQuery`：多类命中且存在超过 5 个真实结果。
- 临时改名额外要求本批授权 `UNIVERSAL_SEARCH_ALLOW_RENAME=1`。原名在第一次操作前记录，finally 独立读回；失败则停止队列。

仅公开场景设置 `UNIVERSAL_SEARCH_ACCOUNT_INDEPENDENT_ONLY=1`，强制禁止账户切换、已有账户和我的资产点击。语言/最近搜索会产生正常浏览历史，明确授权临时本地偏好变更后设置 `UNIVERSAL_SEARCH_ALLOW_LOCAL_PREFERENCES=1`；隔离配置也可使用 `UNIVERSAL_SEARCH_ISOLATED=1`。宽屏三端使用同一已核对的偏好设置语言流程；窄屏缺该入口、原语言值不可重新选择、不可观察的后台故障注入均会分别记具体阻塞。不能以缺样本、旧快照或静默日志为通过。

每组会恢复可读的原入口、查询、账户、网络；合约搜索额外保存并恢复实际交易标的，原标的是现货时先阻塞该点击。浏览器页只清理归属本次测试的页面；发生外部并发或恢复失败停止后续队列。深层页面或不可读的初始导航状态需要先回到主 Tab 首页。正常搜索/浏览历史属于产品副作用，使用隔离配置执行。

每个平台分别实跑，Desktop 结果不代表 Web、插件或移动端通过。实际控件、Appium 可访问性、扩展 SES 限制和状态恢复需相应平台实跑；失败时区分产品断言、脚本适配、环境与缺样本。报告、截图、结果、配置和证据只保存在忽略目录或系统临时目录，不纳入提交。

实跑对账使用本批公开请求的版本、构建、平台、locale、币种白名单头。完整身份集合、元数据和报价从同一查询的真实公共 HTTP 响应独立解析，与 UI 树分离；合约额外核对独立可交易列表。缓存查询没有对应响应窗口时，实时独立请求仅作有条件的交叉核对，数据窗口不一致记未验证，不直接报 UI 漏结果。不读取 UI 报价属性制造预期。微小价格保留下标零数；缺报价与真实零价分开。分页用例仅要求完整追加、去重和后续目标，不要求所有上市股票都有行情。

默认公开 BTC 输入有独立验证的 BCH CashAddr 预期；自定义 `btcAddress` 时同时提供 `bchAddress`。`stockPagingQuery` 默认为 `co`；`helpFaultQueries:{delay,abort}` 可提供不同的非缓存关键词。故障路由必须实际命中，否则记未执行，不能算注入成功。`UNIVERSAL_SEARCH_EVIDENCE_DIR=/absolute/local/path` 可为每次复验隔离截图目录，避免覆盖上一轮证据。


2026-12-03 用户确认：代币搜索价格依据接口值展示，无报价代币的缺省零价属于预期，不能强制要求 `--`；正常报价仍与独立响应对账。帮助中心最近搜索回填所点击文章的标题，以独立响应中的该文章标题核对，不要求回填最初关键词。这两项实际断言、正式手动用例和模块规则已按用户确认同步；Jira OK-38137 描述正文已同步并回读验证，旧断言失败不再作为产品 Bug。显示更多的 B03 存在用户手测与旧自动化记录差异，尚未查明原因，不能自动判 Bug 或通过。

若已确认 TF 因后台限速导致虚拟列表长期不绘制，先保存账户、网络、语言、导航和浏览器标签基线，再用同一包临时追加 `--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding` 重启，并读回基线。报告记录这些运行参数，仅用于前台功能验证，不据此判定后台性能通过；正式脚本不自动改变用户启动配置。完整分组扫描还要等待独立正向帮助结果及 dApps 兜底分类，不能只见基础搜索 `done` 就冻结 Tab 清单。

## Desktop 地址专项（2026-12-04）

| 实际脚本 ID | 直接操作与断言 |
| --- | --- |
| SEARCH-UTIL-001 | 完整BTC/BCH结果集排除Kaspa；遍历已配置账户；TRON/Neo隔离、SUI-watch名称大小写、非EVM上下文的BSC观察账户；进入目标后核对钱包/账户/网络/地址并恢复 |
| SEARCH-UTIL-004 | 原域名参数加入safe.global，并排除Near等新地址建议；网站和Google各自目标仍独立断言 |
| SEARCH-UTIL-012 | 本批已索引TRON、EVM、Solana公开地址及其观察详情 |
| SEARCH-UTIL-013 | 本批未索引网络新地址排除，随后仍可输入其他查询 |
| SEARCH-UTIL-014 | 当前已索引EVM优先、未索引EVM回退至独立列表的第一条已索引网络；逐次恢复 |
| SEARCH-UTIL-015 | 每个查询实际进入浏览器空白页；ETH/TRON正例、未索引hex和safe.global负例；恢复浏览器原清单与焦点 |
| SEARCH-UTIL-016 | 仅地址校验接口错误/真实超时错误码注入；已有账户地址/名称仍可点击；用新的成功校验响应和独立观察目标证明恢复 |

新注册的012–016仅Desktop；不把它们自动扩成其他端通过。每组可单独执行，例如 `node src/tests/desktop/utility/universal-search.test.mjs SEARCH-UTIL-012`。结果包含正式用例路径与SHA-256；辅助测试不算设备验证。

沿用仓库外的 `UNIVERSAL_SEARCH_FIXTURES`，仅补本批实际需要的数据：

- `addressCatalog: { source, networks, evmOrderComplete }`：从独立核实的受测环境网络配置提供。`source`注明来源；`networks`每项为`{id,name,shortname,impl,indexed}`，`indexed`是本批确认的布尔值，不由搜索结果推导。正向网络需`shortname`以核对可见标签。回退时`evmOrderComplete:true`表示EVM条目按完整实际顺序排列；不强求记录其他无关网络。014需至少两个已索引EVM与一个未索引EVM，才能区分“当前网络优先”和“始终固定到第一条链”。
- `accounts`继续只存本批授权账户的最小独立身份。专项再用`walletType:'hd'|'watch'`区分HD/观察账户；TRON/Neo需同一`walletId`，SUI-watch/BSC需真实观察账户。016还需当前未索引链的已有观察账户，不能用已索引EVM账户替代。故障前置通过钱包/账户选择器切换，要求`walletName/walletId/accountName/accountId/network:{id,name}`完整，不读取Transfer运行配置，不创建账户。
- 已确认公开输入直接复用手动用例。需要替换已被本地钱包占用的地址或能力变化样本时，用`indexedAddressInputs:[{networkId,address,displayAddress?}]`及`unindexedAddressInputs:[{networkIds,address}]`提供同场景参数；保持所选场景的链/编码范围，不通过删除参数缩小覆盖。恢复对照可用`recoveryAddressInputs`提供当前已索引的新地址。

缺少当前能力配置、角色账户、真实注入命中或新的恢复响应，会明确记受阻/缺样本，不补记通过。016的`timeout`通过Playwright网络`timedout`错误码触发真实页面请求失败；不靠睡眠或修改产品缓存制造结果。网络切换与浏览器/账户选择器操作均独立保存、恢复并读回；外部钱包/账户改变时停止。浏览器未暴露已核实通用搜索入口时不退回钱包入口冒充通过，须实机确认具体包的入口适配。

## Desktop 输入与历史（2026-12-04）

- `SEARCH-UTIL-017`：首尾空格、中英混输、Emoji、真实粘贴、256/1024字符恢复样例，以及有结果时关闭重开后换词。按独立Perps集合逐项核对，长文本不假定产品最大长度；每个子流程独立恢复上下文。
- `SEARCH-UTIL-018`：先在空历史隔离配置验证两篇文章建记录、清空、重开及后续搜索；再验证两篇不同文章和重复访问的完整标题回填。`historyArticleQuery`可替换默认`backup`以取得当前语言的两篇不同文章。来源标题取独立帮助响应，不能用截断标签制造预期。
- 粘贴需本批本地偏好授权，先在页面内存保存全部支持的剪贴板格式，实际执行Meta+v，再按格式和内容恢复；不可无损读取/恢复则阻塞，恢复失败停止队列，不记录原剪贴板内容。
- 清空历史额外要求`UNIVERSAL_SEARCH_ISOLATED=1`且开始时历史为空；普通配置只补标题断言，不删除原记录。若先执行其他组产生历史，应使用新的空历史隔离配置单独重跑018。
- 未定义长度上限、历史去重/条数、重启持久性或跨语言记录策略；这些不从当前代码反推为需求。新增017/018仅Desktop，其他端需独立维护与验证。
