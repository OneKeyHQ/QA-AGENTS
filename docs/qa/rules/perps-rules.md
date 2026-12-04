# Perps 模块测试规则文档

> 本文档记录 Perps 模块的核心测试规则，包括限价单最优价（BBO）规则、收藏功能规则等。
> 生成 Perps 模块测试用例时，必须参考本文档中的规则。

---

## 📋 核心功能规则

### 1. 限价单最优价（BBO）规则

#### 1.1 BBO 价格选取（2026-07 起 4 个选项）
- Hyperliquid 的 BBO 订阅只返回买1/卖1价
- 下拉框 4 个选项：**对手价 1 / 对手价 5 / 同向价 1 / 同向价 5**
- ⚠️ 「5」**不是订单簿第 5 档**，而是在对应 1 档价基础上偏移 **5 个有效价格 tick**（tick 由 Hyperliquid 有效价格规则决定：5 位有效数字 + szDecimals，跨数量级边界时重新计算，如 9.9999 + 5 tick = 10.004）
- 取值语义（以 买1=100 / 卖1=101 / tick=0.01 为例）：

| 选项 | 买单（做多） | 卖单（做空） | 含义 |
| --- | --- | --- | --- |
| 对手价 1 | 卖1（101） | 买1（100） | 吃单，尽快成交 |
| 对手价 5 | 卖1 + 5 tick（101.05） | 买1 − 5 tick（99.95） | 更激进，跨价保证成交 |
| 同向价 1 | 买1（100） | 卖1（101） | 挂单排队 |
| 同向价 5 | 买1 − 5 tick（99.95） | 卖1 + 5 tick（101.05） | 排队更靠后 |

- BBO 价格需按有效价格网格做方向性取整（directionally snapped）后展示/提交
- szDecimals 不可用时按 §1.5 `Perps.BBO_unavailable` 兜底

#### 1.1.1 现货同样支持 BBO（需求未变）+ 历史 Bug 已修复
- **需求**：现货限价单与合约一致支持「最优价」（4 个选项、tick 偏移语义、实时计算、提交用最新值、断连兜底均相同）
- **已修复（PR #12723，2026-08-04）**：PR #12554 曾以 `!isSpot` 门控屏蔽现货限价单 BBO 入口，PR #12723 已移除该门控（`PerpTradingForm.tsx` 中 `isBBOActive = !!formData.bboPriceMode`）；现货限价单正常显示「最优价」入口，现货 tick 按 `MAX_DECIMALS_SPOT = 8` 计算
- 合约 ↔ 现货切换时表单重置（bboPriceMode 清空）；同模式内切币保留 BBO 状态；回归时现货 BBO 用例（用例文档 §8）预期 passed

#### 1.2 展示（实时计算）
- 启用 BBO 时：订单确认页、多空按钮、强平、保证金信息等，使用选项对应类型取 BBO 数据实时计算
- 订单确认页价格字段显示选项名而非具体数值；5 档显示全名「对手价 5」/「同向价 5」
- BBO 启用期间价格输入框位置被选择器替换（显示选项名，不显示数值、不可手动输入）；价格数值观察点：多空按钮价格 / 保证金 / 强平价 / 提交后委托价
- 行情变化时表单选择器与确认页价格字段保持所选名称；表单金额及适用的保证金 / 强平价按最新 BBO 重算，不强求每个舍入后的显示值都变化。现货只验证实际提供的字段，不套用永续保证金 / 强平信息（2026-11-06 文案统一）。

#### 1.3 提交（使用最新值）
- 下单提交时以"最新 BBO 价格"提交，因此实际下单价格可能与展示时有偏差（必须纳入可验证的偏差容忍/提示/记录）

#### 1.4 更新机制
- BBO 更新节流：仅买1/卖1价格更新时触发前端更新；size / n 等字段更新不触发 UI 更新
- 上述“不触发 UI 更新”限定为 BBO 绑定的计算字段，不要求订单簿数量或其他无关界面保持不变；标签与数值分开断言。

#### 1.5 不可用兜底
- 启用 BBO 但 bid/ask 缺失、szDecimals 缺失或 BBO 数据超过 30 秒未更新时，两个下单按钮禁用并显示 i18n key `Perps.BBO_unavailable`（zh「最优价不可用」/ en "BBO Unavailable"）

---

### 2. 收藏功能规则

#### 2.1 功能概述
- **模块**：Perps（合约交易）
- **功能名称**：代币收藏/自选功能
- **支持端**：iOS / Android / Desktop / Extension（全端支持）

#### 2.2 默认推荐代币收藏

**推荐列表规则**：
- 默认推荐 **6 个代币**：BTCUSDC、ETHUSDC、BNBUSDC、SOLUSDC、HYPEUSDC、XRPUSDC
- 推荐列表以**两列网格布局**展示
- 每个代币右侧显示**复选框**，默认**全部勾选**
- 推荐列表底部显示「添加到自选」按钮

**添加规则**：
- 用户可勾选/取消勾选部分代币
- 点击「添加到自选」按钮后，仅**已勾选的代币**添加到自选列表
- 未勾选的代币不添加到自选列表
- 推荐列表仅在自选为空且无搜索词时显示（`showFavoritesEmpty`），自选非空后不再显示；全部取消收藏后重新出现
- 无勾选项时「添加到自选」按钮置灰不可点击
- 重复添加已收藏的代币不会产生重复项（本地去重）

**状态管理**：
- 勾选状态为组件内存态：切换其他顶级 tab 后返回「自选」，勾选状态重置为 6 个全部勾选
- 刷新页面后：自选为空 → 推荐列表 6 个全部勾选；自选非空 → 不显示推荐列表

#### 2.3 搜索列表收藏/取消收藏

**搜索功能**：
- 支持通过「搜索资产」输入框搜索代币
- 搜索结果列表显示匹配的代币
- 每个代币行最左侧（代币图标之前）显示收藏按钮（星形图标）

**收藏按钮状态**：
- **未收藏状态**：空星形图标（☆）
- **已收藏状态**：实心星形图标（★）
- 点击收藏按钮可切换收藏/取消收藏状态

**操作规则**：
- 在搜索结果中点击收藏按钮，代币立即添加到自选列表
- 在搜索结果中点击已收藏代币的收藏按钮，代币立即从自选列表移除
- 快速连续点击无防抖：每次点击均执行一次切换，后台串行队列逐一处理，最终状态为点击奇偶结果

**主币收藏**：
- 支持收藏主币（如 BTC、ETH、SOL 等）
- 主币收藏后，在分类列表中显示已收藏标识

#### 2.4 自选列表展示与管理

**列表展示**：
- 点击「自选」标签进入自选列表
- 自选列表显示所有已收藏的代币
- 列表按收藏时间或默认顺序排列
- 每个代币显示完整信息（名称、价格、涨跌幅等）
- 每个代币行最左侧显示已收藏标识（实心星形图标）

**取消收藏**：
- 在自选列表中点击取消收藏按钮，代币从列表移除
- 取消收藏后，该代币在其他分类列表中显示未收藏状态

**空状态处理**：
- 自选列表为空时不显示「暂无收藏」类文案，直接显示默认推荐列表（6 个全部勾选）+「添加到自选」按钮

**大量数据处理**：
- 自选列表支持滚动加载（如收藏代币数量 > 50）
- 滚动流畅无卡顿（FPS ≥ 30）

#### 2.5 行情页面顶部展示与切换显示模式

**适用端**：仅桌面 / 插件 / Web 大屏（`FavoritesBar.web.tsx`，仅 `PerpDesktopLayout` 渲染）；iOS / Android 无顶部收藏栏

**顶部列表展示**：
- 行情页面（交易页面）顶部显示已收藏的代币列表（合约与现货收藏同时显示）
- 列表横向排列，显示代币图标、名称、价格 / 涨跌幅
- 列表支持横向滚动（如收藏代币数量 > 6）
- 点击代币切换交易视图，当前选中代币无高亮样式（仅 hover 态）
- 无收藏时整条（含「$」「%」按钮）隐藏

**显示模式切换**：
- 页面顶部左侧显示两个切换按钮：「$」（价格模式 `price`）和「%」（百分比模式 `percent`）
- **默认模式**：价格模式（「$」激活，`perpTokenFavoritesPersistAtom.displayMode` 初始 `'price'`）
- **价格模式**（「$」）：显示代币当前标记价（markPrice，有效数字格式），文字按 24h 涨跌着色（涨绿跌红）
- **百分比模式**（「%」）：显示 24h 涨跌幅（如 -2.80%，带正负号）
- 点击「$」或「%」按钮可切换显示模式
- 显示模式持久化于 `perpTokenFavoritesPersistAtom.displayMode`，合约 / 现货收藏共用，刷新页面后保持

**实时更新**：
- 添加新代币后，行情页面顶部立即显示新代币（延迟 ≤ 1 秒）
- 取消收藏后，行情页面顶部立即移除该代币（延迟 ≤ 1 秒）
- 价格变化实时更新（百分比或涨跌幅，取决于当前模式）

**切换按钮状态**：
- 激活状态的按钮高亮或选中样式
- 未激活状态的按钮正常样式
- 快速连续点击无防抖，每次点击立即切换，最终状态与最后一次点击一致

**顶部收藏条拖动排序**（桌面端 / 插件 / Web 大屏）：
- 顶部收藏条支持拖动代币改变顺序
- 排序结果持久化保存，刷新页面后保持
- 排序与自选列表、底部轮播（当选择「自选」时，仅当前交易模式的收藏）一致

#### 2.6 数据一致性与状态同步

**多入口状态一致性**：
- 推荐列表、自选列表、搜索列表、分类列表、行情页顶部，所有入口的收藏状态必须完全一致
- 在任意入口收藏/取消收藏后，其他入口的状态同步更新（延迟 ≤ 1 秒）

**跨标签页同步**：
- 多标签页打开同一应用时，收藏状态跨标签页同步（延迟 ≤ 5 秒）

**存储与请求规则**：
- 收藏使用本地持久化 atom（合约 `perpTokenFavoritesPersistAtom` / 现货 `spotTokenFavoritesPersistAtom`），本地即时生效；永续收藏关联行情自选同步，不以每次点击有无 HTTP 请求判断功能
- 幂等由本地去重保证（`perpsTokenSelectorFavorites.ts`）
- 永续收藏经行情本地数据库与 market watchlist（`perpsCoin`）进入已启用的云同步链路；需验证双入口与跨设备最终一致性，现货不能套用永续身份

#### 2.7 网络异常与容错

**网络无关**：
- 弱网 / 断网下本地星标应反映最后操作；网络同步失败需验证恢复与重试，不将永续收藏描述为完全无同步链路
- 行情数据（价格、涨跌）依赖网络，异常时收藏状态本身不受影响

#### 2.8 搜索功能规则

- Token 选择器搜索为纯本地过滤：`name.toLowerCase().includes(query)` 或命中服务端别名 `tokenSearchAliases[symbol].aliases`（1~2 字符别名按前缀匹配，其余按包含）；不走 universalSearch 接口
- 中文搜索与界面语言无关（别名匹配不做 locale 判断）
- 搜索词状态跨顶级 tab / 子 tab 保持，切 tab 不清空
- 按 OK-60844：有关键词时在当前资产类型范围匹配，永续子分类不再二次过滤；空关键词 / 清空后仍按当前子分类展示。自选仅匹配已收藏资产，现货只匹配现货交易对。
- 空输入→默认列表；无结果→「未找到匹配的代币」；输入 trim 后截断至 64 字符；特殊字符按纯字符串包含处理，不构造正则
- 别名 / 分类 / 标签配置来自 `/utility/v1/perp-config`，客户端 memoizee 缓存 5 分钟 + 本地持久化；服务端更新后最长延迟 5 分钟生效

#### 2.9 Token 选择器版块规则

- 版块列表由服务端配置（如贵金属、股票、Pre-IPO），以标签/分组展示；点击版块筛选该版块下代币。未配置或下架的版块不展示。

#### 2.9.1 后台配置规则（分类与多语言标签）

- **分类 Tab**：后台可自定义新增、编辑、排序、下架分类 tab；C 端展示与配置一致。
- **代币归属**：后台可配置代币归属哪个分类；C 端某分类下仅展示该分类下已配置的代币。
- **多语言标签**：后台可自定义配置代币在各语言下的展示标签（中/英/日等）；C 端按界面语言展示对应标签，搜索可命中各语言。

#### 2.10 中文标签规则（仅中文环境）

- 中文标签 = 服务端 `tokenSearchAliases[symbol].subtitle`，由服务端按请求头 `X-Onekey-Request-Locale` 决定是否下发；客户端不做语言判断，有值即显示
- 展示位置：Token 选择器永续合约列表项、移动端当前选中代币的 TickerBar；**桌面 / 插件 / Web 顶部收藏栏与桌面行情栏不显示**；现货行不显示
- 切换界面语言后，因配置缓存 5 分钟 + 本地持久化，最长 5 分钟（或至重启）仍可能显示旧语言标签，属预期

#### 2.11 边界与异常场景（收藏等）

**收藏数量**：
- 无收藏数量上限（合约与现货均无上限常量或校验），100+ 仍可继续收藏

**快速切换分类**：
- 快速切换多个分类时，收藏状态在所有分类中正确显示
- 无状态丢失或错乱
- 切换流畅无卡顿

**窗口大小变化**：
- 浏览器窗口大小变化时，推荐列表、自选列表、行情页顶部布局自适应
- 所有元素不重叠或溢出

#### 2.12 页面底部连接状态与轮播（桌面端 / 插件 / Web 大屏）

**适用端**：仅桌面端、插件、Web 大屏；移动端可不展示或逻辑可差异。

**连接状态**：
- 显示当前连接状态：连线正常 / 连线中断（文案 `perp.online` / `perp.offline`）
- 连线正常：绿点 + 文案「连线正常」；连线中断：红点 + 文案「连线中断」（`NetworkStatusBadge`，仅传 `connected`）
- 延迟毫秒数不在栏内显示：鼠标悬停徽标显示 Tooltip「状态 连线正常 279ms」+「最后更新 HH:mm:ss」；中断时延迟显示 `--ms`
- 延迟由 WS `ping` 约每 3 秒测量一次，App 不可见时暂停

**刷新**：
- 底部有刷新按钮，点击触发 `refreshAllPerpsData()`；连线中断时禁用，5 秒后恢复可点

**轮播设置**（设置按钮/齿轮入口）：
- **不展示**：不展示底部代币轮播
- **默认**（如 Popular）：展示默认/热门代币轮播，显示代币价格与涨跌幅。**根据当前 `tradingMode` 联动**：合约模式下展示**合约热门代币**；现货模式下展示**现货热门交易对**；模式切换时轮播内容自动切换
- **自选**（Favorites，文案 `global.favorites`）：展示**当前交易模式**的收藏代币轮播（合约模式只显示合约收藏，现货模式只显示现货收藏；顶部收藏条则两类同时显示），顺序与顶部收藏条拖动顺序一致（共用 `perpsFavoritesOrderPersistAtom`）
- 轮播条目显示：代币名 / 24h 涨跌幅（带符号）/ 标记价；默认模式为「热门」（`perpsFooterTickerModePersistAtom` 初始 `popular`）

**轮播点击切换**：
- 底部轮播中点击某一代币，切换逻辑与顶部收藏条一致：当前选中的代币变为该代币，图表与数据（K 线、盘口、仓位等）切换为对应代币

**底部链接**：
- **合约社区**：外链 `https://t.me/OneKeyPerps`
- **更多**：下拉依次为「关于」「帮助」「查看教程」「用户协议」「隐私政策」，点击外链打开；Web dapp 模式下「查看教程」替换为「联系我们」（Intercom）

---

#### 2.13 搜索弹层快捷键与高度（2026-10-28）

1. 范围：Desktop / Extension / Web 搜索弹层内；基础搜索仍覆盖 iOS / Android，原生移动端保留触屏与软键盘，不套用桌面快捷键栏。
2. ↑↓ 导航当前列表，Enter 选择当前高亮资产，⌘S / Ctrl+S 切换收藏，Esc 关闭；macOS 使用 ⌘，Windows / Linux 使用 Ctrl。通过既有入口打开，不新增全局打开快捷键。
3. 当前分类或搜索结果有数据时默认选中第一项；鼠标移入其他行后高亮跟随，键盘接续该目标，任何时刻只保留一项高亮。空或加载未完成时不操作旧结果。
4. ←→ 按自选 / 永续合约 / 现货双向循环，首尾相接；有无关键词都可切换，关键词保留。光标开头 / 中间 / 结尾不限制单独方向键切换；输入法候选及修饰键文字编辑不误触发。
5. 自选顶部连续取消后跟随下一项、底部连续取消后跟随上一项，支持不额外按方向键连续取消；最后一项移除后清除高亮并显示搜索空状态或空自选推荐。
6. 可用快捷键样式突出；不可用提示与实际按键行为一致。Enter / 收藏无可操作项时不可用，Tab 切换与 Esc 不依赖列表非空。
7. 相同窗口、缩放下，自选 / 永续合约 / 现货的输入框、弹层外框及列表可视区域高度分别一致；永续二级分类不增加外框高度。单条 / 多条 / 空 / 推荐 / 加载状态保持共同高度约束，短窗口可滚动到输入框及快捷键栏。
8. 切换资产类型时按当前类型搜索；永续子分类有词时不限分类，清空后恢复当前分类。键盘选择、收藏以资产身份及永续 / 现货模式区分，不按旧索引操作。
9. 回归依据：OK-52081、OK-65812 / 65813 / 65816 / 65817 / 65820 / 65822 / 65823、OK-60844 和用户当前确认；已知错误按修复后预期验收，源码实现参考单列于搜索需求文档。
10. 三线联动：更新手动搜索 §4、§8–11 及可复制版；现有 UI 搜索脚本的弱跨分类断言及新快捷键覆盖列为后续维护，API 无对应快捷键 / 高度接口；本轮不计为已自动化验证。

---

### 3. TradingView 图表功能规则

> 实现范围（2026-09-18 源码核对）：
> - Desktop / 大屏 Web / Extension 展开页：图表为 TradingView 嵌入页（`https://tradingview.onekey.so`，`type=perps&storageNamespace=perps`，`PerpCandles.tsx` → `TradingViewPerpsV2`）。3.1–3.4、3.6 的指标 / 收藏 / 画图 / 周期 / 布局 / 重置逻辑均在嵌入页内；App 侧只负责买卖点数据、持仓线 / 爆仓线 / 挂单线 / TPSL 线数据（`useChartLines` + `lineBuilder`）、时区与主题参数、`showTradeMarks` / `showChartLines` 开关。
> - 移动端「K线」全页图表（`MobilePerpMarket`）同为 TradingView 嵌入页，3.x 规则在移动端以该页为准。
> - 移动端交易页内嵌 K 线（顶部 / 底部）为原生图表，不适用 3.1–3.3、3.5、3.6，见 §10.2。

