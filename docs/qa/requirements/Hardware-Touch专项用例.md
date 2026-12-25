# Hardware - Touch 手动用例索引

按 Xray「HW / Touch」原目录整理，5 组共 31 份 Test，合计 139 行手动场景。场景数按四列业务表统计，参数组和辅助数据表不另计。点击原编号查看 Jira，点击用例名查看仓库文档。

## 执行范围

- 只使用已获准的专用设备和无真实资产的测试数据。涉及清除、升级、人工断电、签名和测试网广播时，先确认操作权限和恢复条件。未验证的分支单列。
- [硬件规则](../rules/hardware-rules.md)、[账户规则](../rules/account-rules.md)及[设备管理需求](设备管理需求.md)按 Touch 适用范围引用。每个文件对应一个原 Test 的描述字段，见 [Jira 映射](../jira-test-mapping.json)。Xray 的步骤、数据集和历史执行记录独立保留。
- **创建与恢复**。OK-5877 的步骤示例固定为简体中文和 12 词，三次执行按 Dataset 的语言与词数组合。OK-24542 按原表同一行取备份和参考地址。两张表均保留原列序，敏感值只引用行号。
- **重置与重连**。OK-8260 先验证重新添加前的设备身份拦截，再按是否同一备份核对重新绑定或新增钱包。OK-5878 的重置阈值是连续输错 10 次。
- OK-8259 在 Android、iOS 分别通过 USB 验证币安 **FIDO2** 登录，跳过币安 U2F。传统 U2F 注册无法验证，Google 传统 U2F 登录全部跳过。手机登录条件见[硬件规则 §8.3](../rules/hardware-rules.md#83-站点差异binance-vs-google)。
- **ETH 盲签**。OK-8268 的三端对照表只适用于 Touch。保留 RN App 与 MM 常规回归和 Legacy Ext 兼容范围，原单的 Classic 2.2.0 备注不套用到 Touch。历史样例来自 OpenSea 购买 NFT、Web3 Example、[dYdX](https://dydx.exchange/) 和 [MetaMask 测试页](https://metamask.github.io/test-dapp/)，仅用无实际授权效力的受控样本。

## 初始化（7 份，27 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5877](https://onekeyhq.atlassian.net/browse/OK-5877) | Touch-创建钱包-主流程 | [创建钱包主流程](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-创建钱包主流程.md) | 5 |
| [OK-24542](https://onekeyhq.atlassian.net/browse/OK-24542) | Touch-恢复钱包-主流程 | [恢复钱包主流程](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-恢复钱包主流程.md) | 4 |
| [OK-24541](https://onekeyhq.atlassian.net/browse/OK-24541) | Touch初始化-核对助记词错误 | [初始化时核对助记词错误](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-初始化时核对助记词错误.md) | 1 |
| [OK-24540](https://onekeyhq.atlassian.net/browse/OK-24540) | Touch创建钱包-回退流程测试 | [创建钱包回退](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-创建钱包回退.md) | 5 |
| [OK-24603](https://onekeyhq.atlassian.net/browse/OK-24603) | Touch导入钱包-回退流程测试 | [导入钱包回退](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-导入钱包回退.md) | 6 |
| [OK-8272](https://onekeyhq.atlassian.net/browse/OK-8272) | Touch-恢复过程中断电 | [恢复过程中断电](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-恢复过程中断电.md) | 2 |
| [OK-8273](https://onekeyhq.atlassian.net/browse/OK-8273) | Touch-激活过程中断电/中断 | [创建过程中断电与中断](../testcases/cases/hardware/HW-Touch/Touch-初始化/2026-12-24_Touch-创建过程中断电与中断.md) | 4 |

## PIN管理（3 份，14 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5876](https://onekeyhq.atlassian.net/browse/OK-5876) | Touch-安全-修改PIN | [修改PIN](../testcases/cases/hardware/HW-Touch/Touch-PIN管理/2026-12-24_Touch-修改PIN.md) | 7 |
| [OK-5879](https://onekeyhq.atlassian.net/browse/OK-5879) | Touch-PIN-错误测试 | [PIN错误与剩余次数](../testcases/cases/hardware/HW-Touch/Touch-PIN管理/2026-12-24_Touch-PIN错误与剩余次数.md) | 5 |
| [OK-5878](https://onekeyhq.atlassian.net/browse/OK-5878) | Touch-10次PIN错误测试 | [连续10次PIN错误重置](../testcases/cases/hardware/HW-Touch/Touch-PIN管理/2026-12-24_Touch-连续10次PIN错误重置.md) | 2 |

## 安全（7 份，24 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-8260](https://onekeyhq.atlassian.net/browse/OK-8260) | Touch更换助记词测试 | [重置后更换助记词与钱包重连](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-重置后更换助记词与钱包重连.md) | 3 |
| [OK-13214](https://onekeyhq.atlassian.net/browse/OK-13214) | 钱包-核对助记词 | [核对助记词](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-核对助记词.md) | 4 |
| [OK-12351](https://onekeyhq.atlassian.net/browse/OK-12351) | 钱包-passphrase-开关测试 | [Passphrase开关](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-Passphrase开关.md) | 2 |
| [OK-24609](https://onekeyhq.atlassian.net/browse/OK-24609) | 钱包-passphrase | [设备输入Passphrase](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-设备输入Passphrase.md) | 4 |
| [OK-5970](https://onekeyhq.atlassian.net/browse/OK-5970) | Touch-KeyTag点阵图校验 | [KeyTag点阵图校验](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-KeyTag点阵图校验.md) | 3 |
| [OK-8259](https://onekeyhq.atlassian.net/browse/OK-8259) | Touch-YubiKey  U2F验证 | [币安 FIDO2 登录](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-YubiKey与U2F验证.md) | 1 |
| [OK-8268](https://onekeyhq.atlassian.net/browse/OK-8268) | Touch-ETH盲签 | [ETH盲签](../testcases/cases/hardware/HW-Touch/Touch-安全/2026-12-24_Touch-ETH盲签.md) | 7 |

## 升级（3 份，21 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-8257](https://onekeyhq.atlassian.net/browse/OK-8257) | Desktop/Ext-升级Touch固件/蓝牙 | [Desktop与Extension升级固件和蓝牙](../testcases/cases/hardware/HW-Touch/Touch-升级/2026-12-24_Touch-Desktop与Extension升级固件和蓝牙.md) | 9 |
| [OK-8258](https://onekeyhq.atlassian.net/browse/OK-8258) | 移动端-升级Touch固件/蓝牙 | [移动端升级固件和蓝牙](../testcases/cases/hardware/HW-Touch/Touch-升级/2026-12-24_Touch-移动端升级固件和蓝牙.md) | 7 |
| [OK-5869](https://onekeyhq.atlassian.net/browse/OK-5869) | Web端-升级Touch固件/蓝牙 | [Web升级固件和蓝牙](../testcases/cases/hardware/HW-Touch/Touch-升级/2026-12-24_Touch-Web升级固件和蓝牙.md) | 5 |

## 通用（11 份，53 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5990](https://onekeyhq.atlassian.net/browse/OK-5990) | Touch-锁定解锁 | [锁定与解锁](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-锁定与解锁.md) | 4 |
| [OK-24218](https://onekeyhq.atlassian.net/browse/OK-24218) | Touch-睡眠/唤醒 | [睡眠与唤醒](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-睡眠与唤醒.md) | 5 |
| [OK-14006](https://onekeyhq.atlassian.net/browse/OK-14006) | 壁纸上传/更换 | [上传与更换壁纸](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-上传与更换壁纸.md) | 7 |
| [OK-16709](https://onekeyhq.atlassian.net/browse/OK-16709) | 收藏NFT | [收藏NFT](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-收藏NFT.md) | 6 |
| [OK-5991](https://onekeyhq.atlassian.net/browse/OK-5991) | Touch-设置-通用 | [设置通用](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-设置通用.md) | 6 |
| [OK-24236](https://onekeyhq.atlassian.net/browse/OK-24236) | Touch-键盘防误触 | [键盘防误触](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-键盘防误触.md) | 4 |
| [OK-23817](https://onekeyhq.atlassian.net/browse/OK-23817) | Touch-设置-安全 | [设置安全](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-设置安全.md) | 6 |
| [OK-24237](https://onekeyhq.atlassian.net/browse/OK-24237) | Touch-设置-关机 | [设置关机](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-设置关机.md) | 3 |
| [OK-23813](https://onekeyhq.atlassian.net/browse/OK-23813) | Touch-设置-连接 | [设置连接](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-设置连接.md) | 2 |
| [OK-24310](https://onekeyhq.atlassian.net/browse/OK-24310) | Touch-设备-关于设备 | [关于设备](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-关于设备.md) | 2 |
| [OK-24671](https://onekeyhq.atlassian.net/browse/OK-24671) | Touch-设置-开发者选项 | [设置开发者选项](../testcases/cases/hardware/HW-Touch/Touch-通用/2026-12-24_Touch-设置开发者选项.md) | 8 |
