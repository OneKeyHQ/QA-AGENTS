# Transfer - 闪电网络 - 转账/dApp-HW钱包

> 规则文档：`docs/qa/rules/transfer-chain-rules.md` §「Lightning Network (BTC)」
> 需求文档：`docs/qa/requirements/Wallet-闪电网络.md`
> 测试端：支持托管闪电账户并可连接对应硬件的 Desktop / Mobile / Extension / Web
> 不支持功能：❌ 代币转账（闪电网络无代币概念，仅主币 sats）
> HW 型号：Mini / Classic / Classic 1S / Touch / Pro（所有型号需回归测试）
> 边界：接收、连接授权、Withdraw、账户与 App UI 见 HD 用例，不在本文件覆盖

---

## 前置条件与测试数据

1. 已连接 HW 钱包，闪电账户 1 / 2 创建并完成通道建立；账户 1 有足够 sats 余额（含通道储备）
2. 使用托管闪电账户，准备有效且未支付的 1 sat 固定金额发票和开放金额发票。两组独立设置余额。
3. 闪电网络地址：`shortmen02@walletofsatoshi.com`、LNURL `lnurl1dp68gurn8ghj7ampd3kx2ar0veekzar0wd5xjtnrdakj7tnhv4kxctttdehhwm30d3h82unvwqhhx6r0wf6x6etwxqeq3p2554`
4. dApp：LNBlackjack（`https://www.lnblackjack.com`）、LNMarkets（`https://lnmarkets.com/en/`）

### HW 签名屏核对

| 型号 | 发送 / Deposit 签名屏字段 | LNURL 授权签名屏字段 |
| --- | --- | --- |
| Mini | 1. 发送方地址<br>2. 消息内容（创建时间 / 过期时间 / 发票码 / 发票描述） | 1. 标题 = `LNURL 授权`<br>2. 域名<br>3. 展示数据（k1 / action / host） |
| Classic / Classic 1S | 1. 标题 = `签署 Bitcoin 消息`<br>2. 发送方地址<br>3. 消息内容（创建时间 / 过期时间 / 发票码 / 发票描述） | 1. 标题 = `批准 LNURL 授权`<br>2. 域名<br>3. 展示数据（k1 / action / host） |
| Touch / Pro | 1. 标题 = `签署 Bitcoin 消息`<br>2. 消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）<br>3. 发送方地址 | 1. 展示消息数据（k1 / action / host）<br>2. 域名 |

---

## 1. 参数化发送（发票 / LN Address / LNURL）

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 指定金额发票 · 1 sat，余额至少 11 sats | 1. 粘贴 1 sat 指定金额发票 → 点击确认<br>2. 逐项核对设备字段，一致后确认签名 | 1. 确认页金额为 **1 sat**，不可编辑<br>2. HW 显示 **发送方地址** 及 **消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）**，与本次发票一致；Classic / Classic 1S / Touch / Pro 另显示标题 **签署 Bitcoin 消息**<br>3. 确认后收款方收到本笔金额，付款方扣除本笔金额和实际网络费 |
| ❗️❗️P0❗️❗️ | 未指定金额发票 · Max，余额 20,200 sats | 1. 粘贴未指定金额发票 → 点「最大值」→ 点击确认<br>2. 逐项核对设备字段，一致后确认签名 | 1. 确认页金额为 **20,000 sats**<br>2. HW 显示 **发送方地址** 及 **消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）**，与本次发票一致；Classic / Classic 1S / Touch / Pro 另显示标题 **签署 Bitcoin 消息**<br>3. 确认后收款方收到本笔金额，付款方扣除本笔金额和实际网络费 |
| ❗️❗️P0❗️❗️ | 1. LN Address · 中间值<br>2. `shortmen02@walletofsatoshi.com` | 1. 粘贴地址 → 输入中间值金额 →（可选填描述 ≤ 40 字符）→ 点击确认<br>2. 逐项核对设备字段，一致后确认签名 | 1. 接收方 = LN Address；发票描述 = 填写内容（若有）<br>2. HW 显示 **发送方地址** 及 **消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）**，与本次发票一致；Classic / Classic 1S / Touch / Pro 另显示标题 **签署 Bitcoin 消息**<br>3. 确认后收款方收到本笔金额，付款方扣除本笔金额和实际网络费 |
| ❗️❗️P0❗️❗️ | 1. LNURL · 中间值<br>2. `lnurl1dp68gurn8ghj7ampd3kx2ar0veekzar0wd5xjtnrdakj7tnhv4kxctttdehhwm30d3h82unvwqhhx6r0wf6x6etwxqeq3p2554` | 1. 粘贴地址 → 输入金额 → 点击确认<br>2. 逐项核对设备字段，一致后确认签名 | 1. 接收方 = LNURL 解析结果<br>2. HW 显示 **发送方地址** 及 **消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）**，与本次发票一致；Classic / Classic 1S / Touch / Pro 另显示标题 **签署 Bitcoin 消息**<br>3. 确认后收款方收到本笔金额，付款方扣除本笔金额和实际网络费 |

