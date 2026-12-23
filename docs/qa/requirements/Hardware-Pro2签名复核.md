# Hardware - Pro2 签名复核

> 适用范围为 Pro2 固件 [main 1ead3c3e](https://github.com/OneKeyHQ/firmware-pro2/tree/1ead3c3e56d2fb6d6f4f62a80da929896815f1e7)，按 2026-12-21 主分支差异报告整理。通用判定见[硬件规则](../rules/hardware-rules.md)第 17、19、22 节和[硬件转账规则](../rules/transfer-chain-rules.md)。

## 1. 测试口径与结果

1. 仅签名样本在禁止广播的测试工具内执行。核对发起账户、网络、原始请求及每项可见明细。确认后用本笔输入和签署账户核验返回内容。被工具提前拦截的请求单列，不能记为固件已拒绝。
2. 退出详情、松开未完成手势或旧触摸不得确认。分清设备批准、处理结束、结果回传和链上执行。结果未知先查原操作，未查清前不重发。共享转账和 Swap 的原有广播与查账要求不变。
3. 仅使用受控样本，报告不保存助记词、密语、PIN、完整查看密钥或含敏感信息的录屏。

## 2. Turbo 与风险提示

- [Turbo 模式](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-09_Pro2-Turbo模式.md)按 USB、蓝牙、QR 分组，核对允许简化的中间页与最终确认。EIP-7702 升级和撤销、Kaspa 逐输入、Algorand 改权、关闭及应用调用须逐项复核。开关不改变 QR 的普通复核流程。
- [EvmVerifyMessage](https://onekeyhq.atlassian.net/browse/OK-54500) 在 USB 和蓝牙下，无论 Turbo 是否开启都显示普通验签页。原文与签名不匹配或取消时不返回验证通过，验签不产生新签名。
- 自动锁定设为 2 分钟时，Turbo 确认页首次可见后无操作满 60 秒，设备退出确认并保持亮屏，App 收到取消。分别记录实际退出和 App 收到取消的时刻。大载荷按 [OK-69798](https://onekeyhq.atlassian.net/browse/OK-69798) 分开记录点击、设备处理和客户端收到可验证结果的时刻。
- 无提示、单条与多条分别核对。多条提示合为一块，空行分隔，取最高风险图标。不同风险等级的组合需另有对应样本。危险描边、触碰、长按与震动见[签名手势](Hardware-Pro2签名手势.md)。

## 3. 查看密钥与 Zcash 交易

[Zcash 转账用例](../testcases/cases/transfer/2026-11-05_Transfer-Zcash转账-HW钱包.md)第 1、2 节保留 Pro2 与 Neo 共用的 6 条用例。第 3 至 8 节按 [#289](https://github.com/OneKeyHQ/firmware-pro2/pull/289) 核对 Pro2 的授权、签名和备注。常规回归可跳过这部分，专项不广播。

1. 普通地址和统一完整查看密钥（UFVK）分开请求。添加账户或开启隐私模式导出前，核对网络、账户、路径、风险说明和完整内容。只有明确批准才返回所选账户的密钥。20 词 SLIP39 的地址、UFVK 和签名请求均拒绝。
2. PCZT 正向样本采用主网格式 V6 / NU8。版本、分支、出资身份和收款信息不一致时不得获签。旧 NU7 仅用于不兼容验证。
3. 逐项核对可见输出和最终汇总，标准找零不重复计入支出。带备注的找零仍展示，其他账户收款不能隐藏。核对填充、零值备注、文本与摘要、找零提示、迁移与跨池混合、高费、锁定时间及到期高度。
4. 分块在 1024 字节边界两侧核对，分别打断请求与回传。新会话不得拼接旧交易数据，部分返回不能记为已取得完整签名。

## 4. EVM 签名与授权

- [EIP-7702 升级与撤销](../testcases/cases/hardware/HW-通用/2026-12-21_Hardware-EVM-EIP-7702升级与撤销.md) 对应 [OK-42152](https://onekeyhq.atlassian.net/browse/OK-42152)。Classic 1S 和 Pro 保留授权链为 0 时显示 All 的预期。Pro2 只用同一签名接口核对升级、撤销、收款人与金额、授权链与路径及 Nonce、未登记委托目标。授权链与交易链不一致时拒绝，包含只把授权链置 0 的请求。
- [EVM dApp 交易与签名](../testcases/cases/hardware/HW-通用/2026-12-21_Hardware-EVM-dApp交易与签名.md) 对应 OK-23835，保持 Uniswap 兑换和 dYdX 消息签名的型号差异。[EVM e2e dApp 签名](../testcases/cases/hardware/HW-通用/2026-12-21_Hardware-EVM-e2e-dApp签名.md) 对应 OK-23842，按 OneKey 和 MetaMask 原方法表执行。两份均保持原测试范围。

## 变更记录

- 2026-12-21 按主分支差异报告核对签名展示与授权。按本批确认仅纳入直接对应的 EIP-7702 场景，取消独立多链复核稿。
