# Utility - 通用搜索功能

> 需求来源：[OK-38137 现有 Test](https://onekeyhq.atlassian.net/browse/OK-38137)、2026-11-30 用户确认与搜索界面截图
> 规则文档：docs/qa/rules/utility-rules.md（§7.3）

## 本次更新

1. 新增股票与帮助中心的搜索、结果展示和跳转覆盖。代币使用独立 Tab，保留账户、合约、我的资产、dApps，以及受支持的设置搜索。
2. 有命中的 Tab 按「全部、账户、股票、代币、合约、我的资产、dApps、设置、帮助中心」排列。普通通用搜索的全部结果也按 Tab 顺序。行情入口按股票、代币、合约优先展示的既有预期验收。
3. 完整输入 1MPnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ 时，同时展示 BTC、BCH 是预期，点击后分别查看对应网络地址。
4. baidu.com、googl.com 作为网站输入，提供对应网站访问与谷歌搜索项，保留原输入。
5. 账户名、资产、dApp、合约与原有跳转用例按新四列表格合并去重。输入边界集中维护。

## 执行数据

- 账户使用 Account #1 / Account #2，覆盖已配置的钱包类型。我的资产以当前 HD 账户的 ETH / USDT / USDC 为主，USDT 合约为 0xdac17f958d2ee523a2206206994597c13d831ec7。
- 股票用 AAPL / Apple / TSLA，代币用 BTC / Ethereum / ETH，帮助中心用 助记词 / 备份 / backup。以受测环境可检索数据核对所选资产或文章身份。
- 原有账户地址与名称匹配、Perps 别名、无报价代币、域名访问及移动端发现跳转继续覆盖。帮助中心、股票失败场景通过受控网络条件验证。

## 入口范围与源码核对

核对 App 远端 x 固定提交为 879b8037a7bfdb3491f55d5cd521399fb6115bc1。

- [Tab 与结果实现](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/pages/UniversalSearch.tsx#L315-L431)已包含股票、代币和帮助中心，按命中展示。
- [行情入口聚合](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/pages/UniversalSearch.tsx#L1044-L1063)优先展示股票、代币、合约，用户已确认该行为符合行情入口预期。本次全部排序用例限定在普通通用搜索入口。
- [帮助结果跳转](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchHelpCenterItem.tsx#L35-L74)区分 App 内浏览器与 Web / Extension 外部页面。

## 历史排序口径待核实

旧需求曾要求代币列表按 7 天总市值排序，本次用户确认的是全部结果的分组顺序。固定提交中的客户端按搜索接口返回顺序展示；服务端的排序口径及产品是否已废弃旧规则尚未核实。本次不据此新增或替换代币列表内部排序的正式断言。

## 变更记录

- 2026-11-30，按用户截图和确认口径重整现有用例，新增股票、帮助中心及恢复边界。区分普通通用搜索与行情入口的排序口径。尚未执行实机回归。
