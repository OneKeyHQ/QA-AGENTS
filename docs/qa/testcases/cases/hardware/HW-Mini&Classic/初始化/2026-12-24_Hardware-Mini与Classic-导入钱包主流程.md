# Hardware - Mini & Classic - 导入钱包主流程

> 规则文档：docs/qa/rules/hardware-rules.md
> 需求文档：docs/qa/requirements/Hardware-Mini与Classic专项用例.md
> 测试端：Mini、Classic，Desktop 通过 USB 连接
> Jira 对应：OK-4353（description）

## 前置条件

1. 使用未激活的专用测试设备。每组从选择「导入钱包」开始，完成后恢复未激活状态。
2. 各备一套 12、18、24 词的无资产测试向量。关闭 Passphrase，按相同 ETH 派生路径与索引预先离线取得参考地址。

## 1. 恢复并核对首个 ETH 地址

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 12 词常规确认、18 词向下键、24 词右键 | 1. 选择对应词数，逐词输入并检查顺序，在检查助记词页按本组按键后继续，确认恢复并设置 PIN，完成引导<br>2. 用 Desktop 添加设备钱包，核对 ETH 首地址，重启后再核对 | 1. 三组均可完成恢复并用本轮 PIN 解锁<br>2. App 和设备显示的**完整 ETH 地址**均与本组独立参考值一致，重启前后一致，检查页的按键不改变本轮词序 |
