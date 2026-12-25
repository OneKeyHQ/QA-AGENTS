# 硬件钱包转账与 dApp 用例索引

2026-12-24 按截图可见编号和 Jira Test 的 description 整理。OK-36367 重复，去重得到 71 条。截图页头同时出现 71 和 72，未核实 Xray 目录完整成员及独立 Steps。下表仅列可定位的来源。

## 网络入口

每行是一份用例。EVM、Cosmos 和 Polkadot 按仓库的网络系列组织，具体链写入参数组。BTC Fork 按币种拆分，单个 NFT 分别纳入 EVM 与 SOL。标题按[硬件转账用例生成规则](../rules/transfer-chain-rules.md#硬件转账用例生成规则强制)区分仅转账和包含 dApp 交互的用例，适用机型见各用例正文。

| 网络用例 | 当前 Jira Test | 迁移前来源 | 覆盖范围 |
| --- | --- | --- | --- |
| [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | [OK-23887](https://onekeyhq.atlassian.net/browse/OK-23887) | OK-23887、OK-23797、OK-23886、OK-23884、OK-23885、OK-23888、OK-24493、OK-42152、OK-23835、OK-23842、OK-41729、OK-41780、OK-23845 | 普通链、EIP-1559、L2、赞助、加速、NFT、dApp、EIP-7702 和 Safe。L2 核对下发的费用字段。Safe 主币和任意 ERC-20 共用双签流程。 |
| [BTC](../testcases/cases/transfer/2026-12-24_Transfer-BTC-转账dApp-HW钱包.md) | [OK-23920](https://onekeyhq.atlassian.net/browse/OK-23920) | OK-23920、OK-31513 | BTC 测试链四种路径和 Babylon 测试网。Babylon 在 Touch、Pro、Classic 1S 分别执行。 |
| [BCH](../testcases/cases/transfer/2026-12-24_Transfer-BCH-转账dApp-HW钱包.md) | [OK-24028](https://onekeyhq.atlassian.net/browse/OK-24028) | OK-24028 | BCH 主币转账，独立核对本链输出与费用。 |
| [DOGE](../testcases/cases/transfer/2026-12-24_Transfer-DOGE-转账dApp-HW钱包.md) | [OK-24493](https://onekeyhq.atlassian.net/browse/OK-24493) | OK-24028 | DOGE 主币转账，独立核对本链输出与费用。 |
| [LTC](../testcases/cases/transfer/2026-12-24_Transfer-LTC-转账dApp-HW钱包.md) | [OK-36368](https://onekeyhq.atlassian.net/browse/OK-36368) | OK-24028 | LTC 主币转账，独立核对本链输出与费用。 |
| [SOL](../testcases/cases/transfer/2026-12-24_Transfer-SOL-转账dApp-HW钱包.md) | [OK-23812](https://onekeyhq.atlassian.net/browse/OK-23812) | OK-23812、OK-23854、OK-27599、OK-23845 | SOL、SPL、单个 NFT、兑换和消息签名。Pure 仅纳入消息组。 |
| [NEAR](../testcases/cases/transfer/2026-12-24_Transfer-NEAR-转账dApp-HW钱包.md) | [OK-23893](https://onekeyhq.atlassian.net/browse/OK-23893) | OK-23893、OK-25250 | NEAR 与 REF，按已核实的合约和精度对账。 |
| [SUI](../testcases/cases/transfer/2026-12-24_Transfer-SUI-转账dApp-HW钱包.md) | [OK-23921](https://onekeyhq.atlassian.net/browse/OK-23921) | OK-23921、OK-28265、OK-27601 | SUI、USDC 和兑换，按原样本核对未解析交易。 |
| [CFX](../testcases/cases/transfer/2026-12-24_Transfer-CFX-转账dApp-HW钱包.md) | [OK-23996](https://onekeyhq.atlassian.net/browse/OK-23996) | OK-23996、OK-28264、OK-27603 | Conflux Core Space 主币、cMOON 及 MoonSwap。 |
| [Aptos](../testcases/cases/transfer/2026-12-24_Transfer-Aptos-转账dApp-HW钱包.md) | [OK-23945](https://onekeyhq.atlassian.net/browse/OK-23945) | OK-23945、OK-28273、OK-27602 | APT 与 USDC 按手动用例执行，Classic Pure 只覆盖主币组。 |
| [ALGO](../testcases/cases/transfer/2026-12-24_Transfer-ALGO-转账dApp-HW钱包.md) | [OK-24021](https://onekeyhq.atlassian.net/browse/OK-24021) | OK-24021、OK-28271、OK-27605 | ALGO Payment、USDC Asset xfer 和 Tinyman。 |
| [TRON](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md) | [OK-24016](https://onekeyhq.atlassian.net/browse/OK-24016) | OK-24016、OK-28275、OK-27604 | TRX、TRC-20 USDT、能量与带宽、TRON 主网质押和解押，不携带 Memo。 |
| [Nervos](../testcases/cases/transfer/2026-12-24_Transfer-Nervos-转账dApp-HW钱包.md) | [OK-26474](https://onekeyhq.atlassian.net/browse/OK-26474) | OK-26474、OK-27495 | CKB 和自定义代币 `TEST_1ST_` 盲签，核对 Cell、容量和找零。 |
| [Cardano](../testcases/cases/transfer/2026-12-24_Transfer-Cardano-转账dApp-HW钱包.md) | [OK-24024](https://onekeyhq.atlassian.net/browse/OK-24024) | OK-24024、OK-28268、OK-27606 | ADA、原生资产和 Nami 方式连接的兑换。 |
| [Cosmos](../testcases/cases/transfer/2026-12-24_Transfer-Cosmos-转账dApp-HW钱包.md) | [OK-24145](https://onekeyhq.atlassian.net/browse/OK-24145) | OK-24145、OK-28214、OK-27607 | Cosmos SDK 主币、Osmosis 链内 IBC 资产、兑换与委托。 |
| [Kaspa](../testcases/cases/transfer/2026-12-24_Transfer-Kaspa-转账dApp-HW钱包.md) | [OK-23898](https://onekeyhq.atlassian.net/browse/OK-23898) | OK-23898 | KAS 与 KRC-20 双笔签署。 |
| [Filecoin](../testcases/cases/transfer/2026-12-24_Transfer-Filecoin-转账dApp-HW钱包.md) | [OK-23906](https://onekeyhq.atlassian.net/browse/OK-23906) | OK-23906 | FIL 主币转账，核对 Gas 上限与实付差异。 |
| [Nexa](../testcases/cases/transfer/2026-12-24_Transfer-Nexa-转账dApp-HW钱包.md) | [OK-23927](https://onekeyhq.atlassian.net/browse/OK-23927) | OK-23927 | NEXA 盲签，核对签名者与非空交易数据。 |
| [Polkadot](../testcases/cases/transfer/2026-12-24_Transfer-Polkadot-转账dApp-HW钱包.md) | [OK-24149](https://onekeyhq.atlassian.net/browse/OK-24149) | OK-24149、OK-27608 | Asset Hub 与同系列网络。按当前支持列表验证 Assets 转账，dApp 覆盖 DOT 自转和 Astar 质押、解押。 |
| [TON](../testcases/cases/transfer/2026-12-24_Transfer-TON-转账dApp-HW钱包.md) | [OK-31768](https://onekeyhq.atlassian.net/browse/OK-31768) | OK-31769、OK-31768、OK-31745 | TON、Jetton 和 OpenMask 交互。Omniston 开关对照使用 Classic 1S 和 Pro。 |
| [Monero](../testcases/cases/transfer/2026-11-07_Transfer-Monero转账-HW钱包.md) | [OK-23939](https://onekeyhq.atlassian.net/browse/OK-23939) | OK-23939 | Touch / Pro 的标准路径 XMR 主币 |
| [Neurai](../testcases/cases/transfer/2026-12-24_Transfer-Neurai-转账dApp-HW钱包.md) | [OK-26475](https://onekeyhq.atlassian.net/browse/OK-26475) | OK-26475 | XNA 明文转账，覆盖最小值、0.1 和 Max。 |
| [XRP](../testcases/cases/transfer/2026-12-24_Transfer-XRP-转账dApp-HW钱包.md) | [OK-24022](https://onekeyhq.atlassian.net/browse/OK-24022) | OK-24022 | XRP 主币，目的地标签按无符号整数核对。 |
| [闪电网络](../testcases/cases/transfer/2026-04-17_Transfer-闪电网络-转账dApp-HW钱包.md) | [OK-24951](https://onekeyhq.atlassian.net/browse/OK-24951) | OK-24951 | 发票支付与原有 dApp 专项 |
| [Nostr](../testcases/cases/transfer/2026-12-24_Transfer-Nostr-转账dApp-HW钱包.md) | [OK-27626](https://onekeyhq.atlassian.net/browse/OK-27626) | OK-27626 | 仅验证 LNFi 事件签名，不按普通链上转账验收。 |
| [SCDO](../testcases/cases/transfer/2026-12-24_Transfer-SCDO-转账dApp-HW钱包.md) | [OK-31778](https://onekeyhq.atlassian.net/browse/OK-31778) | OK-31777、OK-31778、OK-31786 | 主币、代币和 SCDO Demo，Sign Transaction 确认后自动广播。 |
| [Alephium](../testcases/cases/transfer/2026-12-24_Transfer-Alephium-转账dApp-HW钱包.md) | [OK-32117](https://onekeyhq.atlassian.net/browse/OK-32117) | OK-32117、OK-32116、OK-32122 | ALPH 和 USDC、合约兑换及 Classic 1S 的 16 个输入上限。 |
| [BenFen](../testcases/cases/transfer/2026-12-24_Transfer-BenFen-转账dApp-HW钱包.md) | [OK-34345](https://onekeyhq.atlassian.net/browse/OK-34345) | OK-34345、OK-34346、OK-34347 | BFC、代币和 BenPay 交易盲签，保留跨链与选测 Swap。 |
| [Neo N3](../testcases/cases/transfer/2026-12-24_Transfer-Neo%20N3-转账dApp-HW钱包.md) | [OK-36367](https://onekeyhq.atlassian.net/browse/OK-36367) | OK-36367、OK-36368 | NEO、GAS 和 Flamingo 兑换。 |
| [Stellar](../testcases/cases/transfer/2026-01-07_Transfer-Stellar-转账dApp-HW钱包.md) | [OK-34728](https://onekeyhq.atlassian.net/browse/OK-34728) | OK-34728 | XLM、Asset、Contract Token 拦截与 Aqua |
| [Zcash](../testcases/cases/transfer/2026-11-05_Transfer-Zcash转账-HW钱包.md) | [OK-23820](https://onekeyhq.atlassian.net/browse/OK-23820) | OK-23820 | Pro2 / Neo 的 ZEC 主币，保留机型限制 |
| [Starknet](../testcases/cases/transfer/2026-11-27_Transfer-Starknet转账-HW钱包.md) | [OK-11605](https://onekeyhq.atlassian.net/browse/OK-11605) | OK-11605 | 转账、拒签、激活与兑换 |

## 验收口径

- 按[机型与签名差异](../rules/transfer-chain-rules.md#硬件机型与签名差异)将 Pro2 纳入适用网络，按支持范围独立执行。涉及机型专属字段或不支持的固件时，按专项处理。

- 依据[链专项](../rules/transfer-chain-rules.md)、[硬件范围](../rules/wallet-rules.md)及[共用规范](../qa-rules.md)组织。使用专用测试数据，先确认机型、固件、支持范围、精度、费用和输入限制。缺少支持依据的组记录受阻。
- 普通转账按有效最小值、中间值、Max 核对。未给数值时，按资产最小单位和当次门槛取最近可达值。[硬件零金额 17 组](../rules/transfer-chain-rules.md#零金额转账汇总)均单独核对设备、交易结果与费用，软件钱包按各自规则执行。设备没有解析的交易按该机型可见的请求、签名者和数据核对。
- 同一阶段的拒绝、断连、已签未发与链上结果未知分开验收。旧稿笼统的 2 秒 loading 只记录从发起到可交互的耗时，专项明定阈值的继续按原要求执行。链上确认另计。
- EVM 的三个独立签名专项保留原文件及映射。合并入口按场景引用其参数和机型要求，只执行一次。原始附件及大段 PSBT 通过来源单定位。

## 来源与差异

以下为迁移前的标题、映射状态和来源记录。OK-24493 和 OK-36368 已在原场景合并后改作其他网络，历史编号指向当前单，原测试内容请查看「合并入口」。

原有 8 个直接映射的业务表格按可见文字和换行核对一致。其余 63 个此前未直接映射，其中 12 个没有可执行正文。软件用例只提供参数依据。下表的来源关系用于追溯，活动同步目标以 [Jira 映射](../jira-test-mapping.json) 为准。

| Jira Test | 原标题 | 迁移前 | 合并入口 | 与旧稿的差异或保留项 |
| --- | --- | --- | --- | --- |
| [OK-23887](https://onekeyhq.atlassian.net/browse/OK-23887) | EVM-普通主币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 保留 OCTA 的 0、0.001、Max，补最小正金额、未内置链 ID 和三次确认。 |
| [OK-23797](https://onekeyhq.atlassian.net/browse/OK-23797) | EVM-1559主币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 保留 Polygon POL 的 0、1 wei、18 位小数和 Max，按原始整数核对大屏精度。关联的 [OK-64186](https://onekeyhq.atlassian.net/browse/OK-64186) 以「无法测试」关闭，不作为通过依据。 |
| [OK-23886](https://onekeyhq.atlassian.net/browse/OK-23886) | EVM-L2主币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 保留 Optimism 的 0 ETH、Base Max、Arbitrum 0.000001，核 L1 与 L2 费用。 |
| [OK-23884](https://onekeyhq.atlassian.net/browse/OK-23884) | EVM-1559代币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 表格输入 USDC，设备预期却写 USDT。按合约核 USDC 含 0 金额组，保留 DAI Max，费用为 POL。 |
| [OK-23885](https://onekeyhq.atlassian.net/browse/OK-23885) | EVM-L2代币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 保留 Base、Arbitrum、Optimism 金额组。旧稿「手续费 ETH/USDC」是设备显示检查项。按本次请求核对费用和单位，不推定付费币种可切换。 |
| [OK-23888](https://onekeyhq.atlassian.net/browse/OK-23888) | EVM-普通代币转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 保留 PAC 的 0、中间值和 Max，按合约核实盲签或未内置显示。 |
| [OK-24493](https://onekeyhq.atlassian.net/browse/OK-24493) | EVM-单个交易加速-硬件钱包 | 未映射，空白或占位 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 缺正文。增补同 Nonce 加速、拒签、原交易先入块及防重复。 原场景已并入 OK-23887，编号现用于 DOGE。 |
| [OK-42152](https://onekeyhq.atlassian.net/browse/OK-42152) | EVM - EIP-7702升级 | 已映射，表格一致 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 原表一致。合并入口引用升级、撤销、跨链与未登记目标明细，保留 Pro2 与 1S / Pro 对授权链 0 的差异。 |
| [OK-23835](https://onekeyhq.atlassian.net/browse/OK-23835) | EVM-dApp-硬件钱包 | 已映射，表格一致 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 原表一致。引用首次授权、Permit、Uniswap 兑换及 dYdX 消息签名，保留 2 秒加载要求。 |
| [OK-23842](https://onekeyhq.atlassian.net/browse/OK-23842) | EVM e2e dApp-硬件钱包 | 已映射，表格一致 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 原表一致。引用两种 App 的消息、结构化数据、授权、订单与 Safe 签名矩阵，隔离样本不广播。 |
| [OK-41729](https://onekeyhq.atlassian.net/browse/OK-41729) | EVM-Safe多签主币转账-Pro | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 与 OK-41780 共用 Safe 双签行。补 Safe Wallet、Polygon 测试账户和门槛，区分签名人 #2 与收款账户2，核 1/2、拒签、2/2 和执行。 |
| [OK-41780](https://onekeyhq.atlassian.net/browse/OK-41780) | EVM-Safe多签代币转账-Pro | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md) | 与 OK-41729 共用账户和双签流程。旧稿标题为代币，正文写 POL。现任选 Polygon ERC-20，完整解析合约、Value 0、transfer 收款人与原始数量。 |
| [OK-23920](https://onekeyhq.atlassian.net/browse/OK-23920) | BTC转账-硬件钱包 | 未映射 | [BTC](../testcases/cases/transfer/2026-12-24_Transfer-BTC-转账dApp-HW钱包.md) | 四种路径及 50 / 100 个输入保留。两份附件只能替代签名检查，不能证明上链。 |
| [OK-31513](https://onekeyhq.atlassian.net/browse/OK-31513) | Babylon-dApp-硬件钱包（Pro & 1s & touch） | 未映射 | [BTC](../testcases/cases/transfer/2026-12-24_Transfer-BTC-转账dApp-HW钱包.md) | Touch、Pro、Classic 1S 分别核对 PSBT、质押双输出、罚款预签、绑定、注册、解押和赎回。Touch 复用已列设备字段并检查滑动返回。 |
| [OK-24028](https://onekeyhq.atlassian.net/browse/OK-24028) | BTC Fork链转账-硬件钱包 | 未映射 | [BCH](../testcases/cases/transfer/2026-12-24_Transfer-BCH-转账dApp-HW钱包.md)、[DOGE](../testcases/cases/transfer/2026-12-24_Transfer-DOGE-转账dApp-HW钱包.md)、[LTC](../testcases/cases/transfer/2026-12-24_Transfer-LTC-转账dApp-HW钱包.md) | 拆为 BCH、DOGE、LTC 三个入口，保留原金额和 Max，复核实际粉尘限制。 |
| [OK-23812](https://onekeyhq.atlassian.net/browse/OK-23812) | SOL主币转账-硬件钱包 | 未映射 | [SOL](../testcases/cases/transfer/2026-12-24_Transfer-SOL-转账dApp-HW钱包.md) | 保留 0 SOL，补最小正金额，区分消息哈希和明文收发地址。 |
| [OK-23854](https://onekeyhq.atlassian.net/browse/OK-23854) | SOL代币转账-硬件钱包 | 未映射 | [SOL](../testcases/cases/transfer/2026-12-24_Transfer-SOL-转账dApp-HW钱包.md) | 保留未内置 $CWIF 和 USDC Max，增加 USDC 最小值与中间值。 |
| [OK-27599](https://onekeyhq.atlassian.net/browse/OK-27599) | SOL-dApp-硬件钱包 | 未映射 | [SOL](../testcases/cases/transfer/2026-12-24_Transfer-SOL-转账dApp-HW钱包.md) | Raydium 兑换与 GMGN 消息验签分开，Mini / Classic 消息不支持，Pure 仅纳入消息组。 |
| [OK-23845](https://onekeyhq.atlassian.net/browse/OK-23845) | NFT单个转账-硬件钱包 | 未映射 | [EVM](../testcases/cases/transfer/2026-12-24_Transfer-EVM-转账dApp-HW钱包.md)、[SOL](../testcases/cases/transfer/2026-12-24_Transfer-SOL-转账dApp-HW钱包.md) | Polygon ERC-721、ERC-1155 归 EVM，Solana NFT 归 SOL，分别核归属和数量。 |
| [OK-23893](https://onekeyhq.atlassian.net/browse/OK-23893) | NEAR主币转账-硬件钱包 | 未映射 | [NEAR](../testcases/cases/transfer/2026-12-24_Transfer-NEAR-转账dApp-HW钱包.md) | 保留 0 NEAR，域名与地址分别对照受控账户2。 |
| [OK-25250](https://onekeyhq.atlassian.net/browse/OK-25250) | NEAR代币转账-硬件钱包 | 未映射 | [NEAR](../testcases/cases/transfer/2026-12-24_Transfer-NEAR-转账dApp-HW钱包.md) | 指定 REF 合约 `token.v2.ref-finance.near`，覆盖最小正金额、0.00001、Max、拒签、断连与回执恢复，单独核 NEAR 费用。 |
| [OK-23921](https://onekeyhq.atlassian.net/browse/OK-23921) | SUI主币转账-硬件钱包 | 未映射 | [SUI](../testcases/cases/transfer/2026-12-24_Transfer-SUI-转账dApp-HW钱包.md) | 保留 0、0.11 和 Max，按盲签字段核对请求。 |
| [OK-28265](https://onekeyhq.atlassian.net/browse/OK-28265) | SUI代币转账-硬件钱包 | 未映射 | [SUI](../testcases/cases/transfer/2026-12-24_Transfer-SUI-转账dApp-HW钱包.md) | 保留 USDC 的 0、0.00001 和 Max，另核 SUI 费用。 |
| [OK-27601](https://onekeyhq.atlassian.net/browse/OK-27601) | SUI-dApp-硬件钱包 | 未映射 | [SUI](../testcases/cases/transfer/2026-12-24_Transfer-SUI-转账dApp-HW钱包.md) | 三个站点独立报价，区分拒签、成交及最低到账。 |
| [OK-23996](https://onekeyhq.atlassian.net/browse/OK-23996) | CFX主币转账-硬件钱包 | 未映射 | [CFX](../testcases/cases/transfer/2026-12-24_Transfer-CFX-转账dApp-HW钱包.md) | 保留 0、0.0023 与 Max，核对 Core Space 地址及费用上限。 |
| [OK-28264](https://onekeyhq.atlassian.net/browse/OK-28264) | CFX代币转账-硬件钱包 | 未映射 | [CFX](../testcases/cases/transfer/2026-12-24_Transfer-CFX-转账dApp-HW钱包.md) | 保留 cMOON 合约与 0、0.0023、Max，分开核算代币和 CFX 费用。 |
| [OK-27603](https://onekeyhq.atlassian.net/browse/OK-27603) | CFX-dApp-硬件钱包 | 未映射 | [CFX](../testcases/cases/transfer/2026-12-24_Transfer-CFX-转账dApp-HW钱包.md) | 保留 MoonSwap 并按设备区分未解析数据与 CFX 展示。 |
| [OK-23945](https://onekeyhq.atlassian.net/browse/OK-23945) | Aptos主币转账-硬件钱包 | 未映射 | [Aptos](../testcases/cases/transfer/2026-12-24_Transfer-Aptos-转账dApp-HW钱包.md) | 截图标 Generic。保留 APT 零额与 Classic Pure 主币组，不改远端类型。 |
| [OK-28273](https://onekeyhq.atlassian.net/browse/OK-28273) | Aptos代币转账-硬件钱包 | 未映射 | [Aptos](../testcases/cases/transfer/2026-12-24_Transfer-Aptos-转账dApp-HW钱包.md) | 按 USDC 核 0、0.000001 和 Max，避免误用 USDt，费用为 APT。截图标 Generic，手动步骤以外的定义和引用另核。 |
| [OK-27602](https://onekeyhq.atlassian.net/browse/OK-27602) | Aptos-dApp-硬件钱包 | 未映射 | [Aptos](../testcases/cases/transfer/2026-12-24_Transfer-Aptos-转账dApp-HW钱包.md) | 补 Thala 兑换拒绝与重连，盲签只要求设备可见字段。 |
| [OK-24021](https://onekeyhq.atlassian.net/browse/OK-24021) | ALGO主币转账-硬件钱包 | 未映射 | [ALGO](../testcases/cases/transfer/2026-12-24_Transfer-ALGO-转账dApp-HW钱包.md) | 保留 0 ALGO 搭配 123456789、0.0001 搭配 onekey 和 Max 空 Note。 |
| [OK-28271](https://onekeyhq.atlassian.net/browse/OK-28271) | ALGO代币转账-硬件钱包 | 未映射 | [ALGO](../testcases/cases/transfer/2026-12-24_Transfer-ALGO-转账dApp-HW钱包.md) | 保留 0 USDC 搭配 123456789、0.0001 空 Note 和 Max 搭配 onekey，核 Asset ID。 |
| [OK-27605](https://onekeyhq.atlassian.net/browse/OK-27605) | ALGO-dApp-硬件钱包 | 未映射 | [ALGO](../testcases/cases/transfer/2026-12-24_Transfer-ALGO-转账dApp-HW钱包.md) | 按更新后的正文，Mini、Classic、1S、Touch、Pro 均核交易预览、金额、收发地址、费用及查看数据。Pro2 按支持范围同测。 |
| [OK-24016](https://onekeyhq.atlassian.net/browse/OK-24016) | TRON主币转账-硬件钱包 | 未映射 | [TRON](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md) | 保留最小值和 Max，增加中间值及带宽、实际燃烧 TRX 对账。 |
| [OK-28275](https://onekeyhq.atlassian.net/browse/OK-28275) | TRON代币转账-硬件钱包 | 未映射 | [TRON](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md) | 保留免费能量回归的历史地址，仅在核实归属受控账户2且持有 USDT 后使用。对比领取前后资源、估费及实际燃烧量，异常时停止。 |
| [OK-27604](https://onekeyhq.atlassian.net/browse/OK-27604) | TRON-dApp-硬件钱包 | 未映射 | [TRON](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md) | 在 Tronscan 主网分别核对能量、带宽质押与解押、解冻记录。 |
| [OK-26474](https://onekeyhq.atlassian.net/browse/OK-26474) | Nervos主币转账-硬件钱包 | 未映射，空白或占位 | [Nervos](../testcases/cases/transfer/2026-12-24_Transfer-Nervos-转账dApp-HW钱包.md) | 按确认的 61 CKB 与 Max 核对盲签及 Cell 找零。 |
| [OK-27495](https://onekeyhq.atlassian.net/browse/OK-27495) | Nervos代币转账-硬件钱包 | 未映射，空白或占位 | [Nervos](../testcases/cases/transfer/2026-12-24_Transfer-Nervos-转账dApp-HW钱包.md) | 自定义添加 `TEST_1ST_`，核对盲签、代币净额及附带 CKB。 |
| [OK-24024](https://onekeyhq.atlassian.net/browse/OK-24024) | Cardano主币转账-硬件钱包 | 未映射 | [Cardano](../testcases/cases/transfer/2026-12-24_Transfer-Cardano-转账dApp-HW钱包.md) | 旧表 1 与 Max，按 ADA 模板补 0.9 拦截与中间值。 |
| [OK-28268](https://onekeyhq.atlassian.net/browse/OK-28268) | Cardano代币转账-硬件钱包 | 未映射 | [Cardano](../testcases/cases/transfer/2026-12-24_Transfer-Cardano-转账dApp-HW钱包.md) | 原表未指定资产。用 MELD 和 BANK 验证指纹、附带 ADA、路径和找零。 |
| [OK-27606](https://onekeyhq.atlassian.net/browse/OK-27606) | Cardano-dApp-硬件钱包 | 未映射 | [Cardano](../testcases/cases/transfer/2026-12-24_Transfer-Cardano-转账dApp-HW钱包.md) | 保留 Sundae 优先、Nami 连接及替代站点。大屏按实际存在的哈希逐项核对。 |
| [OK-24145](https://onekeyhq.atlassian.net/browse/OK-24145) | Cosmos主币转账-硬件钱包 | 未映射 | [Cosmos](../testcases/cases/transfer/2026-12-24_Transfer-Cosmos-转账dApp-HW钱包.md) | 保留七条网络参数及备注，补 511 / 512 / 513 UTF-8 字节。Juno 只出现在机型表，未作为旧参数行。 |
| [OK-28214](https://onekeyhq.atlassian.net/browse/OK-28214) | Cosmos代币转账-硬件钱包 | 未映射 | [Cosmos](../testcases/cases/transfer/2026-12-24_Transfer-Cosmos-转账dApp-HW钱包.md) | 保留完整 IBC denom 和三档数量，核对原始整数、备注和 OSMO 费用。 |
| [OK-27607](https://onekeyhq.atlassian.net/browse/OK-27607) | Cosmos-dApp-硬件钱包 | 未映射 | [Cosmos](../testcases/cases/transfer/2026-12-24_Transfer-Cosmos-转账dApp-HW钱包.md) | 保留 Osmosis 兑换与 Cosmos Hub ±0.01 ATOM。解除委托不再套用 Delegate。 |
| [OK-23898](https://onekeyhq.atlassian.net/browse/OK-23898) | Kaspa转账-硬件钱包 | 未映射 | [Kaspa](../testcases/cases/transfer/2026-12-24_Transfer-Kaspa-转账dApp-HW钱包.md) | KAS 按机型和固件分明文或盲签，SILVER 样本为 0.2，KRC-20 两笔均盲签，第二笔拒签单独查账。 |
| [OK-23906](https://onekeyhq.atlassian.net/browse/OK-23906) | Filecoin转账-硬件钱包 | 未映射 | [Filecoin](../testcases/cases/transfer/2026-12-24_Transfer-Filecoin-转账dApp-HW钱包.md) | 保留 0、0.001 和 Max，区分费用上限和链上实际扣款。 |
| [OK-23927](https://onekeyhq.atlassian.net/browse/OK-23927) | Nexa转账-硬件钱包 | 未映射，空白或占位 | [Nexa](../testcases/cases/transfer/2026-12-24_Transfer-Nexa-转账dApp-HW钱包.md) | 保留 OK-20830 的 5.46 NEXA 样本，Classic 1S 和 Pro 均盲签。 |
| [OK-24149](https://onekeyhq.atlassian.net/browse/OK-24149) | Polkdot转账-硬件钱包 | 未映射 | [Polkadot](../testcases/cases/transfer/2026-12-24_Transfer-Polkadot-转账dApp-HW钱包.md) | 保留 Polkadot Asset Hub 的 0 DOT，按实际网络核 HDX 与 BNC，补 Asset Hub 代币。 |
| [OK-27608](https://onekeyhq.atlassian.net/browse/OK-27608) | Polkdot-dApp-硬件钱包 | 未映射 | [Polkadot](../testcases/cases/transfer/2026-12-24_Transfer-Polkadot-转账dApp-HW钱包.md) | 按用户确认恢复 Polkadot.js 自转 0.0001 DOT 和 Astar 增质押、解押各 1 ASTR，分别核明文和盲签。 |
| [OK-31769](https://onekeyhq.atlassian.net/browse/OK-31769) | TON 代币转账-硬件钱包 | 未映射 | [TON](../testcases/cases/transfer/2026-12-24_Transfer-TON-转账dApp-HW钱包.md) | 按更新后的正文保留 NOT 0.000000001 / onekey1010、USDT Max / 1234567、GOMINING 0.001 / qatest。未内置样本核 UNKN。 |
| [OK-31768](https://onekeyhq.atlassian.net/browse/OK-31768) | TON 主币转账-硬件钱包 | 未映射 | [TON](../testcases/cases/transfer/2026-12-24_Transfer-TON-转账dApp-HW钱包.md) | 按新表补齐 Classic / 1S，与 Touch / Pro 同核数量、TON、收发地址和备注。保留 123456789 与 onekey。 |
| [OK-31745](https://onekeyhq.atlassian.net/browse/OK-31745) | TON-dApp-硬件钱包 | 未映射 | [TON](../testcases/cases/transfer/2026-12-24_Transfer-TON-转账dApp-HW钱包.md) | 保留 OpenMask 兑换、EVAA 登录及质押赎回，排除移动端。补 Classic 1S 与 Pro 的 Omniston 开关及恢复对照，原评论与两张截图链接保留在用例内。 |
| [OK-23939](https://onekeyhq.atlassian.net/browse/OK-23939) | Monero - 转账 - 硬件钱包（Touch/Pro） | 已映射，表格一致 | [Monero](../testcases/cases/transfer/2026-11-07_Transfer-Monero转账-HW钱包.md) | 原表一致。仅 Touch / Pro 标准路径 XMR。段落换行归一后相同，统一标题不扩展能力。 |
| [OK-26475](https://onekeyhq.atlassian.net/browse/OK-26475) | Neurai转账-硬件钱包 | 未映射，空白或占位 | [Neurai](../testcases/cases/transfer/2026-12-24_Transfer-Neurai-转账dApp-HW钱包.md) | Classic 1S 和 Pro 明文显示 XNA 金额、币名、收款地址、费用及总额。 |
| [OK-24022](https://onekeyhq.atlassian.net/browse/OK-24022) | XRP转账-硬件钱包 | 未映射 | [XRP](../testcases/cases/transfer/2026-12-24_Transfer-XRP-转账dApp-HW钱包.md) | 保留 0.001 与标签 1234567890、Max 空标签，增加标签 0 和整数边界。 |
| [OK-24951](https://onekeyhq.atlassian.net/browse/OK-24951) | 闪电网络 - 转账/dApp-HW钱包 | 已映射，表格一致 | [闪电网络](../testcases/cases/transfer/2026-04-17_Transfer-闪电网络-转账dApp-HW钱包.md) | 原表一致。保留原发票与 dApp 范围，只统一文档标题。 |
| [OK-27626](https://onekeyhq.atlassian.net/browse/OK-27626) | Nostr-dApp-硬件钱包 | 未映射 | [Nostr](../testcases/cases/transfer/2026-12-24_Transfer-Nostr-转账dApp-HW钱包.md) | 保留 LNFi 转账入口触发的 Nostr 消息签名。事件可验签不等于已支付。 |
| [OK-31777](https://onekeyhq.atlassian.net/browse/OK-31777) | SCDO代币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [SCDO](../testcases/cases/transfer/2026-12-24_Transfer-SCDO-转账dApp-HW钱包.md) | 按九个候选合约任选其一，核 UNKN 和两款设备的金额差异。 |
| [OK-31778](https://onekeyhq.atlassian.net/browse/OK-31778) | SCDO主币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [SCDO](../testcases/cases/transfer/2026-12-24_Transfer-SCDO-转账dApp-HW钱包.md) | 按主币三档核对解析字段、取消及回执异常。 |
| [OK-31786](https://onekeyhq.atlassian.net/browse/OK-31786) | SCDO-dApp-硬件钱包（Pro/Classic 1s） | 未映射 | [SCDO](../testcases/cases/transfer/2026-12-24_Transfer-SCDO-转账dApp-HW钱包.md) | 日常用 SCDO Demo，核实余额、From、Sign Transaction 自动广播一次及拒签不广播，按 ecRecover 核对账户。 |
| [OK-32117](https://onekeyhq.atlassian.net/browse/OK-32117) | Alephium主币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [Alephium](../testcases/cases/transfer/2026-12-24_Transfer-Alephium-转账dApp-HW钱包.md) | ALPH 最小值和 Max 留存额分别校验，Classic 1S 验证 15、16、17 个输入。 |
| [OK-32116](https://onekeyhq.atlassian.net/browse/OK-32116) | Alephium代币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [Alephium](../testcases/cases/transfer/2026-12-24_Transfer-Alephium-转账dApp-HW钱包.md) | 按 USDC 样本核 Token ID、原始数量、随转 ALPH 和找零。 |
| [OK-32122](https://onekeyhq.atlassian.net/browse/OK-32122) | Alephium-dApp-硬件钱包（Pro/Classic 1s） | 未映射 | [Alephium](../testcases/cases/transfer/2026-12-24_Transfer-Alephium-转账dApp-HW钱包.md) | 保留 Ayin / Elexium。使用 Desktop，Extension Wallet 为站点选项。 |
| [OK-34345](https://onekeyhq.atlassian.net/browse/OK-34345) | BenFen主币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [BenFen](../testcases/cases/transfer/2026-12-24_Transfer-BenFen-转账dApp-HW钱包.md) | BFC 仅盲签，核对签名者、数据与 Max 实际发送量。 |
| [OK-34346](https://onekeyhq.atlassian.net/browse/OK-34346) | BenFen代币转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [BenFen](../testcases/cases/transfer/2026-12-24_Transfer-BenFen-转账dApp-HW钱包.md) | BUSD、BF_USDC 仅盲签，核实代币精度与到账。 |
| [OK-34347](https://onekeyhq.atlassian.net/browse/OK-34347) | BenFen-dApp-硬件钱包（Pro/Classic 1s） | 未映射 | [BenFen](../testcases/cases/transfer/2026-12-24_Transfer-BenFen-转账dApp-HW钱包.md) | 保留跨链双端账户、方向、到账与拒签恢复，Swap 选测。 |
| [OK-36367](https://onekeyhq.atlassian.net/browse/OK-36367) | Neo N3转账-硬件钱包（Pro/Classic 1s） | 未映射，空白或占位 | [Neo N3](../testcases/cases/transfer/2026-12-24_Transfer-Neo%20N3-转账dApp-HW钱包.md) | 转账仅覆盖 NEO、GAS，保留 Classic 1S 金额排版回归。 |
| [OK-36368](https://onekeyhq.atlassian.net/browse/OK-36368) | Neo N3-dApp-硬件钱包（Pro/Classic 1s） | 未映射 | [Neo N3](../testcases/cases/transfer/2026-12-24_Transfer-Neo%20N3-转账dApp-HW钱包.md) | 保留 Flamingo / NeoLine、未知格式、签名者和非空数据，补拒签恢复。 原场景已并入 OK-36367，编号现用于 LTC。 |
| [OK-34728](https://onekeyhq.atlassian.net/browse/OK-34728) | Stellar - 转账/dApp - 硬件钱包 | 已映射，表格一致 | [Stellar](../testcases/cases/transfer/2026-01-07_Transfer-Stellar-转账dApp-HW钱包.md) | 原表一致。保留 XLM、Asset、Contract Token 拦截和 Aqua 盲签，统一标题。 |
| [OK-23820](https://onekeyhq.atlassian.net/browse/OK-23820) | Zcash - 转账 - 硬件钱包（Pro2/Neo） | 已映射，表格一致 | [Zcash](../testcases/cases/transfer/2026-11-05_Transfer-Zcash转账-HW钱包.md) | 原表一致。保留 Pro2 / Neo 的 ZEC 专项，附件 index.html 留在 Jira，不增加 dApp。 |
| [OK-11605](https://onekeyhq.atlassian.net/browse/OK-11605) | Starknet - 转账/dApp - 硬件钱包 | 已映射，表格一致 | [Starknet](../testcases/cases/transfer/2026-11-27_Transfer-Starknet转账-HW钱包.md) | 原表一致。保留既有 Starknet 专项范围和业务表，只统一标题。 |

## 需核实的条件

| 范围 | 执行前需要的依据 |
| --- | --- |
| [TRON](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md) | 核实历史地址是否仍属受控账户2、各机型 TRC-20 解析与合约显示范围。 |
| [TON](../testcases/cases/transfer/2026-12-24_Transfer-TON-转账dApp-HW钱包.md) | 核实当前版本 Classic 1S 关闭 Omniston 后是否仍报错，记录 Pro 对照结果。Comment 长度上限与单位另核，不阻塞原稿三组代币参数。 |
| ALGO | 确认受测版本的 Note 字节上限 L。设备 Data 按字节核对中文、Emoji 和特殊字符。 |
| [Aptos](../testcases/cases/transfer/2026-12-24_Transfer-Aptos-转账dApp-HW钱包.md) | 核实 OK-28273 的 Xray Generic Definition、自动化引用和执行历史。 |

## 同步范围

2026-12-24 按网络合并后，32 份源文件对应 32 个既有 Test。上表列出当前目标，[同步映射](../jira-test-mapping.json)记录文件、编号及回读结果。修改范围为标题与描述，独立的 Xray Steps 不在同步范围内。

- EVM 使用普通主币转账 OK-23887，其他网络有主币转账编号时沿用该编号。Neo N3 在 OK-36367 中包含 Flamingo。
- BCH 沿用原 BTC Fork 的 OK-24028。DOGE 使用原单笔加速的 OK-24493，LTC 使用原 Neo N3 dApp 的 OK-36368。两个旧场景已分别纳入 EVM 与 Neo N3，原编号不再作为独立专项。
- 其他来源单保留，原有三个 EVM 签名专项仍按各自文件独立映射。
