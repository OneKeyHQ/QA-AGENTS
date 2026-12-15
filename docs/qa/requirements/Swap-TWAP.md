# Swap - TWAP 拆单

## 基本信息

| 项目 | 内容 |
|------|------|
| 模块 | Swap |
| 功能名称 | TWAP 拆单（CoW Swap Advanced Order） |
| App 版本 | 6.9.0 |
| 测试端 | iOS / Android / Desktop / Extension / Web |
| 需求 | [OK-65183](https://onekeyhq.atlassian.net/browse/OK-65183) |
| 前端 | [OK-68713](https://onekeyhq.atlassian.net/browse/OK-68713) |
| 后端 | [OK-68714](https://onekeyhq.atlassian.net/browse/OK-68714) |
| 设计稿 | [Figma Swap TWAP 画板](https://www.figma.com/design/S2GLhYwpGWI9Z5BFXvbPgX/?node-id=27088-52698)（以圈出的 TWAP 区域为准） |

## 背景

大额同链兑换需要把总量切成均匀小单、按时间间隔连续成交（冰山 / 拆单）。限价单与拆单是两套能力，TWAP 不替换现有 Limit。渠道优先 CoW Swap TWAP（Advanced orders）。

## 产品方案

### 范围（本批 = Figma TWAP 圈出区域）

覆盖画板 **「2 TWAP 主流程」** 与 **「3 安全 case」**：表单、确认与签名、订单列表、订单详情、Order history、保护价过宽、余额或授权不足、取消、暂停、一键停止、新建 TWAP 暂停开关。

**不覆盖** 画板 **「1 合并 Limit」**（Trade 第三 Tab 由 Limit 换成 TWAP、Limit 收进 Swap & Bridge 的 Market / Limit 切换）。Limit 下单细节仍以既有 Limit 用例为准。

### 入口

- Trade 顶部分类出现独立 **TWAP** Tab（桌面帧与右侧紧挨的 App 帧同构）。
- TWAP 与 Limit 并存：Limit 不被拆单替换。
- 渠道固定 **CoW Swap TWAP**；未命中该渠道时不进入可下单态。

### 网络与方向

- 当前与 CoW 同链能力对齐：`Ethereum / Base / Arbitrum`，仅同链，不跨链。
- 源币以 ERC20 为准；主币作为 From 时按稿面：提供包装入口则包装后下单，否则保持禁用 / 不可提交。
- `To` 可为 ERC20 或包装主币（以稿面可选列表为准）。

### 表单（画板 2）

用户设定 **总金额、拆分份数、时间间隔**，系统按份均分并自动分批成交。稿面字段（英文稿对照 CoW TWAP，中文以 Figma 词条为准）：

- `From / To`、总量、余额、比例 / Max
- 报价 / 汇率
- **保护价**（Worst acceptable price）及保护比例
- **份数**（No. of parts）
- **总时长**（Total duration）；**单份时长**（Part duration）= 总时长 ÷ 份数，只读
- **每份卖出 / 每份买入**（Sell per part / Buy per part），只读，随总量与份数刷新
- 主 CTA 进入确认 / 签名

修改总量、份数、总时长、保护价后，每份数量、单份时长、确认页必须同步，不沿用旧参数。

### 授权、确认、签名

- 未授权 ERC20 先授权再下单；授权不丢表单参数。
- 确认页展示交易对、总量、份数、总时长 / 单份时长、保护价、每份卖出 / 买入、渠道、**按份收取的 partner fee**。
- 参数一旦签名提交即锁定；改参数需取消后重下。

### 订单列表与详情

- 列表分区：`Open` 与 `Order history`（文案以稿为准）。
- 父单可展开各份；展示父单状态与每份状态。
- 详情提示：下一份 **余额不足或授权不足**；某一份 **被跳过及原因**。
- 操作：取消、暂停、一键停止（作用于剩余未执行份；已成交份不回滚）。

### 安全 case（画板 3）

- 保护价过宽：按稿提示，不静默提交。
- 余额或授权不足：提交前拦截；执行中下一份不足时提示，不把未执行份标成已成交。
- **C5a 普通暂停**：关闭新建 TWAP；已存在订单继续按原参数执行。
- **C5b 安全事件**：关闭新建；按稿提示停止功能并引导 revoke；已有订单按稿停止或保留，不得再签新单。

## 源码实现参考

- CoW Protocol TWAP：总量均分、保护价、份数、总时长、单份时长只读；Mainnet / L2 最低名义金额以 CoW 文档为准，**OneKey 门槛以 Figma 为准，冲突时按需求稿拦截**。
- 历史 CoW TWAP 曾仅 Safe，现已对 EOA 开放；授权合约审计与 kill switch / revoke 由画板 3 覆盖。
- HW 需解析该合约 / 订单类型；解析字段以设备固件实际屏显为准。
- 不把 Perps TWAP（Hyperliquid）规则套用到 Swap TWAP。
