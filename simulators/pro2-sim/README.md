# OneKey Pro 2 固件 UI 模拟器

安装依赖、准备资源、构建和运行统一见[使用教程](../README.md)。以下命令在 `simulators/pro2-sim/` 下执行。CMake 通过 `FIRMWARE_DIR` 读取本地固件源码和 LVGL 子模块。运行时 `lv_conf.h` 把 `A:/resource/` 映射到当前目录的 `resroot/resource/`。

2026 年 10 月起构建脚本默认跟踪 `main`。下文保留了原 `dev` 分支删除 `ui/demo` 后转用 `page_manager` 的适配记录。

## 滚动 / 翻页 / 转场闪烁类问题复现与回归（`--scenario`）

真机滚动、首页翻页、segmented 横滑、页面推入弹出时**不走在线渲染**：`tasks/task_foreground/compositor`
冻结 LVGL 刷新，用组件快照逐帧合成。"滚动中组件闪烁 / 残影"（如 OK-64012 多重备份警告页 Continue
按钮）只在这条路径上出现。2026-10 起 compositor **原样编入** sim，真机 `lv_port_disp.c` 的像素合成段在
configure 时逐字抽取（`tools/extract_disp_compose.py`），触摸走固件 `lv_port_indev.c`，所以 sim 上的
合成帧与真机同源。

```bash
# 回放 JSON 场景（虚拟时钟、固件同款手势注入），逐帧 PNG + 帧间差异报告，退出码 0 过 / 1 断言失败 / 2 错误
SDL_VIDEODRIVER=dummy ./build/onekey-sim --scenario scenarios/ok-64012-ms-warning-scroll.json --out out/ok-64012
open out/ok-64012/report.md

# 修复前 / 修复后两份固件对照（按 commit 克隆到 ../../.deps/，各自 build-<commit>/）：修复前必须 FAIL，修复后必须 PASS
tools/regress_scenario.sh scenarios/ok-64012-ms-warning-scroll.json aea0ae02 d7e612e6
```

场景格式、断言语义、容差说明见 `scenarios/README.md`；设计见 `docs/specs/2026-10-21-compositor-scenario-design.md`。
GUI 模式下鼠标拖动同样走 compositor（窗口里能直接看到合成帧）。

## 已知差异 vs 真机

| 差异 | 原因 |
|------|------|
| 状态栏电量为随机 mock（每次运行 20–99%）| 固件 `status_bar.c` 的 `USE_SIMULATOR` mock：`(lv_tick_get() % 80) + 20` |
| DMA2D → 软件版（`src/sim_hw_shims.c`） | host 上无 STM32 DMA2D；convert/fill/blend 逐像素实现，合成帧与直绘帧在抗锯齿边缘有 ±1 LSB 舍入差（真机 DMA2D 与 LVGL 混合公式本就不同） |
| present 同步完成、无扫描时序 | 没有 LTDC/DMA2D 异步链；sim 抓"帧内容"类缺陷，抓不到撕裂类时序缺陷 |
| activity_animation 的前台帧蒙版动效跳过 | `lv_port_disp_active_scan_address_get` 是 32 位地址 API，host 指针放不下，返回 0 走降级 |

## dev 分支适配

早期适配保留在下方。现行构建以 `CMakeLists.txt` 为准。

### 1. 面板 604×1024（Pro 2 真实分辨率）

Pro 2 面板 G1354TU101GF = **604×1024**（dev 分支 `DP_UNIT ×1.25` 设计基准，壁纸按此作图）。`src/main.c` 的 `SIM_HRES/SIM_VRES` 与 `src/sim_stubs.c` 的 `lvgl_disp_hres/vres` 必须同步（两处不一致 → SDL 窗口与 LVGL disp 尺寸错位）。机型由编译期 `MODULE_HAL_TYPE=22`（PRO2_V2）注入。

### 2. 字体：Roobert 字号表

`ui_font_manager.c` 按 `MODULE_HAL_TYPE` 选 Pro 2 的 Roobert 字号表。早期用 `tools/gen_fonts.sh` 生成 Montserrat 占位字体，当前由 CMake 链接固件资源管线生成的字体。

### 3. shadow page_manager（Mach-O 段适配）

固件 `page_manager.h` 的 `PAGE_REGISTER` 宏用 ELF 单段语法 `section(".page_registry")`（macOS clang 报错），`page_manager.c` 用 linkerscript 符号枚举该段。CMake configure 时生成 **shadow 拷贝**到 `build/shadow/`：段名换成 Mach-O 语法 `__DATA,__pg_reg`，段边界用 ld64 魔法符号 `section$start$__DATA$__pg_reg` / `section$end$...`（asm 标签绑定，无需运行时 `getsectiondata`）。shadow include 优先级置于固件目录之前。

### 4. 全量页面注册表自动重建

CMake 配置时由 `tools/gen_page_list.py` 解析固件 `page_id.h` 和各页面的 `PAGE_REGISTER*`，生成 `build/generated/page_list.inc`。文件头列出本次构建的页面统计。`src/page_registry.c` 引入该表，统一通过 `open_page(id, arg)` 打开页面并每 5 ms 处理一次导航。

