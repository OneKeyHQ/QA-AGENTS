# ALGO - 转账/dApp - 硬件钱包

> 规则文档：[链专项与硬件签名](../../../rules/transfer-chain-rules.md)、[钱包规则 §3.2.1](../../../rules/wallet-rules.md)
> 需求文档：[来源与差异](../../../requirements/Transfer-硬件钱包转账与dApp.md)、[OK-24021](https://onekeyhq.atlassian.net/browse/OK-24021)、[OK-28271](https://onekeyhq.atlassian.net/browse/OK-28271)、[OK-27605](https://onekeyhq.atlassian.net/browse/OK-27605)
> 测试端：OneKey 客户端
> 支持的设备：Mini、Classic、Classic 1S、Touch、Pro、Pro2/Neo

---

## 前置条件与测试数据

1. 每组独立使用专用测试账户，固定网络、客户端、型号与固件，记录原始请求、余额、费用和签名样本。字段不符或缺少基准时停止确认，标记失败或受阻。
2. 账户2已接受测试资产。核实 USDC Asset ID、Genesis ID 及 Note 字节限制，使用 [Tinyman](https://app.tinyman.org/#/swap?asset_in=0&asset_out=31566704) 的 WalletConnect。
3. 普通发送从账户1选择资产，填入账户2地址。按当前精度、协议门槛和可花费额确定最小正金额，中间值严格介于该值与 Max 之间。Max 前重估费用，排除冻结和保留额。零金额组先填正数再改为 0，核对请求金额已清零、账户1可付费且账户2可收款。
4. 各组预览前切换法币再切回，核对原始数量。设备确认后区分已签与已提交，仅对已广播交易核对历史、浏览器回执和双方余额。

> 测试数据：Note 字节上限 L 按受测版本核实。混合样本使用「中🙂★」并用 ASCII 字母 a 补足目标长度，增减一个 a 构造相邻值。

---

## 1. 资产与主币

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Algorand · 零金额 0 USDC，Note 123456789 | 输入 0 并填写备注 123456789，预览后在设备确认一次，按哈希检查交易详情与链上回执 | 1. 设备显示的**0 USDC、Asset ID、收发地址及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 核对 **Asset xfer**<br>3. Touch / Pro / Pro2 另核对**Genesis ID**<br>4. 交易回执显示成功<br>5. 链上代币转移数量为 **0 USDC**<br>6. Note 原文为 **123456789**<br>7. 账户2未增加资产<br>8. 账户1仅承担回执中的 ALGO 实付费用 |
| ❗️❗️P0❗️❗️ | USDC · 最小正金额，混合文本达已核实的 Note 上限 | 填入本组金额，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送地址、接收地址、Asset ID、USDC 数量及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 类型为 **Asset xfer**<br>3. Touch / Pro / Pro2 另查 **Genesis ID**<br>4. 设备查看 **Data** 时，中文、Emoji 和特殊字符显示为对应字节，顺序和内容与请求一致<br>5. 账户1减少签署数量<br>6. 账户2收到等量 USDC<br>7. 实际费用由 ALGO 余额承担<br>8. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | USDC · 中间值，数字 123 | 填入本组金额，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送地址、接收地址、Asset ID、USDC 数量及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 类型为 **Asset xfer**<br>3. Touch / Pro / Pro2 另查 **Genesis ID**<br>4. 账户1减少签署数量<br>5. 账户2收到等量 USDC<br>6. 实际费用由 ALGO 余额承担<br>7. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | USDC · Max，空备注 | 重新估费并选 Max，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送地址、接收地址、Asset ID、USDC 数量及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 类型为 **Asset xfer**<br>3. Touch / Pro / Pro2 另查 **Genesis ID**<br>4. Max 取本次可转代币余额<br>5. 单独预留 **ALGO** 费用<br>6. 账户1减少签署数量<br>7. 账户2收到等量 USDC<br>8. 实际费用由 ALGO 余额承担<br>9. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | Algorand · 零金额 0 ALGO，Note 123456789 | 输入 0 并填写备注 123456789，预览后在设备确认一次，按哈希检查交易详情与链上回执 | 1. 设备显示的**0 ALGO、发送方、收款人和交易费**与本次请求一致<br>2. Mini / Classic / Classic 1S 核对**Payment**<br>3. Touch / Pro / Pro2 另核对**Genesis ID**<br>4. 交易回执显示成功<br>5. 链上转账数量为 **0 ALGO**<br>6. Note 原文为 **123456789**<br>7. 账户2未增加资产<br>8. 账户1仅承担回执中的 ALGO 实付费用 |
| ❗️❗️P0❗️❗️ | ALGO · 最小正金额，混合文本达已核实的 Note 上限 | 填入本组金额，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送方、ALGO 金额**与本笔请求一致<br>2. Mini / Classic / Classic 1S 核对**Payment、手续费**<br>3. Touch / Pro / Pro2 另核对**收款地址、费用上限、Genesis ID**<br>4. 设备查看 **Data** 时，中文、Emoji 和特殊字符显示为对应字节，顺序和内容与请求一致<br>5. 账户2收到签署数量<br>6. 账户1减少该金额及实付的 ALGO 费用<br>7. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | ALGO · 中间值，数字 123 | 填入本组金额，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送方、ALGO 金额**与本笔请求一致<br>2. Mini / Classic / Classic 1S 核对**Payment、手续费**<br>3. Touch / Pro / Pro2 另核对**收款地址、费用上限、Genesis ID**<br>4. 账户2收到签署数量<br>5. 账户1减少该金额及实付的 ALGO 费用<br>6. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | ALGO · Max，空备注 | 重新估费并选 Max，按本组设置备注，在设备逐页核对并确认一次，按交易哈希对账 | 1. 设备显示的**发送方、ALGO 金额**与本笔请求一致<br>2. Mini / Classic / Classic 1S 核对**Payment、手续费**<br>3. Touch / Pro / Pro2 另核对**收款地址、费用上限、Genesis ID**<br>4. Max 按可用额扣除尚未预留的本笔费用，不重复扣费<br>5. 账户2收到签署数量<br>6. 账户1减少该金额及实付的 ALGO 费用<br>7. 链上 Note 与本组字节一致 |
| ❗️❗️P0❗️❗️ | 旧稿备注配对 · 两种资产 | 分别发送 0.0001 ALGO 带 onekey、0.0001 USDC 无备注、USDC Max 带 onekey，确认后逐笔对账 | 1. 设备显示的**发送方、金额、资产、费用**与本次请求一致<br>2. USDC 另核对**接收方和 Asset ID**<br>3. Touch / Pro / Pro2 另核对 **Genesis ID**<br>4. 三笔 Note 依次为 onekey、空、onekey<br>5. 账户2按签署资产及数量到账<br>6. 账户1另付 ALGO 费用 |
| ❗️❗️P0❗️❗️ | USDC · 拒绝与断连 | 在最终确认前分别拒签、断开设备。恢复后更换金额再预览并取消 | 1. 设备显示的**发送地址、接收地址、Asset ID、USDC 数量及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 类型为 **Asset xfer**<br>3. Touch / Pro / Pro2 另查 **Genesis ID**<br>4. 原请求终止<br>5. 无有效签名、广播或扣费<br>6. 新请求只显示新参数<br>7. 取消后不自动重试 |
| P1 | Note · 临界字节数 | 按已确认的字节上限 L，分别构造 L−1、L+1 字节的混合文本，超限组删回 L 后预览并取消 | 1. 合法输入时，设备显示的**请求数据、资产标识与金额**对应本次预览<br>2. L−1 和改回 L 时，设备 **Data** 按字节显示混合文本，无截断或旧内容<br>3. 超限不得静默截断后签署<br>4. 全部取消无扣款<br>5. 未核实 L 时本组受阻 |
| P1 | USDC · 确认后丢失回执 | 在可控环境确认一次后中断客户端回执，恢复后按原请求和哈希查账 | 1. 设备显示的**发送地址、接收地址、Asset ID、USDC 数量及费用**与本次请求一致<br>2. Mini / Classic / Classic 1S 类型为 **Asset xfer**<br>3. Touch / Pro / Pro2 另查 **Genesis ID**<br>4. 仅签未发送不计到账<br>5. 已上链时按原交易记账一次<br>6. 状态未知时保留待查记录，不重发 |

---

## 2. dApp 兑换

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Tinyman · 全部受测型号 · 兑换 | 用 WalletConnect 扫码连接账户1，记录交易对、输入、最低到账量和本次合约，发起兑换并在设备确认，按哈希对账 | 1. 设备显示**交易预览**<br>2. 设备显示的**交易金额、收款地址、发送地址、交易费**与本次请求一致<br>3. 展开数据并往返翻页后，设备回到本笔确认页，字段不变<br>4. 仅本笔兑换上链<br>5. 输入资产减少本次成交量<br>6. 输出资产到账量不低于本次最低值<br>7. 实付网络费与回执一致 |
| ❗️❗️P0❗️❗️ | Tinyman · 全部受测型号 · 拒绝与重连 | 在设备拒绝当前请求，断开后重连，换用可区分的新参数重新发起并取消 | 1. 设备先后显示两次请求各自的**收发地址、金额和交易费**<br>2. 旧请求不重放<br>3. 两次请求均未产生有效签名或广播<br>4. 无新增授权或扣费<br>5. 已生效的独立授权保持原状态 |
