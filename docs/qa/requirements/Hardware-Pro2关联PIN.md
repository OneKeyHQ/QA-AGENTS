# Hardware - Pro2 关联 PIN（Attach to PIN）

> App 版本：
> 测试端：Classic 1S、Pro、Pro2。
> 规则文档：`docs/qa/rules/hardware-rules.md` §3.3
> 测试用例：`docs/qa/testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-07-29_Pro2-钱包-AttachToPIN.md`

---

## 1. 需求背景

「关联 PIN」（Attach to PIN）允许用户将一段 Passphrase 绑定到一个独立的 Passphrase PIN（Extra PIN）。锁屏后用该 PIN 解锁即直接进入对应隐藏（密语）钱包，无需再输入 Passphrase。功能覆盖三条主流程：**关联（新增）/ 更新 / 删除**。

入口：Passphrase 开关开启后，「钱包 → Passphrase」页面显示「关联PIN」入口。

## 2. 功能规则

### 2.1 关联（新增）流程

| 环节 | 规则 |
|------|------|
| 入口提示 | Pro2 点击「关联 PIN」直接打开说明页，点「继续」进入验证。Classic 1S、Pro 确认说明弹窗后进入设置页面 |
| 主 PIN 解锁 | Pro2 点「继续」后仍须验证主 PIN，无「标准钱包 PIN」副标题。取消回到 Passphrase 设置。Classic 1S、Pro 直接进入设置关联 PIN 页 |
| 关联 PIN 解锁 | 点击「继续」先验证主 PIN，副标题显示「标准钱包 PIN」。输入正确后进入「设置 Passphrase PIN」。输入错误提示剩余次数，连续输错 5 次设备重置 |
| 设置 Passphrase PIN | 至少 6 位才可点击 ✅；最长 Pro / Pro2 50 位、Classic 1S 9 位 |
| 二次确认 | 两次输入不一致 → 提示不一致，「重试」返回设置页；一致且该 PIN 之前不存在 → 校验 PIN 是否已被使用，未被使用 → 显示「绑定」按钮 |
| 绑定确认 | 点击「绑定」进入勾选二次确认页；确认进入绑定流程（Pro2 点击「继续」，1S / Pro 滑动确认）；取消返回 Passphrase 页面（Pro2 点击右上角关闭按钮，1S / Pro 点击「取消」） |
| 输入 Passphrase | 不输入内容无法点击 ✅；最大 50 位字符；点击 ✅ 进入确认页 |
| 确认 Passphrase | 输入框回显上页输入内容；「编辑」返回上一页；「确认」后按设备分流：**Pro2** 弹窗提示保存 Passphrase（此时已绑定成功，无独立提示页面）→「我已了解」→ 绑定成功页；**1S / Pro** 独立提示页 →「我明白」→ loading → 绑定成功页。成功页提示 Passphrase 绑定至 PIN，「完成」返回 Passphrase 页面 |

### 2.2 更新 / 删除流程

- 常规设置中两次输入已绑定的 PIN，Pro2 显示「移除、更新」，Classic 1S、Pro 显示「删除、更新」。
- 「更新」：后续流程与绑定一致（Passphrase 输入 → 确认 → 提示 → 成功页）
- Pro2 点「移除」后可选「取消」或「移除」。取消返回操作选择页，保留原绑定。移除当前会话的 PIN 后显示成功页，点「完成」锁屏。移除非当前 PIN 后返回 Passphrase 设置并提示已移除。
- Classic 1S、Pro 点「删除」，在二次确认页点「我明白了」，成功后点「完成」。各型号移除的 PIN 均无法再解锁设备。

### 2.3 绑定生效行为

- 锁屏后使用 Passphrase PIN 解锁成功，进入对应隐藏钱包
- 「我的地址」「连接二维码钱包」均**不需要**输入 Passphrase，直接显示隐藏钱包地址
- 核对助记词 / Lite / Keytag / 指纹 / 设置 Passphrase PIN 等安全验证页要求**标准钱包（主）PIN**，Passphrase PIN 无法通过

### 2.4 修改 PIN 码交互（与 Attach to PIN 联动）

- 修改为未被使用的新 PIN → 直接成功，旧 PIN 失效
- 修改为已被占用的 PIN（含主 PIN 与 Passphrase PIN 互改）→ 提示覆盖、可取消；确认覆盖后操作成功，被覆盖 PIN 的原绑定关系被当前钱包身份取代，钱包身份跟随发起修改的会话不变
- 主 PIN 修改为新值后，原主 PIN 值即释放，可再被 Passphrase PIN 使用

### 2.5 数量上限与移除