#### 3.1 默认指标规则
- 首次进入图表默认加载**成交量（Volume）指标**
- 成交量指标显示在主图下方子图区域

#### 3.2 指标管理规则
- 添加的指标本地持久化保存（localStorage/IndexedDB）
- 刷新页面、关闭浏览器后指标配置仍保留
- 当前统一指标面板按主图 / 副图分类，显示各指标选中状态；不套用旧版星形收藏入口
- 指标参数配置同步保存

#### 3.3 画图工具规则
- 绘制的图形本地持久化保存
- 不同交易对的画图数据相互隔离
- 刷新页面后画图内容仍保留

#### 3.4 K 线时间周期规则
- TradingView 嵌入页（桌面 / 移动端「K线」全页）预设时间周期：1分钟、3分钟、5分钟、15分钟、30分钟、1小时、2小时、4小时、8小时、12小时、1天
- 当前统一周期面板通过「编辑」维护偏好，无旧版星形收藏或自定义周期输入；常规快捷工具栏最多 4 项，compact 最多 6 项，纯弹出选择器不套用工具栏上限
- 时间周期选择本地持久化（嵌入页 localStorage，key 前缀 `tradingview_interval_`）
- 移动端交易页内嵌原生 K 线：固定 9 档 1m / 5m / 15m / 30m / 1H / 4H / 1D / 1W / 1M，默认 1H，无自定义周期；工具栏偏好周期最多 6 个（默认 1m / 5m / 15m / 30m / 1H / 4H），「更多」内编辑并持久化

#### 3.5 图表叠加显示规则
- **买卖点**：显示开仓/平仓点位标记
- **持仓线**：显示当前持仓的开仓价格线
- **委托挂单线**：显示未成交限价单价格线
- **爆仓线**：显示强制平仓价格线，标签「Liq. Price」，价格取持仓 `liquidationPx`；颜色 / 样式由嵌入页决定，不作颜色断言
- 以上内容通过设置项控制显示/隐藏
- 设置项（永续与现货**均显示**，不按模式隐藏）：
  - 「在图表上显示买卖点」开关（默认开）
  - 「在图表显示仓位和订单」开关（默认开；永续控制持仓线、爆仓线、挂单线、TP/SL 线；现货仅控制现货未成交挂单线，现货无持仓线 / 爆仓线）
- 设置存储于 `perpsCustomSettingsAtom.showTradeMarks / showChartLines`（persist），全局生效，跨交易对 / 跨永续现货 / 退出 Perps 后保留
- 开关只作用于 TradingView 嵌入页图表；移动端交易页内嵌原生 K 线不绘制上述内容，开关对其无效

#### 3.6 视图布局规则
- 支持自定义图表视图布局
- 布局配置本地持久化保存
- 「返回默认布局」恢复图表到默认状态
- 恢复默认布局会清除自定义布局配置
- 提供「重置布局」按钮，点击后 K 线主图与指标子图高度恢复默认比例
- 「重置布局」后指标恢复为默认集合，仅保留成交量（Volume）指标
- 「重置布局」结果本地持久化，刷新后保持默认布局与默认指标

#### 3.7 图表画线下单规则（Chart Draw-Line Order）

> 来源：app-monorepo PR #12100（OK-53873）、PR #12175（OK-56723/56739/56748 等）。
> 下单能力从内嵌 TradingView 图表内**移出**，改为 App 原生渲染的下单面板，由图表 `+` / 右键菜单意图触发。

**平台与版本 gating（关键边界）**：
- 仅在 **大屏非原生端**（`gtMd && !platformEnv.isNative`，即 Desktop / Web / Extension 大屏）显示图表下单菜单；**移动端 / native 端不显示**（画线工具本身仍可用，但无「交易 …」下单项）。
- 受 `enablePerpsTradingUi` 控制：老版本 chart bundle 未携带该能力时发送 `0`，App 不显示下单菜单（version skew 安全）。部署顺序：先发 chart bundle，再发 App。
- 该开关同时（重新）启用图表已有的挂单线拖拽改价 / 取消能力。

**图表菜单意图（intent）**：
- 点图表 `+`（或右键）打开菜单，菜单项文案含**当前画线点位价格**：
  - 「交易 <SYMBOL> @ <price> 限价」→ intent = `limitEntry`
  - 「交易 <SYMBOL> @ <price> 止盈 / 止损」→ intent = `positionTpSl`（有持仓时按中间价分类，只展示对应入口）
  - 「绘制水平线点位：<price>」→ 仅画线，不下单
- 菜单价格 = 当前画线水平线点位，作为下单面板的预填价格（seededPrice / presetTriggerPrice）。

**限价下单面板（LimitOrderForm，intent=limitEntry）**：
- 标题「限价单 · <SYMBOL>」，标题右侧有订单类型 **info 图标**（悬停 desktop / 点击 mobile 展示限价单说明，复用 `OrderTypeInfoButton`）。
- 顶部摘要卡：**可用余额 / 当前持仓**（perps 显示可用保证金 + 持仓量；spot 显示可用余额 + 基础持仓）。
- 字段：价格（预填画线价格，**无** `Mid` 快捷标签，PR #12720 已移除）、「最优价」BBO 按钮（点击后价格输入框替换为 对手价 1/5、同向价 1/5 选择器）、数量、百分比 slider、「只减仓」(Reduce Only) checkbox（**perps only**）、「止盈/止损」checkbox、`TIF GTC`、「买入/做多」「卖出/做空」按钮、成本、预估强平价。
- 附带 TP/SL **不做方向校验**（主下单面板有「做多时止盈价必须高于入场价」等校验），反向填写直接提交，由 HL 服务端拒单。
- **状态隔离**：该面板使用独立本地 state，**绝不写入全局 `tradingFormAtom`**，不影响主下单面板。
- 提交门禁：`ensureEnableTrading`（启用交易 / 首次存款引导）+ 订单确认弹窗（`OrderConfirmModal`）；用户开启「不再显示确认」时直接提交，但激进限价警告仍强制弹确认。
- 「只减仓」勾选 → 订单以 reduce-only 语义提交（SDK `r=true`）。
- 边界：选择 slider 百分比但可用保证金为 0 → 显示「保证金不足 / 余额不足」提示，**不得**显示误导性的「输入金额」占位（OK-56739）。
- 边界：未连接外部钱包 → 显示「连接钱包 / 创建地址」，**不是**「启用交易」（OK-56723）。

**仓位止盈/止损面板（OK-67523）**：
- 从持仓列表或有持仓时从图表交易菜单打开。弹窗展示资产、仓位、开仓价格和「中间价 / Mid Price」，支持部分仓位。
- 从持仓列表打开时未设侧的触发价和 ROE 均为空。图表仅预填选中的一侧。已有整仓委托显示原触发价及对应的触发方向，保留原委托，只能新增缺失侧。
- 可编辑侧直接显示 ROE 快捷档，止盈为 `+5% / +10% / +25% / +50%`，止损为 `−5% / −10% / −25% / −50%`。选择档位只更新该侧，按开仓价、杠杆、持仓方向和价格精度换算，重复点击不累加。
- 图表分类和表单校验使用实时中间价。多仓止盈须高于中间价、止损须低于，空仓相反。等价或错侧时提示正确方向并阻止提交，确认时再次按最新中间价校验。德语「低于中间价」使用 `unter dem Mittelpreis`。
- 有效止盈如预计仍会亏损，预期利润标签、负数金额和解释均显示黄色。多仓提示触发价低于开仓价，空仓提示触发价高于开仓价。盈利、盈亏平衡、触发价为空或无效时不显示该提示。黄色提示不阻止提交。
- 可只提交一侧或同时提交两侧，至少需一项有效触发价，已填写的各侧均须通过校验。新增委托为市价触发单，「当前委托」类型显示「市价止盈 / 市价止损」，执行价格为「市价」。开仓表单附带的止盈/止损沿用原有规则。
- 需求详见 [仓位止盈/止损](../requirements/Perps-仓位止盈止损.md)。

**持久化 / 回归**：
- 账户选择器在 web/desktop 刷新后保留用户选中的账户 index（优先持久化 indexed account，OK 回归修复）。

---

## 📋 Perps 模块通用规则

### 状态机
- 开仓→加仓→减仓→平仓→反手；挂单/撤单；TP/SL 生效/失效；切币，默认 USDC 法币

### 资金流
- 保证金/可用余额/占用保证金、资金费率结算扣款、强平后残值

### 风控
- 维持保证金率预警、最大杠杆/最大仓位、爆仓保护、价格保护
- 账户概览「全仓保证金比率」= 全仓维持保证金 ÷ 全仓账户价值 × 100%，颜色阈值：≤40% 绿、40%~70% 黄、>70% 红；维持保证金为 0 或账户价值为 0 时不显示该行
- 账户地址右侧跳转图标打开 `https://hypurrscan.io/address/<地址>`（外部浏览器）
- 杠杆调整 / 全仓逐仓切换均调用 updateLeverage，成功 Toast：标题「{全仓/逐仓}杠杆已更新」，正文「{全仓/逐仓}杠杆已成功设置为 {杠杆} 倍」
- 下单面板「当前持仓」行仅桌面端显示（移动端下单面板不显示）；持仓行「止盈/止损」列的「查看订单」入口仅桌面端有

### 数据源
- 盘口/成交/仓位 WS 更新节流、防跳动；断连重连一致性；接入的 hyperliquid

### 链上/链下
- 撮合与链上交互混合时的"确认口径"、失败回滚解释

### 可观测
- 关键字段必须可断言（entry/mark/liquidation/margin/fee/funding）

---

## 🧾 独立下单类型（市价/限价止盈止损）

> 本章节定义在 Hyperliquid 语义下，Perps 模块覆盖的 4 种触发订单语义（市价止盈、市价止损、限价止盈、限价止损）。
> UI 将创建入口合并为 2 个触发下单模式：`市价止盈止损` 与 `限价止盈止损`；模式内无「止盈/止损」切换，止盈 / 止损语义由方向 + 触发价自动推断（见 §4.3）。
> 现有「市价单」「限价单」下单逻辑不变；现有 TP/SL 附单能力保留、语义暂不调整。

### 4.1 订单类型定义

触发语义（4 种）：
- 市价止盈（Take Profit Market）
- 市价止损（Stop Loss Market）
- 限价止盈（Take Profit Limit）
- 限价止损（Stop Loss Limit）

UI 下单模式（2 种入口）：
- `市价止盈止损`：对应市价触发语义（isMarket = true），不依赖 executionPrice。
- `限价止盈止损`：对应限价触发语义（isMarket = false），必须提供 executionPrice。

规则：
- 以上 4 种类型仍为**独立订单语义**，拥有独立的订单记录与撤单能力；仅在 UI 创建入口上合并为 2 个触发下单模式。
- **止盈/止损语义不由用户选择**：2 个触发下单模式内均无「止盈/止损」切换入口，提交时由 方向 + 触发价与当前 mid 价关系 自动推断（见 §4.3）；确认弹窗仅显示「市价止盈止损 / 买入(卖出)」+ 触发价格 (+ 执行价格) + 只减仓，不显示推断出的止盈 / 止损字样。
- 下单逻辑参考 Hyperliquid，对应「触发型订单」，通过触发价格生成实际执行订单。
- TP/SL 附单：
  - 仍通过开仓单上的「附带 TP/SL」链路下发，由服务端封装成对应触发订单。
  - 当前语义和行为不随本功能调整。

### 4.2 isMarket 与 execution price 规则

当前问题：
- 现有 trigger 下单在服务层写死 `isMarket = true`，本质只覆盖了「市价触发」场景（Take Market / Stop Market），无法表达 limit-trigger。

新增要求：
- 市价止盈 / 市价止损：
  - `isMarket = true`
  - 由系统按市价成交，不需要也不依赖 `executionPrice` 字段。
- 限价止盈 / 限价止损：
  - `isMarket = false`
  - 必须提供 `executionPrice` 字段，表示触发后挂出的限价执行价格。

参数校验：
- 当 `isMarket = true`：
  - 不展示执行价格输入框，或即便传入 `executionPrice` 也由服务端忽略。
- 当 `isMarket = false`：
  - `executionPrice` 必填，必须通过价格区间与精度校验（与普通限价单一致）。

可观测点：
- 触发订单详情中可查看：
  - 触发价格（trigger price）
  - 执行价格（execution price，仅限价类）
  - `isMarket` 标记（可通过 API 或调试信息验证）

### 4.3 触发条件与方向

App 侧 tpsl 推断规则（`inferTpsl`，以当前 mid 价为基准）：
- `Buy`：触发价 > 现价 → `sl`（止损买入）；触发价 < 现价 → `tp`（止盈买入）
- `Sell`：触发价 > 现价 → `tp`（止盈卖出）；触发价 < 现价 → `sl`（止损卖出）
- 触发价 == 现价 → 拒绝提交

抽象规则（对标合约常规 TP/SL 逻辑，需与服务端实现对齐）：
- 对多仓：
  - 止盈：标记价 ≥ 触发价 → 触发卖出订单（市价/限价取决于类型）。
  - 止损：标记价 ≤ 触发价 → 触发卖出订单。
- 对空仓：
  - 止盈：标记价 ≤ 触发价 → 触发买入订单。
  - 止损：标记价 ≥ 触发价 → 触发买入订单。

校验重点：
- 不同方向（多/空）下 4 种订单类型的触发条件是否正确。
- 极端行情下，价格跨越触发价时，订单仍按正确方向触发。

### 4.3.1 表单提交校验规则（条件单）

> 以下规则适用于市价止盈止损、限价止盈止损的下单表单，对齐 Hyperliquid 行为。

**方向不限制 / 止盈止损自动推断**：
- 表单无「止盈/止损」选择；Buy / Sell 方向 + 任意触发价均可提交，止盈 / 止损由 §4.3 的推断规则决定。
- 触发价格**不受方向约束**，也无偏离 mark price 的范围限制；**唯一限制**：触发价等于当前 mid 价时拒绝提交，提示 `Trigger price must differ from current price`（当前为英文硬编码文案，已确认非 bug；i18n key `perps_trigger_price_equal_current` 尚未接入）。
- mark price 对下单方向没有影响，不会导致按钮不可点击或方向错误提示。
- 「只减仓」在条件单模式下**默认勾选**（可取消）；条件单不校验可用保证金，也不做只减仓数量 / 方向前置校验（交由 HL）。

**输入框实时限制（inline）**：
- 非法字符、负数、超出精度、数量为 0 → 由输入框实时限制，无法输入非法内容（如非数字字符被拦截、超出精度自动截断）。
- 不是报错提示，是输入层面直接阻止。不影响下单按钮状态。

**点击下单后的校验顺序（桌面端 TradingButtonGroup）**：
1. 行情离线 → 提示「连线中断」。
2. 触发价必填：为空 / ≤0 → 提示「请输入触发价格」。
3. 执行价必填（仅限价止盈止损）：为空 / ≤0 → 提示「输入价格」。
4. 触发价 ≠ 当前 mid 价 → 否则提示 `Trigger price must differ from current price`。
5. 数量为空或下单金额 < $10 → 提示「仓位大小必须至少 $10」并附「填入最小金额」按钮；移动端数量为空 / 不足时按钮可点击，点击后 Toast 拦截；iOS 自动聚焦并提供键盘附件条快捷填入，Android 自动聚焦且 Toast 带填入按钮。
6. 条件单不做保证金校验。
7. **HL 执行价 95% 偏离校验**（仅限价类）由服务端返回错误，需先通过上述本地校验。
8. 触发价格本身无偏离限制。

**异常路径**：点击下单并确认后，表单（数量 / 触发价 / 执行价 / 附带 TP-SL）在提交**之前**即被清空；断网或服务端 500 时仅显示错误 toast，表单不恢复，需重新填写；方向 / 杠杆 / 只减仓等设置保留。

### 4.4 UI 与列表展示

- 下单面板：
  - 桌面端：「市价单」「限价单」2 个 tab + 1 个下拉 tab；下拉含 `市价止盈止损` / `限价止盈止损` / `分段委托` / `分时委托` 4 项，选中后下拉 tab 高亮并显示当前项文案。
  - 移动端：单个订单类型选择器共 6 项（市价单 / 限价单 / 市价止盈止损 / 限价止盈止损 / 分段委托 / 分时委托），每项带图标与说明。
  - 切换到触发下单模式时：清空附带 TP/SL 勾选与最优价（BBO）；`市价止盈止损` 表单 = 触发价格 + 数量 + 只减仓；`限价止盈止损` 表单 = 触发价格 + 执行价格 + 数量 + 只减仓。不影响原有市价单 / 限价单默认行为。
  - 触发下单模式内**没有**「止盈/止损」切换入口（见 §4.1 / §4.3）。
  - 现货模式不支持条件单：切到现货时自动回到市价单。
- 订单列表：
  - **无独立「触发订单 / 待触发」列表**：条件单与普通挂单同在「当前委托」列表显示。
  - 类型列文案：市价止盈 / 市价止损 / 限价止盈 / 限价止损（移动端显示为「类型 / 方向」，只减仓时方向显示 平多 / 平空）。
  - 触发价**无独立列**，在「触发条件」列以 HL 原文 `Price above/below <价格>` 显示（不本地化）。
  - 「执行价格」列：市价类显示「市价」，限价类显示执行价。
  - 「只减仓」列显示 Yes / No。
- 历史记录：
  - **无历史委托列表**，仅有「历史成交」（fills）。
  - 市价类触发成交后：从当前委托消失，成交记录进入历史成交。
  - 限价类触发后：在当前委托中转为普通限价单（类型列「限价」、触发条件列为空），成交后进入历史成交；撤单后直接消失。

### 4.5 边界与异常

- 价格极端波动场景：
  - 触发价被瞬间跨越（gap）时，订单仍按 Hyperliquid 语义处理：
    - 市价类：在可成交价位尽快撮合。
    - 限价类：按 `executionPrice` 挂单，可能立即成交也可能仅挂单。
- 参数异常：
  - 触发价或执行价的非法字符 / 负数 / 超精度由输入框实时拦截（不报错），数量 `0` 由最小下单金额校验拦截。
  - 触发价等于当前 mid 价时前端拒绝（见 §4.3.1）。
  - 服务端需兜底校验（含限价类执行价 95% 偏离），返回业务错误码。
