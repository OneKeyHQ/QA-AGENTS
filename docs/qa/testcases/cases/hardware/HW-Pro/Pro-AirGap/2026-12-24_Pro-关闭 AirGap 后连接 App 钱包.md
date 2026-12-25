# Pro - 关闭 AirGap 后连接 App 钱包

> 规则文档：docs/qa/rules/hardware-rules.md、docs/qa/rules/transfer-chain-rules.md
> 测试端：Pro 设备端，配合 OneKey Wallet、MetaMask、欧易 Web3 钱包
> Jira 对应：[OK-24064](https://onekeyhq.atlassian.net/browse/OK-24064)

## 前置条件与测试数据

1. Pro 已创建钱包，关闭 AirGap，进入「连接 App 钱包」。各教程均点「了解更多」，扫码后依次关闭、完成。

## 1. 连接方式和教程

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 蓝牙 | 进入蓝牙列表，分别打开 OneKey Wallet 和欧易 Web3 钱包教程 | 1. 仅两项。OneKey 依次指导下载、连接、配对，欧易指导访问、连接、导入<br>2. 各二维码打开对应官网教程，退出逐级返回 |
| P1 | USB | 依次打开 OneKey、MetaMask、欧易三个 USB 教程 | 1. OneKey 展示下载、连接 USB、连接 App，MetaMask 展示访问、连接、解锁，欧易展示访问、安装 OneKey Bridge、导入<br>2. 各二维码指向对应官网教程，关闭后可退出 |
| P1 | 二维码 | 从更多选择「继续使用二维码连接」，点置灰项后再切换连接方式 | 1. MetaMask 与 OneKey 可选<br>2. 欧易置灰且无跳转<br>3. 切换方式回到「连接 App 钱包」 |
