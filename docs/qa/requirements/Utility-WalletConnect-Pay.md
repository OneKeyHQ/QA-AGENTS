# Utility - WalletConnect Pay

> 需求来源：[OK-58122](https://onekeyhq.atlassian.net/browse/OK-58122)
> 规则文档：docs/qa/rules/utility-rules.md（§6.4）
> 版本：App 6.7.0，须为 2026-10-19 之后的完整安装包
> 测试端：iOS、Android、Desktop 可支付；Web、Extension 不支持

## 产品行为

1. 首页「扫一扫」识别 WalletConnect Pay 收款码后，直接弹出支付弹窗，不先连接 DApp。Desktop 扫码页还可粘贴支付链接或选择二维码图片。
2. 弹窗依次为获取支付信息、核对商家与金额并选择支付方式、验证后签名、确认支付、结果页。结果为「您已支付」，或失败、过期、取消、已完成。从点击支付到出结果期间弹窗不可关闭。
3. 支持网络：Ethereum、Optimism、BNB Smart Chain、Polygon、Monad、Base、Arbitrum One、Celo、Solana。代币以该订单可接受的稳定币为准，通常为 USDC / USDT。
4. HD 账户、私钥钱包、HW 钱包（Pro / Touch / Classic）可支付。观察账户与外部钱包账户不支持。
5. USDT 首次支付可能先完成 Permit2 授权再签名。授权为无限额度时，同一账户再次支付 USDT 不再出现授权步骤。
6. 同一订单在支付中或已支付后再次扫码，不扣第二笔。支付中杀掉 App 后，重开再扫同一码只保留一笔支付。
7. 商户要求收集个人信息时，先打开商家托管表单，提交后回到支付弹窗继续验证。表单内不能跳到站外链接。

## 范围外

- Extension 不进入支付流程。Web 只提示「此平台不支持链上支付」。
- Solana Devnet / Testnet。
- 仅字段、无托管页面的信息收集表单。

## 变更记录

- 2026-12-01，按 OK-58122 整理支付入口、支持范围、防重复与范围外项。测试商户已由执行方准备，本文不写搭建步骤。未阅读关联 PR。
