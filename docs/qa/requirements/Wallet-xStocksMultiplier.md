# xStocks Multiplier

> 模块：Wallet / Transfer / Swap
> 功能：当前已接入的 Solana xStocks 乘数余额显示与交易金额换算
> 测试端：Android / iOS / Desktop / Extension / Web
> 范围：OneKey 当前只接入 Solana。TON、EVM 的 xStocks 不在现行测试范围。

## 需求背景

xStocks 的现金股息会自动再投资；股票拆分与反向拆分会改变每个代币代表的权益数量。Solana 上链上原始余额不变，钱包按乘数计算可见余额，交易按可见余额换回原始数量后上链。

## 功能规则

| 业务模块 | 功能 | 适用条件 | 处理规则 | 例外情况 |
| --- | --- | --- | --- | --- |
| Wallet / Transfer / Swap | Solana xStocks 乘数 | 当前已接入的 Solana Token-2022 Scaled UI Amount | 原始余额保持不变。可见余额为 `raw × multiplier`。用户输入显示量，构建时按代币精度向下截断为 `display ÷ multiplier`，用原始最小单位上链。MAX 直接使用全部 raw，不再做除法 | 普通 SPL 不含该扩展时按 raw 显示和转账，不套用其他 xStocks 的乘数 |
| Wallet / Transfer / Swap | 乘数生效与保护窗口 | 已读到 pending 乘数和 activation timestamp | 到点前使用当前乘数，到点后刷新首页、详情、转账、确认页、历史和 Swap。生效时刻 T 前后各 15 分钟暂停该代币的转账、MAX、Swap 构建和提交 | T−900 秒与 T+900 秒两个端点的可用状态待确认，不判通过或失败。窗口外重新取当前有效乘数 |
| Wallet | 乘数数据异常 | 已有一次有效乘数 | 超时、失败、字段缺失、0 或负值时保留上次有效乘数，不把余额归零，也不用非法乘数构建交易 | 恢复后的有效值优先于迟到的无效响应 |

乘数从 Solana mint 的 Scaled UI Amount 扩展读取。客户端保存 pending 值与生效时间，到点切换并刷新缓存。

## 当前未接入

发行方协议还覆盖 EVM 与 TON。OneKey 当前未接入这两条网络的 xStocks，不把协议上的 `balanceOf()` 或 TEP-0526 写成现行验收。

## 源码实现参考

`x` 分支 `packages/shared/src/utils/tokenRebaseUtils.ts` 的注释和地址判断仍包含 TON。这是实现预留，不改变当前只接入 Solana 的产品范围。

## 参考资料

- https://docs.xstocks.fi/developers/multipliers
- https://solana.com/docs/tokens/extensions/scaled-ui-amount

## 变更记录

| 日期 | 说明 |
| --- | --- |
| 2026-12-25 | 现行手动用例收窄为核验已拆股 Solana xStocks 的钱包乘数展示。 |
| 2026-12-25 | 用户确认当前只接入 Solana，[OK-33695](https://onekeyhq.atlassian.net/browse/OK-33695) 与本地用例同步收窄。 |
| 2026-07-31 | 初版按发行方协议覆盖 Solana、TON、EVM。 |
