# Browser - DApp 连接 - 注入连接

> 规则文档：`docs/qa/rules/browser-rules.md` §2、§5、§7、§8.1
> 测试端：iOS / Android / Desktop 内置浏览器、Extension 注入页面
> Jira Test：[OK-24615](https://onekeyhq.atlassian.net/browse/OK-24615)

## 前置条件与测试数据

1. 使用隔离测试配置，启用 OneKey 注入。准备软件、硬件、私钥、外部及观察账户，记录对应网络、地址或公钥与派生路径。涉及默认账户时使用「将 DApp 账户对齐至钱包」，各组开始前断开目标站点。
2. 按下表逐行执行，在每个仍提供对应入口的站点核对授权。仅使用受控测试账户，站点迁移或入口缺失时记录具体样本和阻塞原因。仅连接，不发起签名或支付。
3. 准备两组可区分的 Solana 账户 A2、B3 和两条 BTC 派生路径。每次切换前记录当前站点与对照站点的连接。账户移除只使用可恢复的临时钱包，结束后撤销本组授权并恢复路径、网络和账户设置。

| 网络 | 连接入口 | 原单站点 |
| --- | --- | --- |
| EVM | MetaMask | [uniswap](https://app.uniswap.org/swap)、[opensea](https://opensea.io/)、[blur](https://blur.io/collections)、[pancakeswap](https://pancakeswap.finance/ifo) |
| BTC | UniSat | [Magic Eden](http://magiceden.io)、[Unisat](https://hk.unisat.io/)、[ordinals](https://ordinals.market/) |
| Lightning | Alby / WebLN | [LN Markets](https://lnmarkets.com/en)、[lnblackjack](https://www.lnblackjack.com/)、[iris](https://iris.to/) |
| Nostr | NIP-07 | [nostrassets](https://mainnet.nostrassets.com/)、[blogstack](https://blogstack.io/)、[broadcstr](https://www.broadcstr.com/)、[nostr](https://nostr.kiwi/app) |
| Cosmos | Keplr | [osmosis](https://app.osmosis.zone/?from=ATOM&to=OSMO)、[keplr](https://wallet.keplr.app/chains/cosmos-hub) |
| Aptos | Petra、Martian | [liquidswap](https://liquidswap.com/#/)、[aptosnames](https://www.aptosnames.com/) |
| Sui | Sui Wallet | [suiswap](https://suiswap.app/)、[cetus](https://app.cetus.zone/)、[Capy](https://capy.art/) |
| Solana | Phantom | [raydium](https://raydium.io/swap/)、[jupiter](https://jup.ag/swap/SOL-DUST)、[kamino](https://app.kamino.finance/?filter=all) |
| Cardano | Nami | [minswap](https://app.minswap.org/zh-CN/swap)、[sundae](https://app.sundae.fi/exchange)、[dexhunter](https://app.dexhunter.io/?utm_source=DappRadar&utm_medium=deeplink&utm_campaign=visit-website) |
| Conflux | Fluent | [moonswap](https://moonswap.fi/exchange/swap)、[shuttleflow](https://shuttleflow.io/) |
| Tron | TronLink | [tronscan](https://tronscan.org/#/sr/wallet-stake-home)、[sun](https://sun.io/#/home)、[just](https://just.tronscan.org/#/home) |
| Polkadot | Polkadot.js | [portal.astar](https://portal.astar.network/astar/assets)、[polkadot.js](https://polkadot.js.org/apps/#/accounts) |
| Alephium | Extension | [ayin.app](https://www.ayin.app/swap)、[candyswap](https://candyswap.gg/swap) |
| TON | OpenMask | [ston.fi](https://app.ston.fi/swap)、[evaa](https://app.evaa.finance/token/stTON) |

## 1. 单站点与多网络

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 各网络首次授权 | 逐组选择表中入口，核对域名、请求权限和账户，确认后在站点及连接管理查看结果 | 1. OneKey 展示实际请求来源与对应网络，不混入其他标签的账户<br>2. 站点取得**本次授权的地址或公钥**，管理页记录相同来源和网络<br>3. 仅授予所选权限，未签名、未提交交易 |
| ❗️❗️P0❗️❗️ | 拒绝与中断后重试 | 从未授权状态分别在授权页拒绝、未选定前切到后台再返回并取消，查询本站与另一来源的连接，再发起并同意 | 1. 取消或拒绝未授予地址权限，管理页未新增记录<br>2. 另一来源的账户和网络未变<br>3. 重试须重新授权，仅本站获得**最后选择的地址**，无重复连接 |
| ❗️❗️P0❗️❗️ | Blogstack 双协议，Desktop / Extension | 同一站点依次连接 Nostr、Lightning，分别查询站点身份与管理页 | 1. 同一来源同时保留**两个协议**的授权<br>2. Nostr 返回预置公钥，Lightning 对应预置账户，未互相覆盖 |
| ❗️❗️P0❗️❗️ | 同源三标签 | 打开三个 Magic Eden 标签，分别连接 Polygon、BTC、Solana，切换标签后查看连接管理 | 1. 同一站点同时保留**三个网络**，地址逐链匹配<br>2. 切回各页时未被最后授权的网络覆盖 |
| P1 | 多链示例页 | 在[多链示例页](https://dapp-example.onekeytest.com/multichain)逐个连接可选网络，滚动管理列表至末尾再返回顶部 | 每个已授权网络均能定位到对应账户，首尾条目不重复或遗漏 |

## 2. 切换网络与派生路径

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 授权前后切网 | 1. 在支持 Ethereum 和 Polygon 的站点从 Ethereum 改选 Polygon 后取消授权<br>2. 重新选择 Polygon 并同意，再从发现页切回 Ethereum | 1. 取消后两条网络均未授权，管理页无新增连接<br>2. 同意后站点和管理页均为 **Polygon** 及所选账户地址<br>3. 切回后两处均为 **Ethereum**，以网络标识核对切换，同地址不代替网络判定 |
| ❗️❗️P0❗️❗️ | 站点发起切网 | 已连接 Ethereum，站点请求已添加的 Polygon，拒绝后重发并同意，再切回 Ethereum | 1. 拒绝仅返回给原请求，站点与管理页仍为 **Ethereum**<br>2. 同意后站点网络依次为 **Polygon、Ethereum**，管理页同步更新<br>3. 另一来源的授权不变 |
| ❗️❗️P0❗️❗️ | 首页与请求的网络系列不同或相同 | 首页分别选择 BTC、Arbitrum，各组重新打开 [QuickSwap](https://quickswap.exchange/)，站点选择 Dogechain 并发起连接，核对默认选择后取消 | 1. BTC 组授权页默认选择 EVM 系列首个网络 **Ethereum**<br>2. Arbitrum 组默认选择 **Arbitrum**<br>3. 取消后两组均无新增连接，首页保留本组账户及网络 |
| ❗️❗️P0❗️❗️ | 已连接后修改默认路径 | 以 Taproot 地址连接 UniSat，记录完整地址。在设置中更改 BTC 默认派生路径，重开站点，再恢复原路径 | 1. 两次查看时站点和管理页仍为原 **Taproot 地址**<br>2. 未产生新路径授权或重复连接 |
| P1 | 同系列网络提示 | 在分别支持 EVM、DOT、Cosmos、BTC 的站点内，从发现页切换到该系列另一网络 | 1. 当前网络提示包含目标网络名<br>2. 站点展示的网络与选择一致，实际地址对应目标链 |

## 3. 账户与连接生命周期

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 不同类型的账户 | 1. 在可选网络分别用软件、硬件、私钥、外部和观察账户授权<br>2. 从发现页账户选择器查看另一同链账户并取消，再重新选定 | 1. 授权后站点和管理页均为所选地址，观察账户保持只读<br>2. 选择器只提供账户选择，取消后两处保留原地址<br>3. 选定后两处仅更新为**新账户地址**，网络未变 |
| ❗️❗️P0❗️❗️ | 断开后按首页重新选取 | 首页选择 Solana A2，打开 Magic Eden 连接并断开，首页改选 B3，再次连接 | 1. 首次默认地址为 A2<br>2. 重连默认地址为 **B3**，不复用 A2 |
| ❗️❗️P0❗️❗️ | 目标链尚无账户 | 用没有目标链地址的钱包发起连接，退出后在钱包内创建该地址，再返回重新连接 | 1. 首次授权页提示没有账户，**站点未取得其他地址**<br>2. 重新发起可选新地址，明确同意后才连接 |
| ❗️❗️P0❗️❗️ | 已授权账户被移除 | 从独立快照分别移除已连接的临时账户、其所属临时钱包，返回站点请求账户。选择另一可用账户，先拒绝再授权 | 1. 原连接显示没有可用账户，**旧地址不能继续使用**<br>2. 拒绝后站点未获得替代账户权限<br>3. 明确同意后仅返回新地址，管理页不再使用旧地址 |
