# Pro - FIDO2 注册与登录

> 规则文档：docs/qa/rules/hardware-rules.md
> 测试端：Pro 设备端、桌面浏览器、Android 和 iOS 手机，使用独立的 Google 和币安测试账户
> Jira 对应：[OK-26503](https://onekeyhq.atlassian.net/browse/OK-26503)
> 相关资料：[安全密钥教程](https://help.onekey.so/hc/zh-cn/articles/4406015804303)

## 前置条件与测试数据

1. 通过 USB 连接 Pro。传统 U2F 注册：无法验证。Google 传统 U2F 登录全部跳过。
2. Google 使用 FIDO2，首次绑定准备未绑定的测试账户，重复添加使用已绑定的同一账户和密钥。参见[安全密钥教程](https://help.onekey.so/hc/zh-cn/articles/4406015804303)。
3. 币安登录使用 **FIDO2**，回归跳过币安 U2F。Android 端因币安已知问题只能验证，不能添加安全密钥。先在支持添加的客户端为币安测试账户绑定受测设备，记录凭证类型和绑定数量。
4. 手机通过 USB 登录 Google 前，用**手机浏览器**打开 [Google 账户安全页](https://myaccount.google.com/security)，查找「添加安全密钥」。若该手机仍无添加入口，可跳过本机这项 Google 登录，记录原因，不计通过。币安登录仍须执行。

## 1. 注册与登录

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 币安 FIDO2 登录 · Android、iOS 分别通过 USB 验证并记录结果 | 1. 每端退出币安测试账户，用数据线连接已解锁的设备，重新登录并选择外接 USB 安全密钥<br>2. 核对站点和登录请求，在设备上确认，检查手机登录的账户 | 1. 设备显示本次**币安登录请求**，确认前手机未登录<br>2. 确认后通过外接密钥进入原测试账户，未使用手机内置通行密钥或其他验证方式<br>3. 币安绑定数量不变 |
| ❗️❗️P0❗️❗️ | Google FIDO2 首次注册 | 1. 锁定设备，从 Google 安全设置发起添加，解锁后取消<br>2. 再次发起，核对站点并确认，查看绑定后重新登录 | 1. 锁定或取消时不新增绑定<br>2. 确认后 Google 只新增本次绑定<br>3. 可用该绑定登录原账户 |
| P1 | Google 同账户再次绑定 | 在浏览器中为同一 Google 账户再次添加已绑定的安全密钥，刷新绑定列表 | 1. Google 提示「**已存在**」<br>2. 原绑定保留，未新增记录 |
| P1 | Yubico FIDO2 注册与认证 | 访问 [Yubico 演示页](https://demo.yubico.com/webauthn-technical/registration)，完成注册，再用同一设备认证 | 浏览器分别显示注册和认证结果，本次凭证对应同一站点、同一账户 |
