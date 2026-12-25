# Hardware - Mini & Classic 手动用例索引

按 Xray 的 HW / Mini&Classic 目录整理，共 27 份 Test、136 个手动场景。每个编号对应一份 Markdown。场景数按四列业务表的数据行统计，参数组合和辅助表不另计。文档是测试设计，不能据此认定实机已通过。

## 适用范围

- 币安登录在 Mini、Classic 仅回归已有绑定的 U2F 登录（OK-4364），Classic 1S 只回归 FIDO2（OK-36417）。各型号均须在 Android、iOS 分别通过 USB 登录。传统 U2F 注册无法验证，Google 传统 U2F 登录全部跳过。币安添加限制与 Google FIDO2 手机浏览器入口例外见[硬件规则 §8.3](../rules/hardware-rules.md#83-站点差异binance-vs-google)。
- 按各文件的测试端和原始型号分组执行。Mini 仅走 USB，Classic 1S 与 Classic Pure 只参与明确列出的分支。App 设置入口与设备本机菜单分开核对。共用规则见[硬件规则](../rules/hardware-rules.md)和[账户规则](../rules/account-rules.md)。
- 仅用可恢复的专用测试机和无资产测试钱包。按组记录型号、固件、客户端、通道和测试向量编号。不同断电点、词数及 PIN 次数从独立初态执行，不在仓库、截图或日志保存助记词、PIN、密语及私钥。
- OK-4358 按 Xray Test Details 的 14 步和 3 行 Dataset 整理。保留语言和词数配对、离线 EVM 对照与软件钱包逐链核验。原稿示例助记词不入库。OK-4897 保留正文图与历史附件引用。
- [Jira 映射表](../jira-test-mapping.json)记录原 Test 身份，字段为 `description`。不以目录名推定同系列所有型号的能力。Xray 步骤、数据集和原附件各自保留。

## 原用例与仓库文件

### 1. 初始化（10 份，47 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-4353](https://onekeyhq.atlassian.net/browse/OK-4353) | 导入钱包-主流程 | [导入钱包主流程](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-导入钱包主流程.md) | 1 |
| [OK-24824](https://onekeyhq.atlassian.net/browse/OK-24824) | 导入钱包-回退流程测试 | [导入钱包回退](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-导入钱包回退.md) | 6 |
| [OK-4358](https://onekeyhq.atlassian.net/browse/OK-4358) | 创建钱包-主流程 | [创建钱包主流程](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-创建钱包主流程.md) | 4 |
| [OK-24823](https://onekeyhq.atlassian.net/browse/OK-24823) | 创建钱包-回退流程测试 | [创建钱包回退](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-创建钱包回退.md) | 6 |
| [OK-24825](https://onekeyhq.atlassian.net/browse/OK-24825) | 创建钱包-核对助记词错误 | [创建时选错助记词](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-创建时选错助记词.md) | 2 |
| [OK-4897](https://onekeyhq.atlassian.net/browse/OK-4897) | HW更换助记词-连接APP使用 | [更换助记词后连接App](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-更换助记词后连接App.md) | 6 |
| [OK-4898](https://onekeyhq.atlassian.net/browse/OK-4898) | 导入钱包过程中断电 | [导入过程中断电](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-导入过程中断电.md) | 5 |
| [OK-4895](https://onekeyhq.atlassian.net/browse/OK-4895) | 创建钱包过程中断电 | [创建过程中断电](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-创建过程中断电.md) | 7 |
| [OK-4355](https://onekeyhq.atlassian.net/browse/OK-4355) | 导入钱包-错误助记词提示与编辑 | [导入无效助记词与单词编辑](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-导入无效助记词与单词编辑.md) | 5 |
| [OK-19322](https://onekeyhq.atlassian.net/browse/OK-19322) | 导入-终止 | [终止导入](../testcases/cases/hardware/HW-Mini&Classic/初始化/2026-12-24_Hardware-Mini与Classic-终止导入.md) | 5 |

### 2. PIN管理（3 份，16 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-4420](https://onekeyhq.atlassian.net/browse/OK-4420) | 安全-PIN错误上限测试 | [PIN错误上限与重置](../testcases/cases/hardware/HW-Mini&Classic/PIN管理/2026-12-24_Hardware-Mini与Classic-PIN错误上限与重置.md) | 4 |
| [OK-8710](https://onekeyhq.atlassian.net/browse/OK-8710) | 安全-修改PIN | [修改PIN](../testcases/cases/hardware/HW-Mini&Classic/PIN管理/2026-12-24_Hardware-Mini与Classic-修改PIN.md) | 7 |
| [OK-9448](https://onekeyhq.atlassian.net/browse/OK-9448) | 安全-PIN-错误测试 | [PIN错误计数与恢复](../testcases/cases/hardware/HW-Mini&Classic/PIN管理/2026-12-24_Hardware-Mini与Classic-PIN错误计数与恢复.md) | 5 |

### 3. 安全（7 份，32 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-5170](https://onekeyhq.atlassian.net/browse/OK-5170) | 安全-核对助记词 | [核对助记词](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-核对助记词.md) | 4 |
| [OK-11302](https://onekeyhq.atlassian.net/browse/OK-11302) | 安全-PassPhrase | [Passphrase输入与地址核对](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-Passphrase输入与地址核对.md) | 4 |
| [OK-24908](https://onekeyhq.atlassian.net/browse/OK-24908) | 安全-passphrase-开关测试 | [Passphrase开关](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-Passphrase开关.md) | 4 |
| [OK-4364](https://onekeyhq.atlassian.net/browse/OK-4364) | Fido - U2F验证 | [U2F 已有绑定登录与升级验证](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-传统U2F注册与升级验证.md) | 4 |
| [OK-36068](https://onekeyhq.atlassian.net/browse/OK-36068) | Fido - 安全密钥管理 | [FIDO安全密钥管理](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-FIDO安全密钥管理.md) | 5 |
| [OK-36417](https://onekeyhq.atlassian.net/browse/OK-36417) | Fido - 安全密钥注册与验证 | [FIDO安全密钥注册与验证](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-FIDO安全密钥注册与验证.md) | 6 |
| [OK-24822](https://onekeyhq.atlassian.net/browse/OK-24822) | 安全 | [安全菜单与重置设备](../testcases/cases/hardware/HW-Mini&Classic/安全/2026-12-24_Hardware-Mini与Classic-安全菜单与重置设备.md) | 5 |

### 4. 升级（3 份，18 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-24889](https://onekeyhq.atlassian.net/browse/OK-24889) | 升级-Desktop/Ext-Mini/classic | [Desktop与Extension固件升级](../testcases/cases/hardware/HW-Mini&Classic/升级/2026-12-24_Hardware-Mini与Classic-Desktop与Extension固件升级.md) | 7 |
| [OK-24890](https://onekeyhq.atlassian.net/browse/OK-24890) | 升级-移动端-Classic | [移动端固件升级](../testcases/cases/hardware/HW-Mini&Classic/升级/2026-12-24_Hardware-Mini与Classic-移动端固件升级.md) | 6 |
| [OK-24891](https://onekeyhq.atlassian.net/browse/OK-24891) | 升级-web-Mini/classic | [Web固件升级](../testcases/cases/hardware/HW-Mini&Classic/升级/2026-12-24_Hardware-Mini与Classic-Web固件升级.md) | 5 |

### 5. 通用（4 份，23 个场景）

| 原 Jira Test | 原标题 | 手动用例 | 场景数 |
| --- | --- | --- | ---: |
| [OK-24812](https://onekeyhq.atlassian.net/browse/OK-24812) | 通用-锁定 / 解锁 | [锁定与解锁](../testcases/cases/hardware/HW-Mini&Classic/通用/2026-12-24_Hardware-Mini与Classic-锁定与解锁.md) | 5 |
| [OK-24820](https://onekeyhq.atlassian.net/browse/OK-24820) | 通用-睡眠 / 唤醒 | [睡眠与唤醒](../testcases/cases/hardware/HW-Mini&Classic/通用/2026-12-24_Hardware-Mini与Classic-睡眠与唤醒.md) | 5 |
| [OK-24821](https://onekeyhq.atlassian.net/browse/OK-24821) | 通用 | [通用设置](../testcases/cases/hardware/HW-Mini&Classic/通用/2026-12-24_Hardware-Mini与Classic-通用设置.md) | 7 |
| [OK-24826](https://onekeyhq.atlassian.net/browse/OK-24826) | 关于设备 | [关于设备](../testcases/cases/hardware/HW-Mini&Classic/通用/2026-12-24_Hardware-Mini与Classic-关于设备.md) | 6 |

## 本批验收依据

2026-12-24 按用户确认更新。各型号的初始化、设备身份、主 PIN、固件升级和计时判据见[硬件规则 §19.1](../rules/hardware-rules.md#191-mini-与-classic-专项)。绑定 PIN 按 §3.3 区分 Classic 与 Classic 1S，传统 U2F 与 FIDO2 的适用范围、站点策略及删除行为见 §8。

- OK-4358 保留三组语言与词数，跳过硬件不支持的 18 词 DOT 组合。OK-4895 与 OK-4898 分别检查创建和导入，使用断电时显示的实际阶段。
- OK-4364、OK-36068、OK-36417 按站点、凭证类型、请求方式和删除位置记录结果。站点策略未知或请求类型无法确认时，单列该组，不能判通过。
- OK-24889 仅覆盖本型号的固件升级与恢复，本批移除第三方升级入口和异型号包场景。OK-24820 在日常回归中保留 5 分钟重新计时。
