# Pro2 与 Neo 手动用例索引

9 组、56 份 Jira Test，共 185 张业务表、746 行场景。每份用例对应一个 [Jira Test](../jira-test-mapping.json)。

## 回归范围

- **Pro2 与 Neo 默认共用**。正文统一写 Pro2，仅明确标注「Neo 不支持」的项目排除 Neo。SLIP39 创建与导入（OK-54830、OK-54832）也适用于 Pro。
- SeedCard 恢复按入口核对。OK-54526 在读取页取消后返回卡 PIN 页。OK-54254 输入卡 PIN 后取消等待读取，返回原卡信息页，再次恢复须重新验证 PIN。
- [安全密钥](Hardware-Pro2安全密钥.md#5-旧场景与数据范围)在币安回归 FIDO2，跳过币安 U2F。Android、iOS 各测 USB 和 NFC 登录，Google 仅验证 FIDO2，重复绑定及浏览器入口例外见同节。

## 初始化（8 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-54248](https://onekeyhq.atlassian.net/browse/OK-54248) | Pro2 - 创建钱包回退测试 | [Pro2 - 创建钱包回退测试](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-创建钱包回退测试.md) | 4 | 复用 |
| [OK-54249](https://onekeyhq.atlassian.net/browse/OK-54249) | Pro2 - 创建钱包主流程 | [Pro2 - 创建钱包主流程](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-创建钱包主流程.md) | 4 | 复用 |
| [OK-54250](https://onekeyhq.atlassian.net/browse/OK-54250) | Pro2 - 导入钱包回退测试 | [Pro2 - 导入钱包回退测试](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-导入钱包回退测试.md) | 3 | 复用 |
| [OK-54252](https://onekeyhq.atlassian.net/browse/OK-54252) | Pro2 - 导入钱包验证流程 | [Pro2 - 导入钱包验证流程](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-导入钱包验证流程.md) | 4 | 复用 |
| [OK-54253](https://onekeyhq.atlassian.net/browse/OK-54253) | Pro2 - 导入钱包主流程 | [Pro2 - 导入钱包主流程](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-导入钱包主流程.md) | 2 | 复用 |
| [OK-54254](https://onekeyhq.atlassian.net/browse/OK-54254) | Pro2 - 导入恢复钱包（Lite 卡） | [Pro2 - SeedCard 恢复钱包](../testcases/cases/hardware/HW-Pro2/Pro2-SeedCard备份/2026-05-11_Pro2-SeedCard-恢复钱包.md) | 25 | 取消等待读取回卡片信息页 |
| [OK-54255](https://onekeyhq.atlassian.net/browse/OK-54255) | Pro2 - 导入过程中断/断电 | [Pro2 - 导入过程中断/断电](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-导入过程中断断电.md) | 3 | 复用 |
| [OK-54256](https://onekeyhq.atlassian.net/browse/OK-54256) | Pro2 - 创建过程中断/断电 | [Pro2 - 创建过程中断/断电](../testcases/cases/hardware/HW-Pro2/Pro2-初始化/2026-11-09_Pro2-创建过程中断断电.md) | 3 | 复用 |

## PIN 管理（3 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-54257](https://onekeyhq.atlassian.net/browse/OK-54257) | Pro2 - 修改PIN | [Pro2 - 修改PIN](../testcases/cases/hardware/HW-Pro2/Pro2-PIN/2026-11-09_Pro2-修改PIN.md) | 5 | 复用 |
| [OK-54258](https://onekeyhq.atlassian.net/browse/OK-54258) | Pro2 - PIN错误次数测试 | [Pro2 - PIN错误次数测试](../testcases/cases/hardware/HW-Pro2/Pro2-PIN/2026-11-09_Pro2-PIN错误次数测试.md) | 5 | 复用 |
| [OK-54259](https://onekeyhq.atlassian.net/browse/OK-54259) | Pro2 - PIN5次错误重置 | [Pro2 - PIN5次错误重置](../testcases/cases/hardware/HW-Pro2/Pro2-PIN/2026-11-09_Pro2-PIN5次错误重置.md) | 3 | 复用 |

## AirGap（6 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-27609](https://onekeyhq.atlassian.net/browse/OK-27609) | Pro2 - AirGap 多账户交叉交易 | [Pro2 - AirGap 多账户交叉交易（转账 + 消息签名 + DApp Swap）](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-多账户交叉交易.md) | 17 | 复用 |
| [OK-27199](https://onekeyhq.atlassian.net/browse/OK-27199) | Pro2 - AirGap 固件升级限制 | [Pro2 - AirGap 固件升级限制](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-固件升级限制.md) | 7 | 复用 |
| [OK-27867](https://onekeyhq.atlassian.net/browse/OK-27867) | Pro2 - AirGap 签名拒绝中断 | [Pro2 - AirGap 签名拒绝中断](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-签名拒绝中断.md) | 4 | 复用 |
| [OK-54289](https://onekeyhq.atlassian.net/browse/OK-54289) | Pro2 - AirGap 扫码异常 | [Pro2 - AirGap 扫码异常与闪光灯](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-扫码异常与闪光灯.md) | 14 | 复用 |
| [OK-27330](https://onekeyhq.atlassian.net/browse/OK-27330) | Pro2 - AirGap 关闭时「连接 App 钱包」 | [Pro2 - 连接 App 钱包入口教程（AirGap 关闭对照组）](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-AirGap关闭连接教程.md) | 8 | 复用 |
| [OK-54290](https://onekeyhq.atlassian.net/browse/OK-54290) | Pro2 - AirGap 开启时「连接 App 钱包」 | [Pro2 - AirGap 开启时「连接 App 钱包」禁用与提示](../testcases/cases/hardware/HW-Pro2/Pro2-AirGap/2026-05-08_Pro2-AirGap-AirGap开启连接禁用.md) | 6 | 复用 |

## 备份（Lite、KeyTag 与互传）（5 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-54301](https://onekeyhq.atlassian.net/browse/OK-54301) | Pro2 - Keytag 备份与点阵图核对 | [Pro2 - Keytag 备份与点阵图核对](../testcases/cases/hardware/HW-Pro2/Pro2-Keytag备份/2026-05-11_Pro2-Keytag-备份与点阵图核对.md) | 33 | 复用 6 张原表，补映射 |
| [OK-54300](https://onekeyhq.atlassian.net/browse/OK-54300) | Pro2 - SeedCard 备份流程 | [Pro2 - SeedCard 备份流程](../testcases/cases/hardware/HW-Pro2/Pro2-SeedCard备份/2026-05-11_Pro2-SeedCard-备份流程.md) | 40 | 复用 |
| [OK-54497](https://onekeyhq.atlassian.net/browse/OK-54497) | Pro2 - SeedCard 管理与防护 | [Pro2 - SeedCard 管理与防护](../testcases/cases/hardware/HW-Pro2/Pro2-SeedCard备份/2026-05-11_Pro2-SeedCard-管理与防护.md) | 51 | 复用 |
| [OK-54526](https://onekeyhq.atlassian.net/browse/OK-54526) | Pro2 - SeedCard 恢复钱包 | [Pro2 - SeedCard 恢复钱包与读取回退](../testcases/cases/hardware/HW-Pro2/Pro2-SeedCard备份/2026-12-24_Pro2-SeedCard-恢复钱包与读取回退.md) | 24 | 独立维护，读取取消回卡 PIN 页 |
| [OK-24219](https://onekeyhq.atlassian.net/browse/OK-24219) | Pro2 - 设备互传 | [Hardware - Wallet Transfer 设备互传](../testcases/cases/hardware/2026-10-27_Hardware-WalletTransfer设备互传.md) | 32 | 共用文件，已区分源端和接收端 |

## 钱包（FIDO2 与 Turbo）（9 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-54504](https://onekeyhq.atlassian.net/browse/OK-54504) | Pro2 - 钱包核对助记词 | [Pro2 - 钱包核对助记词](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-09_Pro2-钱包核对助记词.md) | 3 | 复用 |
| [OK-54500](https://onekeyhq.atlassian.net/browse/OK-54500) | Pro2 - Turbo 模式 | [Pro2 - Turbo 模式](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-09_Pro2-Turbo模式.md) | 16 | 复用 |
| [OK-54501](https://onekeyhq.atlassian.net/browse/OK-54501) | Pro2 - 钱包更换助记词 | [Pro2 - 钱包更换助记词](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-09_Pro2-钱包更换助记词.md) | 2 | 复用 |
| [OK-54502](https://onekeyhq.atlassian.net/browse/OK-54502) | Pro2 - 钱包 Passphrase | [Pro2 - 钱包 Passphrase](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-05-11_Pro2-钱包-Passphrase.md) | 21 | 复用 |
| [OK-54503](https://onekeyhq.atlassian.net/browse/OK-54503) | Pro2 - 钱包重置 | [Pro2 - 钱包重置](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-09_Pro2-钱包重置.md) | 3 | 复用 |
| [OK-54499](https://onekeyhq.atlassian.net/browse/OK-54499) | Pro2 - 安全密钥 FIDO/U2F | [Pro2 - 安全密钥 FIDO2 注册与验证](../testcases/cases/hardware/HW-Pro2/Pro2-安全密钥/2026-05-11_Pro2-安全密钥-FIDO注册与验证.md) | 30 | USB 注册与验证 |
| [OK-54496](https://onekeyhq.atlassian.net/browse/OK-54496) | Pro2 - 安全密钥列表与开关 | [Pro2 - 安全密钥列表与连接设置](../testcases/cases/hardware/HW-Pro2/Pro2-安全密钥/2026-05-11_Pro2-安全密钥-列表与开关.md) | 36 | 复用 |
| [OK-24036](https://onekeyhq.atlassian.net/browse/OK-24036) | Pro2 - 安全密钥 NFC 认证 | [Pro2 - 安全密钥 NFC 认证](../testcases/cases/hardware/HW-Pro2/Pro2-安全密钥/2026-10-15_Pro2-安全密钥-NFC安全密钥.md) | 51 | NFC 认证 |
| [OK-25300](https://onekeyhq.atlassian.net/browse/OK-25300) | Pro2 - 签名手势 | [Pro2 - 签名手势](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-11-07_Pro2-签名手势.md) | 15 | 复用 |

## 指纹、无线充与 Find My（6 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-4642](https://onekeyhq.atlassian.net/browse/OK-4642) | Pro2 - 指纹管理 | [Pro2 - 指纹管理（多指纹 / 移除 / 解锁设备开关）](../testcases/cases/hardware/HW-Pro2/Pro2-指纹/2026-05-14_Pro2-指纹-管理与开关.md) | 11 | 复用 |
| [OK-5516](https://onekeyhq.atlassian.net/browse/OK-5516) | Pro2 - 指纹解锁与必须 PIN 安全场景 | [Pro2 - 指纹解锁与必须 PIN 安全场景](../testcases/cases/hardware/HW-Pro2/Pro2-指纹/2026-05-14_Pro2-指纹-解锁与必须PIN.md) | 23 | 复用 |
| [OK-28013](https://onekeyhq.atlassian.net/browse/OK-28013) | Pro2 - 指纹录入流程与异常恢复 | [Pro2 - 指纹录入流程与异常恢复](../testcases/cases/hardware/HW-Pro2/Pro2-指纹/2026-05-14_Pro2-指纹-录入流程.md) | 24 | 复用 |
| [OK-26235](https://onekeyhq.atlassian.net/browse/OK-26235) | Pro2 - 无线充电 | [Pro2 - 无线充电](../testcases/cases/hardware/HW-Pro2/Pro2-无线充电/2026-12-24_Pro2-无线充电.md) | 5 | 新增 |
| [OK-54790](https://onekeyhq.atlassian.net/browse/OK-54790) | Pro2 - 熄屏/无线充电低功耗 | [Pro2 - 熄屏与无线充电低功耗](../testcases/cases/hardware/HW-Pro2/Pro2-无线充电/2026-12-24_Pro2-熄屏与无线充电低功耗.md) | 9 | 新增 |
| [OK-24035](https://onekeyhq.atlassian.net/browse/OK-24035) | Pro2 - Find My | [Pro2 - Find My 日常回归](../testcases/cases/hardware/HW-Pro2/Pro2-FindMy/2026-07-27_Pro2-FindMy-日常回归.md) | 43 | 复用 11 张原表，补映射和专项链接 |

## 我的地址与 SLIP39（7 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-54792](https://onekeyhq.atlassian.net/browse/OK-54792) | 自动化 - 收款（地址展示、派生路径与二维码） | [Pro2 - 收款（地址展示、派生路径与二维码）](../testcases/cases/hardware/HW-Pro2/Pro2-我的地址/2026-05-14_Pro2-我的地址-地址展示与派生路径.md) | 26 | 复用 |
| [OK-54793](https://onekeyhq.atlassian.net/browse/OK-54793) | 自动化 - 收款（入口、账户与网络列表） | [Pro2 - 收款（入口、账户与网络列表）](../testcases/cases/hardware/HW-Pro2/Pro2-我的地址/2026-05-14_Pro2-我的地址-入口与账户选择.md) | 20 | 复用 |
| [OK-54834](https://onekeyhq.atlassian.net/browse/OK-54834) | Pro2 - slip39 交互测试 | [Pro2 - slip39 交互测试](../testcases/cases/hardware/HW-Pro2/Pro2-SLIP39/2026-11-09_Pro2-SLIP39交互测试.md) | 4 | 复用 |
| [OK-54830](https://onekeyhq.atlassian.net/browse/OK-54830) | 自动化 - slip39 创建钱包主流程 | [Hardware - SLIP39创建钱包主流程](../testcases/cases/hardware/HW-通用/2026-11-09_Hardware-SLIP39创建钱包主流程.md) | 5 | Pro2、Neo、Pro 共用 |
| [OK-54832](https://onekeyhq.atlassian.net/browse/OK-54832) | 自动化 - slip39 导入钱包主流程 | [Hardware - SLIP39导入钱包主流程](../testcases/cases/hardware/HW-通用/2026-11-09_Hardware-SLIP39导入钱包主流程.md) | 7 | Pro2、Neo、Pro 共用 |
| [OK-54833](https://onekeyhq.atlassian.net/browse/OK-54833) | 自动化 - slip39 创建新备份 | [Pro2 - slip39 创建新备份&自动化](../testcases/cases/hardware/HW-Pro2/Pro2-SLIP39/2026-11-09_Pro2-SLIP39创建新备份.md) | 6 | 复用，更新本地映射中的远端标题 |
| [OK-54835](https://onekeyhq.atlassian.net/browse/OK-54835) | 自动化 - Slip39 核对助记词 | [Pro2 - Slip39 核对助记词](../testcases/cases/hardware/HW-Pro2/Pro2-SLIP39/2026-11-09_Pro2-SLIP39核对助记词.md) | 3 | 复用，更新本地映射中的远端标题 |

## 升级（3 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-55009](https://onekeyhq.atlassian.net/browse/OK-55009) | Pro2 -  web 固件升级 | [Pro2 -  web 固件升级](../testcases/cases/hardware/HW-Pro2/Pro2-固件升级/2026-11-09_Pro2-Web固件升级.md) | 5 | 复用 |
| [OK-55010](https://onekeyhq.atlassian.net/browse/OK-55010) | Pro2 - 移动端固件升级 | [Pro2 - 移动端固件升级](../testcases/cases/hardware/HW-Pro2/Pro2-固件升级/2026-11-09_Pro2-移动端固件升级.md) | 7 | 复用 |
| [OK-55011](https://onekeyhq.atlassian.net/browse/OK-55011) | Pro2 - Desktop/Ext 固件升级 | [Pro2 - Desktop/Ext 固件升级](../testcases/cases/hardware/HW-Pro2/Pro2-固件升级/2026-11-09_Pro2-Desktop-Extension固件升级.md) | 6 | 复用 |

## 设置（9 条）

| Jira Test | Jira 标题 | 仓库用例 | 场景行 | 处理 |
| --- | --- | --- | ---: | --- |
| [OK-55005](https://onekeyhq.atlassian.net/browse/OK-55005) | Pro2 - 设置 - 安全 | [Pro2 - 设置 - 安全](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设置-安全.md) | 5 | 复用 |
| [OK-55004](https://onekeyhq.atlassian.net/browse/OK-55004) | Pro2 - 键盘防误触 | [Pro2 - 键盘防误触](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-键盘防误触.md) | 5 | 复用 |
| [OK-55003](https://onekeyhq.atlassian.net/browse/OK-55003) | Pro2 - 主屏幕 | [Pro2 - 主屏幕](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-主屏幕.md) | 3 | 复用 |
| [OK-55002](https://onekeyhq.atlassian.net/browse/OK-55002) | Pro2 - 设置 - 锁定解锁 | [Pro2 - 设置 - 锁定解锁](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设置-锁定解锁.md) | 3 | 复用 |
| [OK-55001](https://onekeyhq.atlassian.net/browse/OK-55001) | Pro2 - 设置 - 睡眠/唤醒 | [Pro2 - 设置 - 睡眠/唤醒](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设置-睡眠唤醒.md) | 7 | 复用 |
| [OK-55000](https://onekeyhq.atlassian.net/browse/OK-55000) | Pro2 - 设置 - 通用 | [Pro2 - 设置 - 通用](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-07_Pro2-设置-通用.md) | 34 | 复用 |
| [OK-54999](https://onekeyhq.atlassian.net/browse/OK-54999) | Pro2 - 设置 - 关机 | [Pro2 - 设置 - 关机](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设置-关机.md) | 4 | 复用 |
| [OK-54997](https://onekeyhq.atlassian.net/browse/OK-54997) | Pro2 - 设备 - 关于设备 | [Pro2 - 设备 - 关于设备](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设备-关于设备.md) | 4 | 复用 |
| [OK-54996](https://onekeyhq.atlassian.net/browse/OK-54996) | Pro2 - 设置 - 安全检查 | [Pro2 - 设置 - 安全检查](../testcases/cases/hardware/HW-Pro2/Pro2-设置/2026-11-09_Pro2-设置-安全检查.md) | 3 | 复用 |
