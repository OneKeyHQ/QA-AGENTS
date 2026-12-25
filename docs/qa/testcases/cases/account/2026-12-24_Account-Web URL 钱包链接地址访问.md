# Account - Web URL 钱包链接地址访问

> 规则文档：`docs/qa/rules/account-rules.md` §8.2–8.3
> 需求文档：`docs/qa/requirements/Account-WebURL钱包.md`
> 测试端：Chrome / Safari / Edge / Firefox / OneKey 内置浏览器
> Jira Test：[OK-27649](https://onekeyhq.atlassian.net/browse/OK-27649)

## 前置条件与测试数据

- 用 OK-27649 原表第 1 至 7 行的完整测试链接。每组打开前先访问另一有效地址，记下旧地址。

## 1. 解析网络和地址

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | Chrome 第 1 行、内置浏览器第 4 行、Safari 第 7 行 | 分别打开对应链接，核对地址和网络后刷新 | 1. 前两组均为各自链接的 BTC 地址，Safari 为对应 Polygon 地址<br>2. 刷新前后完整地址与链接逐字符相同 |
| ❗️❗️P0❗️❗️ | Firefox 第 6 行 | 访问 evm 路径，再切换到具体 EVM 网络 | 1. 初始为该地址的 **All networks** 视图<br>2. 切链后仍为原 EVM 地址 |
| ❗️❗️P0❗️❗️ | Chrome 地址与网络不符、内置浏览器地址错误、Edge 网络错误 | 依次按浏览器打开第 2、3、5 行链接，查看错误页和返回落点，再打开第 1 行 | 1. 每组均提示错误并回到市场页，不展示上一个地址的余额<br>2. 改用有效链接后进入对应 BTC 地址页 |
