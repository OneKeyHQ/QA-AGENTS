# Market - 首页需求文档

> **模块**：Market（行情）
> **功能名称**：Market 首页与钱包首页 Market 区块
> **版本**：
> **测试端**：Desktop / iOS / Android / Extension / Web

---

## 1. 需求背景与范围

Market 首页包含两类入口：

- **独立 Market 首页**：通过主导航进入，提供自选、热门、股票、主流币、合约等完整行情能力。各列表的筛选、表头与排序见 [Market 规则 §2.2](../rules/market-rules.md#22-列表功能)，市场热点与板块列表见 [§2.5](../rules/market-rules.md#25-市场热点与板块列表)，收藏与自选管理见 [§4](../rules/market-rules.md#4-收藏功能规则)。
- **钱包首页 Market 区块**：在 Wallet Home 内展示精简行情分类与代币列表，并可进入 Market 详情页。

两类入口复用 Market 数据与详情能力，但页面布局、分类数量和加载方式不同。测试时必须区分入口，不能用独立 Market 首页的标签结构替代钱包首页 Market 区块的验证。

---

## 2. 钱包首页 Market 区块

App 6.9.0 起各端钱包首页不再展示 Market 区块，收藏统一在 Market 内管理。本节涉及该区块的内容仅适用于仍保留它的旧版本。

### 2.1 分类与数据

| 规则项 | 规则描述 |
|-------|---------|
| 分类来源 | 分类名称与顺序以服务端配置为准；当前包含自选、热门、Top Coins、股票等分类 |
| Top Coins 位置 | Top Coins 位于股票分类之前 |
| Top Coins 数量 | 展示 Market Top Coins 数据的前 3 条；当前回归基线为 BTC、ETH、SOL，若服务端榜单调整则以同期 Market 数据为准 |
| Top Coins 字段 | 展示资产名称、价格、市值、交易量、涨跌幅等首页可用字段 |
| 自选操作 | Top Coins 不参与钱包首页自选列表的添加、取消或批量选择逻辑 |
| 分类切换 | 切换分类后列表内容更新，Market 区块高度和下方内容位置保持稳定 |

### 2.2 列表与空自选布局

| 规则项 | 规则描述 |
|-------|---------|
| 行高一致 | 钱包首页各 Market 分类使用一致的列表行高，切换分类时列表不应发生明显跳动 |
| View more | 各分类的 View more 入口字号、图标与垂直位置保持一致 |
| 空自选推荐 | 自选为空时展示推荐代币卡片与 Add Tokens 按钮 |
| 按钮间距 | Add Tokens 按钮紧接推荐卡片最后一行展示，不保留异常的大段空白 |
| 区块最小高度 | 空自选与其他分类切换时保持 Market 区块最低占位，避免下方模块上下跳动 |

### 2.3 详情导航

| 规则项 | 规则描述 |
|-------|---------|
| Top Coins 点击 | 点击资产后解析当前可用网络变体并进入对应 Market V2 详情页 |
| 来源参数 | 导航时保留 Market Token 标识与来源分类，详情返回后可恢复来源上下文 |
| 钱包资产点击 | 从钱包资产详情进入 Market 价格页时，展示当前资产对应的行情与图表 |
| 返回行为 | 返回钱包首页后，原 Market 分类与页面上下文保持 |

---

## 3. 移动端详情加载

| 规则项 | 规则描述 |
|-------|---------|
| 首次进入 | iOS / Android 点击钱包首页 Market 资产后立即进入详情页，不因网络、合约或链信息尚未返回而停留在列表 |
| 首屏占位 | 首屏先在最终位置展示可用的图标、名称和价格，并为图表与交易控件保留位置 |
| 增量加载 | 元数据、图表和交易控件返回后在原位置补齐，不出现整页白屏、重复跳转或明显布局位移 |
| 慢网恢复 | 慢网下数据最终可完成加载；加载过程中返回操作可用 |

---

## 4. 资产标识

| 规则项 | 规则描述 |
|-------|---------|
| 资产图标 | 从钱包资产进入时优先复用钱包侧已展示的图标；该图标加载失败时可回退到 Market 数据源图标 |
| Symbol | 标题保留钱包资产的原始显示大小写，如 `stETH` 不得强制转为 `STETH` |
| 网络角标 | 标题图标沿用钱包资产的网络身份并显示对应网络角标 |
| 标题布局 | 移动端 Market 详情标题与钱包资产标题的字号、单行布局保持一致 |

---

## 5. 法币计价

| 页面 | 规则 |
|-----|------|
| 钱包资产详情 | 价格继续跟随用户的全局偏好法币，如 CNY 设置下显示 `¥` |
| 钱包原生资产 Market 价格页 | 主价格固定请求并展示 USD，使用 `$` 符号，不将已换算价格再次按 USD 格式化 |
| USD 偏好 | 全局偏好法币为 USD 时，Market 价格页仍展示相同 USD 计价逻辑 |
| 图表 | Market 价格页图表使用 USD 数据口径，并可在主价格展示后继续加载 |

钱包原生资产 Market 价格页与独立 Market Token Details 的次级法币展示属于不同入口。本需求仅要求钱包入口的主价格固定 USD，不新增或取消次级法币展示要求。

---

## 6. 边缘情况

| 场景 | 规则 |
|-----|------|
| 首次冷启动 | 首次点击资产时仍可及时进入详情，不等待全部元数据预取完成 |
| 图标源超时 | 钱包图标不可用时自动尝试 Market 图标，不长期停留在灰色占位 |
| 混合大小写 Symbol | 标题完整保留原始大小写 |
| 无网络变体 | 不打开错误资产详情；展示可恢复的加载或错误状态 |
| 分类快速切换 | 内容与选中状态对应，不出现上一分类残留或区块高度连续跳动 |
| CNY / USD 切换 | 钱包资产详情按偏好法币更新；Market 价格页主价格始终保持 USD |

---

## 7. 源码实现参考

以下内容用于追溯当前实现与回归来源，不替代产品需求：

- Top Coins 分类与导航：https://github.com/OneKeyHQ/app-monorepo/pull/13129
- 钱包首页 Market 行高与切换稳定性：https://github.com/OneKeyHQ/app-monorepo/pull/13569
- 钱包资产图标复用与回退：https://github.com/OneKeyHQ/app-monorepo/pull/13932
- 移动端标题、Symbol 与网络角标：https://github.com/OneKeyHQ/app-monorepo/pull/14000
- 空自选 Add Tokens 按钮间距：https://github.com/OneKeyHQ/app-monorepo/pull/14403
- 移动端详情先打开、元数据原位加载：https://github.com/OneKeyHQ/app-monorepo/pull/14437
- 钱包原生资产 Market 价格固定 USD：https://github.com/OneKeyHQ/app-monorepo/pull/14453
- 市场热点资讯条与弹窗：https://github.com/OneKeyHQ/app-monorepo/tree/1668888f50534ef9484fc0ab7d65d19c7e2a28c5/packages/kit/src/views/Market/MarketHighlights
- 板块卡片与板块列表：https://github.com/OneKeyHQ/app-monorepo/tree/1668888f50534ef9484fc0ab7d65d19c7e2a28c5/packages/kit/src/views/Market/MarketHomeV2/components/MarketBanner 、https://github.com/OneKeyHQ/app-monorepo/tree/1668888f50534ef9484fc0ab7d65d19c7e2a28c5/packages/kit/src/views/Market/MarketBannerDetail

---

## 8. 关联资源

- `docs/qa/requirements/Market-法币切换.md`
- `docs/qa/rules/market-rules.md`
- `docs/qa/testcases/cases/market/2026-01-21_Market-首页测试.md`
- `docs/qa/testcases/cases/market/2026-01-21_Market-Token收藏取消收藏.md`
- Jira：OK-23910（Market - 首页测试）、OK-23824（Market - Token 收藏/取消收藏）

---

## 9. 变更记录

| 日期 | 变更内容 |
|------|---------|
| 2026-12-31 | 收藏与自选管理引用规则 §4，标注钱包首页 Market 区块已移除 |
| 2026-12-31 | 补充市场热点弹窗与板块列表页，引用规则 §2.5 |
| 2026-12-30 | 用户确认独立 Market 首页列表按 App 6.9.0 当前实现对齐，补充主流币主标签并引用规则 §2.2 |
| 2026-11-11 | 新增钱包首页 Market 分类、布局、导航、移动端详情加载、资产标识与 USD 计价需求 |
