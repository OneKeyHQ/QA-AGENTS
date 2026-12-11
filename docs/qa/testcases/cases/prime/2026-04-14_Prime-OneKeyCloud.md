# Prime - OneKey Cloud 测试用例

> 需求文档：`docs/qa/requirements/Prime-OneKeyCloud.md`  
> 规则文档：`docs/qa/rules/prime-rules.md` 第 `4.3` 节  
> 测试端：iOS / Android / Desktop / Extension / Web  
> 更新日期：2026-12-03

## 前置条件

1. 准备未创建 Keyless Wallet、已创建 Keyless Wallet、已开启同步三类测试账号或设备状态
2. 准备 A 端与 B 端两台可同时在线的测试设备
3. 已登录可访问 OneKey Cloud 的测试账号
4. 准备可连接的 OneKey 硬件钱包、第三方硬件钱包及使用同一套助记词的设备

---

## 1. 页面状态与入口迁移

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. 当前设备已存在 Keyless Wallet<br>2. OneKey Cloud 同步关闭 | 1. 进入 OneKey Cloud 页面 | 1. 页面显示 OneKey Cloud 开关<br>2. 开关状态为 OFF |
| ❗️❗️P0❗️❗️ | 1. 当前设备已开启 Keyless Sync | 1. 进入 OneKey Cloud 页面 | 1. 页面显示开关状态为 ON<br>2. 页面显示 Keyless Wallet 信息行<br>3. 页面显示 `Sync now` |
| P1 | 1. 当前设备不存在 Keyless Wallet<br>2. 用户未使用过 OneKeyID 同步<br>3. OneKey Cloud 同步关闭 | 1. 进入 OneKey Cloud 页面 | 1. 页面显示插图与说明文案<br>2. 页面仅显示启用 Keyless 同步入口（`Create and enable syncing` 按钮）<br>3. 页面不显示 OneKeyID 同步相关提示 |
| P1 | 1. 当前设备不存在 Keyless Wallet<br>2. 用户曾使用过 OneKeyID 同步 | 1. 进入 OneKey Cloud 页面 | 1. 页面显示切换为 Keyless 同步的提示<br>2. 页面引导用户从 OneKeyID 同步迁移到 Keyless 同步 |
| P1 | 1. 用户当前已启用 OneKeyID 同步（生效中） | 1. 进入 OneKey Cloud 页面 | 1. 已启用的 OneKeyID 同步功能不受影响<br>2. 同步入口与页面展示保持原状态 |

---

## 2. 自动开通与开关切换

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. 当前设备不存在 Keyless Wallet<br>2. 从 OneKey Cloud 页面进入创建流程 | 1. 点击 `Create and enable syncing`<br>2. 完成 Keyless Wallet 创建 | 1. Keyless Wallet 创建完成后自动开启同步<br>2. 页面进入 `Keyless Sync 已开启` 状态 |
| ❗️❗️P0❗️❗️ | 1. 当前设备已存在 Keyless Wallet<br>2. OneKey Cloud 同步关闭 | 1. 进入 OneKey Cloud 页面确认开关为 OFF<br>2. 打开同步开关<br>3. 关闭同步开关 | 1. 进入页面后开关状态为 OFF<br>2. 打开后页面进入 `Keyless Sync 已开启` 状态<br>3. 关闭后页面开关恢复为 OFF，显示同步关闭状态 |
| P1 | 1. 当前设备不存在 Keyless Wallet<br>2. 从 Onboarding 创建 Keyless Wallet | 1. 完成 Keyless Wallet 创建<br>2. 返回 OneKey Cloud 页面 | 1. OneKey Cloud 同步状态已自动开启 |
| P1 | 1. 当前设备不存在 Keyless Wallet | 1. 进入 OneKey Cloud 页面<br>2. 点击 `Create and enable syncing`<br>3. 在创建流程中取消 | 1. 页面保持创建前状态<br>2. 同步状态不自动开启 |
| P1 | 1. 当前设备原为 `Keyless Sync 已开启` 状态<br>2. 用户已手动关闭 OneKey Cloud 同步 | 1. 退出 App<br>2. 重新进入 OneKey Cloud 页面 | 1. 页面开关仍为 OFF<br>2. 状态不自动恢复为 ON<br>3. 页面不显示 `Sync now` |

---

