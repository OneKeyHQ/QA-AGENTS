# Wallet DeFi 持仓查询接口检查

## 背景与范围

钱包首页的 DeFi 列表偶发网络错误。需要在执行面板单独检查支持链、单链持仓、多链批量查询和主动刷新，并能根据失败详情区分网络中断、服务降级与账户无持仓。沿用 Wallet 的公开 EVM 测试样本。只通过 Wallet 服务查询，不直接调用 DeBank，不执行授权、交易或签名。

每日生产巡检按[每日执行表](../../../.agents/skills/onekey-api-tester/SKILL.md#每日生产巡检)在 Wallet 之后独立运行 DeFi。面板和定时任务复用同一组 58 项只读检查，含 Earn 4 项和钱包 DeFi 54 项。按服务分别继承本轮暂停状态，结果合并至同一份日报。

## 接口和样本

| 编号 | 钱包动作 | 请求 |
| --- | --- | --- |
| API-DEFI-005 | 加载支持链 | `GET /wallet/v1/portfolio/chains`，无查询参数 |
| API-DEFI-006–011 | 单链持仓 | 依次为 Ethereum、Base、Arbitrum、BNB Chain、Optimism、Polygon |
| API-DEFI-012 | 双链查询 | Ethereum 和 Base |
| API-DEFI-013 | 单批 10 链 | 上述 6 链加 Avalanche、zkSync、Linea 和 Scroll |
| API-DEFI-014 | 主动刷新 | Ethereum，`isForceRefresh=true` |
| API-DEFI-015–030、032–054 | 补齐单链 | 其余 39 条 EVM 网络分别请求，与 006–011 合计 45 条 |
| API-DEFI-055–059 | 所有网络 | 按客户端分批，覆盖同一账户的全部 45 条网络，每批分别为 10、10、10、10、5 条 |

006 至 059 中已登记的用例只使用 `POST /wallet/v1/portfolio/positions`。JSON 包含 `accountAddress`、`networkId` 和 `isForceRefresh`。单链传字符串，多链按网络 ID 字符串排序后传数组。同一批共用一个账户和地址。常规查询关闭主动刷新。以 2026-12-15 测试环境支持链目录为基准。2026-12-16 确认 B² Mainnet（`evm--223`）已下架，保留 031 空位，单链和批量均不再请求。005 先检查目录结构和重复项，再排除 B² 并核对其他网络变化。新增网络先核实账户、地址格式和样本，再追加稳定编号。不能将 EVM 地址用于非 EVM 链。

## 判定和局限

按 [DeFi 测试规则 §10](../rules/defi-rules.md#10-wallet-defi-持仓接口) 判定。失败时在面板展开脱敏请求、响应和耗时。没有完整响应时记录网络错误，不将本地网络问题归因给 DeBank。客户端可能回退到单链，接口检查保留原请求结果。未取得带 DeBank 来源的非缓存仓位时，无法据此确认实时持仓可用。

## 依据与变更

- 2026-12-15 用户确认覆盖全部支持网络。按客户端 `protocolValueUtils.ts` 的估值逻辑兼容已提供有效估值但省略单价的奖励，保留金额和其他字段检查。

- OneKey 客户端 `app-monorepo@69a579bad8` 的 `packages/kit-bg/src/services/ServiceDeFi.ts`、`packages/shared/types/defi.ts`、`packages/kit/src/hooks/buildAllNetworkRequestBatches.ts` 和 `packages/kit/src/views/Home/components/DeFiListBlock/DeFiListBlock.tsx`。
- Apifox 项目 3790406 中的接口路径和方法与客户端一致。持仓请求示例使用设备证书，两个接口的响应示例均为序列号，不能用于断言持仓。以客户端调用与字段类型设计本地检查，未确认云端场景关联。
- 2026-12-15 新增 [10 条 Wallet DeFi 查询](../../../src/tests/api/modules/wallet-defi.mjs) 和 [离线故障用例](../../../scripts/qa/api-wallet-defi.test.mjs)。原有 Earn 4 项独立保留。
