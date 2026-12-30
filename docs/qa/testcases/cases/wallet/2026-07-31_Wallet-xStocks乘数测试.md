# Wallet - xStocks 乘数测试

> 需求文档：`docs/qa/requirements/Wallet-xStocksMultiplier.md`
> 规则文档：`docs/qa/rules/wallet-rules.md`
> 测试端：Android / iOS / Desktop / Extension / Web（以产品支持为准）
> Jira：https://onekeyhq.atlassian.net/browse/OK-33695
> 说明：当前只测 Solana。本批核验已拆股代币的钱包显示数量是否乘上当前乘数。

## 前置条件与测试数据

1. 使用已解锁 HD 钱包，Solana 账户持有 NFLXx，余额大于 0。
2. 执行前记录 NFLXx 链上 raw 与当前乘数。mint `XsEH7wWfJJu2ZT3UCFeVfALnVA6CP5ur7Ee11KmzVpL`。2026-12-25 核对当前乘数为 **10**。
3. 同一账户另持有普通 SPL，例如 USDC，用于对照。

## 1. 拆股代币余额展示

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. Solana 账户持有 NFLXx<br>2. 当前乘数为 10 | 1. 打开钱包首页，查看 NFLXx 数量<br>2. 打开 NFLXx 资产详情，查看数量 | 1. 首页显示数量等于链上 raw × **10**<br>2. 详情显示数量与首页相同<br>3. 两处都不等于未乘乘数的 raw |
| ❗️❗️P0❗️❗️ | NFLXx 首页与详情已显示乘后数量 | 查看 NFLXx 法币估值，并与当前单价核对 | 法币估值等于当前显示数量 × 当前单价，不等于未乘乘数的 raw × 当前单价 |
| P1 | NFLXx 已显示乘后数量 | 下拉刷新首页后再次打开资产详情 | 1. 刷新后仍显示 raw × **10**<br>2. 数量没有再乘一次 **10** |
| P1 | 同一账户同时持有普通 SPL | 打开该普通 SPL 的首页与详情 | 数量等于链上 raw，不套用 NFLXx 的乘数 **10** |

## 变更记录

| 日期 | 版本说明 |
| --- | --- |
| 2026-12-25 | 按当前验收收窄为 Solana 拆股代币的钱包乘数展示。去掉转账、MAX、Swap、保护窗口和注入样本。 |
| 2026-12-25 | 按 OK-33695 现行步骤收窄为 Solana。移除 TON、EVM。 |
| 2026-07-31 | 初版覆盖 Solana、TON 与 EVM。 |
