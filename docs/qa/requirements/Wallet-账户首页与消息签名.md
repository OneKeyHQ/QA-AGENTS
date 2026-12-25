# Wallet 账户首页与消息签名

## 手动用例索引

| Jira Test | 用例 | 场景数 |
| --- | --- | --- |
| [OK-25263](https://onekeyhq.atlassian.net/browse/OK-25263) | [钱包账户首页 - 余额详情](../testcases/cases/wallet/2026-12-24_Wallet-钱包账户首页-余额详情.md) | 5 |
| [OK-23928](https://onekeyhq.atlassian.net/browse/OK-23928) | [钱包账户首页 - 资产隐藏](../testcases/cases/wallet/2026-12-24_Wallet-钱包账户首页-资产隐藏.md) | 7 |
| [OK-27876](https://onekeyhq.atlassian.net/browse/OK-27876) | [钱包账户首页 - 资产缓存](../testcases/cases/wallet/2026-12-24_Wallet-钱包账户首页-资产缓存.md) | 7 |
| [OK-28274](https://onekeyhq.atlassian.net/browse/OK-28274) | [All networks](../testcases/cases/wallet/2026-12-24_Wallet-All%20networks.md) | 14 |
| [OK-37330](https://onekeyhq.atlassian.net/browse/OK-37330) | [All networks 管理](../testcases/cases/wallet/2026-12-24_Wallet-All%20networks%20管理.md) | 13 |
| [OK-25407](https://onekeyhq.atlassian.net/browse/OK-25407) | [签名与验证消息](../testcases/cases/wallet/2026-12-24_Wallet-签名与验证消息.md) | 15 |

## 余额、隐藏与缓存

- OK-25263 检查首页余额明细。BTC 使用受控的 Taproot 地址核对铭文保护，原单的 bc1q 样本不能替代 Taproot 测试。其他链按各自保留额对照。[发送限制及租金](../testcases/cases/wallet/2026-04-09_Wallet-发送-转账规则&租金.md)负责最低转账、激活和最大值的完整边界。
- OK-23928 关注金额可见性。遮蔽金额不改变 Token 筛选、余额或交易记录。跨地址查看按 [Web URL 钱包](Account-WebURL钱包.md)核对，通知组只使用受控的测试通知。
- OK-27876 参照[资产缓存设计](https://www.figma.com/design/tpqNnIVFfPfJ4DlhxXCI4R/Wallet?node-id=14698-22077&node-type=section&t=dWamfnAJEPBUB4tK-0)。关闭热点外网时保持客户端仍连接热点，避免把本地网络已断开与外网不可达混为同一条件。区分已加载、从未加载和主动清除三种状态。

### 连接恢复的请求核对

在理财、交易、市场和发现前台分别记录周期性健康检查及回到钱包首页时的连接状态。原单列出三类页面和四个请求，理财包含两个。健康检查失败后核对没有新的自动加载，成功后核对当前页面恢复自动请求。以请求开始时间区分断网前已发出的请求，无法取得请求记录时只判断界面恢复，单列请求行为未验证。

| 页面 | 数据 | 原单对应路径 |
| --- | --- | --- |
| 发现 | 首页内容 | `/utility/v1/discover/dapp/homepage` |
| 市场 | 分类 | `/utility/v1/market/category/list` |
| 理财 | 可用资产 | `/earn/v1/available-assets` |
| 理财 | 账户列表 | `/earn/v1/account/list` |

## All networks

- OK-28274 检查资产、刷新和地址归属。EVM 固定地址仅用于观察账户的只读核对。BTC 私钥钱包使用预先配置的测试账户，不复制原单的密钥材料。Web 外部账户应区分[独立连接模式](Account-外部账户连接.md)和有钱包页的入口。
- 仅使用本轮支持且已上架的网络。原单中的 Dynex 已按[网络目录](Wallet-多网络账户查询.md#生产基准与环境差异)下线。硬件与 HD 的差异组按当次支持范围选择，缺少相应网络时记录未验证。QR Wallet 的 EVM BIP44 直接派生、其他指定路径扫码，见 [OK-27941](../testcases/cases/hardware/HW-通用/2026-12-24_Hardware-QR钱包核对与派生地址.md)。复制和接收沿用[账户核对规则](../rules/account-rules.md#95-地址复制--接收规则)。
- OK-37330 按 2026-12-24 用户确认，各版本首次启用均以 **23 个网络**验收，包括原单曾单列的 4.12.0 Pro。默认名单含 BTC、Solana、Tron 和 20 条 EVM 主网。[EVM 排名](https://defillama.com/chains/EVM)只作原单参考。当前版本默认名单须有独立配置依据，不能直接用受测列表证明自身正确。
- 管理页按全局选择与当前钱包支持主网的交集计数。首页显示数还取决于该账户是否已有适用地址。BTC、LTC 均按网络去重。多条 EVM 网络共用地址时，分别计入已启用网络数。用户修改、新建继承及升级前的 20、25、30、40 均为独立状态，不替代默认值。
- 跨钱包切换只更新可用范围和显示结果，不替旧账户自动补建全部地址。新建账户、添加单链地址和切换路径的细节复用[账户类型与派生规则](Account-账户类型能力与派生规则.md#24-自动创建与路径切换)。

## 签名与验证消息

- OK-25407 按 2026-12-24 用户确认，当前账户**没有可用签名地址时隐藏入口**，不再检查原单的创建地址提示。入口还需符合当前网络和账户的签名能力。核对依据见 [WalletActionSignAndVerify](https://github.com/OneKeyHQ/app-monorepo/blob/69a579bad8af76dadf8eeaa76bea76fe678bc5d5/packages/kit/src/views/Home/components/WalletActions/WalletActionSignAndVerify.tsx#L33-L42)。
- 文本和十六进制两种模式均用 1,024 个输入字符验证上限。用可重复构造的等长样本保留原单的边界，不把十六进制长度与解码字节数混用。BTC 可选格式按钱包和路径区分，详见 [SignForm](https://github.com/OneKeyHQ/app-monorepo/blob/69a579bad8af76dadf8eeaa76bea76fe678bc5d5/packages/kit/src/views/SignAndVerifyMessage/components/SignForm.tsx#L225-L261)。
- 仅验证界面签名与验签功能、选择对应地址和消息的一致性。签名记录的筛选、查询与清理沿用[签名记录](../testcases/cases/wallet/2026-12-24_Wallet-签名记录.md)。
