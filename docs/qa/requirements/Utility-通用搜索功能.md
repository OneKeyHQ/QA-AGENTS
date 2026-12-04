# Utility - 通用搜索功能

> 需求来源：[OK-38137 现有 Test](https://onekeyhq.atlassian.net/browse/OK-38137)、2026-11-30 用户确认与搜索界面截图、[OK-68300 地址搜索](https://onekeyhq.atlassian.net/browse/OK-68300)及 [PR #14885](https://github.com/OneKeyHQ/app-monorepo/pull/14885)
> 规则文档：docs/qa/rules/utility-rules.md（§7.3）

## 本次更新

1. 新增股票与帮助中心的搜索、结果展示和跳转覆盖。代币使用独立 Tab，保留账户、合约、我的资产、dApps，以及受支持的设置搜索。
2. 有命中的 Tab 按「全部、账户、股票、代币、合约、我的资产、dApps、设置、帮助中心」排列。普通通用搜索的全部结果也按 Tab 顺序。行情入口按股票、代币、合约优先展示的既有预期验收。
3. 本地没有匹配账户、BTC / BCH 均已索引时，完整输入 1MPnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ，同时展示 BTC、BCH 是预期，点击后分别查看对应网络地址。地址按各链格式显示，指向同一地址。
4. baidu.com、googl.com 作为网站输入，提供对应网站访问与谷歌搜索项，保留原输入。
5. 账户名、资产、dApp、合约与原有跳转用例按新四列表格合并去重。输入边界集中维护。

## 地址搜索更新（2026-12-02）

1. 新地址只在当前网络配置中已建索引的链上做格式校验和生成建议，对应 `backendIndex === true`；以受测环境的网络配置为准，不固化网络白名单。未索引链需要观察时仍可走添加观察账户流程。
2. 普通通用搜索先在本地匹配已添加账户，包含未索引链上的观察账户。本地地址命中后不发地址格式校验请求，也不再生成同地址的新网络建议；账户名称匹配不依赖地址批量校验结果。
3. 本地账户与所选网络必须兼容，TRON 账户不匹配 Neo N3。观察账户保持实际所属网络，不能按当前其他网络进入错误详情。
4. 搜索尚未添加的 EVM 地址时，当前网络已索引则保留当前网络；当前网络未索引时使用网络列表中第一条已索引 EVM 网络，不固定写死为 Ethereum。
5. 地址校验服务失败或超时返回后，本地账户与名称结果仍可展示和点击；接口恢复后可继续检索新地址。界面未拆分为本地结果先展示，本次不增加该时序断言，也不要求整个搜索零网络请求。
6. 浏览器空白页单独覆盖已索引新地址展示、未索引地址及 safe.global 不生成地址建议。网站访问、谷歌搜索、当前网络切换和本地账户、名称搜索仍按普通通用入口覆盖。地址直达链接不在本次搜索建议限制范围内。
7. 保留此前确认的 BTC / BCH 旧式共用地址预期，补充排除未索引 Kaspa；safe.global 不再作为 Near 等新地址结果，网站访问及谷歌搜索项继续保留。

## 执行数据

- 账户使用 Account #1 / Account #2，覆盖已配置的钱包类型。我的资产以当前 HD 账户的 ETH / USDT / USDC 为主，USDT 合约为 0xdac17f958d2ee523a2206206994597c13d831ec7。
- 股票用 AAPL / Apple / TSLA，代币用 BTC / Ethereum / ETH，帮助中心用 助记词 / 备份 / backup。以受测环境可检索数据核对所选资产或文章身份。
- 原有账户地址与名称匹配、Perps 别名、无报价代币、域名访问及移动端发现跳转继续覆盖。帮助中心、股票失败场景通过受控网络条件验证。
- 已索引新地址使用需求中的 TRON 样本、PR 中的 ETH 样本及现有地址簿 Solana 数据；未索引地址复用地址簿的 Aptos / Near / TON 数据。新地址样本不能已存在于本地账户，另备同钱包的 TRON / Neo N3 HD 账户与 BSC / SUI 观察账户验证本地匹配。
- 本地地址命中后免地址批量校验是接口/服务层核验点；手动用例验证账户结果与跳转，不声明本轮已执行接口自动化。旧版错误地址索引的恢复需要原有问题数据，未计入本轮实机验证。

## 入口范围与源码核对

股票、帮助中心及原有 Tab 的核对基线为 879b8037a7bfdb3491f55d5cd521399fb6115bc1；本次地址搜索核对官方 x 固定提交 18ce13365151770a720ea79363bc7712f93c8f85，PR #14885 已合入。

- [Tab 与结果实现](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/pages/UniversalSearch.tsx#L315-L431)已包含股票、代币和帮助中心，按命中展示。
- [行情入口聚合](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/pages/UniversalSearch.tsx#L1044-L1063)优先展示股票、代币、合约，用户已确认该行为符合行情入口预期。本次全部排序用例限定在普通通用搜索入口。
- [帮助结果跳转](https://github.com/OneKeyHQ/app-monorepo/blob/879b8037a7bfdb3491f55d5cd521399fb6115bc1/packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchHelpCenterItem.tsx#L35-L74)区分 App 内浏览器与 Web / Extension 外部页面。
- [本地匹配、新地址索引筛选及失败保留](https://github.com/OneKeyHQ/app-monorepo/blob/18ce13365151770a720ea79363bc7712f93c8f85/packages/kit-bg/src/services/ServiceUniversalSearch.ts#L579-L778)区分本地账户与新地址，两条路径的网络范围不同。
- [浏览器空白页新地址入口](https://github.com/OneKeyHQ/app-monorepo/blob/18ce13365151770a720ea79363bc7712f93c8f85/packages/kit/src/components/SearchInput/UniversalSearchInput.tsx#L67-L70)仅传入搜索词，按默认已索引网络范围获取新地址建议。

## 历史排序口径待核实

旧需求曾要求代币列表按 7 天总市值排序，本次用户确认的是全部结果的分组顺序。固定提交中的客户端按搜索接口返回顺序展示；服务端的排序口径及产品是否已废弃旧规则尚未核实。本次不据此新增或替换代币列表内部排序的正式断言。

## 变更记录

- 2026-12-02，依据 OK-68300 更新已添加账户与新地址的搜索范围、网络兼容、EVM 回退及异常恢复；浏览器空白页单独验证地址建议。合并至原有用例，不重复股票、帮助中心及其他已覆盖范围。
- 2026-11-30，按用户截图和确认口径重整现有用例，新增股票、帮助中心及恢复边界。区分普通通用搜索与行情入口的排序口径。尚未执行实机回归。
