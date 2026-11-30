# Starknet 转账 - 硬件钱包

- 使用 Pro 2 对 Starknet 主网的 Argent 和 OpenZeppelin 账户进行签名验收。App 的 Argent 对应设备激活页的 Ready。公开发送可以在两种账户地址之间交叉执行。STRK20 的「转为隐私」「转为公开」使用当前账户，核对同一账户的公开和隐私余额。转换场景交叉覆盖路径 1（Argent）转为隐私 0.01 USDC、路径 2（OpenZeppelin）转为公开隐私 USDC Max。隐私发送覆盖 Argent 到已开启隐私模式的 OpenZeppelin 账户，核对双方隐私余额。
- 公开转账覆盖 STRK 最小值和 Max。STRK Max 预留网络费。隐私转换和隐私发送使用原生 USDC，覆盖中间值和隐私余额 Max。转为隐私和转为公开的手续费均从当前账户的公开 STRK 余额扣除，按实际网络费及适用的协议费核对。
- 激活签名单列首次验收项，从两种账户中任选一个新账户，向其地址转入 15 STRK。常规转账回归复用已激活账户。设备确认独立激活交易后，才继续发送或隐私注册。设计中的金额和地址是示例，执行时按实际交易对账。
- 存入、提取和隐私发送发起后，App 等待 Pro 2 确认前置盲签，再显示交易确认页。拒绝前置盲签时不进入确认页、不广播，可重新发起。App 确认后发起最终设备交易签名。Pro 2 解析按设计稿单独验收，仅显示通用请求确认时记录实际页面，解析项记为待验收。

- DApp 回归使用 OneKey App 内的 [Ekubo Swap](https://ekubo.org/swap?chainId=1&modal=wallet)，切到 Starknet 主网，用已激活的 Pro 2 账户完成一笔小额 STRK → 原生 USDC 兑换，核对盲签拒绝、重发及到账。

- 设备字段写入各条预期结果，并加粗关键字段，保持四列表格和精简描述。写法参考 [Stellar HW 用例 OK-34728](https://onekeyhq.atlassian.net/browse/OK-34728)。

## 参考

- [Pro 2 Starknet 签名设计](https://www.figma.com/design/YXPcHKRSHUbTfzLr3NibPZ/Pro-2?node-id=16333-17802)，公开转账 S01 / S02，激活 S05 / S06，隐私注册、存入、提取和隐私发送 S07 / S09 / S10 / S11。
- [App 转账与隐私流程](https://github.com/OneKeyHQ/app-monorepo/pull/14668)。
- [Pro 2 固件签名解析](https://github.com/OneKeyHQ/firmware-pro2/blob/2514464755d06020dc1aae67c781929a6e559576/tasks/task_mp_engine/micropython_port/frozen/app/starknet/confirmation.py)。
