# Starknet - 转账/dApp - 硬件钱包

> 规则文档：docs/qa/rules/transfer-chain-rules.md（Starknet）
> 需求文档：docs/qa/requirements/Transfer-Starknet转账-HW钱包.md
> 设计稿：[Pro 2 Starknet 签名设计](https://www.figma.com/design/YXPcHKRSHUbTfzLr3NibPZ/Pro-2?node-id=16333-17802)
> 测试端：Desktop，连接搭载支持 Starknet 的固件的 Pro 2。
> Jira 对应：[OK-11605](https://onekeyhq.atlassian.net/browse/OK-11605)
> 通用边界：[发送转账规则与租金](<../wallet/2026-04-09_Wallet-发送-转账规则&租金.md>)。

## 前置条件与测试数据

1. Desktop 已连接支持 Starknet 的 Pro 2，准备主网账户1（路径 1，Argent）和账户2（路径 2，OpenZeppelin）。常规转账使用已激活账户，隐私操作先开启隐私模式。
2. 按场景备公开或隐私原生 USDC，并预留公开 STRK 支付手续费。公开 STRK 最小值为 0.000000000000000001，页面有更高最低限额时按页面使用。
3. 首次激活签名单独验收一次，向待激活的 Argent / OpenZeppelin 测试地址转入 15 STRK。

隐私操作顺序为 **Pro 2 前置盲签 → App 交易确认 → Pro 2 最终签名 → 广播**。隐私解析按设计验收。设备仅显示通用请求确认时，记录实际页面，解析项记为待验收。

## 1. 转账与签名

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 隐私发送 · 账户1 → 账户2 · 0.01 USDC | 发起隐私发送，按隐私顺序操作，核对预期字段后完成最终签名 | 1. 设备显示 **交易类型 Private Transfer**、 **金额 0.01 USDC**、 **From 地址为账户1、To 地址为账户2**<br>2. **隐私池地址、原生 USDC 合约地址、链名 Starknet、Nonce** 与本笔交易一致<br>3. 双方隐私 USDC 分别减少、增加 0.01<br>4. 公开 USDC 不变<br>5. 实际网络费和适用协议费只扣发送方公开 STRK |
| P1 | 1. 公开发送 · 账户1 → 账户2<br>2. STRK 最小值<br>3. 反向发送 STRK Max | 按参数发起转账，App 确认后核对 Pro 2 签名并确认 | 1. 设备显示 **交易类型 Send**、 **金额与币种 STRK**、 **From / To 地址**，与各笔最小值、Max 及转账方向一致<br>2. **STRK 合约地址、链名 Starknet、Nonce、最高费用（STRK）** 与本笔交易一致<br>3. Max 保留手续费<br>4. 两笔均上链<br>5. 对应账户收到实际签名金额 |
| P1 | 1. 路径 1（Argent）转为隐私，0.01 USDC<br>2. 路径 2（OpenZeppelin）转为公开，隐私 USDC Max | 分别发起转换，按隐私顺序操作，核对预期字段后完成最终签名 | 1. 路径 1 设备显示 **Privacy Deposit**、 **金额 0.01 USDC**、 **From 地址为 Argent 账户**<br>2. 路径 2 设备显示 **Privacy Withdrawal**、 **金额为隐私 USDC Max**、 **From / To 均为该 OpenZeppelin 账户地址**<br>3. 两笔的 **隐私池地址、原生 USDC 合约地址、链名 Starknet、Nonce** 与各自交易一致<br>4. Argent 的公开 USDC 减少 0.01、隐私 USDC 增加 0.01<br>5. OpenZeppelin 隐私 USDC 全额转回自己的公开地址<br>6. 两笔费用各扣发起账户公开 STRK |

## 2. 拒签与重发

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 隐私发送 · 前置拒签 / 最终拒签 | 1. 分别在 Pro 2 拒绝前置盲签、通过前置盲签和 App 确认后拒绝最终签名<br>2. 重发并完成签名 | 1. 设备在前置签名时显示 **盲签请求确认**<br>2. 最终签名显示 **Private Transfer、金额、From / To 地址、隐私池地址、USDC 合约地址、Starknet、Nonce**，与本笔交易一致<br>3. 前置拒签时不进入 App 确认页<br>4. 两次拒签均 **无广播、无扣费**<br>5. 余额不变<br>6. 重发后仅一笔上链<br>7. 双方隐私历史各一笔 |

## 3. 首次激活签名

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 首次发送 / 首次开启隐私模式，任选一个 | 发起操作，在 Pro 2 核对激活签名并确认 | 1. 设备显示 **交易类型 Deploy Account**、 **账户类型 Ready / OpenZeppelin**、 **待激活地址、链名 Starknet、最高费用（STRK）**，与所选账户一致<br>2. **账户合约、Owner、Nonce = 0** 与本次激活一致<br>3. 存在附加签名人时显示其标识<br>4. 激活上链后才继续发送，或等待冷却后继续隐私注册<br>5. 后续交易独立签名<br>6. 激活仅一笔 |

## 4. DApp 兑换

在 OneKey App 内打开 [Ekubo Swap](https://ekubo.org/swap?chainId=1&modal=wallet)，切到 Starknet 主网，连接已激活的 Pro 2 账户。

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 小额 STRK → 原生 USDC | 1. 用公开余额发起兑换，App 确认后在 Pro 2 核对并拒签<br>2. 重发，在 App 和 Pro 2 确认后核对到账 | 1. 设备显示**请求确认与盲签提示**<br>2. 设备显示的**链名为 Starknet、From 为当前账户**<br>3. 设备显示的**最高费用（STRK）、数据哈希**与本笔请求一致<br>4. 拒签后 **无广播、余额不变**<br>5. 重发后仅一笔兑换上链<br>6. 公开 STRK 扣除兑换金额和手续费<br>7. 原生 USDC 按回执到账 |
