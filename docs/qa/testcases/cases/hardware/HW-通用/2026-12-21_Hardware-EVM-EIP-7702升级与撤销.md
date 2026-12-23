# Hardware - EVM EIP-7702 升级与撤销

> 规则文档：docs/qa/rules/hardware-rules.md §19、§22，docs/qa/rules/transfer-chain-rules.md「硬件钱包签名流程验证规则」
> 需求文档：[OK-42152 · EVM - EIP-7702升级](https://onekeyhq.atlassian.net/browse/OK-42152)，docs/qa/requirements/Hardware-Pro2签名复核.md §4
> 测试端：Web 硬件接口工具。第 1 至 3 节适用 Classic 1S、Pro，第 4 节仅限 Pro2。
> Jira 对应：OK-42152

## 前置条件

1. 连接专用测试设备，打开 [hardware-example](https://hardware-example.onekeytest.com/expo-example/api-payload)，选择 Ethereum API → evmSignTransaction。
2. Classic 1S 和 Pro 分别执行升级与撤销。初始网络为 Ethereum。每次从原始样本开始修改参数。

## 1. 升级账户

选择 EIP-7702 Simple7702Account，打开升级解析页。逐项核对后确认，检查响应 **success 为 true**。

| Classic1S | Pro |
| --- | --- |
| **提示正在将此账户升级为Simple7702**<br>**检查账户正确**<br>**检查委托地址正确**<br>**委托的链 = Ethereum**<br>**检查金额正确**<br>**检查Nonce正确**<br>**检查交易费上限正确**<br>**检查单位Gas的优先费用正确**<br>**检查单位Gas的交易费上限正确** | **展示发送图标**<br>**黄字提示正在将此账户升级为Simple7702**<br>**检查账户正确**<br>**检查委托地址正确**<br>**委托的链 = Ethereum**<br>点击详情展开<br>**检查金额正确**<br>**检查Nonce正确**<br>**检查交易费上限正确**<br>**检查单位Gas的优先费用正确**<br>**检查单位Gas的交易费上限正确** |

分别执行 MetaMask Account 和 OKX WalletCore。设备显示对应的 **MetaMask 或 OKX 图标及智能账户升级提示**，其余字段按本笔请求核对。

## 2. 撤销升级

选择 EIP-7702 Revoke Authorization，打开撤销解析页。

| Classic1S | Pro |
| --- | --- |
| **提示正在撤销7702授权**<br>**检查账户正确**<br>**委托的链 = Ethereum （ChainID = 1）**<br>**检查金额正确**<br>**检查Nonce正确**<br>**检查交易费上限正确**<br>**检查单位Gas的优先费用正确**<br>**检查单位Gas的交易费上限正确** | **展示发送图标**<br>**黄字提示正在撤销7702授权**<br>**检查账户正确**<br>**委托的链 = Ethereum （ChainID = 1）**<br>点击详情展开<br>**检查金额正确**<br>**检查Nonce正确**<br>**检查交易费上限正确**<br>**检查单位Gas的优先费用正确**<br>**检查单位Gas的交易费上限正确** |

升级和撤销分别再测以下两组参数，仅适用于 Classic 1S 和 Pro。

1. 只把 authorizationList 中的 chainId 改为 0，委托链显示 **All**。
2. 所有 chainId 分别改为 56、8453、137。逐笔核对 **BNB / BNB、Base / ETH、Polygon / POL**，斜线后为 Gas 币种。

## 3. 未登记的委托地址

在 Simple7702Account 中把授权地址改为 0x4Cd241E8d1510e30b2076397afc7508Ae59C66c1，执行后核对拦截提示。

| Classic1S | Pro |
| --- | --- |
| **弹出提示页面：警告图标、文案“7702委托被阻止，智能合约不在白名单上”**<br>**dapp-example报错提示"Failure_DataError,Unregistered delegator address"** | **弹出提示页面：警告图标、委托已被阻止、文案“此授权将权限委托给一个不在白名单上的智能合约”**<br>**dapp-example报错提示"Failure_DataError,Authorization address not in registered delegators"** |

点击「明白」返回壁纸页。Classic 1S 和 Pro 各页显示完整，硬件信息与请求一致，正常交易无报错，加载时间不超过 **2 秒**。

## 4. Pro2 · EIP-7702 升级与撤销

连接 Pro2，关闭 Turbo。用 evmSignTransaction 仅签名，不广播。发送方自行付费，收款人为发送方，金额为 0。仅一条授权，授权链、路径与交易一致。交易 Nonce 为 N，授权 Nonce 为 N+1。每次只改一项。

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 升级账户 | 用 Simple7702Account 发起升级，核对风险提示，展开详情后确认 | 1. 设备显示 **账户升级、账户、网络、委托方和委托地址、金额 0、Nonce N、最高费用、最高费率及优先费**，与请求一致<br>2. 授权和交易签名均可用本次账户及原始请求验证 |
| ❗️❗️P0❗️❗️ | 撤销委托 | 用 Revoke Authorization，将委托目标设为零地址，调用数据留空。取消后重发并确认 | 1. 设备显示 **撤销委托、账户、网络、金额 0、Nonce N、最高费用**，提示撤销影响<br>2. 取消无签名，重发确认后仅返回本次撤销的授权和交易签名 |
| ❗️❗️P0❗️❗️ | 收款人或金额不符 | 分别将收款人改为另一账户、将金额改为 1 wei | 设备分别拒绝 **收款人非发送方、金额非零** 的请求，均不返回授权或交易签名 |
| ❗️❗️P0❗️❗️ | 授权链、路径或 Nonce 不符 | 1. 升级和撤销分别只改授权 chainId 为 0，交易链保留 Ethereum<br>2. 升级时分别改授权链为 56、将 `authorizationList[0].addressN` 改为另一账户的非空路径数组（交易 `path` 不变）、改授权 Nonce 为 N 或 N+2，再恢复原样本 | 1. Pro2 对 **授权链 0** 直接拒绝，不显示 All。其余不匹配请求均在确认前拒绝，无签名<br>2. 恢复后重新核对 **账户、网络、委托目标**，取消后无签名 |
| ❗️❗️P0❗️❗️ | 未登记的委托目标 | 只把 Simple7702Account 的授权地址换成第 3 节的地址，查看提示并退出 | 设备显示 **委托已被阻止**，不能继续。工具返回 **Authorization address not in registered delegators**，无授权或交易签名 |
