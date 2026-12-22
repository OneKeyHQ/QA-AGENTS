# 通用 - Linux Snap GPU 包装启动

> 规则文档：`docs/qa/rules/pr-regression-rules.md`
> 需求来源：[app-monorepo#15023](https://github.com/OneKeyHQ/app-monorepo/pull/15023) 回并 [hotfix #14583](https://github.com/OneKeyHQ/app-monorepo/pull/14583)，修复 [Ubuntu 24.04 Wayland 无窗口 #15017](https://github.com/OneKeyHQ/app-monorepo/issues/15017)
> 测试端：Linux Desktop Snap（Ubuntu 24.04 amd64 / arm64；不含 macOS / Windows / 非 Snap 安装包）
> 变更说明：v1.0（2026-12-07）按 PR #15023 新增 Snap GPU provider wrapper 回归。仓库无同类 Linux Snap 用例（已查 `docs/qa/testcases/cases/utility/`、Desktop TF 巡检、Mac 菜单栏 Linux 隔离）；不复用 macOS TF 巡检。

---

## 前置条件

1. 安装 **含 #15023 / `fef5627` 的 Snap**（`x` 合入后的构建）。**不要用** `v6.8.0` / `release/v6.8.0` 官方 Snap：该标签未包含本修复。
2. 系统已安装并连接 `mesa-2404`（`gpu-2404` content plug，`snap connections onekey-wallet` 显示 gpu-2404 已连接）。
3. 记录 mesa-2404 修订号（本批至少覆盖一种当前修订；有条件时覆盖 PR 已验的 1165 / 1839 / 2115 一类新旧布局）。
4. 分别准备 **Wayland** 与 **X11** 会话（Ubuntu 24.04 登录界面可切换）。
5. 本批不覆盖 macOS TF、Windows、deb/AppImage。

---

## 1. 启动与窗口

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | 1. Ubuntu 24.04 Wayland<br>2. Snap 已安装且 gpu-2404 已连接<br>3. amd64 或 arm64 | 1. 从启动器或 `snap run onekey-wallet` 启动<br>2. 观察桌面与进程 | 1. 显示 OneKey 主窗口<br>2. 不显示白屏、空窗口或立即退出<br>3. 终端不显示 `libgbm.so.1` not found<br>4. 终端不显示 `The gpu-2404 interface is not connected` |
| P1 | 同上，会话改为 X11 | 同上 | 同上 |
| P1 | 1. gpu-2404 已连接<br>2. 使用 `onekey-wallet://` 深链（含空格或 query） | 1. 用系统默认方式打开该深链<br>2. 观察是否拉起已安装 Snap | 1. 显示 OneKey 窗口<br>2. 深链参数被应用消费（停留在对应入口或显示对应提示，不因包装脚本丢弃参数而停在空白启动） |

---

## 2. GPU 接口与 Mesa 布局

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| ❗️❗️P0❗️❗️ | mesa-2404 为当前修订（路径为 `$SNAP/gpu-2404/mesa-2404/usr/...` 或 `$SNAP/gpu-2404/usr/...` 任一完整布局） | 1. 启动 Snap<br>2. 用 `snap run --shell onekey-wallet` 或进程环境查看 `GBM_BACKENDS_PATH` / `LD_LIBRARY_PATH` / `__EGL_VENDOR_LIBRARY_DIRS` | 1. 显示主窗口<br>2. `LD_LIBRARY_PATH` **包含** gpu-2404 提供的库目录，且排在 staged / gnome-platform 之前<br>3. 存在 `GBM_BACKENDS_PATH` 或 provider wrapper 已写入的等价 Mesa 变量（不使用硬编码的旧 `$SNAP/gpu-2404/usr/lib/...` 单一路径） |
| P1 | `snap disconnect onekey-wallet:gpu-2404` 后启动 | 1. 断开 gpu-2404<br>2. 启动 Snap<br>3. 测完后重新 `snap connect` | 1. 进程退出码非 0<br>2. 标准错误显示 `The gpu-2404 interface is not connected. Connect a GPU provider before starting OneKey.`<br>3. 不显示主窗口 |
| P2 | amd64 与 arm64 各装一次同版本 Snap（有设备才执行） | 启动并打开钱包首页 | 两端均显示主窗口，行为与 §1 P0 一致 |

---

## 3. 包装后基本可用

| 优先级 | 场景 | 操作步骤 | 预期结果 |
| --- | --- | --- | --- |
| P1 | Snap 已能显示主窗口 | 1. 解锁钱包<br>2. 打开钱包首页 | 1. 显示账户与资产列表，或显示明确空态<br>2. 不显示因 GPU/EGL 失败导致的持续 loading 或白屏 |
