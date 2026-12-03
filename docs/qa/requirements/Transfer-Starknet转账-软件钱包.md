# Starknet 转账 - 软件钱包

- 验收范围为 Starknet 主网软件钱包的 STRK、ERC-20 公开转账，STRK20 隐私余额及转账，以及 Starknet DApp 连接与兑换。
- 普通转账使用两个有余额的 HD 账户互转，默认 Argent 账户与 OpenZeppelin 账户各覆盖一次签名和广播。私钥钱包复用已激活账户主流程核对一次，使用专用测试钱包。
- Starknet 账户已创建、可收款时，仍可能尚未完成链上激活。激活前向该地址转入至少 15 STRK 作为费用准备金。未激活账户首次发送需先确认一笔「账户激活」交易，再确认转账。
- STRK20 的公开余额与隐私余额在同一 Starknet 主网上分别展示。未激活账户首次开启隐私模式需先确认一笔「账户激活」交易，等待链上确认和网络冷却后再确认隐私注册。已激活账户直接确认隐私注册。隐私验收另覆盖转为隐私、隐私发送、转为公开、余额与历史恢复。测试环境须开放 STRK20，并提供能提交隐私交易的 RPC 和池内资产。
- 在 OneKey App 内置浏览器打开 Ekubo Swap，使用 Starknet 主网回归，覆盖连接授权、地址回显、刷新、公开余额小额兑换及断开。Vesu 作为质押场景参考。

## 参考

- [App PR #14668](https://github.com/OneKeyHQ/app-monorepo/pull/14668)，合入 x 的比较区间为 `55aeba787d2a8a2a246e2edff07935cacb675848` → `c61b2c8a40bc968b495d88c624b0f04cb3379ce5`。
- [Starknet v3 交易与 STRK 手续费](https://www.starknet.io/developers/roadmap/v3-transactions/)。
- [Circle 原生 USDC 合约](https://www.circle.com/blog/now-available-native-usdc-cctp-on-starknet)。
- [STRK20 官方文档](https://strk20.starknet.io/docs/what-is-strk20)和[主网合约地址](https://strk20.starknet.io/docs/contract-addresses)。
- [Ekubo Swap](https://ekubo.org/swap?chainId=1&modal=wallet)。进入后将兑换网络切到 Starknet 主网。
- [Vesu（质押）](https://vesu.xyz/)。
