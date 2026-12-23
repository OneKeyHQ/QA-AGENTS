# Hardware - EVM e2e dApp 签名

> 规则文档：docs/qa/rules/hardware-rules.md §19、§22，docs/qa/rules/transfer-chain-rules.md「硬件钱包签名流程验证规则」
> 需求文档：[OK-23842 · EVM e2e dApp-硬件钱包](https://onekeyhq.atlassian.net/browse/OK-23842)
> 测试端：OneKey App、MetaMask App，分别连接 Classic、Classic 1S、Mini、Touch 或 Pro。
> Jira 对应：OK-23842

## 前置条件

1. 仅用已初始化、无资产且无实际授权的专用测试钱包。分别连接 Classic、Classic 1S、Mini、Touch、Pro。只签受控测试样本，不广播。
2. OneKey App 打开 [Ethereum 测试页](https://dapp-example.onekeytest.com/ethereum)，MetaMask App 打开 [MetaMask 测试页](https://metamask.github.io/test-dapp/)。确认连接账户后，在对应页面逐个选择方法。
3. 每次从原始样本开始，记录本次账户、方法和消息。核对设备后才确认。支持「Verify」时用原消息及本次签名验证。个人消息恢复沿用同轮签名。
4. SafeTxMultiSig 的 Call、DelegateCall、Empty Data 仅在 Classic、Mini、Classic 1S、Pro 上按第 3 节核对。

## 1. 核对软件拦截与个人消息

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | OneKey App，全型号 | 分别发起 eth_sign、SignTypedData v1 | 软件提示**不支持**，不进入设备签名，不返回签名 |
| ❗️❗️P0❗️❗️ | MetaMask App，全型号 | 分别发起 eth_sign、SignTypedData v1、SignTypedData v3 | 软件提示**不支持**，不进入设备签名，不返回签名 |
| ❗️❗️P0❗️❗️ | 两个 App，全型号 | 分别发起 personal_sign，核对原文后确认 | 设备显示**消息签名和本次消息内容**，签名可用本次账户及原消息验证 |
| ❗️❗️P0❗️❗️ | OneKey App，已完成 personal_sign | 将同轮消息与签名带入 personal_ecRecover | 恢复的**签名者地址**与本次 personal_sign 账户完全一致 |
| ❗️❗️P0❗️❗️ | 两个 App，全型号，消息待确认 | 在设备拒绝 personal_sign，换一条可区分的消息重发并确认 | 首次无签名，重发显示**第二条消息原文**，只返回可用新消息及当前账户验证的签名 |

## 2. 核对 SignTypedData

OneKey App 分别执行 SignTypedData v3、SignTypedData v4。MetaMask App 在本节只执行 SignTypedData v4。

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | OneKey 的 Classic / Mini，MetaMask 的 Classic / Classic 1S / Mini | 打开对应样本，核对设备盲签页后确认 | 设备提示**无法解析、需盲签**，不展示已解析的 mail 类型。签名匹配当前账户和本次结构化消息 |
| ❗️❗️P0❗️❗️ | OneKey 的 Pro / Touch / Classic 1S，MetaMask 的 Pro / Touch | 打开对应样本，核对授权类型后确认 | 设备提示签署 **SignTypedData 授权**，类型为 **mail**，签名匹配当前账户及本次消息 |

## 3. 核对 OneKey App 的授权与订单

本节使用 Permitwitess Transferfrom、嵌套数组、大数据模式、Permit、PermitSingle、PermitPatch 代币批量授权、PermitSTransferfrom、PermitBatch TransferFrom、Order、OrderComponents 及 SafeTxMultiSig 的 Call、DelegateCall、Empty Data 样本。

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Classic / Mini | 逐个发起本节所有样本，核对盲签提示后确认 | 设备提示**无法解析、需盲签**，每个签名仅匹配当次账户和对应原消息 |
| ❗️❗️P0❗️❗️ | Pro / Touch / Classic 1S，Permitwitess Transferfrom | 发起样本，核对类型后确认 | 设备提示签署 **SignTypedData 授权**，类型为 **Permitwitess Transferfrom**，签名对应本次账户及原消息 |
| ❗️❗️P0❗️❗️ | Touch / Classic 1S，嵌套数组、大数据模式 | 分别发起并核对设备提示后确认 | 设备提示**无法解析、需盲签**，两笔签名分别匹配各自的原消息和签署账户 |
| ❗️❗️P0❗️❗️ | Pro，嵌套数组、大数据模式 | 分别发起并查看风险页后确认 | 设备不展示已解析内容，显示**黄色安全风险提示**，两笔签名分别匹配各自的原消息和签署账户 |
| ❗️❗️P0❗️❗️ | Pro / Touch / Classic 1S，代币授权 | 逐个发起 Permit、PermitSingle、PermitPatch 代币批量授权、PermitSTransferfrom、PermitBatch TransferFrom，核对后确认 | 设备黄色提示签署 **Permit 授权**，类型依次为 **Permit、PermitSingle、PermitPatch、PermitSTransferfrom、PermitBatchTransferFrom**。各签名仅匹配当前账户和本次授权 |
| ❗️❗️P0❗️❗️ | Pro / Touch / Classic 1S，订单 | 分别发起 Order、OrderComponents，核对后确认 | 设备黄色提示签署 **Order 授权**，类型分别为 **Order、OrderComponents**。签名仅匹配当前账户和所选订单 |
| ❗️❗️P0❗️❗️ | Pro / Classic 1S，SafeTxMultiSig | 分别使用 Call、Empty Data 样本，核对后确认 | 设备显示 **Gnosis Safe 交易、金额、地址**，各项与对应样本一致，签名匹配本次账户和原消息 |
| ❗️❗️P0❗️❗️ | Pro / Classic 1S，SafeTxMultiSig 的 DelegateCall | 查看风险提示及交易详情后确认 | 设备显示 **Gnosis Safe 交易、DelegateCall 和红色风险提示**，**金额、地址**与当前样本一致，签名匹配本次账户和原消息 |
