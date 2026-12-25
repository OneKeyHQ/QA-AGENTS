# Pro - 关于设备与 Bootloader 详情

> 规则文档：docs/qa/rules/hardware-rules.md
> 测试端：Pro 设备端
> Jira 对应：[OK-26517](https://onekeyhq.atlassian.net/browse/OK-26517)

## 前置条件与测试数据

1. 已激活 Pro，准备对应发布版本及构建信息。恢复出厂仅限允许清空的测试机。原单 Generate TRNG 标注不用回归，保留为范围说明。

## 1. 设备信息与返回

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 固件模式 | 进入关于设备，逐项对照系统、蓝牙、Bootloader 版本，打开设备认证后返回 | 信息无空缺，**三个版本号**与测试包相同，认证信息可见，返回关于设备页 |
| P1 | Bootloader 模式 | 手动进入 Bootloader，右上角详情 → Device Info，检查版本和 build 后点击 Back | 版本和构建号与对应包相同，返回详情上级页面 |
| P1 | 重启操作 | 选择 Reboot Device，先 Cancel，再进入点 Reboot | 取消回上一级且未重启，确认后设备重启可用 |
| ❗️❗️P0❗️❗️ | 出厂重置 | 在 Factory Reset 分别检查 Back、Cancel，再在专用机确认 Reset | 返回和取消均保留钱包，确认重置后进入未激活状态，旧钱包无法解锁 |

原单非回归项为 Generate TRNG，Back 返回上级，OK 启动生成，原单估时约 30 分钟。
