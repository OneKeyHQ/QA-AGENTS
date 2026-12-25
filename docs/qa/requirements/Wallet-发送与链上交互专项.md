# Wallet 发送与链上交互专项

## 用例索引

按 Jira Test 的业务范围维护用例。发送入口以 iOS、Android、Desktop、Extension 为主。Web 只核对实际提供的地址簿、设置、Swap 或签名记录入口。闪电发票沿用 Transfer 目录中的原文件。

| Jira Test | 手动用例 | 主要核对内容 |
| --- | --- | --- |
| [OK-24175](https://onekeyhq.atlassian.net/browse/OK-24175) | [发送 - 转账规则&租金](../testcases/cases/wallet/2026-04-09_Wallet-发送-转账规则&租金.md) | 保留额、租金、激活和最大值 |
| [OK-23858](https://onekeyhq.atlassian.net/browse/OK-23858) | [发送 - 我的账户（选择地址 - 账户 Tab）](../testcases/cases/wallet/2026-04-11_Wallet-发送-我的账户.md) | 钱包分组、地址路径、联想及选择回填 |
| [OK-23801](https://onekeyhq.atlassian.net/browse/OK-23801) | [发送 - 最近转账](../testcases/cases/wallet/2026-04-03_Wallet-发送-最近转账.md) | 收款人来源、过滤、数量上限和备注 |
| [OK-27116](https://onekeyhq.atlassian.net/browse/OK-27116) | [转账安全检测](../testcases/cases/wallet/2026-12-24_Wallet-转账安全检测.md) | 地址标签、风险确认和域名解析 |
| [OK-24250](https://onekeyhq.atlassian.net/browse/OK-24250) | [闪电网络 - 发票测试](../testcases/cases/transfer/2026-11-23_Transfer-闪电网络-发票测试.md) | 发票生成、失效、扫码及重复支付 |
| [OK-27905](https://onekeyhq.atlassian.net/browse/OK-27905) | [转账白名单](../testcases/cases/wallet/2026-12-24_Wallet-转账白名单.md) | 防护开关、快捷添加和自定义收款方 |
| [OK-25251](https://onekeyhq.atlassian.net/browse/OK-25251) | [Tron-租赁能量与领取补贴](../testcases/cases/wallet/2026-12-24_Wallet-Tron-租赁能量与领取补贴.md) | 资源缺口、租赁费用、领取补贴和两次签名 |
| [OK-27648](https://onekeyhq.atlassian.net/browse/OK-27648) | [签名记录](../testcases/cases/wallet/2026-12-24_Wallet-签名记录.md) | 记录筛选、搜索、保留与清理 |
| [OK-23904](https://onekeyhq.atlassian.net/browse/OK-23904) | [自定义 Hex Data](../testcases/cases/wallet/2026-12-24_Wallet-自定义%20Hex%20Data.md) | 留言编码、合约参数、代币只读数据 |
| [OK-24183](https://onekeyhq.atlassian.net/browse/OK-24183) | [自定义授权额度](../testcases/cases/wallet/2026-12-24_Wallet-自定义授权额度.md) | Swap 与 DApp 的额度编辑、撤销和链上核对 |
| [OK-33590](https://onekeyhq.atlassian.net/browse/OK-33590) | [自定义 Nonce](../testcases/cases/wallet/2026-12-24_Wallet-自定义%20Nonce.md) | 序号设置、替换、取消、队列上限 |
| [OK-49009](https://onekeyhq.atlassian.net/browse/OK-49009) | [钓鱼地址提示](../testcases/cases/wallet/2026-12-24_Wallet-钓鱼地址提示.md) | 相似地址、历史范围、风险提示和响应时间 |

## 收款人与安全提示

- [最近转账](Wallet-最近转账.md)区分服务端及本地历史。服务端固定样本仅导入观察地址查看。本地历史须由本机发起。对同一地址分别用 HD、HW 和观察钱包导入，仅对共同记录核对完整地址，不要求列表顺序、条数和备注相同。最近收款人最多显示 20 个。
- [钱包规则 §5.05、§5.06](../rules/wallet-rules.md#505-我的账户选择地址---账户-tab)适用于账户资格与收款人列表。未备份 HD、观察账户和外部账户不列入「我的账户」。白名单开启时，未存入地址簿的观察地址、外部账户和其他非本人地址分别核对拦截。联系人按已保存的完整地址判断。参见[防护管理设计](https://www.figma.com/design/E5r4RpLoHOwvObmUlRJ4m8/%E2%9A%99%EF%B8%8F-Settings?node-id=8149-30185&t=lALRbqQw7zoR5aB3-11)。
- OK-27116 检查地址标签及风险确认。用于识别的公开样本禁止付款。OK-49009 对同一账户最近 1,000 条转出历史做对照，EVM 跨链合并，对比完整且不相等的地址，首尾连续相同位数合计至少 8 位。EVM 含 0x 的 8 位等价于正文 6 位。
- [发送页收款人列表](Wallet-发送到Binance.md)及快捷添加按 §5.06 排除链前缀后比较 6 位。非 EVM 的历史命中与本地列表应分开构造样本。若同一入口存在两类命中来源且无法区分，记录各自的历史、列表及实际提示，单列待确认。
- OK-27648 只核对本机签名、交易和站点连接。仅有链上活动不能证明本机签署。参见[签名记录设计](https://www.figma.com/design/E5r4RpLoHOwvObmUlRJ4m8/%E2%9A%99%EF%B8%8F-Settings?node-id=4885-23433&t=XyV8eOvBiwXQ8Bp9-1)。

## 金额、资源与交易状态

- OK-24175 依照[链规则](../rules/transfer-chain-rules.md)区分发送方保留额、新账户激活额、代币账户租金和网络费用。XRP 发送方按本次网络储备参数及账户对象核算，收款方用 1 XRP 激活样本。Stellar 无其他占用时保留 1 XLM，每条自付 Trustline 另占 0.5 XLM，沿用仓库已核实的口径。网络参数与样本不一致时先核实环境，不直接套用固定值。
- OK-24250 复用[闪电网络](Wallet-闪电网络.md)的发票、前缀与扫码分流规则。付款成功、已付重试、过期与预览中到期分别核对。截止时刻是否包含等号需有明确校验口径和可控时钟。
- OK-25251 将租赁和业务交易分开记账，分别核实资源实际抵扣、TRX 燃烧、额外购买与补贴到账。拒绝第二次签名后单独查询第一笔。硬件签名字段参照[TRON 转账与 DApp](../testcases/cases/transfer/2026-12-24_Transfer-TRON-转账dApp-HW钱包.md)。
- OK-23904 按合约精度换算原始整数。6 位精度下，0x64 是 100 个最小单位，即 0.0001 USDT。原单标注的 0.01 USDT 对应 0x2710，保留两组对照。原单两个附件使用实际字节数，不以文件名推断输入上限。可用[编码转换](https://www.hexhero.com/converters/utf8-to-hex#google_vignette)、[整数换算](https://www.prepostseo.com/tool/hex-to-decimal)和[授权查询](https://polygonscan.com/tokenapprovalchecker?type=0&search=)复核公开样本。
- OK-33590 复用序号的交易与填补缺口的交易分开。0.1 和 0.2 占用 N+1，0.3 使用缺失的 N，按最终生效的交易核对到账。回执未知时查询原哈希，不能重复提交。

## 用户确认的验收口径与实现差异

2026-12-24 确认以下两项按 Jira 原单验收。源码仅作差异定位，不能作为实测结论。

| 用例 | 验收口径 | 本地 App 源码对照 |
| --- | --- | --- |
| OK-33590 | 连续 11 笔时允许新增第 12 笔，已有 12 笔时拦截第 13 笔。释放一笔后复验 | [ServiceSend](https://github.com/OneKeyHQ/app-monorepo/blob/69a579bad8af76dadf8eeaa76bea76fe678bc5d5/packages/kit-bg/src/services/ServiceSend.ts#L2501-L2522) 按连续占用的 Nonce 判断，[队列常量](https://github.com/OneKeyHQ/app-monorepo/blob/69a579bad8af76dadf8eeaa76bea76fe678bc5d5/packages/shared/src/engine/engineConsts.ts#L202) 为 20 |
| OK-24183 | 自定义授权小于发行量时保留精确值，达到发行量时切为无限授权。Swap 另校验兑换量下限，DApp 可撤销 | [普通授权编辑器](https://github.com/OneKeyHQ/app-monorepo/blob/69a579bad8af76dadf8eeaa76bea76fe678bc5d5/packages/kit/src/views/SignatureConfirm/components/ApproveEditor/ApproveEditor.tsx#L246) 的普通授权分支使用固定输入值 10,000,000,000,000 |