- 绑定组数上限：Pro / Pro2 30 组、1S 3 组
- 已达上限时输入已存在 Passphrase PIN → 正常进入更新 / 删除流程
- 满额新增提示「移除、关闭」。关闭后回到设置，不改变已有绑定。
- Pro2 从满额页点「移除」，输入一次已有的关联 PIN 即进入移除确认。输入主 PIN 提示已被使用，未绑定 PIN 提示不正确，均可重新输入。取消移除回到设置，仍满额。确认移除后可新增一组。

### 2.6 锁定规则

| 操作会话 | 操作 | 设备是否锁定 |
|---------|------|------------|
| 主 PIN 解锁 | 删除 / 修改任意 Passphrase PIN | 不锁定 |
| Passphrase PIN 解锁 | 删除 / 修改**非当前** Passphrase PIN | 不锁定 |
| Passphrase PIN 解锁 | 删除 / 修改**当前** Passphrase PIN | 锁定 |
| Passphrase PIN 解锁 | 关闭 Passphrase 开关 | 锁定，且所有 Passphrase PIN 失效，仅主 PIN 可解锁 |

### 2.7 安全特性

- 设置 / 修改的 Passphrase PIN 与主 PIN 相同 → 提示 PIN 已被使用
- 满上限后锁定设备，使用主 PIN / 任意组 Passphrase PIN / 错误 PIN 解锁，解锁耗时无明显区别（防时序侧信道）

### 2.8 设备差异对照表（Classic 1S / Pro / Pro2）

| 差异项 | Classic 1S | Pro | Pro2 |
| --- | --- | --- | --- |
| Passphrase PIN 最长位数 | 9 位 | 50 位 | 50 位 |
| Passphrase PIN 组数上限 | 3 组 | 30 组 | 30 组 |
| 勾选二次确认页进入绑定 | 滑动确认 | 滑动确认 | 点击「继续」 |
| 勾选二次确认页取消 | 点击「取消」 | 点击「取消」 | 点击右上角关闭按钮 |
| 确认 Passphrase 后链路 | 独立提示页 →「我明白」→ loading → 成功页 | 同 1S | 无独立提示页：弹窗提示（已绑定成功）→「我已了解」→ 成功页 |
| 主 PIN 解锁后继续 | 直接设置关联 PIN | 直接设置关联 PIN | 验证主 PIN，无标准钱包副标题 |
| 达上限提示按钮 | 移除 / 关闭 | 移除 / 关闭 | 移除 / 关闭 |
| 已有关联 PIN | 删除 / 更新 | 删除 / 更新 | 移除 / 更新 |
| 修改 PIN 后钱包身份核对 | 在 App 核对 | 设备「我的地址」核对 | 设备「我的地址」核对 |

## 3. 关联资源

- 规则文档：`docs/qa/rules/hardware-rules.md` §3（Passphrase）、§3.3（Attach to PIN）、§14.9（我的地址 Extra PIN 联动）
- Passphrase 开关用例：`docs/qa/testcases/cases/hardware/HW-Pro2/Pro2-钱包/2026-05-11_Pro2-钱包-Passphrase.md`

## 变更记录

| 日期 | 变更内容 |
|------|---------|
| 2026-12-25 | 按 [Pro2 固件 f75167cc](https://github.com/OneKeyHQ/firmware-pro2/blob/f75167cc6c8c5faf8da69bf2b757676ec1b8ef7f/tasks/task_foreground/pages/settings/passphrase/passphrase_attach_flow.c) 更新主 PIN 校验、移除和满额操作，取代以下历史记录中的 Pro2 旧流程。 |
| 2026-12-24 | 按用户确认的 [OK-23852](https://onekeyhq.atlassian.net/browse/OK-23852) 修订 §2.1，按解锁方式区分关联 PIN 入口校验，取代 7 月 29 日该项判定。其他安全验证页保持原要求。 |
| 2026-07-29 | 产品确认：达上限提示按钮为设备差异——Pro2「管理 / 关闭」，1S / Pro「移除 / 关闭」（§2.5 / §2.8 同步） |
| 2026-07-29 | 需求补充：新增 §2.8 设备差异对照表（1S / Pro / Pro2）；绑定确认与确认 Passphrase 链路按设备分流（Pro2 点击继续 / 关闭按钮 / 弹窗提示替代独立提示页）；删除流程补全二次确认页与删除成功提示页 |
| 2026-07-29 | 产品确认：进入关联流程时任何会话均需主 PIN 校验（原「主 PIN 会话免验证」描述作废）；Passphrase PIN 会话下需要主 PIN 的场景显示「标准钱包 PIN」副标题，主 PIN 会话无副标题 |
| 2026-07-29 | 初始化文档：整理 Attach to PIN 关联 / 更新 / 删除三条主流程、修改 PIN 码覆盖矩阵、组数上限（Pro 30 / 1S 3）、锁定规则与防时序侧信道要求 |
