# DeFi 协议测试规则文档

> 本文档记录 DeFi 模块下各协议的核心测试规则，包括借贷（Kamino）与固定收益（Pendle）等。
> 生成 DeFi 模块测试用例时，必须参考本文档中对应渠道的规则。
> 
> 按业务选择入口。借贷目录见 §1，收益协议按渠道核对，钱包首页的 DeBank 持仓见 [§10](#10-wallet-defi-持仓接口)。

---

## 📋 渠道与链支持

| 渠道 | 类型 | 支持链 | 状态 |
|------|------|--------|------|
| Kamino | 借贷 | Solana | ✅ 已记录 |
| Pendle | 固定收益 | Ethereum 等 | ✅ 已记录 |
| Native | 自管 Vault 收益 | Ethereum（ETH / WETH / USDT） | ✅ 已记录 |
| Lista | 简单赚币 | BSC / Ethereum 等 | ✅ 已记录 |
| Bitway | 简单赚币（Absolute Return） | BSC（U / USDT） | ✅ 已记录 |
| Spark | 简单赚币（Savings） | Ethereum（USDC / USDT） | ✅ 已记录 |
| Unitas | 简单赚币（金库） | BSC（USDT / XAUt） | ✅ 已记录 |
| ether.fi Liquid | 简单赚币（金库） | Ethereum（Liquid ETH / USD / BTC） | ✅ 已记录 |
| Morpho Steakhouse | 简单赚币（Morpho 金库） | Katana（vbUSDC） | ✅ 已记录 |
| Morpho Gauntlet | 简单赚币（Morpho 金库） | Base（USDC） | ✅ 已记录 |
| Aave | 借贷 | Ethereum（Aave Core）/ Base（Aave Base） | ✅ 已记录 |

---

## 📋 核心规则速查

### Health Factor 显示规则（通用）

| 功能 | 无 Debt | 有 Debt | < 1.50 警告 |
|------|---------|---------|------------|
| Supply | 不显示 | 显示 | - |
| Borrow | 不显示 | 显示 | 警告+确认对话框 |
| Withdraw | 不显示 | 显示 | 警告+确认对话框 |
| Repay | 显示 | 显示 | - |

### 质押/赎回金额参数化规则（通用）

DeFi 渠道的质押（认购/Stake）与赎回（Withdraw/Redeem）用例，**不同币种必须按参数表代入测试**：同一渠道每个接入币种登记一行，用例以 `币种A/币种B` 形式代入执行，不为每个币种复制用例。

**参数表模板**（每个渠道接入新币种时必须在该渠道章节填写）：

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
|------|---------|---------|-----------------|---------|---------|
| <币种名> | <数值> | <数值/无上限> | <位数> | <数值/无限制> | <数值/全部持仓> |

先核实每个资产的输入步长、精度、上下限和当前 Max，按总纲 §4.1 对每个阈值取最近可达两侧及等值。示例见 [Liquid 金库需求](../requirements/DeFi-EtherFi-Liquid金库.md)，Liquid USD 存入 USDC 的最小认购额为三个最小精度单位，依次输入 0.000002 / 0.000003 / 0.000004。只有第一组低于门槛。单测金额时保持余额、费用、有效报价和非零份额等其他条件成立。输入不可达时记录实际拦截阶段。

**各维度断言口径**：

| 维度 | 边界值 | 预期行为 |
|------|-------|---------|
| 质押最小 | 输入最小值下方最近可输入的正数（如存在） | 显示最小金额警告（含币种单位），提交按钮置灰 |
| 质押最小 | 输入 = 最小 | 警告消失，可进入提交流程 |
| 质押最大 | 有上限：输入 > 最大 | 显示超限提示，提交按钮置灰 |
| 质押最大 | 无上限：输入远超余额的大额 | 不出现超限提示，仅受钱包余额限制（余额不足置灰 + 引导） |
| 质押精度 | 输入小数位 > 精度 | 按该资产已确认的输入和粘贴规则，分别核对实际录入值、提示、可继续状态与预览金额。未明确处理方式时列待确认 |
| 赎回最小 | 输入 < 最小（如有） | 显示最小赎回警告，赎回按钮置灰 |
| 赎回最大 | 输入 > 全部持仓 | 显示持仓不足警告，赎回按钮置灰 |
| 赎回最大 | 100% / 最大 快捷键 | 填充全部持仓；立即赎回类渠道另受流动性池余额限制（超出时立即赎回置灰） |

**维护要求**：参数值以产品需求为唯一来源；需求未明确的填「待确认」，实测确认后回填，不凭印象编造。

### 账户类型使用规则（通用）

| 账户类型 | 能做什么 | 不能做什么 |
|---------|---------|-----------|
| 观察地址（watch-only） | 查看仓位/持仓字段、收益展示、打开赎回入口查看提现选项与流动性提示等**只读验证** | **不能提交任何交易**（无法签名/广播） |
| 有余额的 HD 钱包账户 | 质押（认购/Stake）、赎回（Withdraw/Redeem）等**核心流程的真实执行**（真实签名 + 广播 + 到账验证） | — |

- **质押与赎回的核心流程用例必须写明使用有余额的账户按真实交易执行**，不得以观察地址替代、不得只走到提交前一步就算通过。
- 观察地址仅用于展示类验证（如持仓字段、赎回流动性不足提示）；涉及点击「确认」提交的步骤一律切换到有余额的 HD 钱包账户。
- **文档分工**：观察地址的用途/限制说明只记录在规则文档与需求文档，**用例文档中不写观察账户相关描述**；用例里只在核心流程处标注「使用有余额的 HD 钱包账户真实执行」，观察地址仅作为测试数据列出。

---

## 1. Kamino（Solana 链）规则

### 借贷市场与储备目录接口

| 适用条件 | 处理规则 | 例外情况 |
| --- | --- | --- |
| `BORROW-01` 市场目录 | 在 `GET /earn/v1/borrow/markets` 里核对 Solana 与 Kamino，按指定市场或有效目录选择本轮对象 | 未确认目标时阻塞依赖的储备查询，不使用其他市场代替 |
| `BORROW-03` 储备目录 | `GET /earn/v1/borrow/reserves` 逐市场检查概览、存入与借入分组及储备地址。按[本地目录检查](../../../src/tests/api/borrow/daily-markets.mjs)单列超出本轮上限的市场 | 匿名查询可返回空列表。不同分组可以含相同储备，同一列表内重复须失败。目录通过不能证明已操作存入、借贷或还款 |

### 1.1 Supply（供应）功能测试规则

#### 1.1.1 Refundable Fee 显示规则

**规则**：
- **首次 Supply**：显示 "Refundable fee: X.XX SOL ($X.XX)"
- **已有 Supply 头寸**：不显示 Refundable fee

**测试要点**：
- 验证首次 Supply 时 Refundable fee 正确显示
- 验证已有 Supply 头寸时 Refundable fee 不显示
- 验证 Refundable fee 金额计算准确性（SOL 和法币价值）

#### 1.1.2 Health Factor 显示规则

**规则**：
- **无 Debt**：不显示 Health Factor
- **有 Debt**：显示 Health Factor，实时更新（如：1.49 -> 1.60）

**测试要点**：
- 验证无 Debt 时 Health Factor 不显示
- 验证有 Debt 时 Health Factor 显示且实时更新
- 验证 Health Factor 计算准确性

#### 1.1.3 Supply Cap 超出警告

**触发条件**：
- `totalSupply_X >= supplyCap_X * 99.9%`
- `totalSupply_X_daily >= SupplyCap_X_daily * 99.9%`

**显示内容**：
- 黄色 Banner："Supply cap exceeded" 或 "Daily supply cap exceeded"
- 提示："Try reducing the amount or switching to a different reserve."
- **Supply 按钮禁用**

**测试要点**：
- 验证 Supply Cap 阈值判断（99.9%）
- 验证 Daily Supply Cap 阈值判断（99.9%）
- 验证警告 Banner 正确显示
- 验证 Supply 按钮在超出 Cap 时禁用
- 验证提示文案清晰明确

---

### 1.2 Borrow（借贷）功能测试规则

#### 1.2.1 Health Factor 显示规则

**规则**：
- **无当前借款**：不显示 Health Factor
- **已有当前借款**：显示 Health Factor，实时更新（如：1.80 -> 1.60）

**测试要点**：
- 验证无当前借款时 Health Factor 不显示
- 验证已有当前借款时 Health Factor 显示且实时更新
- 验证 Health Factor 计算准确性

#### 1.2.2 Health Factor < 1.50 警告

**触发条件**：
- Borrow 后 Health Factor < 1.50

**显示内容**：
- 橙色警告文字："Borrowing this amount will reduce your health factor and increase risk of liquidation."
- Health Factor 红色显示（如：1.60 -> 1.49）

**交互流程**：
1. 点击 Borrow 按钮
2. 弹出确认对话框："Liquidation reminder"
3. 必须勾选 "I acknowledge the risks involved"
4. Confirm 按钮才可点击

**测试要点**：
- 验证 Health Factor < 1.50 时警告正确显示
- 验证警告文字颜色为橙色
- 验证 Health Factor 显示为红色
- 验证确认对话框正确弹出
- 验证未勾选确认框时 Confirm 按钮禁用
- 验证勾选确认框后 Confirm 按钮可点击
- 验证确认后交易正常提交

#### 1.2.3 Borrow Cap 超出警告

**触发条件**：
- `totalBorrows_Y >= 99% * borrowCap_Y`
- `totalBorrows_Y_daily >= 99% * borrowCap_Y_daily`

**显示内容**：
- 黄色 Banner："Borrow cap exceeded" 或 "Daily borrow cap exceeded"
- 提示："Try reducing the amount or switching to a different reserve."
- **Borrow 按钮禁用**

**测试要点**：
- 验证 Borrow Cap 阈值判断（99%）
- 验证 Daily Borrow Cap 阈值判断（99%）
- 验证警告 Banner 正确显示
- 验证 Borrow 按钮在超出 Cap 时禁用
- 验证提示文案清晰明确

#### 1.2.4 可用流动性不足警告

**显示内容**：
- 黄色 Banner："Large borrows may need to be processed gradually due to insufficient liquidity."
- Borrow 按钮仍可点击（如果其他条件满足）

**测试要点**：
- 验证流动性不足时警告正确显示
- 验证警告不影响 Borrow 按钮状态（其他条件满足时仍可点击）

---

### 1.3 Withdraw（提取）功能测试规则

#### 1.3.1 无 Debt 时的 Withdraw

**规则**：
- 不显示 Health Factor
- 显示 My supply、Available 等信息
- Withdraw 按钮可用

**测试要点**：
- 验证无 Debt 时 Health Factor 不显示
- 验证 My supply、Available 等信息正确显示
- 验证 Withdraw 按钮可用

#### 1.3.2 有 Debt 时的 Withdraw

**规则**：
- 显示 Health Factor
- 实时更新（如：1.60 -> 1.50）

**测试要点**：
- 验证有 Debt 时 Health Factor 显示且实时更新
- 验证 Health Factor 计算准确性

#### 1.3.3 Health Factor < 1.50 警告

**触发条件**：
- Withdraw 后 Health Factor < 1.50

**显示内容**：
- 橙色警告文字："Withdrawing this amount will reduce your health factor and increase risk of liquidation."
- Health Factor 红色显示（如：1.60 -> 1.49）

**交互流程**：
1. 点击 Withdraw 按钮
2. 弹出确认对话框："Liquidation reminder"
3. 必须勾选 "I acknowledge the risks involved"
4. Confirm 按钮才可点击

**测试要点**：
- 验证 Health Factor < 1.50 时警告正确显示
- 验证警告文字颜色为橙色
- 验证 Health Factor 显示为红色
- 验证确认对话框正确弹出
- 验证未勾选确认框时 Confirm 按钮禁用
- 验证勾选确认框后 Confirm 按钮可点击
- 验证确认后交易正常提交

#### 1.3.4 Withdraw Cap 超出警告

**触发条件**：
- `totalWithdraw_Y >= 99% * withdrawCap_Y`
- `totalWithdraw_Y_daily >= 99% * withdrawCap_Y_daily`

**显示内容**：
- 黄色 Banner："Withdraw cap exceeded" 或 "Daily withdraw cap exceeded"
- 提示："Try reducing the amount or switching to a different reserve."
- **Withdraw 按钮禁用**

**测试要点**：
- 验证 Withdraw Cap 阈值判断（99%）
- 验证 Daily Withdraw Cap 阈值判断（99%）
- 验证警告 Banner 正确显示
- 验证 Withdraw 按钮在超出 Cap 时禁用
- 验证提示文案清晰明确

---

### 1.4 Repay（还款）功能测试规则

#### 1.4.1 使用 Wallet Balance 还款

**显示内容**：
- "From wallet balance" 标识
- 显示可用余额、Health Factor、My borrow
- 实时计算更新

**警告**：
- 余额不足时显示红色警告："Repay with current balance is not enough..."

**测试要点**：
- 验证 "From wallet balance" 标识正确显示
- 验证可用余额、Health Factor、My borrow 正确显示
- 验证实时计算更新准确性
- 验证余额不足时红色警告正确显示

#### 1.4.2 使用 Collateral 还款

**显示内容**：
- "With Collateral" 标识
- 还款资产输入 + 抵押资产输入
- 显示可用抵押资产

**Stepper 规则**：
- 当本次 `With Collateral` 还款前需要额外支付 SOL 费用时，显示 Stepper
- Stepper 为两步流程：`Refundable setup fee` → `Repay`
- Stepper 显示时，第一步未完成前主按钮显示 `Setup`
- 第一步完成后，Stepper 第一步显示完成态，主按钮显示 `Repay`
- 当本次 `With Collateral` 还款不需要额外支付 SOL 费用时，不显示 Stepper，保持原单步 `Repay` 流程

**高 Slippage 警告**：
- 警告文字："Repay with collateral is enabled, high slippage may worsen your health factor..."
- Health Factor 可能下降（如：1.50 -> 1.29）

**拒绝规则**：
- 如果使用抵押品偿还债务导致 Health Factor **上升**时，拒绝兑换

**测试要点**：
- 验证 "With Collateral" 标识正确显示
- 验证还款资产和抵押资产输入正确
- 验证可用抵押资产正确显示
- 验证需要额外支付 SOL 费用时 Stepper 正确显示
- 验证 Stepper 为 `Refundable setup fee` → `Repay` 两步
- 验证第一步完成前主按钮为 `Setup`，完成后切换为 `Repay`
- 验证不需要额外支付 SOL 费用时 Stepper 不显示
- 验证高 Slippage 时警告正确显示
- 验证 Health Factor 下降时警告正确显示
- 验证 Health Factor 上升时拒绝兑换逻辑正确

#### 1.4.3 使用剩余 Collateral

**功能**：
- 提供 "Use remaining collateral" 复选框
- 勾选后使用所有剩余抵押资产

**测试要点**：
- 验证 "Use remaining collateral" 复选框存在
- 验证勾选后自动填充所有剩余抵押资产
- 验证金额计算准确性

---

### 1.5 Kamino 通用规则

#### 1.5.1 Cap 判断阈值

| Cap 类型 | 阈值 | 公式 |
|---------|------|------|
| Supply Cap | 99.9% | `totalSupply_X >= supplyCap_X * 99.9%` |
| Daily Supply Cap | 99.9% | `totalSupply_X_daily >= SupplyCap_X_daily * 99.9%` |
| Borrow Cap | 99% | `totalBorrows_Y >= 99% * borrowCap_Y` |
| Daily Borrow Cap | 99% | `totalBorrows_Y_daily >= 99% * borrowCap_Y_daily` |
| Withdraw Cap | 99% | `totalWithdraw_Y >= 99% * withdrawCap_Y` |
| Daily Withdraw Cap | 99% | `totalWithdraw_Y_daily >= 99% * withdrawCap_Y_daily` |

**测试要点**：
- 验证各 Cap 阈值判断准确性
- 验证边界值（99.9% / 99%）处理正确
- 验证 Daily Cap 和 Total Cap 分别判断

#### 1.5.2 按钮状态规则

| 场景 | 按钮状态 |
|------|---------|
| 金额为 0 | 禁用 |
| 有效金额输入 | 启用 |
| 超出 Cap | 禁用 |
| Health Factor < 1.50（Borrow/Withdraw） | 启用（需确认对话框） |
| `With Collateral` 且需要额外支付 SOL 费用 | 先显示 `Setup`，完成后显示 `Repay` |

**测试要点**：
- 验证金额为 0 时按钮禁用
- 验证有效金额输入时按钮启用
- 验证超出 Cap 时按钮禁用
- 验证 Health Factor < 1.50 时按钮启用但需确认

#### 1.5.3 警告 Banner 颜色

| 警告类型 | 颜色 | 场景 |
|---------|------|------|
| Cap 超出 | 黄色 | Supply/Borrow/Withdraw Cap 超出 |
| Health Factor < 1.50 | 橙色 | Borrow/Withdraw 导致 HF < 1.50 |
| 余额不足 | 红色 | Wallet Balance 不足 |
| 高 Slippage | 警告文字 | Repay 使用 Collateral 时高滑点 |

**测试要点**：
- 验证各警告类型颜色正确
- 验证警告文案清晰明确
- 验证警告显示时机正确

#### 1.5.4 平台差异

**Desktop**：
- 标准布局
- 所有功能正常显示

**iOS**：
- 移动端样式调整
- 显示 "View reserve details" 链接（iOS 特有）
- 其他功能与 Desktop 一致

**测试要点**：
- 验证 Desktop 平台功能正常
- 验证 iOS 平台功能正常
- 验证 iOS 特有功能（如 "View reserve details"）正确显示

---

### 1.6 Kamino 关键计算公式

#### Health Factor 计算

```
Health Factor = (Total Collateral Value * Collateral Factor) / Total Borrow Value
```

**阈值说明**：
- HF < 1.0：可能被清算
- HF < 1.50：高风险警告
- HF >= 1.50：相对安全

**测试要点**：
- 验证 Health Factor 计算公式准确性
- 验证各阈值判断正确（1.0、1.50）
- 验证实时计算更新及时性

---

### 1.7 Kamino 交互流程测试规则

#### Supply 流程

```
进入页面 → 判断是否有 Supply 头寸（显示/隐藏 Refundable fee）
        → 判断是否有 debt（显示/隐藏 Health Factor）
        → 用户输入金额 → 实时计算
        → 判断是否超出 Cap → 显示警告/禁用按钮
        → 点击 Supply → 提交交易
```

**测试要点**：
- 验证流程各步骤正确执行
- 验证状态判断准确性
- 验证实时计算及时性
- 验证 Cap 判断准确性
- 验证交易提交成功

#### Borrow 流程

```
进入页面 → 判断是否有当前借款（显示/隐藏 Health Factor）
        → 用户输入金额 → 实时计算
        → 判断 HF < 1.50？ → 显示警告
        → 判断是否超出 Cap → 显示警告/禁用按钮
        → 点击 Borrow → HF < 1.50？弹出确认对话框
        → 勾选确认框 → 点击 Confirm → 提交交易
```

**测试要点**：
- 验证流程各步骤正确执行
- 验证 Health Factor 判断准确性
- 验证警告显示时机正确
- 验证确认对话框交互正确
- 验证交易提交成功

#### Withdraw 流程

```
进入页面 → 判断是否有 debt（显示/隐藏 Health Factor）
        → 用户输入金额 → 实时计算
        → 判断 HF < 1.50？ → 显示警告
        → 判断是否超出 Cap → 显示警告/禁用按钮
        → 点击 Withdraw → HF < 1.50？弹出确认对话框
        → 勾选确认框 → 点击 Confirm → 提交交易
```

**测试要点**：
- 验证流程各步骤正确执行
- 验证 Health Factor 判断准确性
- 验证警告显示时机正确
- 验证确认对话框交互正确
- 验证交易提交成功

#### Repay 流程

```
进入页面 → 选择还款方式（Wallet Balance / Collateral）
        → 用户输入金额 → 实时计算
        → 判断高 Slippage？ → 显示警告
        → 判断余额不足？ → 显示警告
        → 判断是否需要额外支付 SOL 费用？
            → 是：显示 Stepper → 点击 Setup → Setup 完成 → 点击 Repay → 提交交易
            → 否：隐藏 Stepper → 点击 Repay → 提交交易
```

**测试要点**：
- 验证流程各步骤正确执行
- 验证还款方式选择正确
- 验证实时计算及时性
- 验证警告显示时机正确
- 验证 Stepper 显示/隐藏时机正确
- 验证 `Setup` → `Repay` 步骤切换正确
- 验证交易提交成功

---

## 2. Pendle（固定收益协议）

> Pendle 为收益交易协议，将生息资产拆分为 PT（Principal Token）与 YT（Yield Token）。OneKey 集成后用户可查看固定 APY、购买/提前出售 PT、在投资组合中管理仓位。生成 Pendle 相关测试用例时须遵守以下规则。

### 2.1 首页所有资产与固定 APY

| 规则 | 说明 |
|------|------|
| 固定 APY 列 | 所有资产列表展示 APR/APY 列；Pendle 资产需展示固定 APY 数值（如 5.00%） |
| 固定 APY 筛选 | 提供「固定 APY」或等价筛选标签，选中后仅展示 Pendle 协议下资产 |
| 资产与网络 | 列表展示资产名称、网络（如 Ethereum）；点击进入对应代币详情 |

**测试要点**：验证固定 APY 列存在且 Pendle 资产有值；验证筛选后仅显示 Pendle 资产；验证排序/空状态。

### 2.2 交易币种与网络/到期

| 规则 | 说明 |
|------|------|
| 支付/接收币种 | Buy：选择支付币种（如 sUSDe、USDT）与接收 PT；Sell early：选择卖出的 PT 与接收币种（如 USDe、sUSDe） |
| 网络 | 代币详情/交易区展示 Network（如 Ethereum） |
| 到期日 Maturity | 每个市场对应唯一到期日；展示格式如「09 Apr 2026 00:00 (21d 10h)」；不同到期为不同市场 |

**测试要点**：验证币种选择器可选且切换后报价更新；验证到期日展示与选择（若有多个到期）一致。

### 2.3 代币详情页与收益图表

| 规则 | 说明 |
|------|------|
| Fixed APY / Effective fixed APY | 详情页与交易区展示市场固定 APY（如 5.00%）；交易区展示基于当前报价的 Effective fixed APY |
| 收益图表 | Chart 支持时间范围（1H/1D/1W/Max）；可选「Show underlying APY」展示 Underlying APY 曲线 |
| PT 价格走势 | 展示 PT 价格随时间向到期价值（如 1 USDe）收敛的图示 |
| Intro | Underlying asset、Network、Liquidity、24h volume、Yield source 等 |
| Rule | Maturity、Redemption 规则（如 1 PT sUSDe → sUSDe worth 1 USDe） |

**测试要点**：验证图表切换时间范围与勾选 Underlying APY 后数据/曲线更新；验证赎回规则文案与资产类型一致（Rebasing vs Interest-bearing）。

### 2.4 购买与提前出售（Swap）

| 规则 | 说明 |
|------|------|
| Buy / Sell early | 选项卡切换；Amount 与 Receive 输入与实时估算 |
| 流程 | 1. Approve → 2. Swap（必要时 3. Unstake 等）；按钮状态：金额为 0 时禁用 |
| 提前出售提示 | 展示「At maturity you get」与「Selling now you get」及差异（如 -0.71%）；文案「Selling early may result in a lower value than holding to maturity」 |
| Route selection | 若存在多路由（如 Ethena unstake vs Swap now），弹窗选择并展示到账时间与汇率差异 |
| 交易详情 | 展示 Min. received、Fee（含 OneKey 手续费，**费率为动态**）、Market reference APY 等；Fee details 中区分 Provider fee（Pendle）、Swap fee（OneKey） |
| 默认币对选择 | Buy 与 Sell early 场景下，除当前资产本身外，系统会**自动选择当前账户余额最大的资产**作为 Swap 对手币种，作为默认交易币对；当账户资产分布变化时，下次进入时默认对手币种随之更新 |
| Token 列表排序 | 代币选择列表按 **Token 法币价值（余额 × 单价）从高到低排序**，而非按 Token 名称；当余额或价格变化时，排序结果随最新法币价值动态更新 |

**测试要点**：验证金额 0 时按钮禁用；验证 Approve/Swap 顺序与状态；验证提前出售差异与提示；验证 Fee 为动态费率（非固定比例），与产品规则一致。

### 2.5 OneKey 手续费（双渠道与收取条件）

#### 2.5.1 收取逻辑（二选一）

| 条件 | 渠道 | OneKey 手续费展示 |
|------|------|-------------------|
| 用户购买金额**到期收益 > 手续费** | 走 **OneKey Swap** 渠道 | OneKey 收取 Swap 手续费，在 Fee / Fee details 中展示 |
| 用户购买金额**到期收益无法覆盖手续费** | 走 **Pendle Swap** 渠道 | OneKey **不收取**，手续费显示为 **0** |

**前提**：**仅当用户到期后收益能覆盖手续费时，OneKey 才收取**；否则不收取，手续费显示为 0。

#### 2.5.2 计算公式（示例）

- **到期收益**（购买或提前出售均适用）：  
  `到期收益 = 金额 × 年化收益率 × (到期剩余天数 / 365)`  
  例：金额 10u × 5% × (100 / 365) = 到期后收益。
- **OneKey 佣金**：  
  `收取的佣金 = 金额 × OneKey fee 百分比`  
  例：金额 10u × OneKey fee% = 佣金。
- **约束**：**收取的佣金 < 到期后的收益** 时才走 OneKey Swap 并收取；否则走 Pendle Swap，手续费为 0。

#### 2.5.3 动态费率与币种

- 不同币种对应的 OneKey 手续费**比例可不同**，为**动态计算规则**。
- 是否收取仍以「到期收益是否覆盖手续费」为前提；覆盖则按该币种费率收取，不覆盖则显示 0。

#### 2.5.4 已到期市场

- **接口**：市场已到期时，接口**不再返回 onekey fee 字段**，不再收取佣金。
- **前端**：已到期场景下不展示 OneKey 手续费或展示为 0；仅支持赎回等非 Swap 流程。

**测试要点**：验证「到期收益 > 手续费」时走 OneKey 渠道且 Fee 展示一致；验证「到期收益 ≤ 手续费」时走 Pendle 渠道且手续费为 0；验证公式中佣金 < 到期收益；验证不同币种费率差异（若有）；验证已到期时接口无 onekey fee、前端不收取。

### 2.6 滑点与 MEV

| 规则 | 说明 |
|------|------|
| Slippage tolerance | 支持 Auto / Custom；Custom 可输入或选 0.1%、0.5%、1% 等；保存后生效 |
| MEV protection | 设置或说明中提及交易发送至 Anti-MEV 节点以降低 MEV 风险 |

**测试要点**：验证 Auto/Custom 切换与自定义输入；验证保存后后续交易使用已选滑点；验证 MEV 说明存在。

### 2.7 投资组合与仓位管理

| 规则 | 说明 |
|------|------|
| Positions 入口 | 从详情页或 DeFi 首页进入 Positions / 投资组合 |
| 仓位展示 | 按协议（如 Pendle、Morpho）分组；展示资产、到期、剩余天数、数量、价值（如 1,000.01 PT USDe、100.01 USDe） |
| 管理能力 | Manage：进入购买/出售/赎回等操作；View protocol：跳转协议；Redeem / Roll over：到期赎回或展期 |

**测试要点**：验证购买后仓位出现在列表且数量/价值正确；验证 Manage 可进入交易/赎回流程；验证到期与赎回规则展示一致。

### 2.8 边界与状态

| 场景 | 预期 |
|------|------|
| 余额为 0 | 支付金额不可超过 0；或显示余额不足 |
| 金额输入 0 | Buy / Sell early 按钮禁用 |
| 网络异常 | 报价/列表加载失败有明确提示 |
| 已到期市场 | 仅支持赎回，不展示 Buy 或展示不可用；接口不返回 onekey fee，手续费为 0 |

**测试要点**：金额边界（0、负、超余额、极小精度）；空状态与错误态；到期后仅赎回可操作。

### 2.9 询价与刷新机制

| 规则 | 说明 |
|------|------|
| 输入金额询价 | 用户输入金额后，系统**实时询价**并更新对应 Receive/费用等展示 |
| 刷新按钮 | 点击刷新按钮后，**5 秒后**再次触发一次自动刷新 |
| 自动轮询 | 系统每 **15 秒**自动刷新一次（列表/报价等） |
| 手动干预节流 | 用户**手动刷新后**，需**等待 5 秒**才能再次触发刷新（防连点） |

**测试要点**：验证输入金额后 Receive 与 Fee 随询价结果更新；验证点击刷新后 5 秒内有一次自动刷新；验证无手动操作时约每 15 秒自动刷新；验证手动刷新后 5 秒内再次点击刷新不触发或提示需等待。

### 2.10 PT-sUSDe 兑换 USDe（ETH 主网）解质押选项

> 仅适用于 **ETH 主网**下将 **PT-sUSDe 兑换为 USDe** 的场景。用户可在两种解质押方式间选择。

| 规则 | 说明 |
|------|------|
| 默认选项 | **Ethena 解质押**：默认选中；需 **约 7 天** 才能提现；展示「约 7 天内提现」或等价文案；通常标注「最优汇率」 |
| 可选选项 | **Swap 渠道**：用户可**手动切换**；**立即到账**；汇率相对有**一定损耗**（到账 USDe 可能略低于 Ethena 方式） |
| 操作步骤（Ethena 解质押） | **三步**：1. 授权 → 2. 兑换 → 3. 解质押；页面展示「1. 授权 → 2. 兑换 → 3. 解质押」 |
| 操作步骤（立即兑换 / Swap） | **两步**：1. 授权 → 2. 兑换；选择 Swap 渠道后仅展示「1. 授权 → 2. 兑换」 |

**测试要点**：验证默认选中 Ethena 解质押且展示约 7 天提现与最优汇率；验证可切换为 Swap 渠道且展示立即到账与汇率损耗；验证 Ethena 流程为三步、Swap 流程为两步；验证步骤文案与当前所选渠道一致。

### 2.11 观察地址与测试数据

> 以下地址用于 Pendle 持仓/到期相关测试（导入为观察账户或切换账户后验证列表与详情）。

| 用途 | 地址 | 说明 |
|------|------|------|
| 到期/临近到期 | `0xed81f8ba2941c3979de2265c295748a6b6956567` | 用于测试已到期或临近到期市场的展示、赎回、Buy 不可用等 |
| 到期/临近到期 | `0xfaa8f05d068716dce1cf53b32dbb0c9ae4d0c685` | 同上 |
| 当前持仓 | `0x81b76ff3fed28ba0b4a5d4c76bd5c13bd0641d86` | 用于测试 Positions 列表、仓位数量/价值、Manage/Redeem 等 |
| 当前持仓 | `0x9458e2007c1f3caeccd68f80fd36241bb915b657` | 同上 |

**测试要点**：使用到期地址验证到期市场仅赎回、无 Buy/无 onekey fee；使用当前持仓地址验证仓位展示、数量与价值、Manage 流程。

### 2.12 Swap 法币价值边界

| 规则 | 说明 |
|------|------|
| 最大法币价值 | 单笔 Swap 最大法币价值为 **$10,000,000**；超过时需提示或禁用提交 |
| 最小法币价值 | 单笔 Swap 最小法币价值为 **$0.01**；低于时需提示或禁用提交 |
| 边界验证 | 上下限各核对最近可达的下侧、等值和上侧，区分限额提示与其他校验 |

**测试要点**：按 [Pendle 需求](../requirements/DeFi-Pendle协议.md) 核对单笔折算价值。仅当价值 > $10,000,000 或 < $0.01 时触发对应限额提示或禁用。等于任一端点不因该限额拦截，余额、授权等条件独立校验。固定报价和折算口径，按可输入步长取两侧相邻值。无法命中等值时注明未测，不用显示舍入后的值代替。仅查看提示和按钮时不推断扣款。

### 2.13 Ethena 解质押投资组合展示

> 通过 Ethena 解质押 USDe 的流程发起后，投资组合/Positions 页面需展示解质押进行中的状态信息。

| 规则 | 说明 |
|------|------|
| Unstaking 分组 | Positions 页面显示「Unstaking via Ethena」分组 |
| 解质押金额 | 展示解质押中的金额与法币价值（如「100 USDe ($100.01) Unstaking」）；旁边显示信息图标（ⓘ） |
| Popover 信息 | 点击信息图标弹出 Popover，展示：解质押总金额（如「500.11 USDe」）、剩余倒计时天数（如「7 days left」） |
| Popover 提示文案 | Popover 中展示提示：「Ethena unbonding can only be withdrawn in full, and any new unbonding resets the unlock time.」 |
| 倒计时更新 | 剩余天数随时间递减，归零后状态变为可提取 |

**测试要点**：验证发起 Ethena 解质押后 Positions 出现 Unstaking via Ethena 分组；验证金额与法币价值展示正确；验证点击信息图标弹出 Popover 且内容包含总金额、倒计时天数、提示文案；验证倒计时天数随时间递减。

### 2.14 购买/售出金额与授权（主币 vs 代币）

| 规则 | 说明 |
|------|------|
| 主币（Native） | 使用链主币（如 ETH）作为支付/接收时，**不需要 Approve**；流程仅包含 Swap（及必要时 Unstake）；主币金额以链最小单位处理，展示与扣款一致 |
| 代币（ERC20） | 使用代币（如 USDT、sUSDe）作为支付/接收时，**必须先 Approve** 再 Swap；未授权时仅展示 Approve 步骤，授权成功后展示 Swap；代币金额按该代币 **decimals** 处理 |
| 金额精度 | 不同代币有不同 **decimals**（如 6、8、18）；输入与展示需按该代币精度；协议/前端可能有最小可交易量，低于则不可提交或提示 |
| 最大值 | 需测试 **Max** 或「全部余额」：主币需预留 Gas，代币为余额全部；提交后余额与链上一致，无多扣或少扣 |
| 最小值 | 需测试 **最小有效金额**：按代币精度与协议最小单位；过小金额显示错误或禁用提交；边界值（刚好最小、小于最小）需覆盖 |

**测试要点**：验证主币支付时无 Approve 步骤、代币支付时必有 Approve 且顺序正确；验证不同 decimals 代币输入与展示精度；验证 Max 扣款与余额一致；验证最小金额边界与错误提示。

### 2.15 Pendle 接口测试数据约定（API / Apifox）

> **适用范围**：仅 **Pendle** 渠道（请求中带 `provider=pendle` 或业务明确为 Pendle 固定收益）下的 Earn 相关接口，例如：
> - `GET /earn/v2/stake-protocol/detail`
> - `GET /earn/v1/asset-list`
> - `GET /earn/v1/transaction-confirmation`
> - `POST /earn/v2/stake`（及同类 build / 确认接口）
>
> **不适用**：Kamino、Aave 等其他 DeFi 渠道的接口与 Apifox 用例**不要求**按本条处理 `vault`（若其他渠道未来有独立约定，另起章节说明）。

| 项目 | 规则 |
|------|------|
| `vault` 参数 | 合约地址须为 **全小写十六进制**：`0x` 后 40 位字符全部小写（不使用 EIP-55 混写）。 |
| 多处一致 | 同一请求中：`url.raw` 里的 `vault=...`、`query` 里 `key` 为 `vault` 的 `value`、POST `body.raw`（JSON）里的 `"vault"` **须相同且均为小写**。 |

**说明**：与服务端对 Pendle vault 地址的规范化一致，避免大小写不一致带来的缓存或匹配问题。

**示例**：`0xa3336f04f7afbf26714331e395054f33b77c9b8d`（✅）；`0xA3336f04f7AfbF26714331e395054F33B77C9b8D`（❌，Pendle 用例导出中勿用）。

**测试要点**：生成或维护 Pendle 相关 Apifox / Postman Collection 时，全量检查上述三处；导入前可用脚本对 JSON 做一次 `vault` 地址小写归一化（参考已维护集合：`docs/skills/apifox-testcase-generator/output/Pendle-Swap-Quote-BuildTx-Apifox-TestCases.json`）。

**Apifox 规避 EIP-55 自动改写**：Apifox 在 Params 中直接编辑裸 `0x` 地址时，可能自动转为混写校验和。可在集合根级定义 **小写** 值的变量（如 `pendle_vault_usde`），用例里将 `vault` 写为 `{{pendle_vault_usde}}`，使表格展示为变量名而非地址字面量，发送请求时仍解析为小写 hex。上述 Pendle 集合已按此方式维护。

---

## 3. Aave（借贷市场）

> 需求文档：`docs/qa/requirements/DeFi-Aave协议.md`（渠道概述、页面结构、E-Mode、源码实现参考均以该文档为准）
> 用例文档：`docs/qa/testcases/cases/defi/2026-08-31_DeFi-Aave-借贷市场.md`

### 3.1 渠道说明

- 入口：DeFi → 「借币」tab → 市场选择器；市场：**Aave Core**（Ethereum 主网 evm--1）、**Aave Base**（Base evm--8453），与 Kamino Main 同选择器
- 两市场仓位完全独立（存入 / 借款 / 健康系数 / E-Mode 互不影响）；同类流程用例按市场参数化执行，不复制用例
- 健康系数显示遵循顶部「Health Factor 显示规则（通用）」

### 3.2 核心规则速查

| 项 | 规则 | 来源 |
|---|------|------|
| E-Mode | 仅 Aave 渠道有（Kamino 无此字段）；启用后只能借类别内资产；切换有冲突仓位时走「解决前置条件 → 切换步骤」流程 | 需求 + 产品确认（2026-08-31） |
| 偿还方式 | **仅支持钱包余额**，无「用抵押物还款」（allowlist 仅 Kamino） | 产品确认（2026-08-31） |
| 健康系数阈值 | **沿用 Kamino 口径 `1.50`**：借币 / 赎回后健康系数 < `1.50` 显示警示文案 + 风险确认弹窗（勾选「我已知晓相关风险」后才能提交）；≥ `1.50` 无警告直接提交；首页 < `1.50` 显示警示色状态 | 产品确认（2026-08-31） |
| 原生 ETH | 存借赎还均支持，走 WrappedTokenGateway（仅 eth / base 两网） | 源码 |
| 抵押开关轮询 | 提交抵押开关交易后行内 pending 态自动轮询刷新（快速 5 次、最多 8 次），确认后落到目标状态，超次数恢复可交互并提示 | 产品确认（2026-09-01） |
| 详情页 Deep link | `https://app.onekey.so/borrow/<networkId>/<资产>/aave?marketAddress=...&reserveAddress=...` 直达对应市场资产详情页 | 产品确认（2026-09-01） |
| 抵押开关 | 已开启仓位始终可关闭（仅受清算风险拦截）；未开启仓位仅 `canBeCollateral=true` 可开启（不可抵押的置灰）；E-Mode 激活不限制开启类别外抵押（v3.2 liquid e-modes，类别外抵押不享受 LTV 加成） | 产品确认（2026-08-31） |
| ERC-20 首次存入 | 需授权（授权 → 存入）；原生 ETH 无需授权 | 需求 |
| 可借资产可见性 | `canBeBorrowed !== false` 即显示（缺数据不隐藏，仅明确不可借才隐藏） | 产品确认（2026-09-01） |
| 详情页风险参数 | 最高 LTV / 清算 LTV / 软清算，各带 ⓘ | 需求（截图） |

### 3.3 待产品确认项

无。全部源码推导项已经产品确认并入 3.2 速查表与用例正式章节：
- 2026-08-31 确认：偿还仅钱包余额、E-Mode 仅 Aave、抵押开关语义、E-Mode 不限制类别外抵押、健康系数阈值沿用 Kamino `1.50`
- 2026-09-01 确认：可借资产缺数据不隐藏、抵押开关轮询刷新（5/8 次）、详情页 Deep link

---

## 3.5 Native（自管 Vault 收益协议）

> Native 是 OneKey 集成的自管 Vault 收益协议（PR #11717，目标版本 `release/v6.3.0`）。当前支持 `ETH`、`WETH`、`USDT`，Vault 网络为 Ethereum。生成 Native 相关测试用例时须遵守以下规则。

### 3.5.1 Vault 与 Stake-token 对应

| Vault | Stake-token 可选 | 备注 |
|---|---|---|
| `Native USDT` | USDT | 单一 stake-token |
| `Native managed WETH` | WETH / ETH | WETH 直接存入；ETH 走 `stakeType=wrap` 前置 wrap |

**测试要点**：验证 `/earn/v1/asset-list` 返回的 stake-token 列表与上表一致；Token 选择器列表按法币价值（余额 × 单价）由高到低排序。

### 3.5.2 Stake 流程与接口字段

| Stake Type | 触发条件 | Stepper | 主按钮文案 | 接口约束 |
|---|---|---|---|---|
| `normal` | USDT / WETH 直接存入 | 2 步：Approve → Deposit | `Approve and Deposit` | `/earn/v2/stake` 携带 `stakeType=normal` |
| `wrap` | WETH Vault 选择 ETH | 3 步：Wrap → Approve → Deposit | `Wrap and Deposit` | `/earn/v2/stake` 携带 `stakeType=wrap` |

**关键约束**：
- `/earn/v1/transaction-confirmation` **不携带** `stakeType`；该字段仅出现在 check-amount / fee / build stake 路径。
- ETH 输入 Max 时自动预留 Gas，不可填满全部余额。

**交易损耗确认弹窗**（金额过小时触发）：
- **触发条件**：存入金额过小，按当前 APY 与 Gas 估算预估收益短期难以覆盖网络费用
- **触发时机**：点击底部主按钮（认购 / 继续等）时
- **弹窗内容**：
  - 标题：`交易损耗`
  - 主文案：`按当前预估收益率计算，大约需要 X 年，收益才能弥补损失。`（年数橙色高亮，随金额与 APY 动态计算）
  - 附加：`预估网络费用: $X.XX`
  - 底部「取消」/「确认」按钮
- **wrap 路径敏感性**：ETH wrap 路径含额外 wrap 交易 gas，触发阈值比直存（USDT / WETH）更敏感

**测试要点**：验证不同 Stake Type 下 Stepper 步数与按钮文案；验证接口字段在不同路径上的存在/缺失；验证主币 Max 预留 Gas；验证小金额触发交易损耗确认弹窗并可取消/确认。

### 3.5.3 Withdraw 流程与接口字段

| Withdraw Type | 到账时间 | 手续费 | 接口字段 |
|---|---|---|---|
| `instant` | 立即 | 收取 withdrawal fee（动态比例，如 0.03%） | `withdrawType=instant` |
| `queued` | 约 9 天（ETH 标注 7-9 天） | 无 fee | `withdrawType=queued`，需额外授权 receipt token |
| `cancel` | 立即（取消后 Active 回补） | 无 fee | `withdrawType=cancel` |

**赎回方式弹窗**（产品实际中文 UI）：
- 立即提现：`立即到账`、`X% 提现手续费`
- 排队提现：`待入账`、`无提现手续费`
- 底部「取消」/「确认」按钮

**关键约束**：
- 立即 ↔ 排队切换时，前端展示的到账金额、手续费数据按当前选项更新。
- 当用户已有 pending 的排队请求时，排队选项灰显，黄色提示：`由于您已有待处理的请求，无法使用排队提现。请取消后再发起新的请求。`，右侧附「取消」入口。
- `withdrawPath.data.tip` 字段决定面板内的提示文案。

**测试要点**：验证三种 Withdraw Type 的流程与字段；验证路径切换刷新接口；验证不可用选项的禁用状态。

### 3.5.4 Cancel Withdrawal

| 项 | 说明 |
|---|---|
| 入口 | Positions 列表中「Withdrawal requested」行尾的 Cancel 链接；或 DeFi Portfolio Cancel 动作 |
| 跳转 | Withdraw 页面（Cancel withdrawal 子项） |
| 数据回退 | `CancelWithdrawal.data.token` 缺失时，使用 `symbol/provider` fallback 打开页面 |
| 取消后状态 | Active 金额回补；Withdrawal requested 行从 Positions 中移除 |

**测试要点**：验证 Positions 中 Cancel 链接可点；验证 `data.token` 缺失场景下不报错；验证取消后跨入口（Positions / 详情页 / Manage 面板）状态一致。

### 3.5.5 Claim 流程与接口字段

| Claim Type | 来源 | 接口字段 |
|---|---|---|
| `normal` | 普通收益 / Queued 到期本金 | `/earn/v2/claim` 携带 `claimType=normal` 或不传 |
| `airdrop` | Portfolio 的 `airdropAssets[]` | `/earn/v2/claim` 携带 `claimType=airdrop` |

**关键约束**：airdrop claim 与 normal claim 互不污染；Claimable = 0 时入口隐藏或禁用。

**测试要点**：验证两类 claim 接口字段；验证空投与普通收益可独立 Claim；验证 Claim 后 Claimable 数量归零、钱包余额增加。

### 3.5.6 Positions 多状态展示

每个 Native 代币持仓行可同时承载：

| 状态 | 显示 |
|---|---|
| Active | `X USDT Active` |
| Withdrawal requested | `Y USDT Withdrawal requested` + 信息图标 ⓘ + Cancel 链接 |
| Claimable | `Z USDT ($Z.ZZ) Claim` |

**Withdrawal requested 详情弹窗**（点击 ⓘ）：
- 排队金额（如 20 USDT）
- 剩余倒计时（如 `1 days left`）
- 提示文案：`After the above time period, then your staked assets will be available to claim.`

**测试要点**：验证三类状态在同一行共存时排版正确；验证倒计时随时间递减并在归零后变为可 Claim；验证 Manage 入口能切换到对应 Deposit / Withdraw / Claim 流程。

### 3.5.7 APY 与详情页

| 元素 | 说明 |
|---|---|
| 顶部 APY | 当前 APY 数值 + 走势图 + 时间范围（1H / 1D / 1W / Max） |
| Yield 弹窗 | Base APY 或 Native APY、Performance fee（负值）、Last day / Last week / Last month |
| APY 弹窗内容 | 原生 APY（正值）、币种加成（如 `USDT +X.XX%`）、业绩费（负值，文案 `利润的 10%（OneKey 10% + 金库管理者 0%）`、`仅对利润收费，不收取本金`）、最近一天 / 最近一周 / 最近一月 三档收益 |
| Intro | Reward Token、Network、Vault（`Native USDT` / `Native managed WETH`）、Vault manager（Native） |
| Performance | Last day / Last week / Last month |
| Native 介绍 | 协议简介 + Show more 展开，含 TVL、FDV、Established |
| 团队与外链 | Team members、Website、X、Discord |
| FAQs | 多个条目，独立展开 / 收起 |

### 3.5.8 后端契约速查

- `StakeParamsDTO.stakeType?: 'wrap' | 'normal'`
- `UnstakeParamsDTO.withdrawType?: 'instant' | 'queued' | 'cancel'`
- `ClaimParamDTO.claimType?: 'normal' | 'airdrop'`
- `TransactionConfirmationParamsDTO` 支持 `withdrawType`，**不支持** `stakeType`

---

## 4. Lista（简单赚币 - Pangolins 金库管理）

### 4.1 渠道说明
- **协议名称**：Lista
- **管理方**：Pangolins
- **产品类别**：简单赚币（Earn）
- **支持币种**：USDT（其他币种以 OneKey app 当前列表为准）
- **入口路径**：所有资产 → DeFi → 简单赚币 → 选择币种 → 选择 Lista 渠道

### 4.2 APY 构成

综合 APY 由三部分组成：

| 项 | 说明 | 是否扣业绩费 |
|---|------|------------|
| **原生 APY** | 底层协议收益（如借贷利息） | ✅ 扣 |
| **LISTA 奖励 APY** | Lista 协议代币奖励 | ❌ 不扣 |
| **业绩费** | 利润的 10%（OneKey 5% + 金库管理者 5%），**只对利润收费，不收本金** | — |

**综合 APY 计算**：
```
综合 APY = (原生 APY − 业绩费) + LISTA APY
```

### 4.3 预估年收益公式

输入认购金额后，页面显示两行预估年收益：

```
USDT 部分 (USD) = (原生 APY − 业绩费) × 认购价值(USD)
LISTA 部分 (USD) = LISTA APY × 认购价值(USD)    ← 不扣业绩费

USDT 部分代币数量 = USDT 部分(USD) / USDT 当前价格
LISTA 部分代币数量 = LISTA 部分(USD) / LISTA 当前价格
```

**示例**（认购 100 USDT，认购价值 $99.97，原生 +0.32%，LISTA +1.50%，业绩费 -0.03%）：
- USDT 部分：(0.32% − 0.03%) × $99.97 = **$0.29**（页面显示 0.2853 USDT ($0.29)）
- LISTA 部分：1.50% × $99.97 = **$1.49**（页面显示 15.3421 LISTA ($1.49)）

### 4.4 业绩费规则

- 利润的 10%（OneKey 5% + 金库管理者 5%）
- **仅对利润收费，不收取本金**
- 小金额测试场景（如 0.001 USDT）：利润 ≈ 0，业绩费 ≈ 0，资产变动断言可忽略

### 4.5 质押流程

| 步骤 | 操作 | 备注 |
|------|------|------|
| 1 | 在认购 tab 输入金额 | 同时验证「预估年收益」按公式更新 |
| 2 | 点击底部「授权」按钮 | testid=page-footer-confirm |
| 3 | 在签名弹窗点击「确认」 | 授权交易 |
| 4 | 点击底部「认购」按钮 | testid 同上，文本变 |
| 5 | 在确认弹窗点击「确认」 | 认购交易 |

**关键时序**：
- 交易**立即提交成功**（点击「确认」后无延迟显示成功状态）
- 历史记录列表中出现对应条目**最长延迟 60 秒**，必须轮询验证

### 4.6 赎回流程

| 步骤 | 操作 | 备注 |
|------|------|------|
| 1 | 从首页持仓列表找到 Lista 仓位，点「管理」 | 弹出 testid=APP-Modal-Screen |
| 2 | 切换到「赎回」tab | 同一 modal 内 |
| 3 | 输入赎回金额 | 不能超过当前持仓 |
| 4 | 点击「赎回」按钮 | testid=page-footer-confirm |
| 5 | 点击「确认」 | 赎回交易 |

### 4.7 详情页常见问题（固定 5 条）

详情页底部「常见问题」必须包含以下 5 个条目：
1. Lista USDT 在 OneKey 上是如何运作的？
2. 什么是 Lista？
3. 收益如何计算？
4. 什么是业绩费？
5. 条款和免责声明

每个条目支持展开/收起切换。

### 4.8 平台差异
- **桌面端**：已有完整脚本（`src/tests/desktop/defi/lista-usdt.test.mjs`）
- **插件端 / Web 端**：待评估，路径可能不同（Web 上 DeFi 入口位置 / 是否需要连接钱包）

---

## 5. Bitway（简单赚币 - Absolute Return）

### 5.1 渠道说明
- **协议名称**：Bitway（兼容 Bitcoin 的 PoS Layer 1，标签：bitcoin / layer1 / staking / btcfi）
- **产品名称**：Bitway Absolute Return（按币种区分 (U) / (USDT)）
- **网络**：BSC（BNB Chain）
- **支持币种**：U、USDT
- **凭证代币**：bwU / bwUSDT（详情页展示，可跳转区块浏览器）
- **钱包支持**：HD 与 HW 钱包均支持认购/赎回签名（HW 走设备确认，冒烟覆盖即可）
- **入口路径**：DeFi → 赚币 → 选择币种（U / USDT）→ Bitway 渠道（面包屑：DeFi › <币种> › Bitway）

### 5.2 认购规则

| 项 | 规则 |
|---|------|
| 最小认购金额 | **10**（10 U / 10 USDT）；低于最小值显示红色警告「最小金额为 10 <币种>。」且「授权」按钮置灰 |
| 最大认购金额 | **无上限**（仅受钱包余额限制） |
| 认购流程 | 两步：**1. 授权 → 2. 认购**（底部 Stepper） |
| APR | 单一 APR，无多段拆分、无业绩费拆项；详情页显示 高 / 低 区间 + 走势图 + 收益表现（最近一天 / 一周 / 一月） |
| 预估年收益 | `预估年收益 = APR × 认购金额`（同币种数量 + USD 估值） |
| 余额不足 | 显示「<币种> 不足？」引导 + 「交易」「购买」按钮 |

### 5.3 赎回规则（提现选项弹窗）

赎回 tab 输入金额 → 点击「赎回」→ 弹出「提现选项」弹窗：

| 提现方式 | 到账时间 | 手续费 | 接收金额 | 限制 |
|---------|---------|--------|---------|------|
| **排队提现**（默认选中） | 约 7 天后可领取 | **无提现手续费** | = 赎回金额 | 无 |
| **立即提现** | 立即到账 | **项目方收取 0.5% 手续费** | = 赎回金额 × 99.5% | 受闪电兑换池（闪付池）流动性限制 |

- **赎回金额范围**：最小 **0.00000001**（1e-8，USDT 与 U 两币种相同），低于最小值无法发起赎回；最大为当前持仓（可 100% 全部赎回）。
- **流动性不足规则**：赎回金额 > 闪电兑换池余额时，「立即提现」选项**置灰不可选**，并显示黄色提示：「闪付池余额不足。当前可用流动性为 X <币种>，请等待资金到位，或使用排队提现功能。」此时仅能选择排队提现。
- **换算示例**：赎回 11 USDT → 立即提现接收 10.945 USDT（11 × 99.5%）。
- 详情页「简介」区分别展示 **流动性**（总量）与 **闪电兑换池余额**（立即提现可用额度）两个数值，二者不同。

**排队赎回中状态（提交排队提现后）**：

- 持仓行显示「**赎回中**」数量 + info icon；赎回中数量**不计入**已激活数量
- 点击 info icon 弹出排队明细：**每笔排队赎回独立一行**，显示金额 + 剩余天数（如「1 USDT 剩余 2 天」「0.0001 USDT 剩余 7 天」），底部固定文案「在上述时间之后，您认购的资产将可供领取。」
- **多笔独立排队**：每笔各自从提交时起 7 天倒计时，剩余天数随时间递减，互不合并（允许出现金额相同的多笔条目）
- **赎回中总金额 = 各笔明细金额之和**（如 2.0001 = 1 + 1 + 0.0001）
- 倒计时结束后该笔资产转为**可供领取**，**需手动领取**赎回金额（全额，无手续费）；**领取时该笔对应的收益随赎回一并结算到账**（与 5.4「奖励不可单独领取，将与资产赎回时一并结算」对应）

### 5.4 持仓与奖励规则
- 持仓入口：DeFi 首页「持仓」tab（赚币 / 借币 切换的赚币侧），按渠道分组显示 Bitway 组与组内总金额。
- 持仓行字段：已认购数量 +（USD）+ 产品名（Bitway Absolute Return(<币种>)）、预计 24 小时收益、累计收益、已激活数量、赎回中数量（如有，带 info icon）、收益数量（带 info icon）。
- **认购成功后立即激活**：已激活数量随认购立即增加，无激活等待期。
- **奖励不可单独领取，将与资产赎回时一并结算**（收益 info icon tooltip 固定文案）。
- **累计收益约 1 小时同步一次**（非实时刷新）；复查间隔不足 1 小时数值不变属正常。准确性可与 Bitway 第三方协议侧（官方站点）同持仓的收益数据对比确认（容差 1 个同步周期内的增量）。
- 持仓行「管理」按钮 → 打开认购/赎回管理弹窗（含「历史记录」入口）。

### 5.5 测试数据

**币种质押/赎回参数表**（按「质押/赎回金额参数化规则（通用）」代入用例）：

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
|------|---------|---------|-----------------|---------|---------|
| USDT | 10 USDT | 无上限（仅受余额限制） | 18 位 | 0.00000001（1e-8） | 全部持仓；立即提现另受闪电兑换池余额限制 |
| U | 10 U | 无上限（仅受余额限制） | 18 位 | 0.00000001（1e-8） | 全部持仓；立即提现另受闪电兑换池余额限制 |

**合约与观察地址**：

| 项 | 值 |
|---|---|
| USDT 合约地址（BSC） | 0xcCafB706225331aEdfeC75b5347d462B98Ed2fD2 |
| USDT 观察地址 | 0xd5D184DE72B539240Ad7A4d51d3a53A426b814C6 |
| U 合约地址（BSC） | 0xaa3d2534B4B87a2859e28C223F18265244FffFB7 |
| U 观察地址 | 0xFe4077cB1Ed868856dF04CEE8253c4Ac13Cba12D |

> 观察地址已有 Bitway 持仓，**仅用于只读验证**（持仓展示、收益字段、赎回提现选项与流动性不足提示），**不能提交交易**。认购与赎回（排队/立即提现）的核心流程必须使用有 USDT/U 余额及 BNB gas 的 HD 钱包账户真实签名、广播并验证到账。

---

## 6. Spark（简单赚币 - Savings）

### 6.1 渠道说明
- **协议名称**：Spark（链上资本配置与储蓄平台，MakerDAO/Sky 孵化、Phoenix Labs 构建；标签：savings / lending / money-market / stablecoin / defi）
- **网络**：ETH（Ethereum）
- **支持币种**：USDC、USDT
- **金库 / 凭证代币**：spUSDC / spUSDT（详情页「金库」与「凭证代币」两处展示，可跳转区块浏览器）；金库管理员为 Spark（可跳转外链）
- **收益口径**：APY（非 APR；详情页显示 高 / 低 区间 + 走势图 + 收益表现 最近一天/一周/一月）
- **钱包支持**：HD 与 HW 钱包均支持认购/赎回签名（HW 走设备确认，冒烟覆盖即可）
- **入口路径**：DeFi → 赚币 → 选择币种（USDC / USDT）→ Spark 渠道（面包屑：DeFi › <币种> › Spark）

### 6.2 认购规则

| 项 | 规则 |
|---|------|
| 最小认购金额 | **按代币精度**（无固定金额门槛） |
| 最大认购金额 | **无上限**（仅受钱包余额限制） |
| 认购流程 | 两步：**1. 授权 → 2. 认购**（底部 Stepper） |
| 预估年收益 | `预估年收益 = APY × 认购金额`（同币种数量 + USD 估值） |
| 余额不足 | 显示「<币种> 不足？」引导 + 「交易」「购买」按钮 |

### 6.3 赎回规则（流动性四种处理 ⚠️ 与 Bitway 不同）

用户**不可选择**赎回方式，系统按赎回输入金额自动判定；**无提现选项弹窗、无手续费**。关于流动性共 **4 种处理**：

| 情形 | 触发条件 | 页面表现 | 结果 |
|------|---------|---------|------|
| 立即赎回 | 输入金额 ≤ 5M | **无任何提示**，可直接提交 | 立即到账 |
| 排队赎回 | 5M < 输入金额 ≤ 500M | 显示排队赎回提示「需要几分钟才能赎回到账」 | 几分钟后到账 |
| 流动性不足 | 池内可用流动性 < 赎回金额 | 前端**无预校验**；提交后**服务端直接返回报错提示** | 交易不成功 |
| 超出单笔上限 | 输入金额 > 500M（500,000,000） | **红色**最大限制提示，无法提交 | — |

- 阈值判定对用户透明：金额超过 5M 即自动走排队赎回，页面仅出现到账时间提示，**不出现**方式选择入口 / 提现选项弹窗 / 手续费信息
- **赎回无手续费**（已确认）：立即赎回与排队赎回到账金额均 = 赎回金额
- **5M 阈值为后台可配置参数**：测试时可由后台调小阈值，用小额真实提交验证排队赎回路径；生产默认 5,000,000
- 赎回金额范围：最小按代币精度，最大为全部持仓（100%）且**单笔 ≤ 500M**（> 500M 红色最大限制提示）

### 6.4 持仓规则
- 详情页顶部提供「持仓」入口；持仓列表按渠道分组显示 Spark 组
- 持仓行「管理」按钮 → 打开认购/赎回管理弹窗（含「历史记录」入口）

### 6.5 测试数据

**币种质押/赎回参数表**（按「质押/赎回金额参数化规则（通用）」代入用例）：

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
|------|---------|---------|-----------------|---------|---------|
| USDC | 按代币精度（无固定门槛） | 无上限（仅受余额限制） | 6 位 | 按代币精度 | 全部持仓且单笔 ≤ 500M（> 500M 红色最大限制提示）；单笔 > 5M 自动转排队赎回 |
| USDT | 按代币精度（无固定门槛） | 无上限（仅受余额限制） | 6 位 | 按代币精度 | 全部持仓且单笔 ≤ 500M（> 500M 红色最大限制提示）；单笔 > 5M 自动转排队赎回 |

**合约与观察地址**：

| 项 | 值 |
|---|---|
| USDC 合约地址（ETH） | 0x28b3a8fb53b741a8fd78c0fb9a6b2393d896a43d |
| USDC 观察地址 | 0x17170904077C84F26c190eC05fF414B7045F4652 |
| USDT 合约地址（ETH） | 0xe2e7a17dFf93280dec073C995595155283e3C372 |
| USDT 观察地址 | 0xAf70badbA460805943bE1587a730Fd9e3a6291fe |

> 观察地址仅用于只读验证（持仓展示、赎回阈值提示），不能提交交易；**观察地址已有 > 5M 持仓**，可覆盖 5M 阈值提示展示的只读验证。认购与赎回核心流程必须使用有 USDC/USDT 余额及 ETH gas 的 HD 钱包账户真实签名、广播并验证到账；排队赎回的真实提交通过**后台调小阈值参数**后用小额执行。

---

## 7. Morpho（Steakhouse / Gauntlet）

> 7.1–7.6 以 Steakhouse（Katana / vbUSDC）为主线描述，Gauntlet（Base / USDC）差异见 7.7。赚币列表代币卡片显示 APY、网络、渠道数。

### 7.1 渠道说明
- **协议名称**：Morpho（金库由 Steakhouse Financial 策展），渠道名 Morpho Steakhouse
- **网络**：Katana（evm--747474），原生 gas 为 ETH
- **支持币种**：vbUSDC（Vault Bridge USDC）
- **钱包支持**：HD 与 HW 钱包均支持认购 / 赎回 / 领取签名（HW 需固件支持 Katana 与 EIP-712 typed data）
- **入口路径**：DeFi → 赚币 → vbUSDC → Morpho Steakhouse（面包屑：DeFi › vbUSDC › Morpho Steakhouse）
- **APY 组成**：综合 APY = 原生 APY（vbUSDC）+ MORPHO 奖励 APY + KAT 奖励 APY − 业绩费；APY 弹窗四行分别展示，业绩费为负值扣减行
- **简介区「收益代币」**：标题下分别展示 vbUSDC、MORPHO、KAT 三项
- **源码锚点**：`earnUtils.ts` `getApproveSpenderAddress`（Permit → `MorphoKatanaBundlerContract`）、`useEarnPermitApprove.ts`、`ApproveBaseStake/index.tsx`（`usePermit2Approve`）、`ProtocolRewards.tsx`、`PortfolioTabContent.tsx`（`defi_claimable_protocol_rewards`）

### 7.2 认购规则（Permit 签名授权）

| 项 | 规则 |
|---|------|
| 最小认购金额 | 0.000001 vbUSDC（= 1 个精度单位） |
| 最大认购金额 | 无上限（仅受钱包余额限制） |
| 精度 | 6 位小数 |
| 授权方式 | **Permit 签名**（EIP-712 typed data，不上链、不耗 gas）。底部**单个按钮**（「授权并认购 N vbUSDC」类文案），点击 → 签名请求 → 签名后自动进入认购交易确认。**全程只有 1 笔链上交易**，需要 Permit 时显示「1. 授权（通过 Permit） → 2. 认购」步骤条，签名后第一步标记完成并进入认购步骤，历史记录无单独「授权」条目。已授权（命中缓存）时按钮直接显示「认购」 |
| Permit spender | 0x916aa175c36e845db45ff6ddb886ae437d403b61（Morpho GeneralAdapter on Katana）；App 校验 spender 不符直接报错 |
| Permit 缓存 | 24 小时，key = 账户 + 网络 + 代币 + 金额。同金额 24h 内按钮显示「认购」、点击不弹签名；改金额按钮回到「授权并认购」需重签；取消认购确认后按钮显示「认购」，再次点击直接进认购确认 |
| 预估年收益 | 固定三行（vbUSDC / MORPHO / KAT 各一行），各行 USD 之和 ≈ 综合 APY × 认购价值 |
| 未创建 Katana 地址 | 显示创建地址引导，不弹签名 |

> 与 Spark / Bitway 的「1. 授权 → 2. 认购」两笔交易模式**不同**，用例不得套用两步模板。

### 7.3 赎回规则
- 管理弹窗「赎回」tab → 输入金额 → 「赎回」→ 签名广播，立即到账，无提现选项弹窗、无手续费
- 最小按代币精度，最大为全部持仓
- vbUSDC 收益随本金一并结算；全额赎回后未领取的 MORPHO / KAT 仍可领取
- 流动性不足：前端无预校验，提交后服务端 / 链上报错

### 7.4 投资组合与累计收益
- 投资组合列：已认购 / 预计 24 小时收益 / 资产状态 / 可领取 / 管理
- **累计收益仅在投资组合展示**：预计 24 小时收益列第二行 = 累计收益数值 + 「累计收益」标签，币种 vbUSDC，数据来自 Morpho，**每 1 小时刷新一次**（间隔不足 1 小时数值不变不判为缺陷）；详情页持仓区与管理弹窗不展示
- 累计收益不含 MORPHO / KAT；准确性与 Morpho 官方站点同地址同金库 Earned 对比（容差 1 小时内增量）

### 7.5 协议奖励规则（MORPHO / KAT 各自独立领取）
- 两处展示：① 详情页「协议奖励」区块（每代币一行：图标 + 可领取数量 (USD) + 「领取」按钮 + 「未来可领取 X」；info icon 弹窗显示更新频率）② 投资组合分组下方「可领取协议奖励」区（各代币数量 + 「领取」按钮）
- 显示条件：任一代币 claimableNow 或 claimableNext > 0；claimableNow = 0 时按钮**置灰不隐藏**
- 领取按代币独立（`claimTokenAddress`），互不影响，不影响本金与累计收益
- MORPHO / KAT 为协议方额外发放的奖励，**协议方停发某奖励时该代币行不显示**（非缺陷）；协议方仍在发放（Morpho 官方站点可见）但 App 缺行才判缺陷。奖励代币 token 元数据已内置；缺元数据时该行整体不渲染

### 7.6 测试数据

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
|------|---------|---------|-----------------|---------|---------|
| vbUSDC | 0.000001 | 无上限 | 6 位 | 按代币精度 | 全部持仓 |

| 项 | 值 |
|---|---|
| vbUSDC 合约地址（Katana） | 0x203A662b0BD271A6ed5a60EdFbd04bFce608FD36 |
| vbUSDC 观察地址 | 0x92bAA173828d55B2F1ed611352Aa0627AB825178 |
| Permit spender | 0x916aa175c36e845db45ff6ddb886ae437d403b61 |

- 观察地址仅用于只读验证；认购 / 赎回 / 领取核心流程用有 vbUSDC 余额及 Katana gas 的 HD 钱包账户真实执行
- 用例：`docs/qa/testcases/cases/defi/2026-08-27_DeFi-Morpho-Steakhouse-stake.md`；需求：`docs/qa/requirements/DeFi-Morpho协议.md`

### 7.7 Gauntlet 渠道（Base / USDC）差异

与 Steakhouse 共用 7.2–7.5 全部规则（Permit 签名、24h 缓存、按钮文案、赎回、累计收益、奖励展示逻辑），差异仅以下几项：

| 项 | Steakhouse | Gauntlet |
|---|---|---|
| 网络 | Katana（gas ETH） | Base（gas ETH） |
| 币种 | vbUSDC | USDC |
| 金库管理员 | Steakhouse | Gauntlet |
| Permit spender | 0x916aa175c36e845db45ff6ddb886ae437d403b61 | 0xb98c948cfa24072e58935bc004a8a7b376ae746a（`MorphoBaseBundlerContract`） |
| 协议奖励代币 | MORPHO、KAT | **无**（已确认）；详情页「协议奖励」区块与投资组合「可领取协议奖励」区均不显示 |
| 凭证代币 | — | gtokenusdc（0xefa40c84f1f2335a8599dd7686a28d2b6263b6ef） |
| 综合 APY | 原生 + MORPHO + KAT − 业绩费 | 原生 − 业绩费 |
| 预估年收益 | 三行 | 仅 USDC 一行 |

**测试数据**：

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
|------|---------|---------|-----------------|---------|---------|
| USDC | 0.000001 | 无上限 | 6 位 | 按代币精度 | 全部持仓 |

| 项 | 值 |
|---|---|
| USDC 合约地址（Base） | 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913（源码 `BaseUSDC`） |
| 凭证代币 gtokenusdc 合约地址（Base） | 0xefa40c84f1f2335a8599dd7686a28d2b6263b6ef |
| USDC 观察地址 | 0x92bAA173828d55B2F1ed611352Aa0627AB825178 |

- 同一账户同时持有 Steakhouse 与 Gauntlet 时，投资组合按渠道独立分组，不合并
- 用例：`docs/qa/testcases/cases/defi/2026-08-28_DeFi-Morpho-Gauntlet-stake.md`

---

## 8. Unitas（BSC）规则

### 8.1 资产与金额

| 币种 | 质押最小 | 质押最大 | 质押精度（小数位） | 赎回最小 | 赎回最大 |
| --- | --- | --- | --- | --- | --- |
| USDT | 0.001 USDT | 待确认；不可超过可用余额 | 18 | 待确认 | 不超过可赎回持仓；额外协议上限待确认 |
| XAUt | 0.0001 XAUt | 待确认；不可超过可用余额 | 6 | 待确认 | 不超过可赎回持仓；额外协议上限待确认 |

- 仅本次 BSC 接入：USDT → sUSDu 持仓、XAUt → XGLD 持仓；USDu 为协议中间资产。合约表及样本见 `docs/qa/requirements/DeFi-Unitas协议.md`，不引用其他渠道同名代币地址。
- 最小数量按用户确认值，精度按主网 decimals；超精度可在输入时截断或拒绝，不把已静默修正的尾数作为交易失败。

### 8.2 认购与赎回

- 需授权时显示「授权并认购」，用户一次签名、一笔主动发送的授权交易后，协议自动认购，不再要求用户点击、签名第二笔独立认购。步骤提示必须表达自动认购，不沿用普通两笔交易流程。
- 足额授权时不重复授权；一次签名不作为每次操作必须新增签名的指标。协议自动发出的交易不计为第二笔用户交易。
- USDT/XAUt 赎回需要授权时显示「授权并赎回」，仅一次授权签名后由协议自动提交，无第二笔用户赎回签名；足额授权不重复授权。授权生效、赎回生效、到期可领及最终到账分开验证。
- USDT 再次赎回生效后，同一账户该冷却池内未领取总额重算 7 天，提交前提示等待期重置；原到期时间不再解锁这部分金额。XAUt 每笔分别等待 7 天，新增或领取一笔不重置其他记录。
- 计时从对应赎回的协议生效时间核对；预览、刷新、重入或授权拒签不改变旧计时。授权后处理结果未知先查原订单，不能因关闭弹窗或超时重复提交，也不能提前显示新等待期已生效。
- 不要求凭证份额与底层资产 1:1；不固定动态汇率、收益率或手续费。不从官网历史不同链领取路径套用规则。

- USDT 到期领取 USDu 后由后台换回 USDT；按领取页完成所需签名，不将认购/赎回一次授权签名口径套到领取。
- 黄金赎回授权资产为 XGLD；USDT 赎回按当前金库配置核对授权资产与对象。两者均检查未授权、额度不足、足额及拒签分支。
- 换回过程中关闭弹窗不取消后台处理；失败可重试但不重复领取已到账的 USDu。处理中、失败与最终到账分别验证。

### 8.3 测试数据与交付

- USDT/XAUt 等价流程参数化，各执行最小认购、Max、赎回与到期领取；计时差异独立分支，HD 与 HW 钱包分组，交易使用有余额及 BNB gas 的自有钱包真实执行。
- 公开观察样本只读，不用于签名。区块 132911432 的 sUSDu/XGLD 持仓及黄金等待期样本见需求文档；到期领取需另准备自有钱包数据。
- 本次实现依据为未合并的 PR #14538（release/v6.7.0，35178b02514a97cd75782875688a32d18d76a6de）；旧 PR #14174 基线仅追溯，不当作本轮最新实现。计时预期来自用户确认，不以客户端提示自证协议执行。OK-61790 / OK-66887 为来源任务，不作为 Test 写入目标。
- 手动用例：`docs/qa/testcases/cases/defi/2026-11-11_DeFi-Unitas-认购赎回.md`。默认不生成可复制 HTML；用户确认并提供有效 Test 目标后，直接由 Markdown 同步 Jira。

---

## 9. ether.fi Liquid（Ethereum）规则

### 9.1 接入与资产

1. 三个金库：Liquid ETH接收ETH/WETH/eETH/weETH/stETH，取回weETH；Liquid USD接收USDC/USDT，取回USDC或USDT；Liquid BTC接收WBTC/cbBTC/eBTC，取回eBTC。只覆盖Ethereum主网，不因官网还有Optimism就扩大接入。
2. 份额为liquidETH/liquidUSD/liquidBTC，精度18/6/8；非rebase，收益反映在份额价值，不要求凭证与输入/输出数量1:1。
3. 合约角色、9个ERC20精度、13个协议合约及公开地址快照统一见 `docs/qa/requirements/DeFi-EtherFi-Liquid金库.md`。观察地址只读，真实签名/广播使用有资产和ETH gas的自有HD/HW钱包。

### 9.2 认购、授权与恢复

1. ETH经WETH包装再授权LiquidRefer、存入；零WETH/零授权时覆盖三笔交易，足额授权不重复。其他ERC20使用普通链上授权，额度不足时授权LiquidRefer、足额时跳过重复授权，不把全部代币写成一次签名。
2. 包装后取消保留WETH，授权后取消保留已生效授权；恢复只继续未完成步骤。授权后、存入确认页打开前的重新报价或估费失败，确认存入未广播时，退出重进应能重新发起并获取当前报价及费用，不被残留恢复任务阻塞；已完成的包装及足额授权不重复执行。广播未知先查原交易，不按未广播清理或立即重发，不把超时显示为确定失败或已到账。重启恢复能力未实测，不声称已有完整自动恢复。
3. 资金及报价按账户、网络、代币、金库、金额归属；切换后旧报价和回调不能提交到新账户。份额按执行时兑换率、溢价和已确认的最低份额保护核对，不强求与旧预览完全相等。USDT当前存入溢价10bps仅为快照事实，执行时复核，不永久写死管理费或收益率。

### 9.3 赎回与金额边界

1. 按份额输入，Max仅可赎回份额，不把底层余额当份额。ETH/BTC不按存入币种原路返回；USD选择输出后重新核对数量、精度、授权及估值。切换取回币种或切回原币种均需本次有效报价；请求中或失败后不可恢复旧报价为可提交结果，失败后结束加载，迟到响应不覆盖当前选择。赎回数量按本笔申请的兑换率及折价核对。
2. 只有排队赎回；结算自动到账无需Claim。到账预估按“金库＋链＋取回代币＋赎回方式”分别核实，切换代币后时间与说明随当前选择刷新；不得把帮助中心金库汇总“最长约3天”固化为所有币种统一预期。官方来源不一致时保留来源和查询时间，具体值待确认。链上最早成熟1小时、请求有效期下限3天与预估到账分别核对，不能相互替代；以上配置仅为固定区块快照。官方时长页分别列BTC Yield（Liquid BTC）预估最长3天、eBTC本体预估最长14天；本期是liquidBTC份额取回eBTC，到达eBTC即结束本段，不能套用eBTC本体的二次退出时长或声称已取回原生BTC。
3. 每笔请求分别取消，取消退回份额，不能退错为底层资产或取消其他请求。已结算不能再次取消；过期请求仍应能按有效记录取消回收份额。
4. liquidUSD旧队列额度非零时先撤销，确认清零再继续；取消或未知结果不提前解锁后续步骤。只撤销已有旧额度，不用旧队列生成新的授权样本。
5. 2026-11-16 用户确认 Liquid ETH 最小认购 0.000000000000000003 eETH/weETH/WETH/stETH/ETH，Liquid BTC 最小认购 0.00000003 cbBTC/WBTC/eBTC；分别为各输入资产 3 个最小精度单位，不是份额数量。Liquid USD 最小认购 0.000003 USDC/USDT。2026-11-17 用户确认当前暂无额外容量限制，质押、赎回上限为当前账户对应Max。赎回最小值按份额代币一个最小精度单位：liquidETH 0.000000000000000001、liquidUSD 0.000001、liquidBTC 0.00000001，不沿用认购最低量。已知门槛覆盖低一个精度单位、等值、高一个精度单位；不能把代币精度当最小产品金额，也不能以PR/接口返回自证额外门槛正确。零、空值、份额舍入为0、余额超限和gas不足不能广播；质押Max使用所选资产可用余额，ETH须预留包装/授权/存入所需手续费，ERC20另备ETH gas；赎回Max为可赎回份额，ETH gas另付，不从份额扣除。

| 金库 | 存入资产精度 | 质押赎回最小值 | 质押赎回最大值 | 赎回时间 |
| --- | --- | --- | --- | --- |
| Liquid ETH | ETH/WETH/eETH/weETH/stETH：18位 | 1. 质押：0.000000000000000003（存入资产）<br>2. 赎回：0.000000000000000001 liquidETH（18位份额） | 1. 质押：当前账户所选资产Max<br>2. 赎回：当前可赎回liquidETH份额Max | 取回weETH；预估最长约3天，非保证期限 |
| Liquid USD | USDC/USDT：6位 | 1. 质押：0.000003（存入资产）<br>2. 赎回：0.000001 liquidUSD（6位份额） | 1. 质押：当前账户所选资产Max<br>2. 赎回：当前可赎回liquidUSD份额Max | 取回USDC或USDT；当前均预估最长约3天，按所选资产复核 |
| Liquid BTC | WBTC/cbBTC/eBTC：8位 | 1. 质押：0.00000003（存入资产）<br>2. 赎回：0.00000001 liquidBTC（8位份额） | 1. 质押：当前账户所选资产Max<br>2. 赎回：当前可赎回liquidBTC份额Max | 取回eBTC；预估最长约3天，不含eBTC本体二次退出 |

### 9.4 来源与执行

2026-11-14用户确认范围与特殊流程，并要求以官方资料校验PR。固定PR #14333提交cdd304038081b1789f3dfa74bf963aaf40d75015；链上快照26410726。完整对比与数据见需求文档。本轮只维护手动用例，默认不生成可复制HTML；API/UI脚本及真实交易未执行，不能宣称实机通过。本批用户指定Test OK-23865，保留原标题，仅同步description并回读核验；不覆盖OK-64586需求任务。其他无Test映射的用例仍先询问。

---

## 10. Wallet DeFi 持仓接口

[钱包首页的支持链和持仓查询](../requirements/Wallet-DeFi持仓查询.md)使用 Wallet 服务。Earn 的 `API-DEFI-001` 至 `004` 核对收益目录、协议、收益历史与常见问题，不能证明钱包持仓可用。

| 适用条件 | 处理规则 | 例外情况 |
| --- | --- | --- |
| 支持目录 `API-DEFI-005` | 校验 `GET /wallet/v1/portfolio/chains` 结构与唯一性，再按[支持链范围](../requirements/Wallet-DeFi持仓查询.md#接口和样本)与已核实样本逐项比较，报告新增或移除 | 已下架的 B² Mainnet（`evm--223`）即使仍在目录，也不发单链或批量查询。保留 031 空位。其余网络按持仓目录独立核对 |
| 单链及所有网络持仓 | 通过只读 `POST /wallet/v1/portfolio/positions` 逐链核验，再按同账户同地址分组，将网络 ID 按字符串排序，每批最多 10 链，包含尾批 | 若提供 `meta.queriedNetworkIds`，请求网络既不在其中也无对应持仓分组，报告漏查编号。兼容未提供该字段的旧响应 |
| 正常返回 | 校验地址、网络、协议、资产、负债、奖励及跨链汇总，按 `source.provider` 统计 DeBank 明细，标注缓存情况 | 结构、覆盖范围与汇总通过后，空仓或仅有其他来源时跳过 DeBank 明细。普通查询可命中缓存，主动刷新只有缓存时跳过实时性检查 |
| 奖励单价 `rewards[].price` | 数量与估值都合法，且估值非零或数量为零时，允许省略单价 | 数量非零且估值为零时不可省略。显式 null、字符串、非有限数值均失败。资产和负债仍要求数值单价，不能套用 Wallet 代币 `"--"` |
| DNS、连接中断、30 秒超时、HTTP 401/403/429 或业务限频 20344 | 阻塞并暂停本轮同一主机，不重发。未发请求单列，其他服务可继续 | 不套用 Wallet 账户单链超时健康检查 |
| HTTP 5xx、其他非成功业务码、内层查询失败、降级或明确上游网络告警 | 判失败并保留原始请求的脱敏证据 | 不用其他网络成功、客户端拆批或逐链回退结果覆盖故障 |

---

## 📝 规则维护指南

### 如何添加新渠道规则

1. **收集规则信息**：
   - 渠道支持的链
   - Supply、Borrow、Withdraw、Repay 功能规则
   - Health Factor 计算规则
   - Cap 判断规则
   - 平台差异
   - 其他特殊规则

2. **格式要求**：
   - 先核对已有协议及别名，仅对新渠道新增章节，保留已有编号
   - 使用清晰的标题和子标题
   - 使用表格展示对比信息
   - 使用代码块展示示例
   - 标注支持/不支持状态（✅/❌）

3. **更新渠道支持表**：
   - 在文档开头的"渠道与链支持"表格中添加新渠道信息

4. **验证规则**：
   - 规则必须经过实际测试验证
   - 如有疑问，标注"待验证"或"需确认"

### 如何更新现有规则

[按业务合并和更新规则](qa-workflow-rules.md#用户纠正自动沉淀机制强制)。协议、接口或字段变化归入原渠道对应操作。钱包 DeFi 的持仓来源与网络覆盖统一维护在 §10。

---

## 📅 变更记录

### 2026-12-16
- 区分 Kamino 借贷目录、Earn 与钱包持仓查询，统一分批、空仓及奖励单价判定。

### 2026-12-15
- 增加钱包 DeFi 持仓接口检查，覆盖全部支持网络及客户端分批，区分传输故障、服务降级、漏链和空仓。按用户确认兼容有有效估值的奖励缺少单价。

### 2026-12-14
- 通用认购模板按资产步长选值，分开验证精度处理与最低金额限制。
- 按现有 Pendle 需求校正 §2.12 上限的等号归属，明确折算与观察阶段。

### 2026-11-17
- 按已确认预期补入授权后发送前报价/估费失败重进，以及取回币种切换、切回后新报价失败的回归场景；区分确定未广播与广播未知，仅当前有效报价可提交。38条用例已同步OK-23865并回读核对，原标题保留。
- 用户确认 ether.fi 删除不适用的消息签名授权场景，仅保留普通链上授权；金库测试数据合为五列，观察地址独立，最大值按账户Max且暂无额外容量限制，ETH须预留手续费。同步维护 §9、需求及 OK-23865 用例，标题不改。

### 2026-11-16
- 补入用户确认的 ether.fi Liquid ETH / USD / BTC 最小认购量及相邻精度边界；覆盖全部十种输入资产，赎回最小值按各份额代币一个精度单位；额外认购上限保留待确认。

### 2026-11-14
- 更新 Unitas：USDT/XAUt 赎回一次授权后自动提交；USDT 追加重置未领取总额 7 天，XAUt 逐笔独立计时；补取消、处理中及 HW 分支，核对 PR #14538。
- 新增ether.fi Liquid三个金库、授权/包装/份额赎回/取消、官方与链上时限区分和边界，固定上下限未知不虚构。用户纠正后改为分取回代币核对到账预估，汇总3天不作为统一验收值。


### 2026-11-11

- 新增 Unitas BSC 规则、USDT / XAUt 最小认购量、用户一次签名认购口径、7 天赎回及已核验数据。
- 用户确认 Morpho Permit 改为显示授权与认购两步进度，Steakhouse / Gauntlet 共用；保留单个操作按钮与一笔链上认购交易，不新增授权交易或授权 gas。

### 2026-09-01
- **确认** 产品确认剩余 3 条源码推导项（可借资产缺数据不隐藏 / 抵押开关轮询刷新 5/8 次 / 详情页 Deep link）为真实行为，并入 3.2 速查表；用例文档「代码推导场景」章节移除，3 条场景并入第 3 / 4 / 9 章；3.3 待确认项清空

### 2026-08-31
- **新增** 第 3 章 Aave 借贷市场规则（Aave Core = Ethereum / Aave Base = Base 双市场、E-Mode、抵押开关、偿还方式），渠道表 Aave 行更新为已记录；配套需求文档 `DeFi-Aave协议.md` 与用例文档首版
- **确认** 产品确认 4 条代码推导规则（偿还仅钱包余额 / E-Mode 仅 Aave / 抵押开关语义 / E-Mode 不限制类别外抵押），健康系数警告阈值沿用 Kamino `1.50`（< 1.50 警示 + 风险确认弹窗）；已并入 3.2 速查表与用例正式章节

### 2026-07-23
- **更新** 6.3 / 6.5 Spark 赎回规则扩展为**流动性四种处理**：① ≤ 5M 无提示直接提交（立即到账）② 5M < 金额 ≤ 500M 自动排队 + 排队提示「需要几分钟才能赎回到账」③ 流动性不足前端不预校验、提交后服务端直接返回报错提示 ④ 单笔 > 500M 红色最大限制提示无法提交（新增单笔赎回上限 500M；用例文档第 6 章同步改为流动性四种处理并新增 500M 边界与服务端报错场景）

### 2026-07-22
- **修正** 5.3 / 5.5 Bitway 赎回最小金额：**0.00000001（1e-8，USDT 与 U 两币种相同）**，低于最小值无法发起赎回（此前误记为按代币精度 1e-18 无固定门槛；用例文档赎回边界场景同步修正）
- **补充** 5.4 Bitway 累计收益同步规则：约 1 小时同步一次（非实时），可与第三方协议侧同持仓收益数据对比确认（用例文档新增第三方对比场景）

### 2026-07-20
- **补充** 5.3 Bitway 排队赎回中状态规则：持仓行「赎回中」数量 + info icon（不计入已激活）、明细弹层逐笔显示金额与剩余天数、多笔独立排队各自 7 天倒计时、赎回中总额 = 明细之和、到期需手动领取且领取时收益随赎回一并结算
- **补充** 5.4 Bitway 认购成功后立即激活（已激活数量随认购立即增加，无等待期）
- **补充** 6.3 Spark 已确认项：赎回无手续费；5M 排队阈值为后台可配置参数（测试可调小后用小额真实提交排队路径）；观察地址已有 > 5M 持仓可作阈值提示只读验证
- **补充** 5.1 / 6.1 钱包支持：Bitway 与 Spark 均支持 HW 钱包认购/赎回签名；两份用例文档各新增「HW 钱包签名冒烟」章节（认购签名 P0 + 赎回签名 P1 + 设备拒绝 P1）
- **新增** 第 6 章 Spark（简单赚币 - Savings）规则：ETH 网络 USDC/USDT 双币种、最小认购按代币精度（质押精度两币种均为 6 位小数）、无上限、授权→认购两步流程、赎回按 5M 阈值系统自动判定（≤ 5M 立即赎回无提示，> 5M 自动排队赎回并提示「需要几分钟才能赎回到账」，无提现选项弹窗、无手续费）、参数表与测试地址
- **新增** 需求文档 `docs/qa/requirements/DeFi-Spark协议.md`、用例文档 `2026-07-20_DeFi-Spark-认购赎回.md`
- **新增** 核心规则速查「账户类型使用规则（通用）」：观察地址仅用于仓位/展示类只读验证（含赎回流动性提示），不能提交交易；质押/赎回核心流程必须写明用有余额的 HD 钱包账户真实签名、广播并验证到账
- **新增** 核心规则速查「质押/赎回金额参数化规则（通用）」：不同币种以 `币种A/币种B` 代入用例，不复制用例；每渠道必须登记参数表（质押最小/最大/精度、赎回最小/最大）；附各维度边界断言口径
- **新增** 5.5 Bitway 币种质押/赎回参数表（USDT / U 各一行；质押精度两币种均为 18 位小数；赎回最小按代币精度 1e-18 无固定门槛，赎回最大为当前持仓可 100% 全部赎回）
- **新增** 第 5 章 Bitway（简单赚币 - Absolute Return）规则：BSC 网络 U/USDT 双币种、最小认购 10 无上限、授权→认购两步流程、排队提现约 7 天免手续费、立即提现 0.5% 手续费 + 闪电兑换池流动性限制、奖励随赎回一并结算、测试合约与观察地址
- **新增** 需求文档 `docs/qa/requirements/DeFi-Bitway协议.md`
- **新增** 用例文档 `2026-07-20_DeFi-Bitway-认购赎回.md`
- **更新** 渠道支持表：新增 Bitway

### 2026-05-22
- **新增** 3.5 Native（自管 Vault 收益协议）章节：Vault 与 stake-token 对应、Stake (`normal` / `wrap`)、Withdraw (`instant` / `queued` / `cancel`)、Cancel Withdrawal、Claim (`normal` / `airdrop`)、Positions 多状态展示、APY 与详情页、后端契约速查
- **新增** 用例文档 `2026-05-22_DeFi-Native-stake.md`
- **新增** 需求文档 `docs/qa/requirements/DeFi-Native协议.md`
- **依据**：PR [#11717](https://github.com/OneKeyHQ/app-monorepo/pull/11717)（OK-54973，`release/v6.3.0`）

### 2026-05-13
- **新增** 第 4 章 Lista（简单赚币 - Pangolins 金库管理）规则：APY 三段构成、预估年收益双代币公式、业绩费仅收利润、历史记录 60 秒轮询、详情页常见问题 5 条
- **新增** 用例文档 `2026-05-13_DeFi-Lista-USDT-质押赎回.md`
- **新增** 桌面端脚本 `src/tests/desktop/defi/lista-usdt.test.mjs`（6 个 case：导航/APY展示、常见问题、年收益公式、质押、历史记录、赎回）

### 2026-04-01
- **新增** 2.15 Pendle 接口测试数据约定：`vault` 合约地址在 API / Apifox 用例中须全小写；**仅 Pendle** Earn 相关接口适用，其他 DeFi 渠道不适用
- **补充** 2.15：Apifox 下用集合变量 `{{pendle_vault_*}}` 引用小写地址，避免客户端对裸地址做 EIP-55 改写

### 2026-03-24
- **补充** 1.4.2 Kamino `With Collateral` Stepper 规则：需要额外支付 SOL 费用时显示 Stepper，流程为 `Refundable setup fee` → `Repay`；不需要额外支付 SOL 费用时隐藏 Stepper，保持原单步流程
- **补充** 1.5.2 按钮状态规则：`With Collateral` 且需要额外支付 SOL 费用时，主按钮先显示 `Setup`，完成后显示 `Repay`
- **补充** 1.7 Repay 流程：增加 Stepper 显示/隐藏分支与 `Setup` → `Repay` 两步切换

### 2026-03-10
- **补充** 2.12 Swap 法币价值边界：最大法币价值 $10,000,000、最小法币价值 $0.01，超出或低于时需提示或禁用
- **补充** 2.13 Ethena 解质押投资组合展示：Unstaking via Ethena 分组、解质押金额与法币价值、Popover 展示总金额与倒计时天数及提示文案

### 2026-03-05
- **补充** 2.11 Pendle 观察地址与测试数据：到期地址 2 个、当前持仓地址 2 个，用于持仓/到期测试
- **补充** 2.14 购买/售出金额与授权：主币不需 Approve、代币需先 Approve；不同代币 decimals、最大值（Max/预留 Gas）、最小值（精度与协议最小量）须覆盖测试

### 2026-03-03
- 新增 Pendle（固定收益协议）规则章节：首页固定 APY 列与筛选、交易币种与网络/到期、代币详情与收益图表、购买/提前出售与 Swap、OneKey 手续费、滑点与 MEV、投资组合与仓位管理、边界与状态、询价与刷新机制
- 文档标题调整为「DeFi 协议测试规则文档」；渠道支持表增加 Pendle
- **补充** OneKey 手续费双渠道规则：到期收益 > 手续费走 OneKey Swap 并收取，否则走 Pendle Swap 且手续费为 0；补充公式（到期收益、佣金、约束）、动态费率与币种、已到期不返回 onekey fee；补充 2.9 询价与刷新机制（输入金额实时询价、刷新按钮 5 秒后再刷新、自动轮询 15 秒、手动刷新后 5 秒内不可再次触发）
- **补充** 2.10 PT-sUSDe 兑换 USDe（ETH 主网）：默认 Ethena 解质押（约 7 天提现、最优汇率），可切换 Swap 渠道（立即到账、汇率有损耗）；Ethena 为三步（授权→兑换→解质押），立即兑换为两步（授权→兑换）

### 2026-01-07
- 初始版本
- 添加 Kamino（Solana 链）DeFi 借贷协议核心测试规则：Supply、Borrow、Withdraw、Repay 功能规则
- 添加 Health Factor 显示规则、Cap 判断规则、按钮状态规则、警告 Banner 规则
- 添加交互流程测试规则和计算公式
- 明确 Kamino 仅在 Solana 链上支持
- 2026-08-28：产品确认 7.7 Gauntlet：无协议奖励代币；USDC 代币地址为源码 `BaseUSDC` 0x8335…2913，0xefa4…b6ef 为凭证代币 gtokenusdc 地址
- 2026-08-28：**新增** 7.7 Gauntlet 渠道（Base / USDC）差异：spender 0xb98c…746a、无固定协议奖励代币、测试数据；渠道支持表加 Morpho Gauntlet 行
- 2026-08-28：产品确认回填 第 7 章：综合 APY 扣业绩费（弹窗四行）、收益代币标题下分列三项、预估年收益固定三行、累计收益 1 小时刷新、已授权按钮显示「认购」、未创建地址显示创建引导、协议方停发奖励则该代币行不显示
- 2026-08-28：**新增** 第 7 章 Morpho Steakhouse（Katana / vbUSDC）规则：Permit 签名授权（单按钮、1 笔链上交易、24h 缓存、spender 0x916a…3b61）、赎回立即到账、累计收益仅投资组合展示（Morpho 数据源）、协议奖励 MORPHO / KAT 两处展示 + 各自独立领取 + claimableNext、测试数据与参数表