---

## 2. dApp 支付（LNBlackjack Deposit）

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Deposit · 中间值（10,000 sats） | 1. 站点已连接 HW 钱包，选择「Deposit」<br>2. 输入 10,000 sats→「Generate invoice」→「Open in wallet」<br>3. 逐项核对设备字段，一致后确认签名 | 1. 发票描述 = `LNBlackjack.com`；金额 = 发票金额（整数 sats）<br>2. HW 显示 **发送方地址** 及 **消息内容（创建时间 / 过期时间 / 发票码 / 发票描述）**，与本次发票一致；Classic / Classic 1S / Touch / Pro 另显示标题 **签署 Bitcoin 消息**<br>3. 确认后 dApp 收到本笔金额，付款方扣除本笔金额和实际网络费 |

---

## 3. LNURL-auth 授权登录（LNMarkets）

> 站点：`https://lnmarkets.com/en/`

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 首次 Alby 登录 | 1. 浏览器打开 LNMarkets → 选择 Alby 登录<br>2. App 弹出授权页 → 点击「登录」<br>3. 逐项核对设备字段，一致后确认签名 | 1. HW **域名** = `api.lnmarkets.com`<br>2. HW 显示 **k1 / action / host**，与本次授权请求一致；Mini 标题为 **LNURL 授权**，Classic / Classic 1S 标题为 **批准 LNURL 授权**<br>3. 确认后 App 授权弹窗关闭；站点显示「已登录」 |

---

## 4. 拒签与异常恢复

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 签名前 HW 断开 | 1. 分别发起发送、Deposit、LNURL 登录，核对设备请求后断开连接<br>2. 重连，重新发起并取消 | 1. 发送 / Deposit 核对 **发送方地址、创建时间、过期时间、发票码和描述** 与本次请求一致，Classic / Classic 1S / Touch / Pro 另显示 **签署 Bitcoin 消息**<br>2. 登录核对 **域名、k1、action、host** 与本次请求一致，Mini 标题为 **LNURL 授权**，Classic / Classic 1S 为 **批准 LNURL 授权**<br>3. App 提示设备断开，未支付、未扣款，登录站点保持未登录<br>4. 重连后的新请求仍需确认，旧请求未自动执行 |
| ❗️❗️P0❗️❗️ | HW 拒绝签名 | 分别发起发送、Deposit、LNURL 登录，核对设备后拒绝，再重新发起 | 1. 发送 / Deposit 核对 **发送方地址、创建时间、过期时间、发票码和描述** 与本次请求一致，Classic / Classic 1S / Touch / Pro 另显示 **签署 Bitcoin 消息**<br>2. 登录核对 **域名、k1、action、host** 与本次请求一致，Mini 标题为 **LNURL 授权**，Classic / Classic 1S 为 **批准 LNURL 授权**<br>3. 付款提示交易已取消，余额不变。登录提示授权已取消，站点显示登录失败<br>4. 再次发起需重新签名，取消后无新增支付或登录 |
| ❗️❗️P0❗️❗️ | 托管发票签名后、支付请求发出前断网 | 1. 核对硬件并签名，在发送请求前断网<br>2. 恢复网络，核实发票未支付且无在途请求，再用有效发票重新确认一次 | 1. 两次签名均核对本次 **发送方地址、创建时间、过期时间、发票码和描述**，Classic / Classic 1S / Touch / Pro 另显示 **签署 Bitcoin 消息**<br>2. 首次提示转账失败，无扣款。结果未知时先查原支付，不重发<br>3. 重试成功后收款方只到账一次，付款方仅扣本次金额和实际费用 |