## 3. 同步操作、触发类型与策略

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. 当前为 `Keyless Sync 已开启` 状态<br>2. 内存密码仍有效 | 1. 点击 `Sync now` | 1. 页面直接进入同步 loading<br>2. 同步完成后显示 toast |
| ❗️❗️P0❗️❗️ | 1. 当前为 `Keyless Sync 已开启` 状态<br>2. 内存密码已失效 | 1. 点击 `Sync now`<br>2. 完成密码验证 | 1. 页面先进入密码验证流程<br>2. 密码验证通过后进入同步 loading<br>3. 同步完成后显示 toast |
| P1 | 1. 当前为 `Keyless Sync 已开启` 状态<br>2. 内存密码已失效 | 1. 在本地修改某同步范围内字段（如软件钱包账户名或自定义代币） | 1. 修改仍按即时同步规则立即上传云端<br>2. 其他在线端通过 WS 收到并应用最新修改<br>3. 内存密码失效不阻断修改即时同步（与「手动同步」需先验证密码区分） |
| ❗️❗️P0❗️❗️ | 1. A 端与 B 端均已开启 Keyless Sync<br>2. A 端在线，B 端在线 | 1. 在 A 端修改软件钱包 / 硬件钱包 / QR 钱包 / 隐藏钱包账户名 | 1. A 端将最新名称立即上传云端<br>2. B 端通过 WS 收到最新名称并更新展示<br>3. 旧名称进入名称历史 |
| P1 | 1. A 端与 B 端均已开启 Keyless Sync<br>2. A 端在线，B 端在线 | 1. 在 A 端新增或修改自定义代币、网络、RPC、浏览器书签、市场观察列表、地址簿<br>2. 在 A 端调整浏览器书签排序或切换自定义 RPC 开关 | 1. 每次修改后立即上传云端<br>2. B 端通过 WS 收到并应用最新修改 |
| P1 | 1. A 端与 B 端均已开启 Keyless Sync | 1. 在 A 端修改私钥账户、公钥账户或观察账户名称 | 1. 仅对应账户名称被同步到 B 端 |
| P1 | 1. 当前设备已开启 Keyless Sync | 1. 依次打开账户选择器、地址簿、管理 Token、网络选择器、浏览器首页、Market 首页 | 1. 对应入口按异步触发规则执行云端补拉<br>2. 补拉间隔为 5 分钟 |
| P1 | 1. 当前设备已开启 Keyless Sync | 1. 分别执行同步开关切换、断线重连、重新激活 Prime | 1. 每类操作都按立即触发规则发起同步 |
| P1 | 1. 当前设备已开启 Keyless Sync | 1. 进入 Auto Lock 设置页<br>2. 查看自动锁定选项 | 1. `4 小时` 与 `永不` 选项可见并可选择 |

---

## 4. 硬件钱包同步开启与限制

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. 已连接 OneKey 硬件钱包主钱包<br>2. OneKey Cloud 同步关闭 | 1. 进入 OneKey Cloud 页面<br>2. 打开 OneKey Cloud 开关<br>3. 选择硬件钱包同步<br>4. 连接硬件钱包并完成签名 | 1. 使用同一个开关与入口选择硬件钱包同步<br>2. 硬件钱包同步状态变为开启<br>3. 页面进入 `Hardware Wallet Sync 已开启` 状态 |
| ❗️❗️P0❗️❗️ | 1. 当前已开启 Keyless 同步 | 1. 进入 OneKey Cloud 页面<br>2. 不关闭 Keyless 同步，直接选择硬件钱包同步 | 1. 同一开关下硬件钱包同步不能直接切换开启<br>2. 需先关闭 Keyless 同步，再重新打开开关并选择硬件钱包同步 |
| ❗️❗️P0❗️❗️ | 1. 当前已开启硬件钱包同步 | 1. 进入 OneKey Cloud 页面<br>2. 关闭硬件钱包同步<br>3. 重新打开 OneKey Cloud 开关<br>4. 选择 Keyless 同步 | 1. 关闭后进入「同步关闭」状态<br>2. 重新打开时选择 Keyless 同步生效<br>3. 页面进入 `Keyless Sync 已开启` 状态 |
| ❗️❗️P0❗️❗️ | 1. 已连接 OneKey 硬件钱包<br>2. 未在硬件钱包完成签名 | 1. 在 OneKey Cloud 页面点击开启硬件钱包同步 | 开启失败，必须连接硬件钱包并完成签名后才能开启 |
| P1 | 1. 已连接第三方硬件钱包 | 1. 进入 OneKey Cloud 页面<br>2. 查看可用同步方式 | 第三方钱包不能作为硬件钱包同步入口被选择 |
| P1 | 1. 当前使用 OneKey 硬件钱包的隐藏钱包 + AttachToPin 解锁方式 | 1. 进入 OneKey Cloud 页面<br>2. 点击开启硬件钱包同步 | 无法使用隐藏钱包 + AttachToPin 解锁方式开启同步 |
| P1 | 1. A、B 两端使用同一套助记词的不同 OneKey 硬件钱包 | 1. A 端开启硬件钱包同步<br>2. B 端确认同步关系 | 使用同一套助记词的不同 OneKey 硬件设备可进行同步 |
| ❗️❗️P0❗️❗️ | 1. 硬件钱包同步已开启<br>2. 其他客户端使用同一加密密钥同步 | 1. 在当前端发起更换加密密钥<br>2. 连接硬件钱包并完成签名 | 1. 发起更换后，其他同一密钥客户端终止同步<br>2. 其他客户端提示更换密钥<br>3. 更换密钥需连接硬件钱包并完成签名 |

