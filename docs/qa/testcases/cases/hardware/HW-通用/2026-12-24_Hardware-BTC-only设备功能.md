# Hardware - BTC-only设备功能

> 规则文档：`docs/qa/rules/hardware-rules.md` §1.7
> 需求文档：`docs/qa/requirements/Hardware-关联PIN与二维码钱包及BTC-only.md`
> 测试端：Classic 1S、Pro 设备端。
> Jira Test：[OK-23958](https://onekeyhq.atlassian.net/browse/OK-23958) BTC-only 设备功能

## 前置条件与测试数据

1. 已安装对应型号的 BTC-only 固件并完成初始化，记录已安装版本。准备账户 1 的 BTC 参考地址及对应路径。

## 1. 固件标识与功能入口

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Classic 1S、Pro 设备信息与安全设置 | 分别打开设备信息、功能列表及安全设置，重启后复查 | 1. 设备信息显示 **BTC-only**，版本与安装记录一致<br>2. 两款均不显示安全密钥功能，Pro 也不显示相应开关 |
| ❗️❗️P0❗️❗️ | Pro 我的地址 | 打开「我的地址」，选择 BTC 账户 1，切换可选路径并核对地址 | 1. 网络仅显示 **BTC**<br>2. 每条路径的地址与当前账户的 BTC 参考地址一致 |
| P1 | Pro 功能列表 | 查看主屏、钱包与设置列表 | 1. 不显示 **NFT 收藏**入口<br>2. 不显示 **Turbo 模式**入口 |
| P1 | Pro 连接二维码钱包 | 打开「连接 App 钱包」→「二维码」，选择 OneKey 并观察二维码 | 1. 钱包选项仅显示 **OneKey**<br>2. 设备展示**动态二维码**，码帧持续刷新 |