### 5. needs_arg 页面

生成器根据 `on_create` 回调是否使用 `arg` 判断页面能否无参打开。检查当前构建的 `build/generated/page_list.inc` 和 [演示参数表](src/sim_demo_args.c) 即可核对各页面的参数要求和截图覆盖范围。

### 6. 编译期排除项

[CMakeLists.txt](CMakeLists.txt) 的 `SIM_PAGES_UNSUPPORTED` 同时控制源码筛选和页面注册。依赖硬件、IPC 或生成头文件的页面可能被排除。部分源码单独编入，支持 `--demo-tx` 和 `--demo-myaddress` 等独立演示。

### 7. 业务符号 stub（策略 b）

`tasks/task_foreground` 的业务 `.c`（`utils/op_client`、`auth_manager`、`ui_state_cache`、`slip39_recovery`、`reset_device` 等，依赖 zbus/IPC channel/SE 协处理器）**不编入**，pages 引用到的符号在 `src/sim_stubs_pages.c` 给最小假实现（op_client async 返回 `false`「未发起」、auth/ui_state 放行、crypto 安全默认、slip39 无会话）。每个 stub 注释真机行为。新增页面缺符号时在此补——stub 面越薄越好。

`src/sim_stubs.c` 保留 Stage A 的 host 替身（`lvgl_disp_*`、`debug_log_*`、`g_ui_state_cache`、`ui_request_haptic` 等）。

## 固件更新后

按[使用教程](../README.md)更新资源并重建。另须检查以下兼容问题。

- i18n JSON 与固件 `i18n_tags.h` 键数不一致时整份翻译作废（启动日志 `Translation key count N, expected M`、页面文案为空）——重跑 `font --only json`。
- configure 报 `extract_disp_compose.py` 失败 = 固件 `lv_port_disp.c` 合成段结构变了：核对 `src/sim_disp_compose.c` 前导段的替身是否仍匹配，再调整脚本里的标记 / 替换计数。
- `PAGE_REGISTER*` 新宏变体无需改 `tools/gen_page_list.py`（任意后缀匹配）。

## 工程结构

```
simulators/pro2-sim/
├── CMakeLists.txt        # 引用 FIRMWARE_DIR 源码 + lvgl submodule（零改动，FILTER 剔除平台驱动）
├── lv_conf.h             # 固件 lv_conf 的 host 适配版（RGB565 / PTHREAD / SDL / FS_STDIO 等 11 处差异）
├── src/
│   ├── main.c            # 入口：SDL 窗口 + 参数解析（--page / --frames / --snapshot / --snapshot-page 内部模式供编排器子进程调用）
│   ├── page_registry.c   # 页面注册表：#include build/generated/page_list.inc+ open_page(page_id) 统一入口
│   ├── snapshot.c        # fork+exec 按页子进程编排器：每页独立子进程隔离（单页崩溃不炸整批；退出码=失败页数；必须子进程隔离因固件 static 单例跨页污染单进程无法可靠清理）+ alarm 看门狗防卡死 + layer_top alpha 合成
│   ├── sim_stubs.c       # Stage A host stub（lvgl_disp / debug_log / ui_state_cache 等）
│   ├── sim_stubs_pages.c # Stage B 业务层符号 stub（op_client / auth / slip39 / crypto / navigation_coordinator，策略 b）
│   ├── sim_disp_compose.c/.h # 合成层：扫描池 + LVGL flush 包装 + compositor present → SDL；#include 固件抽取的合成段；帧接收器
│   ├── sim_hw_shims.c/.h # DMA2D 软件版 / DWT / dcache 空实现 / 触摸源（SDL 鼠标）/ RNG / fault handler
│   ├── scenario.c/.h     # --scenario 场景执行器：JSON 步骤、虚拟时钟、手势注入、逐帧 PNG、差异报告与断言
│   ├── hal.h framebuffer.h soc_cache.h rng.h fault_handlers.h sys.h   # 遮蔽固件硬件头的 shim（只暴露 host 用到的接口）
├── scenarios/            # 场景文件（README.md 说明格式；ok-64012-ms-warning-scroll.json 为首个用例）
├── tools/
│   ├── extract_disp_compose.py   # configure 时从固件 lv_port_disp.c 抽取合成段 → build/generated/（标记/替换计数断言）
│   ├── regress_scenario.sh       # 同一场景跑两个固件 commit（修复前 FAIL / 修复后 PASS），固件按 commit 克隆到 ../../.deps/
│   ├── gen_page_list.py          # 解析 page_id.h + PAGE_REGISTER* → build/generated/page_list.inc
│   └── sim_shims/                # <FreeRTOS.h> <task.h> 空头、nanopb 生成头的占位（latest/ legacy/）
├── resroot/resource/     # 固件资源管线输出的链接（字体、图片和多语言文案）
└── docs/                 # plans / specs
```