- 网络异常：提交前表单已清空，失败后不恢复（见 §4.3.1 异常路径）。
- 与附单 TP/SL 共存：
  - 同一仓位同时存在附带 TP/SL 与独立 TP/SL 订单时，需要明确处理优先级与冲突行为（由后续规则补充）。
  - 测试需关注「重复触发」与「互相撤销」等边界场景。

---

## 5. 现货交易规则（Spot Trading）

> 关联 PR：[OneKeyHQ/app-monorepo#11183](https://github.com/OneKeyHQ/app-monorepo/pull/11183)
> 关联需求：`docs/qa/requirements/Perps-现货交易.md`

### 5.0 HW 钱包参与点（重要边界）

Hyperliquid 采用 **Agent Wallet** 模式：

- HW 钱包**仅在「启用交易（Approve Agent）」流程中签名授权一次**，由 `docs/qa/testcases/cases/perps/2026-01-04_Hyperliquid-ApproveAgent推荐绑定Checkbox.md` 覆盖
- 推荐绑定 Checkbox 仅出现在 Hyperliquid Webview DApp（`app.hyperliquid.xyz`）的 approveAgent 签名确认弹窗；内置「启用交易」流程无 Checkbox，签名后后台自动 setReferrer（缺省 1KREF）并在 builder fee 未达预期时自动 approveBuilderFee。显示条件：HD / HW / 导入账户、userRole=user、referredBy 为空，不检查余额；取消勾选按地址 snooze 2 周；Checkbox 文案不显示 1KREF
- 后续所有现货 / 永续**下单 / 撤单 / TP/SL / 触发单**均由 Agent 代签，**HW 不参与每笔交易**
- 提币（Withdraw）等链上交互场景仍需 HW 签名，按 Hardware 模块规则单独覆盖

**规则约束（强制）**：
- 生成 Perps / 现货模块用例时，**禁止**为下单 / 撤单 / 修改 TP/SL 等高频交易流程添加 HW 签名屏字段核对类用例
- 仅 Approve Agent / Withdraw 等"链上动作"才需要 HW 用例
- 其他流程的 HW 验证已在 Approve Agent 用例中完成，不重复覆盖

### 5.1 交易模式（tradingMode）

- 全局状态 `tradingModeAtom`：`'perp' | 'spot'`，默认 `perp`
- 现货交易复用永续模块入口（同一页面），通过模式切换 UI 元素（按钮文案、杠杆控件、行情头字段）
- 订单信息面板（持仓 / 当前委托 / 历史成交 / 资金费 / 账户历史）**不按模式分流**：切换合约 ↔ 现货时列表内容不变，现货条目以交易对名（如 BTC/USDC）区分（详见 §5.10）
- 方向按钮文案：合约「买入 / 做多」「卖出 / 做空」（`perp.trade_long` / `perp.trade_short`）；现货「买入」「卖出」
- 模式由选中的 token 类型决定：永续 token → perp；现货 token（名称以 `@` 开头或含 `/`）→ spot

### 5.2 Token Selector Spot Tab

- 主 Tab 固定顺序：自选 / 永续合约 / 现货（`PRIMARY_TAB_IDS = ['favorites','perps','spot']`），默认「永续合约」（`DEFAULT_PERP_TOKEN_ACTIVE_TAB = 'perps'`）；「永续合约」下再显示分类 Tab（「全部」+ 服务端分类），「现货」Tab 下无分类 Tab；现货 Tab 文案 `dexmarket.spot`（"现货"）
- 列字段：Token（含显示名映射）/ Mark Price / 24h Change% / 成交量（列头文案为「成交量」，非「24h 成交量」）/ **Market Cap**（替代 Open Interest）
- **不显示** Funding Rate 列
- 最小名义成交额过滤（Token 选择器现货 Tab）：`dayNtlVlm >= SPOT_SELECTOR_MIN_VOLUME (= 1000)`。`dayNtlVlm` 为 24h **名义成交额**（价格 × 数量），Hyperliquid spot 绝大多数以 USDC 报价，阈值 ≈ $1000 USDC。仅当列表中存在成交量 > 0 的数据时才过滤（行情未到达 / `hasVolumeData=false` 时全部显示）；「自选」Tab 中的现货收藏不受该阈值过滤。`SPOT_MIN_VOLUME_STRICT (= 10)` 仅用于 `filterSpotTokensStrict` 等非选择器路径，当前无生产调用方
- Spot Meta 兜底：`getSpotMeta()` 返回空时自动 `refreshSpotMeta()` 重新获取
- 加载中显示 Spinner
- 搜索：按 `baseName` / `displayBase` / `pairDisplay` 不区分大小写模糊匹配

### 5.3 Token 显示名映射

| 内部名 | 展示名 | 内部名 | 展示名 |
|-------|--------|-------|--------|
| UBTC | BTC | LINK0 | LINK |
| UETH | ETH | AAVE0 | AAVE |
| USOL | SOL | AVAX0 | AVAX |
| UFART | FARTCOIN | BNB0 | BNB |
| UBONK | BONK | CFX0 | CFX |
| UPUMP | PUMP | PEPE0 | PEPE |
| UENA | ENA | TRX0 | TRX |
| UXPL | XPL | USDT0 | USDT |
| UZEC | ZEC | XAUT0 | XAUT |
| UMON | MON | HPENGU | PENGU |
| UUUSPX | SPX | HPEPE | PEPE |
| UDOGE | DOGE | FXRP | XRP |
| UMOG | MOG | XMR1 | XMR |
| UWLD | WLD | HBNB | BNB |
| UMEGA | MEGA | HSEI | SEI |
| UVIRT | VIRTUAL | USPYX | SPYX |
| UDZ | DZ | | |

- Pair 显示格式：`<displayBase>/<quoteName>`（例：BTC/USDC）
- 未映射的 token 使用原始名称

### 5.4 现货下单

#### 订单类型
- **市价单**（`orderType='market'`）：底层用 `limit + tif='Ioc'`，价格 = `markPrice × (1 ± slippage)`（Buy 加、Sell 减）
- **限价单**（`orderType='limit'`）：底层用 `limit + tif='Gtc'`，需填 `limitPx`

#### 方向与文案
- 现货模式下 TradeSideToggle 按钮文案切换：Long → **Buy**、Short → **Sell**
- `isBuy: true` 对应 `side='long'`；`isBuy: false` 对应 `side='short'`

#### 参数校验
- **assetId 断言**：必须为数字且 `>= SPOT_ASSET_ID_OFFSET (= 10_000)`
  - `< SPOT_ASSET_ID_OFFSET` → 服务层抛 `invalid spot assetId ${assetId}, must be >= 10000`
  - `undefined` / `!Number.isFinite` → 抛 `'Spot asset metadata not loaded. Please try again.'`
- **Trigger 拦截**：现货模式下 `orderMode === 'trigger'` 时弹 Toast `'Trigger orders are not supported in spot mode'`，不提交
- **TP/SL**：现货下单不附带 TP/SL
- **杠杆**：强制为 1（`leverageValue: 1`），计算 size 时不使用 formData.leverage

#### 价格精度
- `MAX_DECIMALS_SPOT = 8`；最大小数位 = `max(0, 8 - szDecimals)`
- `MAX_SIGNIFICANT_FIGURES = 5`
- `MAX_PRICE_INTEGER_DIGITS = 12`
- 整数部分 >= 5 位时禁止输入小数
- 中文句号 `。` 自动转为 `.`
- 前导零规则：`0.` 合法，`00` / `01` 等非法
- `formatSpotPriceToValid`：保留整数尾零，去除小数点后尾零（`60.100` → `60.1`；`60000` 保持 `60000`）

### 5.5 持有币种 Tab（订单信息面板）

#### Tab 可见性
- 在 `PerpOrderInfoPanel` 中增加**持有币种 Tab**（代码 tab name 标识为 `Balances`）
- 底部面板 tab 顺序：持有币种 / 当前持仓 / 当前委托 / 分时委托 / 历史成交 / 资金费 / 账户历史（`ORDER_INFO_TABS`，共 7 个，两种交易模式相同）
- 桌面端 tab 右侧显示「隐藏低于 $5 的资产」复选框（`HideSmallSpotHoldingsCheckbox`，阈值 `MIN_VISIBLE_SPOT_HOLDING_VALUE_USD = 5`，存于 `perpsCustomSettings.hideSmallSpotHoldings`）；勾选后价值 < $5 的非 USDC、有价格源的代币隐藏；移动端复选框在列表头部

#### 列定义
| 列 | 含义 | 备注 |
|----|------|------|
| Asset | 资产名（已做显示名映射） | OneKey 统一账户模式：USDC 等同币种不区分 spot/perps，UI 合并为单条展示 |
| Balance | `total`（现货 raw total / 永续 totalRawUsd） | |
| Available | `max(total − hold, 0)` / `withdrawable`（永续） | |
| Value | USDC 价值（按 markPx 换算） | 稳定币直接等于 total |
| PNL (ROE %) | `total × midPrice − entryNtl` | 稳定币不计算 PNL；非稳定币行右侧显示**分享按钮**（点击触发分享卡片） |
| Contract | Hyperliquid 代币 `tokenId`（32 位 hex，与 HL 网页一致，非 `evmContract.address`；从 `tokenContractMap`） | 显示 6+4 格式 + **复制按钮** + **跳转按钮**（`openHyperLiquidTokenExplorerUrl`）；无 tokenId 显示 `--` |

#### 数据规则
- **稳定币**：USDC / USDT / USDB / USDH 不计 PNL，`pnl=undefined`；价值 = 余额
- **价格源优先级**：①同 token 的 USDC 报价对 `markPx` → ②任一 quote 的 `markPx`
- **零余额过滤**：`total == 0` 不显示
- **排序**：USDC 固定在列表最顶部（不参与价值排序）；其他资产按价值（USDC 计价）从高到低；值相等时按 `total` 降序兜底
- **USDC 合并显示（统一账户）**：OneKey 采用统一账户模式，现货 USDC 与合约 USDC 在持有币种 Tab 中**合并为一行展示**，余额 = 现货 USDC + 合约 USDC。代码层 `SpotBalanceList` 中保留的 `needsSuffix` 字段为历史遗留，UI 实际不再展示双条目

#### 交互
- **行点击**：非 USDC 且有 `spotUniverse` 的行 `isAssetClickable=true`，点击调用 `changeActiveSpotAsset` 切换到该 token 现货交易视图。**默认匹配 `<base>/USDC` 交易对**；若该代币无 USDC 报价对则回退到任一可用报价对（与价格源回退口径一致：①优先 USDC ②任一 quote）
- **盈亏分享**：非稳定币行盈亏列右侧显示分享按钮，点击弹出分享卡片（含代币、持仓数量、盈亏金额 / 百分比、价格、二维码 / 推广链接），可保存图片或一键分享到社交平台
- **合约跳转**：合约列地址右侧显示跳转按钮，点击打开区块浏览器（Hyperliquid Explorer 或对应链浏览器）合约页
- **下拉刷新**：触发 `refreshAllPerpsData()`
- **账户切换**：`currentListPage` 回到 1；`spotBalancesAtom` 重置为空
- **Loading 条件**：`currentUser?.accountAddress && !isLoaded` 时显示 loading
- **空态**：桌面端显示 `PerpHoldingsEmptyState`（插图 + 「没有现货资产」`perp_holdings_empty_message` + 「存款」「交易指南」按钮）；移动端已登录且加载完成但无资产时显示一行 USDC 0 余额；仅当「隐藏低于 $5 的资产」把列表全部隐藏时显示「暂无数据」

### 5.6 永续与现货行情页

#### 字段切换（perp vs spot）
| 字段 | Perp | Spot |
|------|------|------|
| Open Interest | ✅ 显示 | ❌ 替换为 Market Cap |
| Market Cap | ❌ | ✅ 优先用外部市值覆盖（`useSpotExternalMarketCapsAtom`，CoinGecko id → 符号映射，如 bitcoin→btc、ethereum→eth、solana→sol、pump-fun→pump、plasma→xpl、doublezero→2z、monad→mon、avalanche-2→avax 等）；无覆盖值时 `circulatingSupply × markPrice`；`SPOT_MARKET_CAP_SUPPRESSED_TOKENS` 名单（AAVE0 / AVAX0 / LINK0 / KHYPE / BNB0 等）显示 `--` |
| Funding Rate | ✅ | ❌ 不显示 |
| Contract | ❌ | ✅ `0x1234...abcd` + 复制按钮 + **跳转按钮**（区块浏览器） |
| Oracle Price | ✅ | ❌ 不显示 |
| builderFee 提示 | ✅（`builderFeeRate===0` 时） | ❌ 不显示 |

#### 永续行情「数据」页

- 普通永续和 HIP-3 的「数据」页通过 OneKey Utility 获取合约持仓量历史，按 USD 计价，区间为 24H / 7D / 90D，最长区间固定显示 `90D`；24H / 7D 为 5 分钟采样，90D 为小时采样。来源更新见 PR #14785，不再要求客户端直连 RogueIQ。
- 曲线按合约、区间和数据源环境隔离，生产 / 测试缓存分开，自定义 Utility 不复用其他来源的持久缓存。刷新失败或返回空数据时保留同组可用曲线；首屏无缓存时，空响应显示暂无数据，请求失败后可重试。切换环境或市场后丢弃旧响应。

#### 合约地址显示
- 格式：`<前 6 位>...<后 4 位>`（例：`0x0000...c0de`）
- 无合约时显示 `--`，无复制 / 跳转按钮
- 右侧依次显示「**复制按钮**」+「**跳转按钮**」
- 复制按钮：点击复制完整地址到剪贴板
- 跳转按钮：点击打开区块浏览器（Hyperliquid Explorer 或对应链浏览器）合约页

### 5.7 订阅与连接优化

#### 订阅类型
- `SPOT_STATE`：现货余额订阅；`spotEnabled` 门控（账户存在时默认开启）
- `SPOT_ASSET_CTXS`：现货全量行情；现货模式 ‖ Token 选择器打开「现货」Tab ‖ 打开「全部」Tab ‖ 顶部收藏条含现货收藏（`favoritesBarSpotActive`）时开启
- `ACTIVE_SPOT_ASSET_CTX`：当前活跃现货 token 详情订阅

#### 订阅计划（planTradeSubscriptions）
- `spotEnabled = hasAccount`
- `spotAssetCtxsEnabled = isSpot || (tokenSelectorOpen && tokenSelectorTab ∈ {'spot','all'}) || favoritesBarSpotActive`
- `shouldSyncSubscriptions`：
  - Spot 模式：`Boolean(instrumentCoin)` 且路由 focused
  - Perp 模式：`Boolean(instrumentCoin) && orderBookOptions?.coin === instrumentCoin` 且路由 focused
- `enableLedgerUpdates = hasAccount && infoPanelTab === 'Account'`（单向开关，一旦开启不再关）

#### 首次订阅优化
- `_hasInitialSubscription` 标志：首次 `updateSubscriptions()` 跳过 300ms 防抖，立即执行
- `disconnect()` 重置标志，iOS 前后台重连后首次订阅仍跳 debounce

#### 缓存优化
- `loadTradesHistory`：`CACHE_TIME_QUANTIZE_MS = 10_000` 把 `Date.now()` 量化到 10s 窗口，消除重复 `userFillsByTime` 请求（约 345KB）
- `usePerpFeatureGuard`：切换到缓存版本，`perp-config` 1h TTL

#### 并行化
- `exchangeService.setup()` + `userRole()` 通过 `Promise.all` 并行
- 进入 Perps 不再调用 `checkInternalRebateBindingStatus`（`statusDetails.internalRebateBoundOk = true` 直接置位；绑定上报保留在 `reportAgentApprovalToBackend`）
- `checkAgentStatus` 顺序执行于 `checkBuilderFeeStatus` 之后
- 已缓存 `activatedUser` 的账户跳过 `userRole` 请求
- `setReferrer` 延后到 `finally` 后 fire-and-forget

### 5.8 URL 路由同步

- 格式：`/perps?mode=<perp|spot>&token=<symbol>`（query string 路由，非 hash 路由）
- **`mode` 参数显式区分模式**：`perp` / `spot`，不依赖 token 名隐式判断
- **`token` 参数**：合约为大写显示名（`token=BTC`，`mode` 省略即 perp）；子 DEX 合约为 `<dex前缀><分隔符><SYMBOL>`（`encodeCoinForUrl`）；**现货为 `<显示名>_<报价币>`**（`token=HYPE_USDC`，`SPOT_PAIR_SEPARATOR = '_'`）
- 现货解析：接受 universe 原名（`@151`、`PURR/USDC`，兼容旧链接）或 `BASE_QUOTE`；不带报价币的 `token=HYPE` 无法反查，页面保持当前交易对不切换
- 示例：
  - `/perps?mode=spot&token=HYPE_USDC` → 现货 HYPE/USDC
  - `/perps?mode=perp&token=BTC` → 永续 BTC
  - `/perps?mode=perp&token=dex:HYPE` → DEX 永续 HYPE
- URL 变化触发 `switchTradeInstrument({ mode, coin, spotUniverse })`；`token` 缺失时不切换（沿用持久化的 `spotActiveAssetAtom` / 上次合约）
- URL 更新通过 `replaceState`，不产生浏览器历史记录（前进 / 后退不在模式 / 代币间切换）

### 5.9 状态隔离与持久化

| Atom | 类型 | 持久化 | 说明 |
|------|------|-------|------|
| `tradingModeAtom` | global | ❌ | 当前交易模式 |
| `spotActiveAssetAtom` | global | ✅ | 当前选中的现货 token |
| `spotActiveAssetCtxAtom` | global | ❌ | 当前现货 token 行情 |
| `spotBalancesAtom` | global | ❌ | 当前账户现货余额 |
| `spotActiveOpenOrdersAtom` | global | ❌ | 当前账户现货挂单（按 address 隔离） |
| `perpTokenSelectorConfigPersistAtom` | global | ✅ | Token 选择器排序/Tab 配置（合约与现货共用：field / direction / activeTab / sortSource / sortSourceTab，初始 `volume24h / desc / perps`） |
| `spotTokenSelectorConfigPersistAtom` | global | ✅ | 已定义但当前无引用（历史遗留） |
| `perpsFavoritesOrderPersistAtom` | global | ✅ | 收藏条拖动顺序（perp + spot 统一序列） |
| `spotTokenFavoritesPersistAtom` | global | ✅ | 现货收藏（独立于永续） |
| `spotPairDisplayMapAtom` | global | ❌ | pair 显示名 map |
| `spotAssetCtxsMapAtom` | global | ❌ | 现货全量行情 map |

#### 账户切换重置
- `spotBalancesAtom` → `{ balances: [], isLoaded: false }`
- `spotActiveOpenOrdersAtom` → `{ accountAddress: undefined, openOrders: [] }`
- `currentListPage` 回到 1

### 5.10 订单与历史成交

- **Open Orders**：现货（`spotActiveOpenOrdersAtom`）与永续（`perpsActiveOpenOrdersAtom`）两个来源**合并后按时间倒序混排**，不按 `activeTradeInstrument.mode` 切换；Tab 计数 = 两者之和；移动端「只看当前币种」时按 coin 过滤
- **Positions**：不按模式分流；移动端「只看当前币种」时按 coin 过滤
- **Trades History**：现货与永续共用 `USER_FILLS` 订阅，**不按模式过滤**，仅剔除 TWAP 分片成交；现货行以交易对名 + 买入 / 卖出显示，无分享按钮
- 现货 / 永续条目区分：`isSpotInstrument(coin)`（`@N` 或含 `/`）→ 交易对显示名
- **撤单作用域**：现货撤单只作用于现货订单；永续撤单只作用于永续订单

### 5.11 爆仓/清算隔离

- 现货模式下 `useLiquidationPrice()` 返回 `null`
- TradingView 图表的持仓线/爆仓线在现货模式不显示相关标记

### 5.12 常量汇总

| 常量 | 值 | 用途 |
|------|-----|-----|
| `SPOT_ASSET_ID_OFFSET` | 10_000 | 现货 assetId 起始偏移 |
| `MAX_DECIMALS_SPOT` | 8 | 现货价格最大小数位基准 |
| `CACHE_TIME_QUANTIZE_MS` | 10_000 | Trades History 缓存量化窗口 |
| `SPOT_SELECTOR_MIN_VOLUME` | 1000 | Token Selector 现货 Tab 最小名义成交额过滤阈值（`dayNtlVlm`，单位按报价币种，spot 基本为 USDC） |
| `SPOT_MIN_VOLUME_STRICT` | 10 | `filterSpotTokensStrict` 等非选择器路径的过滤阈值 |
| `MIN_VISIBLE_SPOT_HOLDING_VALUE_USD` | 5 | 持有币种「隐藏低于 $5 的资产」阈值 |
| `PERP_USER_FUNDING_HISTORY_LIMIT` | 2000 | 用户资金费历史单次拉取上限 |
| `MAX_SIGNIFICANT_FIGURES` | 5 | 价格有效位数上限 |
| `MAX_PRICE_INTEGER_DIGITS` | 12 | 价格整数位上限 |

---

## 6. 分时委托（TWAP）与分段委托（Scaled Orders）规则

> 关联需求：`docs/qa/requirements/Perps-分时分段委托.md`
> 对齐基准：**Hyperliquid 网页 https://app.hyperliquid.xyz/trade/...**，OneKey 1:1 还原。
> 原则：UI 与代码不一致时**以 HL 行为为准**，发现 OneKey bug 不假设产品默认值。

### 6.1 订单模式定义

下单类型切换区域：3 个一级 tab — `市价单` / `限价单` / `[高级模式] ▼`（第三个是下拉聚合）。

**永续合约（Perps）下拉 4 项**：
- `市价止盈止损`、`限价止盈止损`（条件单，§4）
- `分段委托`（Scaled Orders，本节 §6.4）
- `分时委托`（TWAP，本节 §6.3）

**现货（Spot）下拉 2 项**：
- `分段委托`、`分时委托`
- **不含**条件单 — HL 现货不支持 TP/SL trigger（见 §5.4 现货下单 trigger 拦截规则）

分时 / 分段在永续与现货下功能字段完全一致；差异仅在永续专属字段（持仓 / 杠杆 / 保证金模式 / 只减仓）在现货下不出现。

源码字段（仅辅助参考）：`tradingFormAtom.orderMode: 'standard' | 'trigger' | 'scale' | 'twap'`。

#### 6.1.1 下单类型入口形态
- 桌面 / Web / 插件：`市价单` / `限价单` / `[上次选中的高级模式] ▼` 三个一级 tab。**非高级模式下首次点击第三个 tab 直接切换到上次的高级类型（不展开下拉）**，已处于高级模式再点击才展开。
- iOS / Android：单个「下单类型」选择器，弹层列出全部类型（永续 6 项 / 现货 4 项，带图标与说明），选中项 ✓。

### 6.2 通用规则

#### 数量百分比的 100% 语义（**关键**）
- 未勾「只减仓」：100% = **可下单最大数量**（受可用余额、杠杆、HL 风控决定）。
- 勾「只减仓」（**分段委托**）：100% = 反向仓位数量（按 szDecimals 向下取整）。
- 勾「只减仓」（**分时委托 TWAP**）：100% **仍 = 可下单最大数量**（不按仓位封顶）；提交时数量 > 反向仓位 → Toast「只减仓分时委托数量超过当前持仓」拦截。
- 仓位为 0（无反向仓位）且勾「只减仓」：100% 仍 = 可下单最大数量；提交时 Toast「只减仓分时委托需要有反向持仓」/「只减仓分段委托需要有反向持仓」拦截。只减仓模式下不做保证金校验。

#### 最低订单金额
- TWAP（OK-59156）：总金额至少 100 USDC，按币种精度规整后的数量与参考价格计算；不再以「总额 ÷ 固定片数 < $10」拦截。
- Scaled：每笔挂单至少 $10，原每笔金额提示与点击拦截保留。
- 普通订单保留 $10 最低金额提示；TWAP 的零值、确认时数量归零及不足 100 USDC 路径使用 TWAP 专属最低金额提示，不能被通用 $10 提示截走。
- TWAP 子订单为估算币种数量，表单与确认弹窗统一；表单与确认弹窗标签均保留「每笔子订单金额」，按币种数量及单位校验，见 §6.3.5。

#### 保证金不足
- 可用余额不足时按钮**不置灰**、仍显示估值 ≈ `$XXX`；点击后 Toast.error「保证金不足」（现货为「余额不足」）并带「存款」按钮，不提交。

#### 跨模式切换
- 在 `分时 ↔ 分段 ↔ 限价 ↔ 市价` 之间切换时，**通用字段保留**（方向、数量百分比、杠杆、保证金模式）；**模式专属字段不带出**（分时的时长 / 分段的上下限 / 订单数不应污染其他模式）。
- 切入分时 / 分段时 TP/SL 字段被重置为空；各模式的只减仓（`twapReduceOnly / scaleReduceOnly`）与 `scaleTif` 为独立字段，切换模式和提交后都保留。
- 提交成功后 `resetTradingForm`：清空数量 / 百分比 / TP-SL / 触发价；保留时长、随机执行、上下限、订单数、TIF、数量分配。

### 6.3 分时委托（TWAP）

#### 6.3.1 已确认需求（OK-59156）
- 支持触发价格、买入最高价 / 卖出最低价，执行时长最长 7 天（10080 分钟），原最短 5 分钟不变。
- 显示子订单估算结果，标签沿用「每笔子订单金额」，表单与确认弹窗采用同一组参数与展示信息。
- 最低总金额 100 USDC，币种、USD、成本单位下的输入、键盘与 Toast 提示采用相应换算。
- 触发价用于开始执行；最高 / 最低价用于停止后续执行；已成交部分保留。
- 等待触发、执行中及结束状态需要一致呈现，包含计时和分页。
- 原只减仓、随机执行、Agent 签名与现货限制继续适用；只减仓不绕过新的最低总金额要求。

#### 6.3.2 进阶设置、估算与输入规则

核对版本：app-monorepo `x@69a579bad8af76dadf8eeaa76bea76fe678bc5d5`，PR #13833 / #13960；下列行为已于 2026-10-27 由用户确认，纳入正式测试口径。

| 项目 | 当前源码行为 |
| --- | --- |
| 默认与快捷 | 默认 10 分钟、随机开启、只减仓关闭；快捷 6h / 12h / 24h / 7d；超限输入归一至 10080 分钟 |
| 进阶设置 | 展开后显示可选的触发价格与买入上限 / 卖出下限；关闭进阶设置清空两项价格；切换方向清空不兼容价格 |
| 触发方向 | 以格式化后的触发价与当前标记价比较，上方为向上触发、下方为向下触发；相等或无效价不可提交 |
| 停止价 | 有触发价时以触发价为边界，否则以标记价为边界；买入严格高于边界，卖出严格低于边界；错误文案对应实际边界 |
| 确认后价格跨越 | 传递确认过的触发方向；后台以新行情复核，方向已变化则拒绝，不能静默反向 |
| 最低总额参考 | 永续使用标记价，现货使用中间价；数量先按币种数量精度向下规整；最小快捷数量向上取整至价值不低于 100 USDC |
| 子订单估算 | N = floor(时长秒数 / 30) + 1；V = 规整后总数量 × 中间价；估算币种数量 = min(V, max(V / N, 10)) / 中间价；显示约等于符号 |
| 估算约束 | 30 秒是最短执行间隔参考，实际间隔随订单与时长变化；随机与未成交补量使实际子单有差异，不断言固定笔数或严格等量 |
| 无行情 | 子订单估算不以旧币种价格替代；现货中间价缺失不使用标记价伪造估算 |
| 计时 | 等待触发显示占位值；触发订单从激活时间起算，缺失激活时间显示占位值；终态冻结计时，最多为执行总时长 |
| 状态归属 | 按订单 ID 对齐状态与最早激活时间；等待与激活事件不作为结束订单重复计入历史分页 |

#### 6.3.3 接口自动化覆盖（建议下沉，尚未生成或执行）
- 普通 TWAP 请求保留 `{ twap: { a, b, s, r, m, t } }`，无进阶参数时完全省略 `details`。
- 进阶请求的 `details` 为 `{ t: { p: triggerPrice, a: triggerAbove } 或 null, s: stopPrice 或 null }`；仅填触发、仅填停止、两项均填与两项均空分别覆盖。
- `m` 支持 5–10080 的整数；SDK 层也必须允许 7 天，不能只修改前端范围。
- 数量与价格格式化后再验证：最低总额、触发方向、停止价边界、现货 `reduceOnly=false`、市场 ID 与账户作用域。
- 针对确认后价格越过触发价、非法直连请求、重复或迟到事件与同币种不同订单 ID 补充服务层测试。
- 以上字段仅保留在规则 / 需求文档，不放手动用例表格。

#### 6.3.4 提交与状态
- 当前委托、历史委托、成交历史只承载 TWAP；Scaled 仍进入普通订单列表。
- 未触发：等待触发、已成交 0；激活后执行；完成 / 用户终止 / 价格停止 / 异常后按最终状态归档。
- 当前实现会清空提交后的数量与百分比；时长、随机执行、只减仓保留。进阶字段按 §6.3.2 的清理与恢复策略验证。

#### 6.3.5 展示与用例口径
- 产品最新确认保留 `perp_twap_child_order_size__title`「每笔子订单金额」及现有金额说明文案；撤回改为「子订单数量」的验收要求。估算数值及币种单位继续按 §6.3.2 校验，不因文案确认改变计算规则。
- 精确价格边界、方向切换清理、估算公式、快捷填入、旧记录计时及历史过滤，见用例 §20，均按本次用户确认口径验证。
- 进阶设置展开但两项价格留空时按基础 TWAP 执行；提交中确认按钮加载并禁用，重复点击不创建额外委托。

### 6.4 分段委托（Scaled Orders）

#### 6.4.1 字段
| 字段 | 默认 | 限制 |
|------|------|------|
| 下限 `scaleLowerPrice` | 空 | 数值 > 0 |
| 上限 `scaleUpperPrice` | 空 | 数值 > 0 |
| 订单数 `scaleOrderCount` | `5` | 整数 2 ≤ x ≤ 100 |
| TIF `scaleTif` | `Gtc` | `GTC / IOC / ALO` 三选项（**仅永续显示**；现货无 TIF 控件、服务层强制 `Gtc`）。弹层标题「订单有效期」，每项带中文说明：GTC「取消前有效：订单会一直保留，直到成交或被取消。」/ IOC「立即成交否则取消：未立即成交的部分会被取消。」/ ALO「只做挂单：订单只会以限价挂单方式留在订单簿中，也叫 Post-only。」 |
| 数量分配 `scaleSizeDistribution` | `fixed` | `固定` / `递增` |
| 只减仓 `scaleReduceOnly` | `false` | 0/1 |
| 数量百分比 | `0%` | 同 TWAP |

**TIF 三选项定义**（OneKey UI tooltip 与 HL 一致）：
- `GTC` (Good Til Cancel): 订单挂在挂单簿上直到被成交或撤单。
- `IOC` (Immediate Or Cancel): 不能立即成交的部分立即撤销。
- `ALO` (Add Liquidity Only): 仅作为限价单挂出（post-only）；立即可成交则被拒绝。

#### 6.4.2 分配机制
- 拆分在**客户端本地**完成（`buildScaleOrderLegs`），HL 请求中不含 `sizeSkew`。`固定` = sizeSkew 1（等分）；`递增` = sizeSkew 2，即**首末 1:2 的等差**，每笔按 szDecimals 向下取整，末笔吸收舍入余数。
  - 买入（做多 / 平空）→ **下限端**数量更大。
  - 卖出（做空 / 平多）→ **上限端**数量更大。
- 价格分布：`[min(下限,上限), max(下限,上限)]` 区间内**含两端点**等距 N 笔；上限 < 下限 时静默 min/max 归一，不报错。
- 估值 / 保证金 / 100% 数量均按上下限**中点价**计算。

#### 6.4.3 提交校验顺序
0. 输入层：价格框拦截负号 / 字母 / 超精度 / `00` / `01`，`。`→`.`，允许 `0`；订单数框只拦截 > 100 / 非数字 / 小数点（`0`、`1`、空可输入）。按钮在以下所有情况均**不置灰**。
1. 上限 / 下限任一为空或为 0 → 无 inline 提示；点击 Toast「请填写分段委托价格区间」。
2. 订单数 < 2 / > 100 / 为空 → 无 inline 提示；点击 Toast「分段委托笔数需为 2-100 笔」。
3. **上限 == 下限** → 红色 inline「分段委托下限和上限价格不能相同」（显示在「订单数」输入框下方）；点击 Toast 同文案。
4. **上限 < 下限** → **不报错**，静默 min/max 归一后正常下单。
5. 每笔 < $10 → 灰色 inline「每笔分段委托金额至少为 $10。请减少委托笔数或增加数量。」；点击 Toast 同文案。
6. **无**价格偏离 mark 的客户端校验（该校验仅普通限价单），是否拒单由 HL 逐笔 status 决定。
7. 保证金不足 → 点击 Toast「保证金不足」+「存款」；只减仓校验同 §6.2。
8. （通过）→ 确认弹窗（类型 / 数量 / 订单价值 / 价格下限 / 价格上限 / 数量分配[永续] / TIF）→ 清空数量 → 一次 HL `order`（`grouping: 'na'`）提交 N 笔 `{ a, b, p, s, r, t: { limit: { tif } } }`。

#### 6.4.4 提交后状态
- N 笔挂单是**普通限价单**：显示在主底部面板「当前委托(N)」并计数（移动端在「当前委托 → 基础单」子 tab）；**不进入**「分时委托」面板任何子 tab，顶 tab `分时委托` 计数不变。
- 单笔成交只进主「成交历史」，不进「分时委托 → 成交历史」。
- 单笔可独立撤单（普通 `cancel` + oid）；「全部撤单」会连同其他普通挂单一起撤掉；**没有**整组「终止」操作，也不会产生「分时委托 → 历史委托」记录。
- 部分笔被 HL 拒绝（如 ALO cross）时其余笔正常挂出，Toast 形态以真机为准；全部被拒 → Toast.error 显示 HL 错误文案。

### 6.5 列表展示规则

`分时委托 (N)` tab 下有 3 个子 tab，**只承载 TWAP**（数据源 HL `twapStates / userTwapHistory / userTwapSliceFills`，WebSocket 实时推送）；N = 运行中 TWAP 数。

#### 当前委托与历史委托
- 当前实现当前委托含资产、仓位、已成交、均价、触发价、上限 / 下限、运行时间 / 总时长、状态、只减仓、随机、创建时间、终止，共 12 列。
- 历史委托含时间、资产、总规模、已成交、均价、触发价、上限 / 下限、运行时间、只减仓、随机、状态，共 11 列。
- 状态为活跃中 / 异常 / 已完成 / 已终止 / 已停止 / 等待触发；结束记录归档与页数按结束订单统计。
- 等待时不累计运行时间；激活与终态计时见 §6.3.2；无进阶价格显示占位值。
- 「终止」继续按原 Agent 流程处理。空状态保留原对应文案。

#### 成交历史（桌面 8 列，每页 20 条）
- 列：时间（两行 日期 / 时刻）/ 资产 / 方向 / 价格 / 仓位 / 交易价值 / 手续费（虚线，弹层显示拆分）/ 平仓盈亏
- **无**「分时委托 ID」列；同一 TWAP 的子单需按时间 / 数量与历史委托对应。空状态「暂无分时委托成交历史」。
- 方向中文：`开多 / 开空 / 平多 / 平空`。

#### 移动端
- 运行中 TWAP：主「当前委托」→ 子 tab「基础单 (N) | 分时委托 (N)」，卡片：资产 / 方向 / 已成交 / 总量 · 进度% / 执行时长 · 随机 / 运行时间 / 均价 / 终止。
- 历史委托 / 成交历史：「历史」Modal →「分时委托」tab（2 个子 tab），右上角「查看更多」。

### 6.6 边界与异常

| 场景 | 预期 |
|------|------|
| TWAP 运行中切换交易对 | 已下单的 TWAP 继续按原币种运行；UI 顶部「分时委托」tab 仍能看到所有进行中 |
| TWAP 运行中关闭 App / 断网 | 重连后状态恢复；可继续看到 / 终止 |
| 价格剧烈波动导致某片子单被 HL 拒绝 | 该片不计入「已成交」；若 HL 将整笔置为 error → 历史委托状态 `异常: <描述>` |
| Scaled 上下限均合法但市价跨越部分挂单价 | 跨越的限价单可能立刻成交（取决于 TIF），成交只进主「成交历史」；`ALO` 时跨越的笔被 HL 拒绝、其余正常进主「当前委托」 |
| Scaled 整笔不可挂出（如全部 ALO 拒绝） | Toast.error 显示 HL 错误文案；主「当前委托」无新增；「分时委托 → 历史委托」**不新增**记录 |
| 杠杆切换 | 影响估值与最大可下单数量；已在途的 TWAP 子单按下单时点参数执行 |
| 持仓为 0 + 只减仓 | 100% 仍 = 可下单最大数量，按钮不置灰；点击提交 Toast「只减仓分时委托需要有反向持仓」/「只减仓分段委托需要有反向持仓」拦截（见 §6.2） |

### 6.7 安全与签名（HW 钱包）

- HL Agent Wallet 模式下，TWAP / Scaled 与现有市价 / 限价单签名链路一致。
- HW 钱包：仅在 Approve Agent 时签名一次，TWAP / Scaled 下单 / 终止 / 撤单不再要求 HW 屏校对（详见 §5.0）。

### 6.8 常量汇总

| 常量 | 值 | 用途 |
|------|-----|-----|
| `TWAP_MIN_DURATION_MINUTES` | `5` | TWAP 最小时长（分钟） |
| `TWAP_MAX_DURATION_MINUTES` | `10080` | TWAP 最大时长（7 天） |
| `TWAP_ESTIMATED_SLICE_INTERVAL_SECONDS` | `30` | 估算间隔参考，实际执行非固定等距 |
| `TWAP_MIN_ORDER_NOTIONAL` | `100` | TWAP 最低总金额（USDC） |
| `TWAP_ESTIMATED_MIN_SLICE_NOTIONAL` | `10` | 估算子单金额下限，不是旧前端切片拦截 |
| `SCALE_ORDER_FIXED_SIZE_SKEW` | `1` | 「固定」分配的本地拆分 skew（等分），不发送给 HL |
| `SCALE_ORDER_INCREASING_SIZE_SKEW` | `2` | 「递增」分配的本地拆分 skew（首末 1:2 等差），不发送给 HL |
| 现货 Scaled TIF | 强制 `Gtc` | 现货分段委托无 TIF 控件，服务层写死 |
| `SCALE_ORDER_MIN_COUNT` | `2` | Scaled 最小订单数 |
| `SCALE_ORDER_MAX_COUNT` | `100` | Scaled 最大订单数 |
| `SCALE_ORDER_MIN_NOTIONAL` | `10` | Scaled 每笔最小金额（USD），与 HL 一致 |
| TIF 默认 | `Gtc` | Scaled & 限价单默认 Time-in-Force（UI 三选项：`GTC / IOC / ALO`） |
| 数量分配默认 | `fixed` | Scaled 默认数量分配方式（`固定` / `递增`） |

---

### 7. 持仓加仓（Add Position）与委托追单（Chase Order）规则

> 来源：app-monorepo PR #12554（feat(perps): optimize quick trading flows, OK-57989）、PR #12613（polish quick trading confirmations），2026-07 上线。

#### 7.1 加仓（Add Position）

**入口**：
- 「当前持仓」列表每行操作区新增「加仓」按钮，testID `position-add-button`；桌面端顺序：加仓 → 市价 → 限价；移动端持仓卡片顺序：加仓 → 设置止盈/止损 → 平仓（仅一个平仓按钮）
- 仅合约持仓有加仓入口；现货无此概念

**弹窗表单**：
- 方向**锁定为当前持仓方向**（多仓只能加多、空仓只能加空），不可选择
- 订单类型：市价 / 限价 两种（默认市价）
- 限价价格：默认预填当前中间价（mid price），可手动修改
- 数量输入：支持手动输入 + 百分比滑杆（0~100%，上限为该方向 maxTradeSz），单位跟随交易面板的 sizeInputUnit 偏好（token / usd / margin）
- 可选 止盈/止损（TP/SL），默认按百分比种子值预填
- 杠杆沿用当前持仓杠杆，不在弹窗中修改

**校验规则**（与主交易面板一致：按钮可点，点击后 Toast 提示，不静默禁用）：
| 错误 | 条件 | 提示 |
| --- | --- | --- |
| invalidSize | 数量为空 / ≤0 / 非法 | 与 minimumOrder 相同的最小金额 Toast「最小 {amount}」（桌面端 / Android 带「填入最小金额」按钮，iOS 自动聚焦） |
| invalidPrice | 限价单价格为空 / ≤0 | 价格占位提示 |
| insufficientMargin | 数量 > maxTradeSz（可用保证金上限） | 保证金不足 |
| minimumOrder | 数量 × 价格 < **$10** 最小名义价值 | Toast 标题「最小 {amount}」（i18n `perp.size_least`，与主面板「仓位大小必须至少 {amount}」不同），金额按当前 size 单位换算：token 数量 / $名义 / $保证金=名义÷杠杆；桌面端 / Android 带「填入最小金额」按钮（testID `perp-minimum-order-toast-action`），iOS 无按钮、自动聚焦数量框 |

**范围守卫（scope guard）**：
- 弹窗打开后若发生：活跃账户切换 / 该币种持仓已平 / 持仓方向反转 → 校验失败（提示市场数据已变化），不允许提交
- 需已启用交易（enable trading），未启用时先走开通流程（TradingGuardWrapper）

**提交**：
- **不经二次确认**：加仓弹窗「提交」按钮在本地校验通过后直接调用 placeOrderByCoin 下单，不弹订单确认弹窗，与 `skipOrderConfirm` 设置无关

**结果**：
- 市价加仓：成交后持仓数量增加、开仓均价按加权更新
- 限价加仓：生成一笔普通限价委托进入「当前委托」，reduceOnly=No

#### 7.2 追单（Chase Order）

> 当前口径：2026-11-11 用户确认 OK-63729 / PR #13835；取代旧的仅 GTC、对手价与冻结提交价预期。

1. **入口与范围**：「当前委托」行内追单位于取消之前。合约普通 Limit 委托、TIF 为 GTC / ALO、非触发单、非持仓止盈止损且剩余数量大于 0 时可追单；IOC、条件单、现货及 TWAP 不支持。不可交易账户不可追单。
2. **目标价**：采用当前同侧最优价，买单取买一、卖单取卖一，按有效价格精度处理。无法取得有效最优价时提示并拦截改单。
3. **确认与重新取价**：弹窗显示资产、方向、原委托价、目标价、未成交数量、只减仓及 ALO；有效行情变化时目标价跟随更新。点击确认并通过交易校验后重新取价，不使用首次打开时锁定的价格。跳过弹窗也按提交前最新同侧价执行。
4. **提交属性**：通过 modify 改单，订单保持限价类型，有效期统一为 ALO（PostOnly）；方向、只减仓属性及提交时最新剩余数量保留，不恢复已成交数量。不以立即成交作为追单验收条件；提交价因盘口变化将吃单时允许交易所按 PostOnly 拒绝，并刷新实际状态。
5. **同价边界**：同价 ALO 不重复改单，保留原挂单及排队优先级；同价 GTC 仍转换为 ALO。盘口变化后可再次追单。
6. **防重与保护**：同一订单执行中加载、禁用，多笔分别处理；活跃账户或订单作用域变化时拦截。订单已成交/撤销不重建；旧单撤销失败不额外挂新单，列表及成交以交易所最终状态为准。
7. **确认偏好**：「不再显示此弹窗」与下单共用 skipOrderConfirm；开启后不显示追单确认弹窗。取消或关闭弹窗不发起改单。

### 8. 最小下单金额快捷填入（Minimum Order Guidance）规则

> 来源：app-monorepo PR #12720（feat: improve Perps minimum order guidance and mobile trading UI），2026-08-02 合并。主下单面板（PerpTradingPanel）与加仓弹窗（AddPositionModal）均生效。

**触发**：点击 买入/做多 或 卖出/做空 时，仓位为空 或 名义金额（数量 × 价格）< $10 → Toast 拦截，不发起下单。

**Toast 文案**：标题 `仓位大小必须至少 {amount}`（`perp.order_size_small`），原副标题描述已移除；`{amount}` 按当前仓位输入单位动态换算（均向上取整，保证填入后通过校验）：

| 输入单位 | 换算 | 展示 |
| --- | --- | --- |
| token | $10 ÷ 价格，按 szDecimals 向上取整 | `{数量} {币种}` |
| USD | token 数量 × 价格，2 位小数向上取整 | `$X`（≈$10） |
| 成本/保证金 | 名义 ÷ 杠杆，2 位小数向上取整 | `$X`（≈$10/杠杆，20x 下约 $0.51） |

**平台差异**：
- **Desktop / Web / Extension**：Toast 左侧带主样式按钮「填入最小金额」（`fill_minimum_amount__action`，testID `perp-minimum-order-toast-action`），点击后按当前单位填入仓位输入框（等同手动输入）；不自动聚焦输入框
- **iOS**：Toast 无按钮；触发后自动聚焦仓位输入框弹出键盘，键盘附件条左侧显示可点击文本「最小 {amount}」（`perp.size_least`，testID `perp-size-input-minimum-action`），点击填入且不收起键盘
- **Android**：无键盘附件条（RN InputAccessoryView 仅 iOS）；Toast 内带「填入最小金额」按钮（同桌面端），并自动聚焦仓位输入框弹出键盘

**回退与边界**：
- 无有效价格（行情未就绪）→ 不生成建议值：Toast 金额回退显示 $10，无按钮/无附件快捷项
- 滑杆模式 0% / 计算数量为 0 → 仍生成动态建议值：Toast 显示动态金额并带快捷填入入口，点击填入后自动切回手动输入模式
- 保证金不足（≥$10 但超可用余额）是另一类 Toast，不带填入按钮
- 加仓弹窗的最小金额 Toast 同样带「填入最小金额」按钮（桌面端 / Android）/ 自动聚焦（iOS），但标题文案为「最小 {amount}」
- 现货标准限价单（非 BBO）与 BBO 均适用 $10 最小名义金额守卫；按规整后的实际数量判断，快捷填入按平台区分

### 9. Unifold 充值（链上收款）规则

> 来源：app-monorepo PR #12602（OK-58005）/ #12634 / #12682 / #12697（OK-58853, OK-58858），2026-07 底上线。App 只与 OneKey wallet-service 通信，不直连供应商。
> 展示更新：[OK-67326](https://onekeyhq.atlassian.net/browse/OK-67326)、[PR #14540](https://github.com/OneKeyHQ/app-monorepo/pull/14540)。

**入口与开关**：
- 服务端开关 `perpConfigCommon.unifoldDepositEnabled === true` 时，显示「充值至合约账户」方式选择。钱包卡片为「OneKey 钱包」或「已连接钱包」及「从钱包余额转入」。外部充值卡片为「交易所或其他钱包」及「获取充值地址或二维码」。关闭或缺少配置时直接进入原有钱包存款。
- 「账户历史」保留「链上存款」入口。转入页宽屏仍从底部「跟踪你的存款进度」进入记录，移动布局（iOS / Android / 窄屏 Web）从右上角历史图标进入，底部无重复入口。记录页「存款」返回转入页。

**收款模式与目标（OK-67767，2026-11-27 确认维护）**：
- 新会话先读取当前收款账户的最新模式；`unifiedAccount` 使用 HyperCore Spot USDC，`portfolioMargin` / `disabled` / `default` / `dexAbstraction` 使用 Perp USDC。Portfolio Margin 分流为产品规则，不表述为协议强制限制。
- 两目标均为 `destinationChainType=ethereum`、`destinationChainId=1337`；Spot 的 token 为 `0x6d1e7cde53ba9467b783cb7c530ce054`，Perp 为 `0x00000000000000000000000000000000`。支持目录、地址回显、激活校验及展示必须对应同一收款账户和目标。
- 模式未确认、未知或查询结果失效时隐藏地址与二维码并禁用复制，不猜测为普通模式。查询失败支持重试；同账户断线重连后重新确认模式和资格，旧结果不能恢复可用地址。
- 查询期间切收款账户按新账户重新查询，丢弃旧结果；当前固定会话的 `accountMismatch` 中断是审查发现，不能据其改写需求。已展示地址后账户模式变化时，不静默替换地址；提示后重进新会话，原已发起充值继续追踪。
- 历史按每笔实际目标和供应商真实币种信息展示；旧记录缺新字段时不按当前模式猜测目标。两目标均需 OneKey 后端及真实到账联调，参数符合和任务关闭不等于联调已通过。

**代币与网络**：
- 代币下拉展示支持网络数（如 USDe「6 个网络」）；网络下拉逐项展示**最低存款金额**（USDC：Ethereum $10，Base/Arbitrum/Polygon/Optimism/BSC $3）
- 存款地址按 chain_type 一次性创建：切换网络时 QR 中心 logo / 路径 / 最低金额 / 合约地址刷新，同链家族（如 Arbitrum→Ethereum 均 EVM）地址不变，跨链家族（BTC / SOL）地址变化；同一代币+网络重复选择不重新加载
- 移动端先弹代币选择器再进转入页；从转入页返回逐级回退（网络选择器 → 代币选择器 → 存款菜单）；转入页内再次打开的瞬态选择器选完即关闭不参与返回

**转入页**：
- 存款地址对应当前活跃 Perps 账户（服务端回显三元组校验，不一致拒绝展示）。二维码中心带网络图标，定位图案完整，扫码结果与展示地址一致。
- 合约警示通过「已选代币」打开。宽屏悬停可互动，移动布局点按弹出「代币合约」，显示可复制的当前网络合约地址。合约地址与存款地址分别核对。
- 断网创建地址失败：提示条「创建存款地址失败」+ 每 5 秒自动重试
- 观察钱包点击「存款」被静默拦截，不弹存款弹窗
- 明细首行「最低存款」位于「存款路径」上方，金额随所选网络配置更新。提示说明低于最低金额暂不兑换，累计达标后自动兑换。保留存款路径、第三方兑换手续费 0.25%、处理时间、最大滑点及「条款」「帮助」链接。移除「价格影响」行。

**到账与最小金额**：
- 单笔 ≥ 网络最低金额 → 兑换后入账；单笔 < 最低金额 → **不立即到账**，同一地址累计达到最低金额后合并到账（地址是 standing inbox，一个地址可收多笔）
- 非 USDC 按本会话已确认路径兑换为 Spot USDC / USDC (Perp)，扣第三方手续费；历史保留每笔实际目标。
- 转入页打开时，宽屏底部进度卡片计入非终态及 2 分钟内到达终态的记录。移动布局右上角绿色角标只计待处理，0 笔隐藏数字，1–99 显示实际笔数，超过 99 显示 99+。宽屏卡片可见期间完成的存款，关闭后不重复提示。关闭转入页后完成的存款由后台通知。
- 参考编号两处 ID：失败 toast / 受限页显示 sessionId（为空时仅显示「充值失败」标题）；详情页「参考编号」为 executionId

**记录与详情**：
- 页面标题为「链上存款」，列表引导卡显示「加密货币转入记录」，详情标题为「存款详情」。状态角标与详情卡片按端适配。
- 列表项：目标代币 icon + 状态角标（无来源网络 logo）/ 状态（存款已完成、处理中）/ 时间 / 美元金额
- 详情：发送数量 / 收到数量 / 美元价值 / 来源网络（带来源网络 icon）/ 目标网络 HyperCore / 参考编号（executionId，可复制）/ 存款交易 + 完成交易 hash（跳区块浏览器）
- 处理中：收到数量显示 `--`（非 0）；处理中始终显示提示条 +「帮助」，文案「处理时间比平时更长」仅 status=delayed 时显示
- `delayed` 渲染为进行中，不渲染为失败；金额不可用显示 `--`，代币极小额显示 `<0.00000001`、美元极小额显示 `<$0.01`
- 记录页 3s 轮询，单次失败静默，仅首屏失败显示错误
- 受限状态（sanctioned/地区限制/停用/目标不匹配）为粘性拦截

---

### 10. K 线布局规则（移动端 K 线位置 / 桌面端面板高度）

> 来源：产品需求（2026-08-28）+ 源码推导项已经产品确认（2026-08-28）。需求：`docs/qa/requirements/Perps-K线布局设置.md`；用例：`docs/qa/testcases/cases/perps/2026-08-28_Perps-K线布局设置.md`。
> 10.1–10.4 为规则（用例断言依据，含已确认的源码推导项）；10.5 为源码定位参考（文件 / atom / testID）。

#### 10.1 适用端
- **K 线位置设置**：移动端与小屏 Web（窗口宽度 < md）；桌面端 / 大屏 Web 不显示
- **面板高度拖动与重置**：Desktop / Web；移动端不显示「重置为默认布局」

#### 10.2 移动端 K 线位置
- 入口：行情栏「···」按钮（`perp-mobile-settings-button`）→ 弹窗标题「菜单」→「布局设置」→「交易页 K 线」，三选一：顶部 / 底部 / 不展示
- 默认 **底部**（2026-08-28 产品确认；源码已于 2026-08-29 #13058 修复为 `chartPosition: 'bottom'`，`kit-bg/src/states/jotai/atoms/perps.ts`）；选择即时生效并持久化，跨会话保留；升级前已保存的偏好不受默认值影响（`chartPosition ?? 'bottom'` 仅在未设置时兜底）
- 行情栏**始终**显示「K线」全页按钮（`perp-candle-chart-button`，进入 `MobilePerpMarket` 全页图表，可按偏好选择 TradingView / 原生版），不受 K 线位置影响
- **顶部**：K 线显示在行情栏下方，行情栏在「K线」按钮旁**额外**显示顶部 K 线展开按钮（`perp-mobile-top-chart-toggle`），点击展开 / 收起
- **底部**：页面底部显示当前交易对的 K 线入口条，点击展开浮层图表，可收起；不显示顶部 K 线展开按钮
- **不展示**：交易页不显示内嵌 K 线面板、顶部展开按钮与底部入口条（「K线」全页按钮仍在）
- 顶部与底部 K 线均可展开、收起及切换周期；展开状态为会话态（切位置、离开页面后重置为收起）；顶部图表内无关闭按钮
- 底部入口条文案「<交易对>USDC 永续 图表」，现货为现货名 + 「图表」；iOS 26+ 底部 Tab 栏补背景
- 交易页内嵌 K 线（顶部 / 底部）为 App 原生轻量图表（`TradingViewNative`，`PerpMobileChartPanel.tsx`），不是 TradingView 嵌入页：
  - 保持轻量布局，不显示 Volume 副图和完整指标管理、绘图、持仓线 / 挂单线 / 爆仓线 / 买卖点。6.8.0 起显示已启用主图指标及图例，参数和样式取 Perps 指标设置，读数对应当前时间桶；账户叠加开关不作用于轻量图。
  - 周期固定 9 档：1m / 5m / 15m / 30m / 1H / 4H / 1D / 1W / 1M，默认 1H；compact 工具栏显示最多 6 个偏好周期（默认 1m / 5m / 15m / 30m / 1H / 4H），「更多」可改偏好周期。周期在 Perps 内保存，轻量图与 Perps 全页图跟随最后选择；Market、Swap 的当前周期与偏好分别保留。
  - 涨跌颜色及其他外观使用 Perps 图表设置（namespace `perps`），在 Perps 支持的图表入口一致；修改后不改写 Market 或 Swap 的外观。
- 图表高度 200–250 px 按视口自适应
- 短屏设备上图表不遮挡主要交易操作（买入 / 卖出按钮、输入框可操作）
- 切换交易对后必须显示新交易对数据，不残留上一交易对的图表

#### 10.3 桌面端面板高度
- 支持拖动 K 线与持仓 / 订单信息区之间的分隔线调整两个面板高度
- 松手后保存高度，刷新 / 重进后保持
- 最小高度：图表区 360 px、信息区 300 px，拖到极限后内容仍可操作；拖动中光标为上下调整、图表 iframe 不响应鼠标
- 「重置为默认布局」：行情栏「···」设置 Popover（仅 `gtMd && !isNative`）与 Web 账户面板「合约」分组两处入口；恢复默认面板尺寸 + 订单簿显示状态（`resetPerpDesktopLeftSplit` 清除 `chartHeight` 与 `orderBook`），Toast「布局已重置」（未改动时同样提示）；重置结果持久化；双击分隔线亦恢复默认（Allotment `onReset`，无 Toast）
- 图表全屏切换保持现有图表实例与状态（指标 / 周期 / 画线不丢）；退出恢复保存高度；刷新后退出全屏

#### 10.4 新功能引导
- 移动端首次进入：「更多」按钮与「布局设置」入口显示提示点，访问后各自消失，跨会话不再出现
- 桌面端：分隔线引导已于 2026-08-29 #13058 移除，首次进入不显示高亮条 / 气泡 / 遮罩，分隔线可直接拖动（文案 key `perps_desktop_resize_panels__desc` 与 `ESpotlightTour.perpDesktopChartResize` 仅为残留，无 UI 使用）

#### 10.5 源码定位参考（PR #12878 / #13022 / #13058，OK-59954）
- 位置存储：`perpsCustomSettingsAtom.chartPosition`（`top | bottom | hidden`；默认 `bottom`，#13022 曾改为 top、#13058 已改回 bottom）；适用条件 `isNative || !gtMd`（小屏 Web 同移动端，`PerpSettingsButton.tsx`）
- 顶部 / 底部展开状态为会话态：切位置、切交易对、重进页面重置为收起；顶部图表内无关闭按钮
- 移动端图表高度 200–250 px 按视口自适应（视口 − 底部偏移 − 220）
- 底部入口条文案「<交易对>USDC 永续 图表」；iOS 26+ 底部 Tab 栏补背景
- 桌面端分隔线：Allotment 垂直 split，最小高度图表区 360 / 信息区 300；拖动中 `row-resize` + 拖动遮罩；松手保存 `perpsLayoutStateAtom.chartHeight`；默认比例基线 1512×982
- 重置：`resetPerpDesktopLeftSplit` 同时清除订单簿显示状态；Web 账户面板设置内有第二入口；Toast 文案「布局已重置」；双击分隔线亦重置（无 Toast）
- 全屏：信息区 display 隐藏不卸载；刷新后 `chartExpanded` 重置
- Spotlight：仅移动端 `perpLayoutSettingsMenu`（「···」按钮提示点，打开菜单即标记已访问）/ `perpLayoutSettings`（「布局设置」入口提示点，点击即标记），持久化于 `spotlightPersistAtom`；`perpDesktopChartResize` 已随 #13058 下线，无 UI
- testID：`perp-mobile-settings-button` / `perp-mobile-settings-feature-dot` / `perp-mobile-layout-settings-button` / `perp-mobile-layout-settings-feature-dot` / `perp-mobile-chart-position-option-{top|bottom|hidden}` / `perp-candle-chart-button`（K线全页）/ `perp-mobile-top-chart-toggle` / `perp-mobile-chart-toggle` / `perp-mobile-chart-overlay` / `perp-desktop-chart-split` / `perp-desktop-chart-drag-shield` / `perp-reset-layout-button` / `web-account-panel-settings-reset-perps-layout`（`perp-desktop-chart-resize-spotlight` 已删除）

## 11. 投资组合与盈亏（Portfolio & PnL）规则

> 关联需求：`docs/qa/requirements/Perps-Portfolio&PnL.md`；用例：`perps/2026-03-26_Perps-投资组合&盈亏.md`
> 来源：入口改造（2026-03）、现货接入（2026-06）、资金费视图 PR #13163 / OK-61831（2026-09，产品确认 2026-09-09）

### 11.1 入口与图表类型

| 规则项 | 规则描述 |
|--------|---------|
| 入口 | 桌面端点击 Perps 顶部钱包徽标 / 账户面板图表入口打开 960px 双列弹窗；空账户改为充值引导弹窗；移动端跳转全屏页 |
| 图表类型 | SegmentControl 三项，顺序 **净值 / 盈亏 / 资金费**，默认净值（testID `perp-portfolio-chart-type-selector`） |
| 时间维度 | 1天 / 1周 / 1月 / 全部，三种图表类型下均生效 |
| 盈亏资产类型下拉 | 仅「盈亏」类型显示（全部 / 合约 / 现货，默认全部）；净值、资金费类型下隐藏 |

### 11.2 净值 / 盈亏视图

| 规则项 | 规则描述 |
|--------|---------|
| 总盈亏口径 | 取 Hyperliquid portfolio `pnlHistory` 末值（与 HL 一致，含手续费与资金费）；现货 = 全部 − 合约；portfolio 历史为空时回退为成交 `closedPnl` 求和（该回退不含手续费 / 资金费） |
| 联动范围 | 资产类型筛选影响图表曲线、总盈亏、交易统计；不影响账户资产 / 可用 / 账户健康 / 净入金 |
| 盈亏比 | 按当前时间和资产筛选范围，计算平均盈利 ÷ 平均亏损的绝对值，持平成交不计入两组均值。显示两位小数，任一组为空时显示 `--`。名称与说明随语言切换，筛选变化后重新计算。来源：[OK-66606](https://onekeyhq.atlassian.net/browse/OK-66606) 与 [PR #14522](https://github.com/OneKeyHQ/app-monorepo/pull/14522)，平均值口径已于 2026-11-18 确认。 |
| MMR 颜色 | 阈值 ≤ 40% 绿；40%~70% 黄；> 70% 红，默认模式下与 PerpAccountPanel「全仓保证金比率」一致；统一账户 / 组合保证金使用对应比率标签；色值来源不同（仪表盘 bgAccent / #eab308 / bgCriticalStrong，账户面板 $green11 / $yellow11 / $red11）；移动端行情条不展示 MMR |
| 账户健康等级 | total = MMR 分×3 + 杠杆分×2 + 已用保证金分×1（各分项 0/1/2：MMR ≤30 / ≤60、杠杆 ≤5x / ≤15x、已用保证金 ≤60% / ≤85%）；total ≥ 6 高风险、≥ 3 中等风险、否则健康；仅有持仓时显示等级 |

### 11.3 资金费视图

| 规则项 | 规则描述 |
|--------|---------|
| 图表 | 资金费净额柱状图，0 为基线：正值（收取）绿色柱，负值（支付）红色柱；提示框显示时间与该桶净额 |
| 分桶 | 1天 24 桶（小时）/ 1周 7 桶（天）/ 1月与全部 30 桶；全部维度起点为首条记录时间；柱宽比：桶数 ≤ 7 或有效柱 ≤ 2 → 0.45；否则桶数 ≤ 24 或有效柱 ≤ 5 → 0.40；否则 0.35 |
| 汇总卡 | 图表下方 24小时净额 / 7天净额 / 累计净额，按记录时间固定口径统计，**不随时间维度变化**；正绿负红 0 默认色；替换净值/盈亏视图的未实现盈亏 / 总盈亏 / 持仓数量 |
| 分布卡 | 右侧统计区替换为「累计收取」「累计支付」两卡（账户资产 / 可用 / 存款 / 提现区块不变）：标题 + 该维度内总额 + 环形图 + 市场行（币种、占比 %、金额）；随时间维度重算 |
| 市场行规则 | 按金额降序（同额按币种字母序），最多 5 个市场，其余合并为「其他」（灰色段）；恰好 5 个不显示「其他」；占比之和 = 100%，金额之和 = 总额；占比 < 0.5% 的分段保留最小可见弧长 |
| 交互 | 桌面端悬停行 / 分段高亮该市场、其余淡化；移动端点击高亮（再点同一市场保持，点击其他市场切换），点击卡片空白恢复 |
| 空态 | 账户有记录但所选维度无记录：图表区插图 + 「暂无资金费记录」+「选择全部查看资金费历史记录」链接（点击切到全部维度）；账户无任何记录：插图 + 「暂无资金费记录」+「去交易」按钮（桌面关闭弹窗 / 移动端返回），分布卡区域显示两行「累计收取 $0.00 / 累计支付 $0.00」；单方向无记录：该卡仅标题 + $0.00，无空环无文案（`perp_portfolio_funding_empty__desc` 已不再使用） |
| 失败 | 图表区与分布卡显示「失败」+「重试」（testID `perp-portfolio-funding-retry` / `perp-funding-breakdown-retry`）；汇总卡显示 `--`；同一账户此前成功的数据在刷新失败时保留 |
| 请求与刷新 | 仅资金费视图激活时请求；同一账户结果缓存（后台 memo 5 分钟，`usePromiseResult` 聚焦重验证）；单次无时间边界 `userFunding` 请求，**仅取最近 2000 条**（`PERP_USER_FUNDING_HISTORY_LIMIT`），不做分页全量拉取（500 条分页仅用于市场资金费率历史）；停留超过 1 小时自动刷新；切换账户重新拉取不复用旧数据；失败时保留同账户上次成功数据 |
| 布局 | 桌面端左图表右（账户资产 + 分布卡）；移动端 账户资产 → 图表 + 汇总卡 → 累计收取 → 累计支付；资金费视图 Y 轴预留固定最小宽度 |

### 11.4 底部面板「资金费」历史列表

| 规则项 | 规则描述 |
|--------|---------|
| 入口 | 底部面板 tab 顺序：持有币种 / 当前持仓 / 当前委托 / 分时委托 / 历史成交 / **资金费** / 账户历史；移动端「交易历史」弹层同名 tab（页头右侧「查看更多」外链 HL 资金费历史）；行情栏「查看资金费分析」→ 投资组合默认资金费图表类型 |
| 列字段 | 时间（yyyy-MM-dd + HH:mm:ss）/ 市场 / 数量（绝对值 + 币种）/ 方向（多绿 空红，0 → --）/ 资金费（+绿 −红，0 默认色）/ 费率（≥ 0.01% 4 位小数，< 0.01% 6 位小数） |
| 排序与分页 | 时间倒序；每页 20 条；切换筛选 / 账户回第 1 页 |
| 筛选 | 方向（全部 / 多 / 空）× 市场（全部 + 有记录的市场，字母序，可搜索，大小写不敏感）；切换账户后不存在的市场筛选自动清空 |
| 空态 / 失败 | 无记录：插图 + 「暂无资金费」；筛选无匹配：插图 + 「没有匹配的资金费」；两端均**不显示副文案**（`perp_funding_history_empty__desc` / `filter_hint__desc` 已定义但未渲染）；失败「失败」+「重试」（testID `perp-funding-history-retry`） |
| 导出 | 「导出数据」（testID `perp-funding-history-export`）桌面端位于列表底部分页栏、移动端位于筛选行右侧，**仅当前筛选下有记录时显示**；按当前筛选导出已拉取（最近 2000 条内）的全部记录；CSV 7 列 时间(ISO 8601)/市场/数量/方向/资金费/结算币种/费率；文件名 `perp_funding_history_yyyyMMdd-HHmmss.csv`，记录数 ≥ 2000 时为 `perp_funding_history_recent_yyyyMMdd-HHmmss.csv`；成功 / 失败 toast（移动端分享面板关闭即「成功」）；无账户禁用；导出中忽略重复点击；= + − @ \t \r 开头文本加 `'` 前缀；结算币种元数据获取失败则整次导出失败 |
| 分页 | 每页 20 条；记录数 > 20 时分页栏显示「查看更多」外链 HL 资金费历史 |
| 数据一致性 | 与投资组合资金费视图共用同一份最近 2000 条数据；列表全部记录净和 = 投资组合累计净额（记录 > 2000 条的账户与 HL 网页全量不等） |

---

## 12. 反手与持仓操作按钮（OK-63863）

> 需求：`docs/qa/requirements/Perps-反手与持仓按钮设置.md`；用例：`docs/qa/testcases/cases/perps/2026-10-27_Perps-反手与持仓按钮设置.md`。
> 依据：Jira OK-63863（2026-10-22 更新）；源码核对 app-monorepo x@69a579b，PR #14053 / #14086。相关交易保护与配置行为已于 2026-10-27 由用户确认，纳入正式测试口径。

### 12.1 已确认反手规则
- 持仓区新增「反手」；点击后先展示确认弹窗，包含操作、数量、价格和预估强平价。
- 点击确认前，同账户、同合约的同方向仓位数量变化时，自动刷新当前持仓、反手后持仓及两倍市价单数量。连续挂单成交时逐次更新，无需关闭弹窗。
- 用一笔与原持仓方向相反的市价单执行，数量 = 原绝对持仓数量 × 2，关闭只减仓。
- 全部成交、无其他仓位变更时，结果为原数量的反向持仓；订单数量 2Q 与目标持仓 Q 必须区分。

### 12.2 已确认按钮设置规则
- 移动端可选择直接显示的操作（需求举例为平仓、止盈止损、反手），关闭的操作直接隐藏，自动保存。
- 持仓按钮设置仅支持 iOS / Android，桌面端无此设置；按钮配置用例不扩展到 Web / 插件窄屏。

### 12.3 交易保护与配置规则
- 移动端默认加仓、反手、止盈止损、平仓均显示，可全部关闭；存储在全局本地 Perps 设置中，同机跨账户沿用，非跨设备同步。
- 反手始终确认，不受跳过普通确认影响；显示当前持仓、反手后持仓、市价单数量、参考价与预估强平价，无法估算时显示占位。
- 确认前平仓、仓位反向或切换账户时禁止提交。下单使用目标 coin 与 expectedAccountAddress。点击确认时锁定当时的预览数量，异步启用交易和数据准备前后重复校验账户、市场、方向及持仓数量，发生变化则拦截本次提交。
- 精确两倍数量不得静默舍入；复用最小 $10 与最大可交易数量校验；沿用保证金模式及杠杆、8% 市价滑点设置。
- 准备 / 提交期间阻止重复确认与关闭；接口接受后关闭，失败恢复可操作状态；不等待实际成交才关闭。一笔反手订单可对应多条成交，不以成交记录条数判断重复提交。
- 部分成交不保证等量反向，不自动补单；不主动追加撤单、撤销原 TP/SL 或新增附带 TP/SL。交易所对原委托的后续处理按实际记录核对。
- 现货不提供反手；Agent 复用既有启用交易与签名流程。

### 12.4 平台覆盖边界
- 反手功能覆盖桌面、Web、插件及 iOS / Android；持仓按钮设置用例仅在 iOS / Android 执行。
- 不设计桌面按钮配置或 Web / 插件窄屏配置后切回桌面的显隐场景；源码中的共用状态不能作为扩大产品支持平台的依据。

### 12.5 接口自动化覆盖与 UI 联动
- 建议接口 / 服务层覆盖一笔反向市价订单、数量两倍、只减仓 false、无附加撤单及 TP/SL、账户与资产作用域；边界包含零值、精度、最低金额、最大数量与 stale position。
- 桌面 UI 脚本已覆盖反手静态预览和关闭。确认期间连续成交与数量刷新、按新数量提交的完整流程仍为手动回归，反手及 TWAP 真实下单未计入自动化覆盖。

---

## 📝 规则维护指南

### 如何更新规则

1. **发现规则变更**：
   - 在测试过程中发现规则与文档不一致
   - 收到产品/开发通知规则变更
   - API 接口变更或新增字段

2. **更新文档**：
   - 直接修改对应功能的规则部分
   - 在变更记录中记录更新时间和原因

3. **通知相关方**：
   - 如规则变更影响现有测试用例，需同步更新用例

---

## 13. 2026-10-27 代码审查确认口径

1. D01–D10 已由用户确认按当前实现维护；需求补充见 `docs/qa/requirements/Perps-代码审查补充能力.md`。旧变更记录仅用于追溯，不覆盖现行正文。
2. 原生版主图 / 全页图与 TradingView 分开验收；原生 App 原生版禁用绘图，非原生平台保留独立绘图工具。compact 内嵌图显示已启用主图指标和图例，不提供完整副图管理、绘图或交易叠加。
   - Desktop / iOS / Android 主图或全页图首次进入且未保存图表引擎偏好时，默认原生图表（2026-11-04 用户确认）；已有 TradingView / 原生版偏好继续保留。默认引擎不从 §3 的历史 TV 实现说明推定；同日用户已明确确认移动端也默认原生。
   - 原生主图 / 全页图整套指标重置并确认后，默认成交量 VOL 必须恢复选中并实际显示，包括重置前手动关闭 VOL 的情况（2026-11-04 用户确认，已提交 bug，编号未提供）。重复重置及保存后重新进入仍显示一份 VOL 副图；不以首次初始化有 VOL 代替重置验证。仅对具有整套指标重置入口的平台执行；单指标参数重置、视图缩放还原及 compact 内嵌图分别验收，不强行添加 VOL。
   - TV与原生绘图各自独立持久化，双向切换不清空、修改或污染对方；不要求对象跨引擎迁移。两种引擎都支持的周期采用最后选择；TV独有3m / 2H / 8H / 12H / 3D切至原生回退1H。
   - 指标输入保留端差异：Desktop解析科学计数及去逗号数值，移动端只解析普通十进制；非法／非有限／空输入保留原有效值，再按字段边界与步长规整。此差异已确认，不作为bug。
   - 原生成交标记按时间归属K线并放在高点上方（折线为收盘点上方），提示中核对真实成交方向、数量与价格。每根K线最多绘制10个，超出不绘制、不聚合；画布裁切可减少可见数。Q02 / Q03已确认。
   - 原生图加载定量验收遵循 [图表加载标准v1](perps-native-chart-performance.md)：Desktop首次P95≤3秒、切币／周期≤2秒；移动端分别≤4秒／≤3秒，并满足单次上限及标准测量环境。
   - Perps用例按正常功能与交互设计，Jira编号、历史现象和修复跟踪放审查映射；不将“重置时闪烁”等原bug描述写成独立用例或逐条缺陷复现清单。
3. 原生版大屏交易菜单：多仓价高于中间价为止盈、低于为止损，空仓相反；等于中间价 / 无持仓 / 现货不提供持仓止盈止损。该交易菜单不要求绘制水平线项。
4. 底部浮层展开后隐藏原入口条，收起后恢复上箭头入口条；新版菜单返回层级为持仓按钮设置 → 布局设置 → 菜单首页。持仓按钮设置只适用 iOS / Android，小屏 Web 不套用。
5. 现货裸基础币链接补 USDC 解析，不匹配其他报价币；桌面七 Tab 与移动三交易 Tab + 四历史 Tab 分端覆盖。
6. 账户标题和比率名称按默认 / 统一账户 / 组合保证金模式区分，只读取地址匹配的数据；MMR 色阶与组合风险等级各自断言，不混用公式。
7. 历史成交筛选取类型、买卖方向、市场交集；切类型重置市场、切账户重置筛选。DEX 采用完整 coin，现货市场筛选按基础币聚合，列表和详情保留报价币。
8. 成交金额使用原始价格与数量；USDC 手续费可扣美元平仓盈亏，非 USDC 手续费保留代币单位。详情复制完整订单号与哈希。
9. 历史成交分享覆盖普通平仓及反手。2026-11-06 用户确认历史杠杆不可完整还原，不强制历史成本、保证金或精确 ROE，也不强制反手按被平旧仓数量反推成本；允许估算 ROE 随当前杠杆变化，原 R01 与相关反手分享项不作为本轮强制缺陷验收。保留分享对象、币种、方向、平仓价、实际净盈亏、账户隔离、入口和模式切换校验，无 NaN / Infinity；当前持仓、现货资产及反手实际交易结果要求不变。
10. 现货碎币自动兑换 UI 开启为 optOut=false，关闭为 true；状态匹配当前地址且 canTrade 才可操作。pending 防重且地址隔离，拒签 / 失败后恢复可操作；旧账户请求不影响新账户状态或提示。
11. 两种引擎当前共用 OneKey 外层工具栏的周期与指标入口；周期偏好通过「编辑」维护，指标按主图 / 副图分类。当前统一面板不提供旧版指标 / 周期星形收藏或自定义周期输入，正式用例按分类选中及偏好编辑验收。
12. UI 断言缺字段 / 错颜色必须失败；缺测试数据明确跳过。持久化验证实际刷新 / 重启，导航返回不作为刷新证据。用户收藏与设置应在 finally 恢复，恢复失败纳入结果。
13. 钱包首页合约资产用例的单网络前置：合约功能配置开启，先选择受支持的 EVM 主网（例如 Ethereum）并等待账户就绪，再断言首页「合约」Tab 与资产入口。未建立网络前置不得把入口缺失记为版本不支持；在前置成立后仍缺失应失败。测试结束恢复原网络。所有网络模式按已启用网络与功能配置另测。

### 13.1 原生图表补充范围（2026-11-05 已确认）

- 正式用例见 [Perps 原生图表](../testcases/cases/perps/2026-11-04_Perps-原生图表.md)。绘图按实际菜单的8组、90个工具条目逐项验证；测量尺仅临时显示，多头／空头工具只绘图。Desktop支持绘图编辑、快捷键、对象树与数据窗口；iOS／Android不执行绘图用例。
- [OK-68407](https://onekeyhq.atlassian.net/browse/OK-68407)：Desktop 的 Perps 页面与原生 K 线仍可见、仅焦点切到其他应用时，1 分钟周期的当前 K 线继续随成交更新，跨分钟后绘出下一根，全程无需重新聚焦 OneKey；与最小化或页面不可见的后台恢复场景分开验收。
- 绘图覆盖创建、坐标与样式编辑、撤销重做、磁吸、连续绘制、锁定显隐、删除及保存恢复。每个市场最多200个对象、单对象最多2000点，撤销保留最近50次编辑；文本最多500字、对象名称最多100字。绘图坐标允许有限的0及负价格，不能套用真实交易价格校验；无效坐标保留原值。存储异常在独立配置中验证失败提示及恢复，不改真实用户数据。
- 图表覆盖类型、外观、9档周期、10类主图及32类副图指标、坐标轴、日历、历史分页、实时更新、异常恢复及账户隔离。普通快捷栏最多4项，移动轻量快捷栏最多6项；纯弹出选择器不套快捷栏上限。Desktop宽屏外观弹窗取消或关闭恢复草稿前值，确认后保留；外观重置立即生效且不重置指标。移动布局外观页逐项即时保存，返回或关闭保留修改，不套用桌面取消／确认／重置页脚；指标参数编辑页按自己的保存与重置流程验收。42类指标的具体默认参数不由本批源码推导确认。固定样本v1保留原17类；新增25类与TRIX/EMV/ROC/MTM新增均线使用[独立数值样本v2](../test-data/perps/native-chart-v2/README.md)，覆盖两组Perps自选参数、12类行情和全部系列逐根期望；两组PVT/NVI均保留实际零量。原始非法行情仅用于计算器防御，UI使用独立清洗后窗口及时间标记，另补同桶更新、追加、前插、完整快照重载恢复和四图基础负载冷／热组各20轮。四图另建冻结时钟会话，以同源分钟行情独立聚合源／目标周期，各256根，逐图执行1m→5m→1m、5m→15m→5m、15m→1H→15m、1H→4H→1H；初始参数、7类指标及其他三图保持，关闭五项同步。冷／热组各往返20轮，去／回分组共320次，缓存操作、计时端点及目标帧期望见原生图表§7与v2说明。消费文件须通过冻结整文及分组校验，缺组或整批空跑不能通过。先完成本地数值校验；UI仍需受控行情接入，缺数据或环境记阻塞，不用离线通过代替实机覆盖。
- Desktop副图支持高度拖动；移动全页不套用该操作。轻量图不提供完整指标管理、绘图或账户叠加。Perps／Market／Swap的指标、外观及当前周期分别保存；同一Perps模块的TV与原生共用支持的当前周期并跟随最后选择，快捷周期列表不等于当前周期；主副图坐标轴各自调整，图表切换不混入旧市场或旧账户数据。
- 日期跳转限制在可用行情范围内；反向时间区间规整为先后有序，不把反向输入直接当作必须拒绝的错误。各图表类型、指标和时间桶使用同口径独立样本核对。
- 预览与真实订单操作分批。真实改单、撤单执行前确认本批账户、订单和允许变化的价格，以真实提交及独立订单结果验收；普通限价与条件单分别核对方向、未成交数量、只减仓、有效期及适用触发／执行方式不被意外修改。代理模式不假设人工订单拒签窗；取消启用交易在未启用前关闭授权流程，提交失败在发往交易所前由受控替身拒绝，两者分开验收且不冒称完成订单拒签；本次维护用例不代表授权执行交易。
- 初次52条建议经用户确认后合并、拆分为91条正式用例（原36条，净增55条），后续R01–R09修正后增至99条。2026-11-05已同步Jira OK-26451描述正文并逐格回读核对，映射见 `docs/qa/jira-test-mapping.json`；临时报告按用户要求清理。不计为API或UI自动化已覆盖、已通过。

- 2026-11-05审查R01–R09经用户确认全部修正，当前正式用例99条（原91条，净增8条）。选择删除保留未选中对象，清除未锁定则删除全部未锁定对象；对象树另验前后层级、边界禁用和保存。相同存储记录按队列依次保存并等待读取，不同记录可独立完成，故障层和固定数据见 [原生图表固定样本v1](../test-data/perps/native-chart-v1/README.md)。样本为测试自选参数，不批准产品默认参数。

## 14. Native 存取款与账户历史

> 需求：`docs/qa/requirements/Perps-Native存取款.md`；用例：`docs/qa/testcases/cases/perps/2026-10-28_Perps-Native存取款.md`，对应 Jira Test OK-11789。2026-10-28 核对 x@a3c2d6f4e8276733a278289de2c122ffb170fe64。

- 钱包存款先选方式，再选资产；观察账户不发起签名。首次无有效选择时优先最高正法币价值资产，再按当前支持列表默认回退，不无条件固定 Arbitrum USDC。切币清空金额、旧报价，不自动 MAX。
- 存款最低折合 5 美元；主币 MAX 预留网络费。Arbitrum 原生 USDC 直接转入官方充值合约，其他可用资产按报价处理；USDC.e 不当作原生 USDC。授权及设备确认按实际请求，不能固定次数。
- 提现目标及通道按当前配置。CCTP 费取有效报价，最低额至少 2 USDC 且扣相应费用后为正；MAX 取可提现余额并计入适用预留费。强制旧桥仅 Arbitrum、费 1 USDC；HyperEVM 不套 CCTP 或旧桥费用。
- 费用、路由、余额等必要数据未就绪不提交；签名不静默换账户、网络或费用，取消与失败后可重试。提交不等于到账，不以固定 5 分钟保证到账。
- 账户历史按实际账本类型、方向和真实费用显示；增加正绿色、减少负红色，移动端支出金额计费用而无独立费用列。待处理与最终记录按哈希去重，切账户回第一页；不一律过滤其他账本类型或固定所有提现费。
- 链上收款 / Unifold 仍归 §9，投资组合入口布局归 §11；手动补齐不代表已执行 API 或资金 UI 自动化。

## 15. 分享卡片、导出与邀请链接

> 需求：`docs/qa/requirements/Perps-分享.md`；用例：`docs/qa/testcases/cases/perps/2026-10-28_Perps-分享.md`，对应 Jira Test OK-24305。2026-10-28 核对同上 x 分支基准。

- 卡片默认收益率，可切美元金额；币种、方向、杠杆、价格、盈亏对应当前对象。历史卡片使用平仓价，现货卡片显示平均成本、当前价格，不展示合约杠杆。小于 0.01 美元的盈亏保留正负方向，长数值不覆盖其他字段。
- 保存或系统分享输出完整 PNG；移动端按保存图片所需系统权限处理，拒绝不报完成，永久拒绝引导相关权限。移动端和具有真实系统图片分享能力的桌面提供分享入口，其余不展示无效重复入口。取消不是发布完成或异常。
- X 打开含对象文案与链接的草稿，不自动发布，不声称自动附图；App 或浏览器由平台承接。导出加载期间防重复及模式错配，结束或失败后可继续操作。
- 默认链接 `https://app.onekey.so/perps`；已完整登录时使用本账号主邀请码或可用回退码，链接为 `https://app.onekey.so/r/邀请码/app/perps`。卡片、二维码、复制和 X 保持账号及环境一致。
- 邀请码请求不阻塞预览，导出有界等待后用最新链接或默认回退，不无限加载；退出登录不复用旧码。扫码保留目标和邀请信息，已有绑定不被静默覆盖。
- 历史成交分享资格、反手分享及历史估算字段的验收边界归独立「历史成交筛选、详情与分享」（OK-24059），按 §13 第9条执行，不重复纳入本通用分享文档。

## 16. 订单簿与市场最近成交

> 需求文档：`docs/qa/requirements/Perps-订单簿与市场最近成交.md` · Jira Test OK-5968

- 订单簿按市场和价格档位展示买卖盘口，档位选择按市场保存。行情有效侧及时更新，空侧显示占位。空档、缓存和过时盘口不可填价。
- [OK-68357](https://onekeyhq.atlassian.net/browse/OK-68357)：Desktop / Web 宽屏仅对上一帧完整盘口中没有的新价位播放整行高亮，买档淡绿、卖档淡红，800 毫秒淡出，多档错开。累计深度条保留；已有价位数量变化、行移位或移入可视区不闪，窄屏不播放该动效。
- 「订单簿新价位动效」默认开启。Desktop 从合约页「…」内「功能」、Web 从右上设置内「合约」切换，立即生效，关闭时盘口数据继续更新；重启客户端或刷新网页后各自保留开启或关闭状态。
- Desktop / Web 宽窄盘口的价格、数量、总计和中央最新成交价、标记价或参考价统一使用 OneKeySans，保留中央主次价格的字号及颜色层级。
- 盘口样式可切换双边、仅买、仅卖。桌面布局用顶部三个图标直选，移动交易页用底部图标循环，全页行情展示横向盘口。相同快照和高度下切换样式时，价格档位和买卖比例保持一致，数据足够时单边展开更多档位。 [OK-67874](https://onekeyhq.atlassian.net/browse/OK-67874)
- 最新成交价随市场成交刷新，买方绿、卖方红，缺值显示「--」，与标记价、现货参考价独立。移动交易页点击最新成交价填限价须同时有未满 30 秒的 WS 成交和有效实时盘口。仅有 HTTP 快照、WS 断线或任一数据失效时保持原表单。
- 永续「最近交易」显示当前市场的公开成交。同一成交时间与 ID 的记录去重，按时间及 ID 依次倒序保留最新 50 条。切市场隔离旧数据，个人历史成交按 §5.10 验证。
- 无数据的错误或离线状态居中显示重试入口，重试等待期间按钮加载并禁用。断线或 HTTP 回补失败时保留已有有效记录，恢复后刷新及去重。Desktop / Web 直接显示标签和含资产单位的数量列头，原生端可点数量列查看完整标题。
- Desktop / Web 切回订单簿时，最近交易面板保留 50 条消费需求 30 秒。该需求释放后，仍在展示最新价时可继续使用当前市场的共享 WS 连接。移动端全页行情内切换保留最近交易需求，离页或退后台释放。

## 17. 原生图表分屏

- 大屏 Desktop、Web、Extension 的 Perps 原生图表支持五种分屏布局。点击图表以绿色边框标记当前选中项，主控栏和交易面板随选中项切换。单图提供简易资产搜索、当前周期及周期切换和快捷放大，面板显示该资产的 K 线、指标、价格和 24 小时涨跌幅。
- 五项同步分别控制资产、周期、十字线、时间位置与可见日期范围，默认关闭。开启周期同步时统一到当前选中图表的周期。时间同步保留各图缩放，日期范围同步在历史数据及缩放边界内对齐可见起止时间。
- 同一页面内的同资产图表共享绘图及撤销重做，绘图按资产保存。共享绘图工具作用于当前选中的图表，每次绘图快捷键只执行一次。原生单图绘图和指标的基础规则见 §13。
- 分屏交互、旧缺陷回归和分端范围见 [分屏图表需求](../requirements/Perps-分屏图表.md) 与 [分屏图表用例](../testcases/cases/perps/2026-11-24_Perps-分屏图表.md)。

## 18. 深度图与恢复

- 使用当前完整市场的盘口快照，横轴价格、纵轴基础币累计数量，买卖两侧沿各自价格方向累加，与同快照独立累计结果核对。现货报价币、价格及数量精度按该交易对。
- 悬停 / 长按读取真实价位和累计深度，价差内不虚构流动性，提示不被容器裁切。仅单侧、稀疏、空盘口及异常数据分别验收。
- 范围与当前观测盘口匹配，切市场清理旧图、提示和范围；缩放不把未观测区间当成额外挂单，没有有效中点时不伪造中点。
- 数据中断须可识别，恢复后的有效盘口到达前不把旧快照作为实时交互依据。Desktop / Web 工作区被弹窗覆盖时保留图形，关闭后等待新盘口恢复交互。
- 深度图消费需求切走后保留60秒，离页、后台及换市场按需求释放，返回后复用或重新获取，不累积重复订阅；与最近交易30秒保温分别验收。
- 需求见 [订单簿与市场最近成交](../requirements/Perps-订单簿与市场最近成交.md)，来源 OK-66568 / PR #14771、#14799。

## 19. 切市场与跨图交易保护

- 主面板、跳过确认、画线限价及确认页均须检查标的、模式和价格/数量数据归属，元数据未就绪或其他页面已取得不同市场时不可混用旧行情提交。
- 切换失败后恢复为标的、模式、盘口和表单一致的可用状态，旧响应不覆盖后续完成的市场。字段是否保留须分别验证，不以“恢复草稿”推定数量、杠杆和所有价格原样保留。
- TWAP可见小时/分钟框在切回对应市场时须与实际表单时长一致，即使输入仍聚焦；既有5–10080分钟和最低100 USDC规则不变。
- 同账户同订单的改撤单 pending 在同页各图共享，请求返回前防重。失败恢复原订单；改单已接收后等订单更新或同步等待上限再释放，迟到旧请求不清除较新操作。
- 离线横幅刷新防重，账户与公开成交分别恢复，部分失败不抹除有效记录或永久加载。滑块、Toast、Tab和键盘适配用真实交互验证。

## 20. 原生图表对比代币

来源：[PR #14931](https://github.com/OneKeyHQ/app-monorepo/pull/14931)，2026-12-03 用户确认功能范围并委托核对显示口径；参考 [TradingView 对比说明](https://www.tradingview.com/support/solutions/43000543053-compare-see-how-symbols-perform-side-by-side/) 及 [坐标模式说明](https://www.tradingview.com/support/solutions/43000748166-how-to-configure-your-supercharts/)。

1. 仅 Desktop / Web / Extension 的 Perps 原生图表桌面布局提供对比入口；支持永续和现货，主图仍保留自身市场身份。
2. 支持「相同百分比坐标」「新价格坐标」「新副图」。百分比折线按各资产首根可见 K 线的收盘价归零，数值为（本根收盘价 ÷ 基准收盘价 − 1）×100%；平移或缩放更换起点后重算，显示 0% 线。百分比使用线性刻度，不与对数同时生效；新价格坐标使用对应资产自身价格，新副图与其他指标副图可共存。
3. 最多加入 6 个对比资产；达到上限时醒目显示数量提示，仍可移除，移除后释放名额。已有项不重复加入，弹窗移除入口使用 × 或 − 等移除图标。
4. 支持隐藏、恢复、切换模式与移除。隐藏曲线时保留图例中的名称及最新价格；移除后清理其图例及独立坐标。新价格坐标统一展示在右侧；从新副图切换模式时清除旧副图及其边框、操作控件残留。
5. 各对应图表/面板保存对比配置，修改仅作用于目标图；刷新或重开后恢复对应配置。独立窗口间不要求增量合并对比配置（2026-12-03 用户确认）。对比行情随当前周期及历史/实时位置更新，十字线读数使用各资产自己的行情。
6. 对比不改写主图订单、持仓、绘图的资产或价格，不因添加、隐藏或移除对比资产提交订单。未修改 API/UI 自动化脚本，手动用例见原生图表 §28。
7. 空搜索时也提供全部、永续、现货分类，列表覆盖当前全部受支持的对应资产。弹窗采用收窄布局，信息与操作无截断、遮挡；移除单独的 Hyperliquid 渠道名称，保留市场与 DEX 身份。图例及副图名称旁区分永续、现货；同名不同 DEX 的资产在图例、可见价格轴标签及已添加列表中均可区分来源。
8. 保存对比后重开现货主图，价格轴直接展示币对名称，不依赖打开对比弹窗。对比资产 HTTP 刷新失败但实时推送可用时，继续更新或明确提示停更／过期；恢复后展示当前行情，不静默展示旧价。

条目 3–4、7–8 按 2026-12-03 [Slack 讨论](https://onekeygroup.slack.com/archives/C08JJRVL1D4/p1796269967324419) 关联的 OK-68462～OK-68472、OK-68479、OK-68480 工单预期补齐；[PR #14967](https://github.com/OneKeyHQ/app-monorepo/pull/14967) 仍在审核，验收不以其已实现范围为限。

## 📅 变更记录

### 2026-12-03

- 按用户确认补原生图表对比范围及显示口径；随后核对 Slack 关联的 13 张工单，明确空搜索完整目录、市场与 DEX 标识、右侧价格轴、隐藏后图例最新价、模式切换清理和部分行情失败反馈；原处合并并将对比用例整理为 17 条。

### 2026-12-02

- 按 OK-68357 补充订单簿新价位动效、设置入口、即时切换及开关记忆，并将数字字体要求合入展示用例。
- 按 OK-68407 补充 Desktop 原生图表可见但失焦时持续更新当前 K 线与跨分钟新 K 线的回归要求。

### 2026-11-27

- 提交前复核真实指标设置链：Perps样本参数须可由界面设置；MTM来源均按close，open只用于纯算术辅助测试，避免用直接计算函数替代界面参数可达性验证。

- 用户后续授权review并同步：复核本批10份用例与独立样本，10个Jira Test描述共636条回读通过；保留原标题及Jira独有备注，更新映射时间与哈希。样本文件继续本地维护，未执行实机。

- 补齐四图同一面板切周期操作、同源聚合目标行情与独立期望，v2升级schema4；每图冷／热组及去／回方向各20次，共320次，复用已有性能阈值。清理恢复帧重复赋值；仅本地验证，不同步Jira。

- 修正批：按用户确认完成B1–B5及W1–W2；统一Perps零量口径、分开计算器与清洗后行情期望、校验实际消费文件、对齐轻量图隔离并合并Unifold前置。补连续快照与四图20轮负载，已做本地验证，未执行实机或同步Jira。

- 用户确认 C01–C08，仅维护本地Markdown。补42类指标、轻量图/不可用降级、深度图、按模式充值、OI Utility来源及环境隔离、失败交错与分享组合；已有分屏和盘口场景复用，未同步Jira、生成可复制HTML或执行自动化。

### 2026-11-18

- 按确认后的平均值公式更新 §11.2 盈亏比，联动投资组合用例的数值、空态、文案及筛选检查。
- 按 OK-67326 更新 §9 的充值文案、最低存款行、移动布局历史入口与角标，联动 Unifold 充值及 Native 钱包入口用例。
- 按 OK-65651 和 PR #14594 补充反手确认前同方向仓位数量刷新，区分点击确认前的刷新与下单准备期间的变化拦截。

### 2026-11-11

- 用户确认追单按 OK-63729 更新：GTC / ALO、同侧最优价、确认重新取价、统一 ALO、同价边界及旧单撤销失败保护；联动用例与需求，自动化旧断言另行维护。

### 2026-11-06

- 统一 BBO 选项名与计算 / 提交价格的断言，修正用例 §4 / §8 冲突；条件单仅执行 03-20 新版，03-12 保留历史且已在 Jira 映射排除。历史分享沿用本日用户放宽后的口径，VOL 重置恢复显示要求不变。

- 按用户确认放宽反手与历史分享的历史成本、杠杆、保证金及精确 ROE 要求，允许估算收益率随当前杠杆变化；保留实际成交数据、账户隔离和分享功能校验。现有 R01 / 反手分享计算项不作为本轮强制缺陷验收，未声明产品修复或关闭远端缺陷。

### 2026-11-05

- 按用户确认落实原生图表R01–R09全部审查意见；正式用例99条、独立样本v1、端差异及保存／授权／订单断言同步维护，未执行实机或写Jira。

### 2026-11-04
- 应用本轮确认的移动默认原生、绘图独立、周期／输入差异、成交标记定位与10个上限；图表加载标准由QA受托定义，原生用例按常规功能覆盖相关能力，Jira及实机结果仍分开。
- 用户确认原生图表整套指标重置后也应恢复默认 VOL；补充独立原生图表用例与需求 §2 第7条，记录已提交缺陷但不推定修复或实机通过。其余候选继续待审核，Jira 未写入。
- 用户确认 Desktop 无保存偏好时默认原生图表，已有引擎偏好保留；同步需求 §2 和图表用例 §10。x / 6175fef8 的初始化与组件默认值均为 native（PR #14288）。本次仅维护该确认项，其余原生图表候选继续待确认；UI 自动化需另补首次进入断言，API 业务预期无变更，未执行实机。

### 2026-10-28
- 补齐 Native 存取款（OK-11789）及通用分享（OK-24305）独立需求、手动用例与 §14 / §15，更新旧固定手续费、自动 MAX、默认链接及跨端分享口径。
- 新增 §2.13 搜索快捷键的正确预期及主 Tab 高度一致规则；覆盖 7 个已知缺陷，带词左右循环；按 OK-60844 修正子分类搜索范围，保留无词分类与资产类型隔离。

### 2026-10-27 · 代码审查跟进

- 用户纠正：钱包首页合约 Tab 需要先处于受支持的 EVM 网络；补充 ETH 前置、等待入口与原网络恢复，纠正 PNL-011 的误跳过归因。

- 用户确认 D01–D10、G01–G03，补充正式用例；R01 标记已提交。更新最小金额、永续自选同步、双引擎、菜单 / 路由与账户模式；维护 UI 自动化可信度。


### 2026-10-27
- 复核两份用例并合并重复验证点；补充进阶两项留空、提交防重、反手受理与成交异步及数量上限边界；分段 ALO 按实际盘口判断是否可挂，反手按累计成交数量核对防重。
- 按产品最新确认，TWAP 保留「每笔子订单金额」标签及金额说明；撤回此前改为数量标签的预期，估算数值及单位规则保持不变。
- 按 OK-59156 更新 TWAP 7 天、100 USDC、进阶触发 / 停止价格与子单估算，移除现行规则中的 24h / 固定 30s / 每片不足 10 美元拦截口径；历史变更记录保留。
- 新增 §12 反手与持仓操作按钮设置；纳入交易保护、移动端配置默认值及 TWAP 展示规则，移除用例中的来源前缀和待确认说明；按用户纠正限定按钮设置仅 iOS / Android，删除桌面配置与跨布局显隐场景。
- 三线影响：无直接对应 UI / API 用例需同步；新增覆盖建议已写入 §6.3.3 / §12.5。


### 2026-09-18
- 按 app-monorepo x@4b038c2 代码现状同步（用户真机复核确认代码行为正确、文档过期；依据 PR #12723 / #12720 / #13058 / #13277 / #13312 / #13418）：
  - 1：现货 BBO 屏蔽 bug 改为已修复（PR #12723，2026-08-04）；BBO 不可用条件与 i18n key `Perps.BBO_unavailable`
  - 2：收藏为纯本地 atom（无 API / 无网络容错 / 无数量上限 / 无防抖）；推荐列表仅自选为空时显示；顶部收藏栏仅桌面端、默认「$」价格模式显示标记价；搜索为本地过滤 + 别名；中文标签由服务端按 locale 下发；底部栏连线正常/中断、延迟仅 Tooltip、自选轮播仅当前模式、「更多」菜单项
  - 3：新增实现范围说明（嵌入页 vs 原生图）；3.4 / 3.5 补移动端内嵌 K 线与开关作用范围；3.7 画线下单去 `Mid` 标签、TP/SL 不做方向校验、仓位止盈止损为市价触发单
  - 4：条件单无「止盈/止损」切换，由 `inferTpsl` 按方向 + 触发价推断；触发价 = 现价拒绝；桌面端校验顺序、只减仓默认勾选、提交前清空表单；4.4 改为实际入口形态与「当前委托」混排、无历史委托列表
  - 5：5.0 推荐绑定 Checkbox 仅 HL Webview；5.1 面板不按模式分流；5.2 主 tab 顺序与阈值 `SPOT_SELECTOR_MIN_VOLUME = 1000`；5.5 7 个 tab、隐藏小额资产、Contract 列为 HL tokenId、空态；5.6 外部市值覆盖；5.7 取消 rebate 检查、SPOT_ASSET_CTXS 订阅条件；5.8 现货 URL `BASE_QUOTE` + `replaceState`；5.9 / 5.10 / 5.12 atom 与常量同步
  - 6：只减仓 100% 语义分 TWAP / Scaled；校验改为「按钮不置灰 + inline 灰字 + 点击 Toast」；上限 < 下限静默归一；Scaled 为普通限价单进主「当前委托」；「分时委托」面板只承载 TWAP，状态枚举 6 种、无分时委托 ID 列；新增 6.1.1 入口形态与 skew 常量
  - 7 / 8：加仓入口顺序、Toast「最小 {amount}」带填入按钮、提交不经二次确认；最小金额快捷填入区分 iOS 附件条 / Android Toast 按钮，滑杆 0% 仍生成建议值，加仓弹窗同样生效
  - 9：Unifold 地址按 chain_type 创建、返回导航、进度卡片与 sessionId / executionId、记录列表与详情字段、断网重试、观察钱包拦截
  - 10：默认底部 bug 改为已修复（#13058，2026-08-29）；桌面端分隔线引导已移除（#13058）；入口 testID、始终显示「K线」全页按钮、内嵌 K 线为原生图；10.5 定位参考同步
  - 11：总盈亏取 portfolio `pnlHistory` 并含回退口径；新增账户健康等级；资金费视图柱宽 / 交互 / 空态 / 仅最近 2000 条；11.4 tab 名、无副文案、CSV 7 列与导出按钮位置、分页

### 2026-09-09
- 11：新增「投资组合与盈亏（Portfolio & PnL）」规则：入口与三种图表类型、净值/盈亏口径与联动范围、资金费视图（柱状图正绿负红、分桶、24h/7d/累计净额固定口径、累计收取/支付分布卡 Top 5 + 其他、空态/失败重试、按需请求与每小时刷新）。资金费视图源码推导项经产品确认（2026-09-09）并入正式规则；11.4 底部面板资金费历史列表（列字段 / 筛选 / 空态 / CSV 导出 / 对账）；来源 PR #13163 / OK-61831

### 2026-08-28
- 10：新增「K 线布局」规则（产品需求 2026-08-28）：移动端 K 线位置三选一、桌面端分隔线拖动 / 重置 / 全屏、新功能引导；源码推导项经产品确认并入 10.1–10.4（含小屏 Web 适用）；默认位置按产品确认改为底部，源码 top 为已上报 bug

### 2026-08-03
- 8：新增「最小下单金额快捷填入（Minimum Order Guidance）」规则（来源 PR #12720）：Toast 金额按单位动态换算；桌面端 Toast 带「填入最小金额」按钮；移动端自动聚焦 + 键盘附件条快捷填入
- 9：新增「Unifold 充值（链上收款）」规则（来源 PR #12602 / #12634 / #12682 / #12697）：远程开关 fail-closed；多代币多网络 + 网络级最低存款金额；低于最低金额累计合并到账；链上存款记录与详情

### 2026-07-27
- 1.1：BBO 下拉选项 2 → **4 个**（对手价 1 / 对手价 5 / 同向价 1 / 同向价 5）；「5」为 5 个有效价格 tick 偏移，非订单簿第 5 档；新增取值语义表与 tick 边界规则
- 1.1.1：现货限价单**仍支持**最优价（需求未变）；PR #12554 的 `!isSpot` 屏蔽为**已确认 bug**（待修复），已在规则与用例中标注
- 1.2：确认页 BBO 价格显示选项名，5 档带 `+5` 标识
- 7：新增「持仓加仓（Add Position）与委托追单（Chase Order）」规则（来源 PR #12554 / #12613）

### 2026-07-01
- 3.7：新增图表画线下单规则（Chart Draw-Line Order）：
  - 平台 / 版本 gating（仅大屏非原生端，`enablePerpsTradingUi`）
  - 图表 `+` 菜单意图（`limitEntry` / `positionTpSl`）与画线价格预填
  - 限价下单面板字段、state 隔离、reduce-only、canTrade 门禁
  - 仓位止盈/止损面板字段与方向匹配
  - 零余额 / 无钱包提示与账户 index 刷新保留边界
  - 来源 PR #12100（OK-53873）、#12175（OK-56739 / OK-56748 / OK-56723）

### 2026-03-24
- 3.6：新增「重置布局」按钮规则：
  - K 线与指标高度恢复默认比例
  - 指标恢复默认（仅成交量）
  - 重置状态刷新后保持

### 2026-03-05
- 2.5：增加顶部收藏条拖动排序规则（桌面/插件/Web 大屏）
- 2.12：新增页面底部连接状态与轮播规则（连接状态、速率、刷新、轮播设置、合约社区、更多）；补充轮播点击代币切换逻辑与顶部收藏一致

### 2026-02-03
- 添加搜索规则（2.8）、版块规则（2.9）、后台配置规则（2.9.1）、中文标签规则（2.10）；精简表述

### 2026-01-21
- 添加 TradingView 图表功能规则：
  - 默认指标规则（成交量）
  - 指标管理规则（添加、收藏、本地持久化）
  - 画图工具规则（本地持久化、数据隔离）
  - K 线时间周期规则（预设、自定义、收藏）
  - 图表叠加显示规则（买卖点、持仓线、挂单线、爆仓线、设置项）
  - 视图布局规则（自定义、恢复默认）

### 2026-01-12
- 初始版本
- 添加限价单最优价（BBO）规则（从 qa-rules.md 移入）
- 添加收藏功能规则：
  - 默认推荐代币收藏规则
  - 搜索列表收藏/取消收藏规则
  - 自选列表展示与管理规则
  - 行情页面顶部展示与切换显示模式规则
  - 数据一致性与状态同步规则
  - 网络异常与容错规则
  - 边界与异常场景规则
  - 移动端不支持验证规则

### 2026-03-12
 - 新增独立下单类型规则（市价止盈、市价止损、限价止盈、限价止损），定义 isMarket / executionPrice 行为与触发方向规则。

### 2026-04-16
- 4.3.1 新增表单提交校验规则（条件单）：方向不限制、输入框实时限制、最小下单金额 $10 校验、HL 执行价 95% 偏离校验

### 2026-03-20
- 将下单入口合并为 2 个触发下单模式（市价止盈止损、限价止盈止损），模式内切换止盈/止损以覆盖 4 种触发语义。

### 2026-04-21
- 新增第 5 章「现货交易规则（Spot Trading）」，覆盖 PR #11183：
  - 5.1 交易模式（tradingModeAtom: 'perp' | 'spot'）
  - 5.2 Token Selector Spot Tab（列字段、`dayNtlVlm >= 10` 名义成交额过滤、meta 兜底）
  - 5.3 Token 显示名映射（UBTC→BTC、FXRP→XRP、HPEPE→PEPE 等）
  - 5.4 现货下单（市价/限价 Buy/Sell、assetId 断言、trigger 拦截、杠杆强制 1）
  - 5.5 持有币种 Tab（现货 + 永续 USDC 同屏、PNL 计算、稳定币识别）
  - 5.6 现货 Ticker Bar（Market Cap 替代 Open Interest、合约地址、无 Funding）
  - 5.7 订阅与连接优化（SPOT_STATE/SPOT_ASSET_CTXS 门控、首次跳 debounce、缓存量化）
  - 5.8 URL 路由同步（`@N` / `X/Y` → spot）
  - 5.9 状态隔离与持久化
  - 5.10 订单与历史成交分流
  - 5.11 爆仓/清算隔离（现货 useLiquidationPrice 返回 null）
  - 5.12 常量汇总

### 2026-04-22
- 新增 5.0「HW 钱包参与点（重要边界）」：明确 Hyperliquid Agent Wallet 模式下 HW 仅在 Approve Agent 时签名一次，禁止为下单 / 撤单等高频流程添加 HW 用例。沉淀来自实际生成现货用例时的误加 HW 签名屏校对章节经验

### 2026-06-03
- 新增第 6 章「分时委托（TWAP）与分段委托（Scaled Orders）规则」：
  - 6.1 订单模式（standard / trigger / scale / twap）
  - 6.2 通用规则（100% 语义、最小单笔金额 $10、保证金不足、跨模式切换字段保留）
  - 6.3 分时委托（5min-24h、**30s 切片**、随机执行、只减仓、提交校验顺序、专属列表）
  - 6.4 分段委托（上下限价、订单数 2-100、TIF 三选项 `GTC/IOC/ALO`、`固定`/`递增` 分配，递增方向「价格越优数量越大」）
  - 6.5 列表展示（当前委托 / 历史委托 / 成交历史 三子 tab；状态枚举 `已完成/已终止/失败`；**TWAP 与 Scaled 共用此面板**）
  - 6.6 边界与异常（断网、HL 拒单、价格跨越、杠杆切换、空仓+只减仓）
  - 6.7 HW 钱包签名链路（Agent Wallet 模式，下单不签名）
  - 6.8 常量汇总（TWAP_MIN/MAX_DURATION_MINUTES、SCALE_ORDER_MIN/MAX_COUNT 等）
- 多端：Desktop / Web / Extension / iOS / Android 全部支持。
- 已澄清并定稿：
  - TWAP 切片间隔：30s（OneKey 源码与 HL 一致）
  - 随机化窗口：与 HL 官方一致（OneKey 不自定义）
  - 上限 < 下限：显式拒绝，红色错误文案 + 按钮置灰
  - 仓位为 0 + 只减仓：走通用 $10 最小金额校验，提示「下单金额需要 $10」
