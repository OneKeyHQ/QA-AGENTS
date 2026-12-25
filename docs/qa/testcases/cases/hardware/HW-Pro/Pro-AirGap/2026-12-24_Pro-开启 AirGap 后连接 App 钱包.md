# Pro - 开启 AirGap 后连接 App 钱包

> 规则文档：docs/qa/rules/hardware-rules.md、docs/qa/rules/transfer-chain-rules.md
> 测试端：Pro 设备端，配合 OneKey App
> Jira 对应：[OK-27301](https://onekeyhq.atlassian.net/browse/OK-27301)

## 前置条件与测试数据

1. 已创建 Pro 测试钱包。新连接组先开 AirGap，已连接组分别先通过蓝牙、USB 连接再开启。

## 1. 连接隔离与恢复

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 新连接 | 查看「连接 App 钱包」，在 App 连接硬件钱包页分别经蓝牙和 USB 搜索 | 1. 左上角显示 **Air Gap Mode**<br>2. 提示蓝牙和 USB 已禁用，两种方式均无法发现设备 |
| ❗️❗️P0❗️❗️ | 已连接后开启 | 1. 开启模式后在原 App 会话发起地址核对<br>2. 关闭模式后重新连接再核对 | 1. 旧连接无法继续使用，App 搜不到设备，未显示已核对<br>2. 重新连接后设备可显示当前**网络和地址**，与 App 一致 |
| P1 | 二维码入口 | 从更多继续使用二维码连接，依次检查三个选项 | MetaMask、OneKey 可选，欧易置灰，无法通过此入口启用蓝牙或 USB |
