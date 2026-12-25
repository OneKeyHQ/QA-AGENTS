# Browser - 默认钱包设置（EXT）

> 规则文档：`docs/qa/rules/browser-rules.md` §2、§5、§7.2
> 测试端：Extension
> Jira Test：[OK-23932](https://onekeyhq.atlassian.net/browse/OK-23932)

## 前置条件与测试数据

1. 使用干净的插件配置，为各站点准备相应网络地址。每组从未授权状态开始，用站点通用注入入口核对实际唤起的钱包。不要在钱包列表主动指定 OneKey。每次唤起后取消，核对站点无地址、连接管理无新增授权，再刷新。
2. 按下表逐站检查开关和右键菜单。联动组使用不同来源 A、B、C，另为 A 准备同协议、主机、端口下的不同路径及一个独立子域。每组恢复初始开关和排除列表，结束后还原。

| 分组 | 站点 |
| --- | --- |
| EVM、BTC、Cosmos | [Uniswap](https://app.uniswap.org/swap)、[UniSat](https://hk.unisat.io/)、[Osmosis](https://app.osmosis.zone/) |
| Aptos、Sui、Solana、Cardano | [Liquidswap](https://liquidswap.com/)、[Suiswap](https://suiswap.app/)、[Raydium](https://raydium.io/swap/)、[Minswap](https://app.minswap.org/) |
| Tron、Polkadot、Conflux、Lightning | [Tronscan](https://tronscan.org/)、[Astar Portal](https://portal.astar.network/)、[MoonSwap](https://moonswap.fi/)、[LN Blackjack](https://www.lnblackjack.com/) |

## 1. 全局开关

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 关闭并恢复默认钱包 | 1. 关闭开关，重开设置并在各站刷新后选择注入连接<br>2. 从另一入口重新开启，再刷新并连接 | 1. 关闭后两处开关均关闭，隐藏排除指引，**通用注入入口不唤起 OneKey**<br>2. 开启后指引恢复，站点唤起 OneKey，弹窗来源与当前站点一致<br>3. 取消后站点未取得账户权限 |
| ❗️❗️P0❗️❗️ | 关闭状态从站点恢复 | 分别从空排除列表、已排除 A 和 B 开始，关闭全局开关。在 A 右键选择「将 OneKey 设置为默认钱包」，刷新 A、B、C 后连接 | 1. 两组均出现设置提示，全局开关恢复为**开启**<br>2. 空列表组 A、B、C 均可唤起 OneKey<br>3. 已有排除组仅移除 A，A、C 可唤起，B 仍在排除列表且不唤起 |
| P1 | 新安装，尚无排除站点 | 分别从设置和插件悬浮窗口进入「默认钱包设置」 | 1. 两处「设置 OneKey 为默认钱包」均**默认开启**<br>2. 显示添加排除站点的操作指引 |

## 2. 按站点排除

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 全局开启，单站切换 | 1. 从右键菜单取消在该 DApp 上使用 OneKey，刷新后连接<br>2. 右键重新设为默认钱包，刷新后再次连接 | 1. 取消时出现提示，**站点加入排除列表**，刷新后不唤起 OneKey<br>2. 恢复时出现提示，站点从排除列表移除，刷新后可再次唤起 |
| ❗️❗️P0❗️❗️ | 同源路径与跨来源隔离 | 排除 A，刷新 A 的两条路径、独立子域及 C，逐一连接。再排除 B 并重启插件，刷新 A、B、C 后连接 | 1. A 的两个路径均不唤起 OneKey，列表只记录该来源一次<br>2. 独立子域和 C 仍可唤起<br>3. 重启后列表按 **B、A** 倒序显示，只有 C 可唤起，取消后没有新授权 |
| ❗️❗️P0❗️❗️ | 保留列表后逐项删除 | 1. 预置按先后顺序排除的 A、B，关闭再开启全局开关<br>2. 移除 A，刷新 A、B 并连接<br>3. 移除 B，刷新 B 后连接 | 1. 关闭时列表隐藏，重新开启时仍为 **B、A**<br>2. 移除 A 后仅剩 B，仅 A 恢复唤起<br>3. 移除 B 后无排除项，B 恢复唤起，重新打开设置仍为空 |
| P1 | 列表滚动边界 | 以当前窗口一屏能完整显示的条数 N 为准，依次排除 N−1、N、N+1 个不同来源，滚到末尾再回顶部，删除最早项后重开 | 1. 三组条数与已排除来源数一致，首项为最后排除的站点<br>2. N+1 组可滚到最早项，未重复或漏项<br>3. 删除后剩 **N** 条，其他来源顺序不变 |
