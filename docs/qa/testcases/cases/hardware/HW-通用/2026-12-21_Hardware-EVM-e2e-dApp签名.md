# Hardware - EVM e2e dApp 签名

> 规则文档：docs/qa/rules/hardware-rules.md §19、§22，docs/qa/rules/transfer-chain-rules.md「硬件钱包签名流程验证规则」
> 需求文档：[OK-23842 · EVM e2e dApp-硬件钱包](https://onekeyhq.atlassian.net/browse/OK-23842)
> 测试端：OneKey App、MetaMask App，分别连接 Classic、Classic 1S、Mini、Touch 或 Pro。
> Jira 对应：OK-23842

## 前置条件

1. 设备已初始化，仅连接无资产、无实际授权的专用测试钱包。按 App 和设备型号逐行执行对应方法，只签受控测试样本，不广播。
2. 仅对支持签名的方法确认签名。页面提供 Verify 时，使用原消息和本次签名验证。

## 1. 连接与执行

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | OneKey App | 打开 [Ethereum 测试页](https://dapp-example.onekeytest.com/ethereum)，连接 OneKey App，逐项执行第 2 节方法 | 1. 按型号核对 **消息、授权类型、风险提示或盲签提示**，不支持的项由软件提示<br>2. 支持的签名均可完成，Verify 验证通过。personal_ecRecover 使用本次 personal_sign 的参数验证成功 |
| ❗️❗️P0❗️❗️ | MetaMask App | 打开 [MetaMask 测试页](https://metamask.github.io/test-dapp/)，连接 MetaMask App，逐项执行第 3 节方法 | 1. 按型号核对 **消息、授权类型或盲签提示**，不支持的项由软件提示<br>2. 支持的签名均可完成，提供 Verify 的项目验证通过 |

## 2. OneKey App

其他设备为 Classic、Mini。1s 指 Classic 1S。

| 签名方法 | 其他设备表现 | Pro/Touch/1s 表现 |
| --- | --- | --- |
| **eth_sign** | 软件提示不支持 | 软件提示不支持 |
| **personal_sign** | 显示消息签名 | 显示消息签名 |
| **personal_ecRecover** | 需要代入personal_sign的参数，验证成功 | 需要代入personal_sign的参数，验证成功 |
| **SignTypedData v1** | 软件提示不支持 | 软件提示不支持 |
| **SignTypedData v3** | 显示无法解析，盲签 | 提示正在签署 SignTypedData 授权，mail 类型 |
| **SignTypedData v4** | 显示无法解析，盲签 | 提示正在签署 SignTypedData 授权，mail 类型 |
| **Permitwitess Transferfrom** | 显示无法解析，盲签 | 提示正在签署 SignTypedData 授权，Permitwitess Transferfrom 类型 |
| **嵌套数组** | 显示无法解析，盲签 | 无解析，Pro /黄色提示存在安全风险，其他设备为盲签 |
| **大数据模式** | 显示无法解析，盲签 | 无解析，Pro /黄色提示存在安全风险，其他设备为盲签 |
| **Permit** | 显示无法解析，盲签 | 黄色提示正在签署 Permit 授权，Permit 类型 |
| **PermitSingle** | 显示无法解析，盲签 | 黄色提示正在签署 Permit 授权，PermitSingle 类型 |
| **PermitPatch 代币批量授权** | 显示无法解析，盲签 | 黄色提示正在签署 Permit 授权，PermitPatch 类型 |
| **PermitSTransferfrom** | 显示无法解析，盲签 | 黄色提示正在签署 Permit 授权，PermitSTransferfrom 类型 |
| **PermitBatch TransferFrom** | 显示无法解析，盲签 | 黄色提示正在签署 Permit 授权，PermitBatchTransferFrom 类型 |
| **Order** | 显示无法解析，盲签 | 黄色提示正在签署 Order 授权，Order 类型 |
| **OrderComponents** | 显示无法解析，盲签 | 黄色提示正在签署 Order 授权，OrderComponents 类型 |
| **SafeTxMultiSig：Call** | 显示无法解析，盲签 | Gnosis Safe 交易，解析金额地址等数据（touch 没加） |
| **SafeTxMultiSig：DelegateCall** | 显示无法解析，盲签 | Gnosis Safe 交易，红色提示风险，DelegateCall ，解析金额地址等数据（touch 没加） |
| **SafeTxMultiSig：Empty Data** | 显示无法解析，盲签 | Gnosis Safe 交易，解析金额地址等数据（touch 没加） |

## 3. MetaMask App

其他设备为 Classic、Classic 1S、Mini。

| 签名方法 | 其他设备表现 | Pro/Touch 表现 |
| --- | --- | --- |
| **eth_sign** | 软件提示不支持 | 软件提示不支持 |
| **personal_sign** | 显示消息签名 | 显示消息签名 |
| **SignTypedData v1** | 软件提示不支持 | 软件提示不支持 |
| **SignTypedData v3** | 软件提示不支持 | 软件提示不支持 |
| **SignTypedData v4** | 显示无法解析，盲签 | 提示正在签署 SignTypedData 授权，mail 类型 |
