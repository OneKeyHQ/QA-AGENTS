# Hardware - Pro 手动用例索引

按 Xray 的 Pro 原目录整理，9 组、56 份 Test，共 304 行手动场景。89 张业务表按场景行统计，另有 8 张参数表。原编号链接 Jira，手动用例链接仓库文件。

## 范围与资料

- OK-26503 仅验证 Google FIDO2，跳过全部 Google 传统 U2F 登录。传统 U2F 注册无法验证。币安使用 FIDO2，跳过币安 U2F，在 Android、iOS 分别通过 USB 登录。手机登录条件见[硬件规则 §8.3](../rules/hardware-rules.md#83-站点差异binance-vs-google)。

- 依据[硬件规则](../rules/hardware-rules.md)及每条 Test 的原文整理。[Jira 映射](../jira-test-mapping.json)按编号、标题和类型核对，保留原 Test 身份。场景数含历史待确认项，不代表执行通过。
- 原正文中 10 份 Test 共 33 张表，保留表头、列序和行序。OK-4818 的描述为空，扫码签名取自 Xray 步骤及 14 行数据集。OK-6024、OK-26512 的图片保留原附件链接。
- OK-26054、OK-40090、OK-40091 的助记词、分片和地址按原表同行取用。仅使用授权的隔离测试数据和可恢复设备，重置、升级、断电、签名与广播须先确认测试条件。执行记录不保存 PIN、助记词、分片或可还原备份的图片。
- OK-65716 按[设备互传需求](Hardware-WalletTransfer设备互传.md)区分角色。Pro 只导出，Pro2 和 Neo 可接收。原表第 1、2 节仅作对照。

## 需要核对的原单差异

| 范围 | 原单及处理 |
| --- | --- |
| 设备 PIN | OK-12096、OK-25001 按连续 5 次错误重置设计，[账户通用规则](../rules/account-rules.md)仍写 Pro 和 Touch 为 10 次。按待测固件核实，不与 Lite 卡 10 次混用。 |
| 指纹 | OK-4641、OK-5998、OK-5515 归入 Pro，但原前置指定 Pro2。保留原表作历史对照，Pro 适用范围未确认，不直接作为通过条件。 |
| 我的地址 | OK-34322 步骤为首页 5 项、共 6 页，预期为 8 项加更多。两种布局分开核对，等待版本确认。 |
| SLIP39 | OK-40128 的 8 份阈值 3 与原表任意 2 份冲突，分两组记录。OK-40090 末行保留 33（2-3）原标记，按原文和[通用导入用例](../testcases/cases/hardware/HW-通用/2026-11-09_Hardware-SLIP39导入钱包主流程.md)理解为 3 份取 2。 |
| 关机 | OK-26515 步骤写低于 20%，预期写低于 10%。10% 至 19% 只记录，不套用 Pro2 的阈值。 |
| 其他条件 | OK-26502 超长输入处理、OK-24500 关机功耗、OK-26506 Web 独立蓝牙升级、OK-26509 滑动唤醒和 OK-26510 白色款删除壁纸后的默认图见各用例。 |

## 初始化（9 份，33 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5392](https://onekeyhq.atlassian.net/browse/OK-5392) | Pro - 创建钱包回退测试 | [创建钱包回退](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-创建钱包回退.md) | 3 |
| [OK-26053](https://onekeyhq.atlassian.net/browse/OK-26053) | bip39 - 创建钱包主流程 | [BIP39 创建钱包主流程](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-BIP39%20创建钱包主流程.md) | 4 |
| [OK-5517](https://onekeyhq.atlassian.net/browse/OK-5517) | Pro - 导入钱包回退测试 | [导入钱包回退](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-导入钱包回退.md) | 6 |
| [OK-26056](https://onekeyhq.atlassian.net/browse/OK-26056) | Pro - 创建钱包核对错误 | [创建钱包核对错误](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-创建钱包核对错误.md) | 2 |
| [OK-4077](https://onekeyhq.atlassian.net/browse/OK-4077) | Pro - 导入钱包验证流程 | [导入钱包验证与改词](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-导入钱包验证与改词.md) | 4 |
| [OK-26054](https://onekeyhq.atlassian.net/browse/OK-26054) | bip39 - 导入钱包主流程 | [BIP39 导入钱包主流程](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-BIP39%20导入钱包主流程.md) | 3 |
| [OK-24416](https://onekeyhq.atlassian.net/browse/OK-24416) | Pro - 导入恢复钱包（Lite 卡） | [Lite 卡恢复钱包](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-Lite%20卡恢复钱包.md) | 5 |
| [OK-7228](https://onekeyhq.atlassian.net/browse/OK-7228) | Pro - 导入过程中断/断电 | [导入过程中断与断电](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-导入过程中断与断电.md) | 3 |
| [OK-12487](https://onekeyhq.atlassian.net/browse/OK-12487) | Pro - 创建过程中断/断电 | [创建过程中断与断电](../testcases/cases/hardware/HW-Pro/Pro-初始化/2026-12-24_Pro-创建过程中断与断电.md) | 3 |

## PIN管理（3 份，15 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-24995](https://onekeyhq.atlassian.net/browse/OK-24995) | Pro-安全-修改PIN | [修改 PIN](../testcases/cases/hardware/HW-Pro/Pro-PIN管理/2026-12-24_Pro-修改%20PIN.md) | 6 |
| [OK-12096](https://onekeyhq.atlassian.net/browse/OK-12096) | Pro-PIN-错误测试 | [PIN 错误与计数恢复](../testcases/cases/hardware/HW-Pro/Pro-PIN管理/2026-12-24_Pro-PIN%20错误与计数恢复.md) | 5 |
| [OK-25001](https://onekeyhq.atlassian.net/browse/OK-25001) | Pro-PIN-5次错误重置 | [连续 5 次 PIN 错误重置](../testcases/cases/hardware/HW-Pro/Pro-PIN管理/2026-12-24_Pro-连续%205%20次%20PIN%20错误重置.md) | 4 |

## AirGap（8 份，26 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5542](https://onekeyhq.atlassian.net/browse/OK-5542) | 仅用隔空签名模式-开关测试 | [仅用隔空签名模式开关](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-仅用隔空签名模式开关.md) | 5 |
| [OK-4818](https://onekeyhq.atlassian.net/browse/OK-4818) | AirGap-扫码签名成功(连接 MetaMask） | [MetaMask 扫码连接与签名](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-MetaMask%20扫码连接与签名.md) | 4 |
| [OK-6024](https://onekeyhq.atlassian.net/browse/OK-6024) | AirGap-扫码签名失败 | [扫码失败与闪光灯中断](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-扫码失败与闪光灯中断.md) | 5 |
| [OK-5501](https://onekeyhq.atlassian.net/browse/OK-5501) | AirGap-交易异常测试 | [隔空交易拒绝](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-隔空交易拒绝.md) | 2 |
| [OK-5500](https://onekeyhq.atlassian.net/browse/OK-5500) | AirGap模式-升级固件 | [隔空模式下升级固件与 Boot](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-隔空模式下升级固件与%20Boot.md) | 2 |
| [OK-24064](https://onekeyhq.atlassian.net/browse/OK-24064) | AirGap关闭-连接App钱包 | [关闭 AirGap 后连接 App 钱包](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-关闭%20AirGap%20后连接%20App%20钱包.md) | 3 |
| [OK-27301](https://onekeyhq.atlassian.net/browse/OK-27301) | AirGap打开-连接App钱包 | [开启 AirGap 后连接 App 钱包](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-开启%20AirGap%20后连接%20App%20钱包.md) | 3 |
| [OK-27842](https://onekeyhq.atlassian.net/browse/OK-27842) | Airgap-多地址交叉交易测试 | [多地址交叉转账与兑换](../testcases/cases/hardware/HW-Pro/Pro-AirGap/2026-12-24_Pro-多地址交叉转账与兑换.md) | 2 |

## 备份（Lite&KeyTag）（3 份，43 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-4142](https://onekeyhq.atlassian.net/browse/OK-4142) | 备份-Lite备份测试 | [OneKey Lite 备份](../testcases/cases/hardware/HW-Pro/Pro-备份（Lite&KeyTag）/2026-12-24_Pro-OneKey%20Lite%20备份.md) | 8 |
| [OK-5390](https://onekeyhq.atlassian.net/browse/OK-5390) | 备份-Keytag备份 | [KeyTag 备份与点阵比对](../testcases/cases/hardware/HW-Pro/Pro-备份（Lite&KeyTag）/2026-12-24_Pro-KeyTag%20备份与点阵比对.md) | 4 |
| [OK-65716](https://onekeyhq.atlassian.net/browse/OK-65716) | Pro - 设备互传 | [设备互传](../testcases/cases/hardware/HW-Pro/Pro-备份（Lite&KeyTag）/2026-12-24_Pro-设备互传.md) | 31 |

## 钱包（Fido2&Turbo）（8 份，32 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-26503](https://onekeyhq.atlassian.net/browse/OK-26503) | YubiKey  U2F验证 | [FIDO2 注册与登录](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-YubiKey%20U2F%20与%20FIDO2%20注册验证.md) | 4 |
| [OK-24312](https://onekeyhq.atlassian.net/browse/OK-24312) | 安全密钥 | [安全密钥管理](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-安全密钥管理.md) | 6 |
| [OK-27652](https://onekeyhq.atlassian.net/browse/OK-27652) | Turbo 模式 | [Turbo 模式开关与签名](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-Turbo%20模式开关与签名.md) | 6 |
| [OK-26499](https://onekeyhq.atlassian.net/browse/OK-26499) | 钱包-更换助记词测试 | [更换助记词后重新连接](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-更换助记词后重新连接.md) | 3 |
| [OK-26501](https://onekeyhq.atlassian.net/browse/OK-26501) | 钱包-passphrase-开关测试 | [Passphrase 开关](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-Passphrase%20开关.md) | 3 |
| [OK-26502](https://onekeyhq.atlassian.net/browse/OK-26502) | 钱包-passphrase | [Passphrase 输入与地址核对](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-Passphrase%20输入与地址核对.md) | 4 |
| [OK-27683](https://onekeyhq.atlassian.net/browse/OK-27683) | 钱包-重置 | [兼容 Trezor 与重置设备](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-兼容%20Trezor%20与重置设备.md) | 3 |
| [OK-26500](https://onekeyhq.atlassian.net/browse/OK-26500) | 钱包-核对助记词-bip39 | [BIP39 核对助记词](../testcases/cases/hardware/HW-Pro/Pro-钱包（Fido2&Turbo）/2026-12-24_Pro-BIP39%20核对助记词.md) | 3 |

## 指纹&无线充（5 份，67 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-4641](https://onekeyhq.atlassian.net/browse/OK-4641) | Pro - 指纹管理 | [指纹管理](../testcases/cases/hardware/HW-Pro/Pro-指纹&无线充/2026-12-24_Pro-指纹管理.md) | 12 |
| [OK-5998](https://onekeyhq.atlassian.net/browse/OK-5998) | Pro - 指纹解锁与必须 PIN 安全场景 | [指纹解锁与必须 PIN 安全场景](../testcases/cases/hardware/HW-Pro/Pro-指纹&无线充/2026-12-24_Pro-指纹解锁与必须%20PIN%20安全场景.md) | 20 |
| [OK-5515](https://onekeyhq.atlassian.net/browse/OK-5515) | Pro - 指纹录入流程与异常恢复 | [指纹录入流程与异常恢复](../testcases/cases/hardware/HW-Pro/Pro-指纹&无线充/2026-12-24_Pro-指纹录入流程与异常恢复.md) | 27 |
| [OK-5519](https://onekeyhq.atlassian.net/browse/OK-5519) | 无线充电 | [无线充电](../testcases/cases/hardware/HW-Pro/Pro-指纹&无线充/2026-12-24_Pro-无线充电.md) | 2 |
| [OK-24500](https://onekeyhq.atlassian.net/browse/OK-24500) | 熄屏/无线充电低功耗 | [熄屏与无线充电低功耗](../testcases/cases/hardware/HW-Pro/Pro-指纹&无线充/2026-12-24_Pro-熄屏与无线充电低功耗.md) | 6 |

## 我的地址&Slip39（8 份，32 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-34323](https://onekeyhq.atlassian.net/browse/OK-34323) | 我的地址 - Account选择列表 | [我的地址账户选择列表](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-我的地址账户选择列表.md) | 5 |
| [OK-34602](https://onekeyhq.atlassian.net/browse/OK-34602) | 我的地址 - 地址与二维码校验 | [我的地址与二维码校验](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-我的地址与二维码校验.md) | 4 |
| [OK-34322](https://onekeyhq.atlassian.net/browse/OK-34322) | 我的地址 - 网络选择列表 | [我的地址网络选择列表](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-我的地址网络选择列表.md) | 3 |
| [OK-40128](https://onekeyhq.atlassian.net/browse/OK-40128) | slip39 - 创建新备份&自动化 | [SLIP39 创建新备份](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-SLIP39%20创建新备份.md) | 6 |
| [OK-40091](https://onekeyhq.atlassian.net/browse/OK-40091) | Slip39 - 核对助记词 | [SLIP39 核对助记词](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-SLIP39%20核对助记词.md) | 4 |
| [OK-13089](https://onekeyhq.atlassian.net/browse/OK-13089) | slip39 - 交互测试 | [SLIP39 钱包连接与签名](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-SLIP39%20钱包连接与签名.md) | 3 |
| [OK-40090](https://onekeyhq.atlassian.net/browse/OK-40090) | slip39 - 导入钱包主流程&自动化 | [SLIP39 导入钱包主流程](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-SLIP39%20导入钱包主流程.md) | 4 |
| [OK-5504](https://onekeyhq.atlassian.net/browse/OK-5504) | slip39 - 创建钱包主流程&自动化 | [SLIP39 创建钱包主流程](../testcases/cases/hardware/HW-Pro/Pro-我的地址&Slip39/2026-12-24_Pro-SLIP39%20创建钱包主流程.md) | 3 |

## 升级（3 份，17 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-26506](https://onekeyhq.atlassian.net/browse/OK-26506) | 升级-Web端-Pro固件/蓝牙 | [Web 升级固件与蓝牙](../testcases/cases/hardware/HW-Pro/Pro-升级/2026-12-24_Pro-Web%20升级固件与蓝牙.md) | 5 |
| [OK-26505](https://onekeyhq.atlassian.net/browse/OK-26505) | 升级-移动端-固件/蓝牙 | [移动端升级固件与蓝牙](../testcases/cases/hardware/HW-Pro/Pro-升级/2026-12-24_Pro-移动端升级固件与蓝牙.md) | 6 |
| [OK-26504](https://onekeyhq.atlassian.net/browse/OK-26504) | 升级-Desktop/Ext-Pro固件/蓝牙 | [Desktop 与 Extension 升级固件和蓝牙](../testcases/cases/hardware/HW-Pro/Pro-升级/2026-12-24_Pro-Desktop%20与%20Extension%20升级固件和蓝牙.md) | 6 |

## 设置（9 份，39 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-26518](https://onekeyhq.atlassian.net/browse/OK-26518) | Pro-设置-安全检查 | [安全检查开关与 Sepolia 转账](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-安全检查开关与%20Sepolia%20转账.md) | 4 |
| [OK-26517](https://onekeyhq.atlassian.net/browse/OK-26517) | Pro-设备-关于设备 | [关于设备与 Bootloader 详情](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-关于设备与%20Bootloader%20详情.md) | 4 |
| [OK-26515](https://onekeyhq.atlassian.net/browse/OK-26515) | Pro-设置-关机 | [关机与低电量提示](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-关机与低电量提示.md) | 3 |
| [OK-26514](https://onekeyhq.atlassian.net/browse/OK-26514) | Pro-设置-安全 | [安全设置](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-安全设置.md) | 4 |
| [OK-26512](https://onekeyhq.atlassian.net/browse/OK-26512) | Pro-设置-通用 | [通用设置](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-通用设置.md) | 6 |
| [OK-26509](https://onekeyhq.atlassian.net/browse/OK-26509) | Pro-设置-睡眠/唤醒 | [睡眠与唤醒](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-睡眠与唤醒.md) | 4 |
| [OK-26507](https://onekeyhq.atlassian.net/browse/OK-26507) | Pro-设置-锁定解锁 | [锁定与解锁](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-锁定与解锁.md) | 3 |
| [OK-26510](https://onekeyhq.atlassian.net/browse/OK-26510) | Pro-设置-主屏幕 | [主屏幕与锁屏壁纸](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-主屏幕与锁屏壁纸.md) | 6 |
| [OK-26513](https://onekeyhq.atlassian.net/browse/OK-26513) | Pro-键盘防误触 | [键盘防误触](../testcases/cases/hardware/HW-Pro/Pro-设置/2026-12-24_Pro-键盘防误触.md) | 5 |