---

## 5. 账户 / 地址创建与删除同步

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | 1. A、B 两端为同助记词的不同硬件钱包<br>2. 两端均已开启 OneKey Cloud 同步且在线 | 1. 在 A 端添加账户或地址 | 1. A 端新增后立即上传云端<br>2. B 端收到 WS 更新并自动创建对应账户 / 地址 |
| P1 | 1. A、B 两端为同助记词的不同硬件钱包<br>2. 两端均已开启 OneKey Cloud 同步且在线 | 1. 在 A 端删除指定账户或地址 | 1. A 端删除后立即上传云端<br>2. B 端收到 WS 更新并移除对应账户 / 地址 |
| P1 | 1. A 端为同助记词软件钱包<br>2. B 端为同助记词硬件钱包<br>3. 两端均已开启 OneKey Cloud 同步且在线 | 1. 在 A 端添加账户或地址 | 1. B 端不同步创建对应账户 / 地址 |
| P1 | 1. A 端为同助记词软件钱包<br>2. B 端为同助记词硬件钱包<br>3. 两端均已开启 OneKey Cloud 同步且在线 | 1. 在 A 端删除账户或地址 | 1. B 端不同步删除对应账户 / 地址 |
| P1 | 1. A、B 两端为同助记词软件钱包与硬件钱包<br>2. 两端均已开启 OneKey Cloud 同步且在线 | 1. 在 A 端修改账户名称 | 1. B 端仍按既有账户名规则同步并更新名称 |
| P1 | 1. 已开启 OneKey Cloud 同步<br>2. 一端的某账户 / 地址已被删除 | 1. 触发在线端同步或访问相关入口 | 1. 已删除的账户 / 地址不会被旧同步数据或失效索引重新补建 |
| P1 | 1. 两端均已开启 OneKey Cloud 同步且在线<br>2. A 端存在 Lightning / Monero / Zcash 任一网络地址 | 1. 在 A 端执行上述网络地址的添加或删除 | 1. 对应 Lightning / Monero / Zcash 网络地址不同步到 B 端<br>2. 其他支持同步的账户 / 地址在 B 端显示对应同步结果 |

---

## 6. 冲突与异常恢复

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. A 端已开启 Keyless Sync 并在线<br>2. B 端同步关闭或离线 | 1. 验证场景一：A 端先修改同一同步字段，B 端后修改；B 端恢复在线并开启同步<br>2. 验证场景二：B 端先修改同一同步字段，A 端后修改；B 端恢复在线并开启同步 | 1. 场景一最终以 B 端最后一次修改结果生效<br>2. 场景二最终以 A 端最后一次修改结果生效<br>3. 无论最后修改发生在在线端还是离线/关闭端，最终都按最后一次修改结果生效 |
| P1 | 1. 当前设备已开启 Keyless Sync | 1. 删除对应 Keyless Wallet<br>2. 再次进入 OneKey Cloud 页面 | 1. 页面进入 `Syncing Paused` 状态<br>2. 页面显示恢复按钮 |
| P1 | 1. 当前设备处于 `Syncing Paused` 状态 | 1. 点击 `Sync now` | 1. 页面显示错误 toast |
| P1 | 1. 当前设备处于 `Syncing Paused` 状态 | 1. 点击恢复按钮 | 1. 页面进入 Keyless Wallet 创建或恢复流程 |
| P1 | 1. 当前设备存在任一页面状态 | 1. 首次进入 OneKey Cloud 页面 | 1. 页面首屏直接显示目标状态<br>2. 页面不先显示错误状态再切换 |
