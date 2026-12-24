# Wallet - 从交易所接收

> 模块：Wallet
> App 版本：
> 测试端：全端（iOS / Android / Desktop / Extension）

---

## 1. 需求背景

在接收页面新增「从交易所接收」功能，支持用户从 Binance、OKX、Coinbase 等主流交易所直接提取加密资产到 OneKey 钱包。

---

## 2. 功能描述

### 2.1 入口

- 接收页面直接显示「从交易所接收」区域，交易所列表默认展开可见（Binance、OKX、Coinbase），无需点击展开
- 「从交易所接收」区域底部新增「其他交易所」入口（v2.1）：
  - 文案：`其他交易所`，前置图标使用通用「交易所/银行」图标
  - 用于覆盖未在内置列表中的交易所场景

### 2.2 Binance（币安）流程

Binance 使用独立的 BinanceConnect 流程，跳过 OKX / Coinbase 的 `ExchangeOpenRedirect`。

- **入口**。移动端已安装 Binance 时进入选币，未检测到时打开帮助页。Desktop / Extension 无需安装 Binance。Web DApp 模式不走预下单。
- **选币与选链**。单网络直接选择当前网络可提现的代币。所有网络模式的[手工用例 §2.1](../testcases/cases/wallet/2026-03-10_Wallet-从交易所接收.md#21-所有网络模式先选网络再选代币)要求先选网络再选币，[应用实现](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/kit/src/views/Receive/pages/ReceiveSelector.tsx#L375-L444)先选币，再按聚合成员决定是否选网络。**验收顺序待产品确认**，保留原用例，不据实现判通过。分支与验证范围见[钱包规则 §7.2](../rules/wallet-rules.md#72-binance-流程规则)。
- **预下单**。以实际网络、目标账户的完整接收地址和币种申请预订单。无地址时不发起请求。回传地址缺失或不匹配时停止，不打开外部页面。
- **提币与反馈**。在 Binance 提币页核对带入的币种和网络。用户输入金额并完成提币后，插件端和桌面端展示充值结果页，移动端自动返回 OneKey。提币完成页的返回操作应回到 OneKey。

### 2.3 OKX 流程（v2 - 含 ExchangeOpenRedirect）

**非硬件钱包流程**：
1. 点击 OKX 图标
2. 选择代币
3. 获取地址后直接跳转至 ExchangeOpenRedirect 页面（不经过 ReceiveToken）
4. ExchangeOpenRedirect 页面显示交易所 Logo、缩略地址、3s 倒计时
5. 倒计时结束后自动打开 OKX App 并关闭弹窗
6. 用户也可在倒计时期间点击底部按钮手动打开

**硬件钱包流程**：
1. 点击 OKX 图标
2. 选择代币 → 进入 ReceiveToken 页面（QR + 设备验证）
3. 在硬件钱包上确认地址
4. 确认后自动跳转至 ExchangeOpenRedirect 页面
5. 倒计时后自动打开 OKX App 并关闭弹窗

**未安装 OKX App**：跳转至浏览器帮助中心对应文章页面

### 2.4 Coinbase 流程（v2 - 含 ExchangeOpenRedirect）

**非硬件钱包流程**：
1. 点击 Coinbase 图标
2. 选择代币
3. 获取地址后直接跳转至 ExchangeOpenRedirect 页面（不经过 ReceiveToken）
4. ExchangeOpenRedirect 页面显示交易所 Logo、缩略地址、3s 倒计时
5. 倒计时结束后自动打开 Coinbase App 并关闭弹窗

**硬件钱包流程**：
1. 点击 Coinbase 图标
2. 选择代币 → 进入 ReceiveToken 页面（QR + 设备验证）
3. 在硬件钱包上确认地址
4. 确认后自动跳转至 ExchangeOpenRedirect 页面
5. 倒计时后自动打开 Coinbase App 并关闭弹窗

**未安装 Coinbase App**：跳转至浏览器帮助中心对应文章页面

### 2.5 ExchangeOpenRedirect 页面（新增）

移动端专属的跳转中间页，页面内容：
- 显示交易所 Logo
- 显示 "已复制地址 '0x1234...abcd'"（含缩略地址，方便用户确认）
- 显示倒计时 "正在打开 OKX，还有 3 秒..."（带 Spinner 动画）
- 底部按钮 "Open OKX"（secondary 样式），供用户手动触发
- 倒计时结束后自动打开交易所 App 并关闭弹窗
- 地址在页面加载时自动复制到剪贴板（不显示 Toast，因为页面已有文字提示）

### 2.6 「其他交易所」入口（v2.1 新增）

- 位置：「从交易所接收」区域最底部
- 点击后行为与「从其他钱包接收」一致

### 2.7 通用规则

- 移动端未检测到对应交易所 App 时打开帮助中心
- 硬件钱包需先在设备上确认后才显示地址
- 「其他交易所」入口复用「从其他钱包接收」的接收能力，不引入新流程

---

## 3. 业务规则

| 规则项 | 规则描述 |
|-------|---------|
| 入口展示 | 交易所列表默认展开可见，无需点击展开 |
| 其他交易所入口 | 按 §2.6 展示钱包接收地址，不查询 Binance 支持资产、不进入 ExchangeOpenRedirect、不打开外部 App |
| Binance | 按 §2.2 核对平台入口、可提现资产及最终网络、预订单和提币反馈 |
| 应用检测 | 移动端按安装状态分流，未安装时见 §2.7 |
| 硬件钱包 | 涉及地址展示时需先在硬件设备上确认 |
| 地址复制 | ExchangeOpenRedirect 页面加载时自动复制到剪贴板（不显示 Toast） |
| ExchangeOpenRedirect | 移动端跳转中间页：Logo + 缩略地址 + 3s 倒计时 + 手动按钮 |
| OKX / Coinbase 非硬件钱包流程 | ReceiveSelector → 选择代币 → 获取地址 → ExchangeOpenRedirect → 打开交易所 |
| OKX / Coinbase 硬件钱包流程 | ReceiveSelector → 选择代币 → ReceiveToken（验证） → ExchangeOpenRedirect → 打开交易所 |

---

## 4. 已知风险

- Binance 支持资产查询失败、无可提现成员或预订单回传地址不符时的提示和停止行为
- 交易所 App 检测在不同平台（iOS / Android / Desktop / Extension）的行为差异
- 硬件钱包确认超时场景
- 帮助中心文章链接失效
- ExchangeOpenRedirect 倒计时期间 App 切到后台再回来的行为
- 剪贴板自动复制在不同系统版本上的权限兼容性
- 倒计时结束时交易所 App 无法打开的兜底处理

---

## 5. 关联资源

- [Binance 入口分流](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/kit/src/views/Receive/pages/ReceiveSelector.tsx#L472-L540) · [支持资产查询和预下单](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/kit-bg/src/services/ServiceToken.ts#L2474-L2506) · [代币过滤](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/kit/src/components/TokenListView/index.tsx#L570-L589)
- [聚合选链](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/kit/src/views/AssetSelector/pages/TokenSelector.tsx#L921-L999) · [唯一正估值判断](https://github.com/OneKeyHQ/app-monorepo/blob/30db31f869760645c51a2da999fecca07f0e9f8f/packages/shared/src/utils/tokenUtils.ts#L1827-L1856)

---

## 6. 变更记录

| 日期 | 版本 | 变更内容 |
|------|------|---------|
| 2026-02-27 | v1.0 | 初始版本，新增从交易所接收功能（Binance API、OKX、Coinbase） |
| 2026-03-10 | v2.0 | 1. 接收页面交易所列表默认展开可见（移除展开/收起交互）<br>2. 新增 ExchangeOpenRedirect 中间页（移动端）<br>3. OKX/Coinbase 流程改为 ExchangeOpenRedirect 跳转<br>4. Coinbase 支持跳转打开 App（此前仅跳帮助中心）<br>5. 非硬件钱包跳过 ReceiveToken 直接进入 ExchangeOpenRedirect<br>6. Binance 流程不受影响 |
| 2026-04-27 | v2.1 | 「从交易所接收」区域底部新增「其他交易所」入口；点击行为复用「从其他钱包接收」（展示钱包接收地址），不走交易所跳转流程 |
| 2026-12-23 | 需求复核 | 补充 Binance 入口、预下单与回传地址校验，保留所有网络模式的选币顺序分歧。 |
