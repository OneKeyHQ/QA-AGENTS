# Desktop Perps AI 协调试点

试点读取已确认的搜索／收藏 Markdown 用例，以固定检查约束 AI 选择操作。正式入口：

```sh
PERPS_AGENT_PROVIDER=bridge PERPS_AGENT_CACHE=0 \
  node src/tests/run.mjs desktop/perps/agentic-pilot
```

沿用项目 Desktop 平台选择、唯一 App 路径和 CDP 规则。只执行中文搜索和 BTC 收藏偏好操作（应用可能同步收藏设置）；不下单、不签名、不切换账户。先记录原收藏、表单和筛选状态，在 finally 中恢复并独立读回。账户或交易对变化时停止恢复，避免覆盖其他任务。

`bridge` 使用当前 AI 对话，无需新增 API 配置。执行器输出 `AI_REQUEST <path>`；AI 读取该请求中的目标、当前公开状态和未完成检查，再将如下响应原子写入请求指定的 `replyPath`：

```json
{"requestId":"请求中的原值","decision":{"actions":[{"skill":"search_perp","args":{"query":"比特"}}],"finish":false}}
```

响应是运行时 AI 决策，不能提前生成固定响应充当模型执行。请求／结果／缓存只保存到被忽略的 `shared/results/perps-agentic/`。请求不含完整页面、钱包、地址、余额或订单；分享本地其他证据前仍需检查敏感数据。单次请求等待最多 90 秒；超时阻塞，不产生模拟通过。

无人值守可设置 `PERPS_AGENT_PROVIDER=openai`、`OPENAI_API_KEY` 和 `PERPS_AGENT_MODEL` 使用 JSON 模型；密钥放本机环境，不提交仓库。该后端与 bridge 使用相同技能权限和固定断言，需要另行验证所选模型的兼容性。

默认命中上次完整通过且恢复成功的操作缓存时直接复跑固定断言。构建、用例或适配器指纹变化使缓存失效；`PERPS_AGENT_CACHE=0` 强制 AI 路径。每轮最多 3 次模型调用、20 个技能操作、180 秒协调预算，底层操作沿用各自超时；恢复不因协调预算耗尽而省略。超时预算会在操作之间检查，不是终止进行中的 Playwright 调用。

九项检查：中文 BTC／ETH 搜索、收藏星标位置及变化、自选完整列表、独立顶部列表、关闭重开后保留、取消星标、自选移除、顶部移除。搜索预期集合来自既有独立行情／配置 oracle。未宣称覆盖收藏性能、云同步、整包重启或原手动章节全部预期。

AI 只能调用已登记技能和参数，不能提交任意选择器或代码，不能生成通过证据、改变预期或重试业务断言失败。当前试点验证受限技能编排及缓存，尚未实现通用选择器自动修复；不以此试点推断全量维护成本或速度收益。原有确定性回归脚本继续保留。

## 扩展到其他 Desktop 非下单场景

```sh
PERPS_AGENT_SCOPE=public PERPS_AGENT_PROVIDER=bridge \
  node src/tests/run.mjs desktop/perps/agentic-regression
```

可用 `PERPS_AGENT_MODULES=input-validation,bbo-boundaries` 选择已审核模块白名单内的子集，`PERPS_AGENT_CACHE=0` 强制 AI 路径。定点复验可用 `PERPS_AGENT_SKILLS=SEARCH-001,SEARCH-002` 从当前已授权模块内进一步筛选；未知、重复或越权技能会在操作前拒绝。默认只暴露不依赖账户样本的公共场景。数据对账要在本批另行确认观察账户后，才设置 `PERPS_AGENT_SCOPE=account` 与 `PERPS_AGENT_ACCOUNT=<完整EVM地址>`；设置环境变量本身不能代替用户授权。最终提交、启用交易、远端设置写入仍被排除。

扩展采用连续子场景粒度：有 `Definitions.rows` 的模块直接复用原 `row.check`，并使用原套件完成前置、全部断言及 finally 恢复；旧四组复用原连续用例。原用例 ID 和手动行标识保存在结果中，不重复注册，不将技能数或编排入口算成新增覆盖。模型只选场景技能及其顺序，具体 UI 操作、数值预期和业务断言仍由确定性脚本维护；尚未实现通用视觉自修复或由 AI 任意重写脚本。

每批最多选择 16 项，整个队列最多 24 次模型调用、45 分钟；每项沿用原有操作超时。普通失败记录后可继续独立场景，恢复失败或账户变化立即停止队列。收到 SIGINT/SIGTERM 时先完成正在执行场景的 finally 和身份核对，再停止下一项；中断与未执行项独立记录，不关闭 OneKey。缺断言、`complete:false`、缺样本和漏跑都不能计完整通过。混合手动行中未执行的提交预期保留为缺项，不因公共批通过而删除。运行报告按原用例/行聚合，区分完整通过、部分执行、失败、受阻和未执行。

缓存、作用域清单、请求响应及逐项证据均只写入被忽略的 `shared/results/perps-agentic-regression/`。完整通过才写缓存；重放仍执行全部断言与恢复。手动用例内容、构建、执行适配器或定位表指纹变化会使缓存失效。
