# Hardware 关联 PIN、二维码钱包与 BTC-only

2026-12-24 按截图中的 12 个 Jira Test 核对仓库和原单描述。下表按原分组列出入口，行数仅统计业务用例。独立的 Xray 步骤未核实。

| Jira Test | 仓库用例 | 处理 | 行数 |
| --- | --- | --- | --- |
| [OK-23852](https://onekeyhq.atlassian.net/browse/OK-23852) | [Pro2-钱包-AttachToPIN](../testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-07-29_Pro2-钱包-AttachToPIN.md) | 复用并修订 | 43 |
| [OK-23800](https://onekeyhq.atlassian.net/browse/OK-23800) | [Hardware-关联PIN连接OneKey App](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-关联PIN连接OneKey%20App.md) | 新增 | 9 |
| [OK-24625](https://onekeyhq.atlassian.net/browse/OK-24625) | [Hardware-关联PIN连接第三方钱包](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-关联PIN连接第三方钱包.md) | 新增 | 8 |
| [OK-24295](https://onekeyhq.atlassian.net/browse/OK-24295) | [Hardware-关联PIN交互](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-关联PIN交互.md) | 新增 | 7 |
| [OK-27871](https://onekeyhq.atlassian.net/browse/OK-27871) | [Hardware-QR钱包创建](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包创建.md) | 新增 | 6 |
| [OK-27884](https://onekeyhq.atlassian.net/browse/OK-27884) | [Hardware-QR钱包管理](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包管理.md) | 新增 | 4 |
| [OK-27877](https://onekeyhq.atlassian.net/browse/OK-27877) | [Hardware-QR钱包交易成功](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包交易成功.md) | 按设计稿补写 | 3 |
| [OK-27941](https://onekeyhq.atlassian.net/browse/OK-27941) | [Hardware-QR钱包核对与派生地址](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包核对与派生地址.md) | 新增 | 5 |
| [OK-27942](https://onekeyhq.atlassian.net/browse/OK-27942) | [Hardware-QR钱包异常交互](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包异常交互.md) | 新增 | 7 |
| [OK-23776](https://onekeyhq.atlassian.net/browse/OK-23776) | [Hardware-BTC-only连接App](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-BTC-only连接App.md) | 新增 | 9 |
| [OK-23924](https://onekeyhq.atlassian.net/browse/OK-23924) | [Hardware-BTC-only固件切换](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-BTC-only固件切换.md) | 新增 | 7 |
| [OK-23958](https://onekeyhq.atlassian.net/browse/OK-23958) | [Hardware-BTC-only设备功能](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-BTC-only设备功能.md) | 新增 | 4 |

## 关联 PIN

- OK-23852 沿用[设备差异表和关联 PIN 流程](Hardware-Pro2关联PIN.md)。主 PIN 解锁后点击「继续」直接进入设置，关联 PIN 解锁后需先验证主 PIN。此差异仅适用于进入关联 PIN 设置。
- OK-23800、OK-24625、OK-24295 分别覆盖 OneKey 客户端、第三方客户端和设备会话交互。旧版第三方 SDK 的提示差异不能作为当前版本的通过标准。原单标为暂不支持的 MetaMask、Rabby 新 SDK 分支不列入常规回归，MetaMask 二维码仍单独验证。OKX 身份错配按隔离测试回执区分签名与交易结果。
- 设备并发按硬件规则 §19。Pro2 的蓝牙请求不得中断 USB。测试数据只记录钱包代号，不保存密语、PIN 或备份内容。

## 二维码钱包

- OK-27871 [创建流程](https://www.figma.com/design/O4hY9CUH0gSytQyxPN9Kac/Onboarding?node-id=13464-35807)和 OK-27884 [钱包管理](https://www.figma.com/design/2DC9KIUz6Z9pJGQpLupJSa/Wallet-Management?node-id=1460-81700)按原单区分直连、QR、标准及隐藏钱包。OK-27884 从账户管理器选中 QR 标准钱包，检查删除钱包/设备、编辑钱包名称、添加隐藏钱包、设备管理和添加账户五项，核对改名历史及扫码引导。
- OK-27877 正文仅附[交易设计稿](https://www.figma.com/design/CpdirLC5B4BAhEqFJoyGd3/Transactions?node-id=82-5255)。按设备扫码、签名、App 回扫、等待广播的流程，结合 OK-27942 的转账、兑换和 DApp 请求补写。Ethereum、0.001 ETH 和消息签名是可替换样例，未据此推定原单的交易参数。设备字段按对应签名类型核对，签名、广播与最终到账分开判定。
- OK-27941 与 OK-27942 区分核对、派生和签名。派生时用不同索引构造错配。同索引 BTC 和 EVM Ledger Live 可共用返回码，不能用这组码模拟错配。

## BTC-only

- OK-23776 在 Classic 1S、Pro 上回归。原单列举的型号仅限定本次样本，设备管理入口仍按硬件规则 §1.4。地址参考见 [BTC 多地址](https://onekeyhq.atlassian.net/wiki/spaces/ONEKEY/pages/1271595036/BTC)和[多地址与 UTXO](Wallet-BTC多地址与UTXO.md)。
- OK-23958 在 Pro 的 BTC-only 固件上仅核对 OneKey 选项和动态二维码展示，不执行第三方扫码。
- OK-23924 常规回归使用 Boot 2.8.3、同一 SE。原单附件留在 Jira。原步骤 3 至 5 仅作专项，低版本 Boot 的升级步骤写保留钱包，原单总预期写切换类型清除钱包。该项待确认，其余结论独立判定。

### OK-23924 跨 SE 升级样本（常规回归略过）

下表按原文保留括号内的 SE 版本。标为 1.18、1.19 的版本号须与发布清单核实，不自行改写或选择近似固件。

| 起始固件 | 中间固件 | 目标固件 |
| --- | --- | --- |
| BTC-only 4.18.0 (1.1.7) | BTC-only 4.19.0 (1.1.8) | BTC-only 4.20.0 (1.19) |
| Universal 4.17.0 (1.1.7) | Universal 4.18.0 (1.1.8) | Universal 4.20.0 (1.19) |
| Universal 4.17.0 (1.1.7) | BTC-only 4.18.0 (1.1.8) | BTC-only 4.20.0 (1.19) |
| BTC-only 4.17.0 (1.1.7) | Universal 4.19.0 (1.18) | BTC-only 4.20.0 (1.19) |
