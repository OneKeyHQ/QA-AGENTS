# Pro - MetaMask 扫码连接与签名

> 规则文档：docs/qa/rules/hardware-rules.md、docs/qa/rules/transfer-chain-rules.md
> 测试端：Pro 设备端，配合 MetaMask、测试 DApp
> Jira 对应：[OK-4818](https://onekeyhq.atlassian.net/browse/OK-4818)
> 相关资料：OK-4818 的 Xray Test Details 与 Dataset（14 组）

## 前置条件与测试数据

1. 已激活 Pro，开启 AirGap，准备独立测试账户和测试余额。MetaMask 添加 OctaSpace，RPC 为 https://rpc.octa.space，链 ID **800001**，币种 **OCTA**。
2. 按原数据集分别验证连接和签名阶段。None 表示不输入密语，表内固定值仅供本测试。客户端缺少指定方法时记录版本与受阻行。

| # | Passphrase | 验证Passphrase1 | 签名类型 | 验证Passphrase2 | 查看签名内容 |
| --- | --- | --- | --- | --- | --- |
| 1 | 未开启 Passphrase | None | L2交易（Arbitrum链） | None | 发送方/接收方/金额/数据/手续费 |
| 2 | 未开启 Passphrase | None | 普通交易（OctaSpace链） | None | 发送方/接收方/金额/数据/手续费 |
| 3 | 未开启 Passphrase | None | 1559交易（Polygon链） | None | 发送方/接收方/金额/数据/手续费 |
| 4 | 未开启 Passphrase | None | Personal Sign（使用 https://metamask.github.io/test-dapp/ ） | None | 签署消息文本内容 |
| 5 | 未开启 Passphrase | None | Typed Data v3（使用 https://metamask.github.io/test-dapp/ ） | None | 签署消息文本内容 |
| 6 | 未开启 Passphrase | None | Typed Data v4（使用 https://metamask.github.io/test-dapp/ ） | None | 签署消息文本内容 |
| 7 | 未开启 Passphrase | None | 连接 DApp 发起 Swap 交易（https://www.sushi.com/swap） | None | 发送方/接收方/金额/数据/手续费 |
| 8 | 开启 Passphrase | 输入 Passphrase「onekey」 | L2交易（Arbitrum链） | 输入 Passphrase「onekey」 | 发送方/接收方/金额/数据/手续费 |
| 9 | 开启 Passphrase | 输入 Passphrase「onekey」 | 普通交易（OctaSpace链） | 输入 Passphrase「onekey」 | 发送方/接收方/金额/数据/手续费 |
| 10 | 开启 Passphrase | 输入 Passphrase「onekey」 | 1559交易（Polygon链） | 输入 Passphrase「onekey」 | 发送方/接收方/金额/数据/手续费 |
| 11 | 开启 Passphrase | 输入 Passphrase「onekey」 | Personal Sign（使用 https://metamask.github.io/test-dapp/ ） | 输入 Passphrase「onekey」 | 签署消息文本内容 |
| 12 | 开启 Passphrase | 输入 Passphrase「onekey」 | Typed Data v3（使用 https://metamask.github.io/test-dapp/ ） | 输入 Passphrase「onekey」 | 签署消息文本内容 |
| 13 | 开启 Passphrase | 输入 Passphrase「onekey」 | Typed Data v4（使用 https://metamask.github.io/test-dapp/ ） | 输入 Passphrase「onekey」 | 签署消息文本内容 |
| 14 | 开启 Passphrase | 输入 Passphrase「onekey」 | 连接 DApp 发起 Swap 交易（https://www.sushi.com/swap） | 输入 Passphrase「onekey」 | 发送方/接收方/金额/数据/手续费 |

## 1. 配对与签名往返

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 连接钱包 | 1. Pro「连接 App 钱包 → 更多 → 继续使用二维码连接 → MetaMask」，按验证 1 操作<br>2. MetaMask 添加硬件钱包，选 QR-based 并继续，摄像头扫描连接码 | 1. 设备显示本组钱包连接码<br>2. MetaMask 导入的**账户地址**与当前标准或密语钱包一致 |
| ❗️❗️P0❗️❗️ | 交易与兑换（1–3、7、8–10、14） | 1. 按行发起请求，用 Pro 扫描并执行验证 2<br>2. 逐页核对后签名，停在导出页 | 1. 设备**网络、发送方、接收方或合约、币种、金额、数据、手续费**逐项与本次请求一致，兑换另对照输入输出资产与授权范围<br>2. 确认后显示「导出已签署的交易」二维码 |
| ❗️❗️P0❗️❗️ | 消息（4–6、11–13） | 1. 在测试 DApp 按行选择方法，用 Pro 扫码并执行验证 2<br>2. 核对内容后确认 | 1. 设备**签名地址、方法和消息全文**与请求一致，Typed Data 另核对**域、链 ID、验证合约及结构化字段**（请求含该项时）<br>2. 确认后生成对应消息的签名二维码 |
| ❗️❗️P0❗️❗️ | 回传与核验 | 1. 在 MetaMask 选择「获取签名」，扫描本次签名码<br>2. 按请求类型核对接收结果 | 1. 交易的**网络、发送方、接收方、币种金额、数据与费用**或消息的**签名地址和全文**与设备已确认内容一致<br>2. 交易只提交一次，消息验签匹配本组地址且不产生链上扣款 |
