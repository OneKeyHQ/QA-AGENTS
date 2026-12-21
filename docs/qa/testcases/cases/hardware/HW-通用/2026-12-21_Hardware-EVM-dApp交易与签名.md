# Hardware - EVM dApp 交易与签名

> 规则文档：docs/qa/rules/hardware-rules.md §19、§22，docs/qa/rules/transfer-chain-rules.md「硬件钱包签名流程验证规则」
> 需求文档：[OK-23835 · EVM-dApp-硬件钱包](https://onekeyhq.atlassian.net/browse/OK-23835)
> 测试端：OneKey App 连接 Mini、Classic、Classic 1S、Touch 或 Pro。
> Jira 对应：OK-23835

## 前置条件

1. 使用测试助记词对应的硬件钱包，连接受测设备。准备 Polygon 兑换用代币及 POL 手续费。
2. 各型号按下方对应列核对。界面显示完整，设备信息与本次请求一致，正常流程无报错，加载时间不超过 **2 秒**。

## 1. 操作与预期

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Uniswap 兑换 | 1. 打开 [Uniswap](https://app.uniswap.org/)，确认连接，切到 Polygon，在 [Polygon 授权检查页](https://revoke.cash/zh/token-approval-checker/polygon) 核对测试账户、代币和被授权方，仅撤销本次兑换对应的已有授权<br>2. 发起代币兑换主币，依次核对无限授权、Permit 和兑换交易，按第 2 节核对后确认<br>3. 查看区块浏览器 | 1. 确认连接后成功接入。无限授权显示 **0 POL**，Pro 黄色提示正在签署 **Permit 授权**，类型为 **Permit**，其他型号盲签<br>2. 设备显示本次 **金额、代币、接收地址、交易数据与费用**，按型号核对其余字段<br>3. 签名后弹窗关闭并提示成功，浏览器记录与本次兑换一致 |
| ❗️❗️P0❗️❗️ | dYdX 消息签名 | 1. 打开 [dYdX](https://dydx.trade/trade/ETH-USD)，选择 MetaMask 连接并确认<br>2. 点击「找回密钥」，在 App 确认消息，按第 3 节核对后在硬件确认 | 1. 连接成功，找回密钥时弹出消息签名页<br>2. 设备按型号显示本次 **签名者地址及哈希** 或 **结构化数据**，确认后完成消息签名 |

## 2. Swap 设备核对

| Mini检查信息 | Classic & 1s检查信息 | Touch & Pro检查信息 |
| --- | --- | --- |
| **检查金额=交易金额**<br>**代币名称=swap的代币**<br>**检查接收方地址正确**<br>**检查交易数据不为空**<br>**检查交易费上限单价/每份燃料消耗的优先费用/交易费上限正确** | **检查金额=交易金额**<br>**代币名称=swap的代币**<br>**检查接收方地址正确**<br>**检查发送方地址正确**<br>**检查交易费上限/每份燃料的交易费上限/每份燃料消耗的矿工小费/总金额正确**<br>**检查交易数据不为空，查看数据设备不卡死** | **检查金额=交易金额**<br>**代币名称=swap的代币**<br>**检查接收方地址正确**<br>**检查发送方地址正确**<br>**检查交易费上限/单位Gas的优先费用/单位Gas的上限费用/总金额正确**<br>**检查交易数据不为空，查看数据设备不卡死** |

## 3. 消息签名设备核对

| Mini & Classic & 1s检查信息 | Touch 检查信息 | Pro 检查信息 |
| --- | --- | --- |
| **显示无法解析EIP-712数据**<br>**检查签名者地址正确**<br>**检查Domain哈希值/消息哈希值正确** | **标题=Ethereum结构化数据**<br>**检查name=dYdX Chain**<br>**检查 chainId=1**<br>**检查其他解析内容显示完整** | **提示正在签署 SignTypedData 授权**<br>**检查PrimaryType=dydx**<br>**检查name=dYdX Chain**<br>**检查 chainId=1**<br>**检查其他解析内容显示完整** |
