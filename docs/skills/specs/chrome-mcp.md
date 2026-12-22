# Web 冒烟操作与采集

本页供 [Web 冒烟与独立分析](smoke-test.md) 共用。仅连接本批授权的现有 Chrome DevTools MCP 9222 会话。离线、仅生成或未获连接授权时不探测端口。

## 连接与操作

1. 用 `list_pages` 核对目标，必要时用 `select_page` 选择已有页面。授权后可用 `./docs/skills/scripts/start-mcp-chrome.sh` 无参检查连接。未就绪时列明阻塞，不关闭浏览器、不另开窗口、不复制用户配置。不可改用会新开窗口的 Playwright 或 IDE 工具。
2. 先按下表注册所需采集脚本，再用 `navigate_page` 导航到目标。已加载页面需要重新导航时先核实可安全离开且在授权内。用 `wait_for` 等待可观察状态，禁止只按固定时长认定加载完成。
3. 操作前用 `take_snapshot` 核实身份、目标元素、可操作状态和遮挡。在确认的元素上使用 `click`、`fill`、`hover`、`press_key` 或 `drag`。操作后检查预期和异常。低风险中间状态可用只读 `evaluate_script` 核对，按需用 `take_screenshot`、`list_network_requests`、`list_console_messages` 保留脱敏证据。
4. 遵循[执行规范 B3、B4](../../qa/rules/code-review-and-ui-regression.md#b3-执行前按副作用分组)。出现登录、解锁、授权、签名或工具确认时暂停，说明所需人工步骤。不得自动按键代确认、填写密码或更改客户端审批设置。用户完成后重新读取身份和页面状态，继续操作须在原授权范围内。
5. 异常先记首错、预期、实际和复位结果。未执行、缺数据和受阻分别说明，不自动刷新或重试。身份不明、外部干扰或恢复失败时停止相关队列。独立且满足前置的检查可继续。

## 采集脚本

仅对本批目标页，在获准且工具支持时通过 `Page.addScriptToEvaluateOnNewDocument` 于页面加载前注册。检查实际采集对象和读数。工具不支持、注入失败或数据不足时记录缺口，不把缺值当零。结束后移除本批注册并核对恢复，避免污染下一轮。

| 适用场景 | 脚本 | 现场读回 |
|---|---|---|
| 冒烟、perf、analyze | [性能](../scripts/inject/performance-collector.js) | `window.__performanceMetrics()`。LCP 依赖加载过程，FID 需要真实首次交互。阈值与报告见[性能规范](performance.md) |
| 通用 WS、图表实时更新 | [WS 监听](../scripts/inject/websocket-monitor.js) | `window.__wsMonitor` 的 `getReport()`、`getConnections()`、`getMessages()`、`getBBOData()` |
| Perps 交互式核对 | [Perps 数据校验](../scripts/inject/perps-data-validator.js) | `window.__perpsValidator` 的 `getTokenListData()`、`getOrderbookData()`、`validateOrderbook()`、`getKlineData()`、`getBBOData()` |

两种 WS 脚本都会包装 WebSocket，按任务选用一个。页面未建立连接和监听脚本未生效要分开判断。涉及 UI 对账时只看到消息不足以证明展示正确。
