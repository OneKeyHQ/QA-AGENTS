# OneKey 手机自动化

正式入口是 `modules/<模块>/test/*.test.mjs`，Android 与 iOS 共用 Appium + WebdriverIO。旧路径只转发，不再维护两份用例。Dashboard 选择 Mobile 和目标系统后，按组或 ID 执行；修改脚本后重启已运行的 Dashboard。单机面板只能勾选当前目标系统的用例，执行中不能切换目标；「全选」不含 Android 专项、偏好切换和首次引导。手动勾选写入类用例后，开始前会列出目标系统、用例和动作，确认后服务端再校验一次。

步骤契约：`safeStep` 失败时记录并返回 `false`，供只读或可降级步骤使用；`strictStep` 失败时记录后抛错，用于后续依赖该结果的步骤；`restoreStep` 用于 `finally` 中的回滚与回读，停止后仍会执行，失败时标记 `fatalRestore`，CLI 跳过本文件剩余用例，面板跳过该设备剩余任务。

## Android 网页执行（单机 / 多设备）

1. 在手机开启 USB 调试并授权电脑，解锁已安装 OneKey 的测试手机。`adb devices -l` 应列出目标序列号和 `device`；`appium driver list --installed` 应包含 `uiautomator2`。日常回归请先进入已解锁的钱包首页。
2. 在仓库根目录运行 `npm run dashboard`，打开 `http://localhost:5050/android`，也可从主面板「移动端 → Android 多设备」进入。面板只接受本机访问设备接口。无需启动桌面 OneKey 或手动启动 Appium。
3. 点击「立即检测」，或保留每 3 秒自动检测。列表显示已连接、未授权、离线、已断开和最近的连接事件。关闭自动检测只影响页面刷新，执行中服务端仍会监测设备。ADB 在线不代表钱包已解锁。
4. 点击分类名称独立展开或折叠，左侧复选框控制该组可用用例的选择。折叠不会取消已选或已指派的用例。可一键展开或收起全部。只有一台符合条件的设备时自动指派；多台时选「批量指派设备」→「指派已选」，也可以逐行改派。检查每台设备的条数，点击「开始执行」。未指派、设备断开或类型不符时不允许开始。
5. 不同设备并行、每台按页面顺序串行。展开结果查看实时步骤、耗时及失败原因。停止会在当前操作结束后拦截后续步骤，已开始的恢复步骤仍会执行。断连或恢复失败仅中断对应设备，剩余用例标为跳过；其他设备继续，不会自动改派或重试。人工恢复设备状态后再手动选择重跑。
6. 整批结束并保存后，执行页自动进入本批测试报告。也可点击右上角「测试报告」或访问 `http://localhost:5050/android/reports`，按批次查看各设备的用例、耗时、步骤及失败原因，支持按结果筛选。通过率的分母为本批全部指派用例。

每批报告独立保存在 Dashboard 所在电脑的 `shared/reports/android/<批次编号>.json`，不提交 Git。即使关闭浏览器，服务仍会在批次结束时保存；重启后无需连接设备即可查看历史。失败、跳过、中断也会记录。保存失败时执行页保留结果，可排除磁盘或权限问题后点击「重试保存」。运行中强制结束服务不会生成完整报告，因此请等报告保存后再重启。此报告入口仅统计 Android 多设备页批次，不含 CLI 直跑和旧版面板。

「勾选日常用例」只追加日常用例，不含外部跳转、保存联系人、偏好切换和首次引导。之前手动选中的专项仍会保留；仅跑日常时先清空。若要做 7+3，A 用已初始化的钱包任选 7 条日常，B 用下方自动回收模拟器选 3 条引导。若 B 是手工绑定的外部空实例，每条引导完成后需在同一序列号上手动恢复空白状态，点「已恢复空实例，继续」。恢复时如果 ADB 断开，重新连接后另开批次。不要在日常手机执行清空操作。

面板默认使用已安装的 `so.onekey.app.wallet`，按设备解析启动 Activity；可通过 `APPIUM_APPPACKAGE`、`APPIUM_APPACTIVITY` 覆盖。共享 Appium 服务，每台分配独立 UiAutomator2 `systemPort`（从 8300 起），请避免与其他执行进程占用相同端口。网页不接收密码或助记词输入。一次性设备只绑定一个 `APPIUM_ANDROID_UDID`。修改本地环境后需重启面板。

### Android 自动回收（可选）

在本机被 Git 忽略的 `.env.mobile-qa.local` 中配置下方非秘密变量。仅把无资产测试钱包的 PIN 和助记词通过本地安全输入注入进程，不写入配置、命令历史或网页。观察地址和公钥测试不需要这两项，跳过两行 `read` 即可。以下为 macOS zsh 示例，先停掉原面板：

```sh
(
  read -rs 'MOBILE_ONBOARD_TEST_PASSWORD?测试 PIN 或密码：'
  read -rs 'MOBILE_ONBOARD_TEST_MNEMONIC?测试助记词：'
  export MOBILE_ONBOARD_TEST_PASSWORD MOBILE_ONBOARD_TEST_MNEMONIC
  export MOBILE_SANDBOX_APK=/absolute/path/to/OneKey.apk
  node --env-file=.env.mobile-qa.local --import tsx src/dashboard/server.ts
)
```

要求端口 5576 空闲和本机 Android SDK 已安装模拟器与系统镜像，默认 `system-images/android-36.1/google_apis_playstore/arm64-v8a`，可用 `MOBILE_AVD_IMAGE` 指定 SDK 内的镜像相对路径。启动时仅在新建的临时 AVD 安装 `so.onekey.app.wallet`，网页标为「自动回收」。每条引导结束（包括失败、停止）后关闭会话，核对本进程、随机 AVD 名及原 ADB 连接，再清除该实例内的 OneKey 数据。回收失败停止队列；看报告中的回收步骤。结束后用 Ctrl+C 正常关闭服务以移除临时镜像。不要强杀进程；强杀或断电可能遗留临时目录。未设置 `MOBILE_SANDBOX_APK` 时不会创建模拟器或自动清空钱包。

## 日常回归：已初始化的测试钱包

使用已解锁、非旅行模式的手机布局，语言为简体中文或英文。准备一台测试设备，先执行首页，再执行设置和地址簿。客服依赖网络；建议用无私人对话的测试账户。脚本不发消息、不上传日志、不点击站外链接、不保存或删除联系人。

从仓库根目录运行。以下示例使用已安装 `so.onekey.app.wallet` 的 Android 真机；若使用其他包，先确认包名和 Activity。iOS 仅设置 `MOBILE_TARGET_PLATFORM=ios` 和下方 iOS 参数。

```sh
export MOBILE_TARGET_PLATFORM=android
export APPIUM_APPPACKAGE=so.onekey.app.wallet
export APPIUM_APPACTIVITY=.StandardLauncher
node src/tests/mobile/modules/wallet/test/home-smoke.test.mjs
node src/tests/mobile/modules/search/test/universal.test.mjs MOBILE-SEARCH-003
node src/tests/mobile/modules/settings/test/information.test.mjs
node src/tests/mobile/modules/address-book/test/add-multi-network.test.mjs
```

### 通用搜索与偏好设置

- `MOBILE-SEARCH-*` 对应 OK-38137 的章节。默认从钱包首页进入，使用公开查询，断言可见分类、地址首尾、同一行行情字段、网站拼写、帮助标题摘要、设置归属及输入恢复。依赖实际联网数据；不打开结果、不清除历史，不保存含私人记录的屏幕或 XML。搜索输入和预期在 `modules/search/data/universal.mjs`。
- 仅在已核实设备网络和账户时设置以下可选变量，修改后重启面板。`MOBILE_SEARCH_EVM_SYMBOL=ETH` 表示当前已索引网络或首个回退网络预期为 ETH，在 002 加测 EVM；`MOBILE_SEARCH_USDT=1` 注册 006，需当前以太坊账户有可见的非零 USDT 余额，按代码、名称、合约检索。配置作用于同一面板进程，只指派给满足前置条件的设备。
- 在「设置」单独勾选 `MOBILE-SETTINGS-004`（语言）、`005`（默认货币）、`006`（主题）。CLI：`node src/tests/mobile/modules/settings/test/preferences.test.mjs MOBILE-SETTINGS-006`。直接运行整个文件会切换三项。请用英文或简体中文界面，默认货币测试从六种热门货币之一开始；无法识别原选项时跳过。主题在内存取样，不存图。退出并重进偏好核对保存值，最后恢复原值；设备断连或服务被强杀后请按首步记录人工复核。回读不等于冷启动持久化或全链路汇率换算验证。

- Android：`adb devices` 确认仅目标设备在线且状态为 `device`，已安装的包无需指定 `APPIUM_APP`。通过 Dashboard 执行时将上述参数配置在本地 `.env`，重启 Dashboard。
- iOS：配置 `APPIUM_IOS_UDID`、`APPIUM_IOS_PLATFORMVERSION`、`APPIUM_IOS_BUNDLEID` 和签名参数，参见 [WDA 真机准备](../../../docs/ios-appium-wda-real-device-setup.md)。
- `appium driver list --installed` 确认目标驱动，端口默认 `4728`。Runner 默认保留数据，不重置 App；各用例只从已知页面开始。出现锁屏或其他阻塞弹窗时先处理前置条件。

文件名后可加一个或多个属于该文件的 ID；不传则执行该文件全部用例。退出码 `0` 为通过，`1` 为失败，`2` 为存在跳过且无失败。

```sh
node src/tests/mobile/modules/settings/test/information.test.mjs MOBILE-SETTINGS-002
```

- `MOBILE-SETTINGS-001`：从设置进入客服，识别首页或未读历史落点，核对加载态、对话入口、历史和返回。
- `MOBILE-SETTINGS-002`：逐行核对官方网站、X、GitHub、Reddit、Instagram 的名称和启用状态。不覆盖外部浏览器跳转目标。
- `MOBILE-SETTINGS-003`：核对设置首页的版本号格式；指定 `MOBILE_EXPECTED_APP_VERSION` 时另校验版本值（例如 `6.2.1`）。进入关于页校验新功能或更新提示、帮助中心、用户协议、隐私政策、诊断日志入口。
- `MOBILE-ADDR-MULTI-001`：使用未占用的测试名称和地址，验证 Bitcoin、Ethereum、Solana、Cosmos、XRP Ledger 切换、名称与地址校验、保存状态和 Memo/Tag 显隐。测试数据见 `modules/address-book/data/add-multi-network.mjs`。

## Android 专项：按需选择

- 设置 → `ANDROID-SETTINGS-001`：保留原有的只读行校验，另外逐个点击官网、X、GitHub、Reddit、Instagram，验证 Chrome 路径或原生 App 包名与账号，逐次返回 OneKey。预期在 `modules/android/settings/data/official-links.mjs`，简中 X 为 OneKeyCN，英文为 OneKeyHQ。Chrome 需完成首次引导。若要覆盖原生跳转，需在测试设备预装相应 App、允许打开支持的链接，必要时由测试人员提前登录。不自动登录或关注。Instagram 登录页仅在 next 指向预期账号时通过链接检查，主页落地标为跳过。
- 通讯录 → `ANDROID-ADDR-002`：在已初始化、无资产且不与个人账户同步的独立测试钱包上运行。启动 Dashboard 前指定 `MOBILE_ADDRESS_BOOK_UDID`（多台用逗号分隔）和 `MOBILE_ADDRESS_BOOK_ROWS`，如 `1,5,55`（Bitcoin、Ethereum、XRP Tag），或 `all` 选择全部。网络、地址、Memo/Tag 和预期分组来自 `docs/qa/testcases/cases/utility/2026-04-13_通用-地址簿-添加地址.md` §2，名称用每轮随机 `QA-<随机串>-<序号>`。保存可能影响转账允许列表。每条重进核对后，仅当编辑页的随机名称、完整地址、网络和备注匹配时才删除，再重进验证。点击保存后即使停止或断言失败，也会先清理本轮记录。断连、中断或身份不符时报告会给出测试名称并停止该设备，请手动核对残留，不按同地址批量删除。数据可加载不代表每条都已实机验证。
- CLI 单独运行时使用上述 Android 安装包参数和对应的 `APPIUM_ANDROID_UDID`，分别执行 `node src/tests/mobile/modules/android/settings/test/official-links.test.mjs` 或 `node src/tests/mobile/modules/android/address-book/test/save.test.mjs`。不要将常用手机配置为写入设备。

## 首次引导：独立空实例

同一设备不要与日常回归混跑。未使用面板自动回收模式时，创建、导入、观察地址、公钥每条单独准备一次性空实例并显式授权，用完取消。授权只绑定本次 Appium 会话实际连接的设备，不会延续到其他平台、设备或会话。外部设备和 CLI 不会自动清除钱包。`IOS-ONBOARD-001` 仅检查首屏，无需授权。

Android 设置 `MOBILE_ONBOARD_DISPOSABLE=1`，并将 `APPIUM_ANDROID_UDID` 设为 `adb devices` 中一次性实例的完整序列号，不能仅指定设备名称。iOS 不读取 Android 开关，需将 `MOBILE_IOS_ONBOARD_UDID` 设为与 `APPIUM_IOS_UDID` 相同的一次性设备 UDID。启动前核对安装包、启动 Activity 和空白状态。每次只运行一个文件，下一条换用全新实例或还原专用模拟器的空白快照。不要重置日常使用的设备。

```sh
# 在已配置专用测试变量的独立 shell 内，示例使用 6.9.0 的启动别名
MOBILE_TARGET_PLATFORM=android MOBILE_ONBOARD_DISPOSABLE=1 \
APPIUM_ANDROID_UDID="${TEST_AVD_SERIAL:?请指定一次性模拟器序列号}" \
APPIUM_APPPACKAGE=so.onekey.app.wallet APPIUM_APPACTIVITY=.StandardLauncher \
node src/tests/mobile/modules/onboarding/test/create-wallet.test.mjs
```

通过本地环境注入下列专用测试变量；只用没有资产的测试数据，禁止使用真实钱包资料。禁用外部 Appium 请求体日志及录屏，勿提交环境配置。以下变量名统一加 `MOBILE_ONBOARD_` 前缀：

- `create-wallet.test.mjs`：`TEST_PASSWORD`。六位数字走 PIN 自动确认；8–128 位可打印非空格 ASCII 走长密码。核对未备份首页及首账户。
- `import-mnemonic.test.mjs`：`TEST_PASSWORD`、`TEST_MNEMONIC`、`EXPECTED_ETH_ADDRESS`（独立计算的首个 Ethereum 地址）。全网络地址列表核对 Ethereum 同行首 8 尾 6。
- `add-watch-address.test.mjs`：分别设置 `WATCH_ADDRESS_BTC`、`WATCH_ADDRESS_ETH` 后，在面板独立勾选 `MOBILE-ONBOARD-WATCH-001`（BTC）、`MOBILE-ONBOARD-WATCH-002`（ETH）。CLI 每次只传一条 ID。兼容旧单地址配置 `WATCH_CHAIN`（`BTC` 或 `ETH`，默认 BTC）、`WATCH_ADDRESS`。
- `add-publickey.test.mjs`：`TEST_XPUB`、`EXPECTED_BTC_ADDRESS`。独立准备与账户级公钥 `/0/0` 对应的首地址，不能从 App 回填。脚本根据预期地址前缀选择并回读派生类型，如 `1` 对应 Legacy、`bc1p` 对应 Taproot。观察账户列表核对名称和同一行地址首 6 尾 4，非完整地址比对。

## 离线检查

`node --test scripts/mobile-regression.test.mjs` 验证脚本的控制流、断言和失败恢复；`node --import tsx --test scripts/android-dashboard.test.mjs` 验证多设备调度、断连隔离和空实例等待；`node scripts/build-locator-map.mjs --check` 验证定位表同步。离线检查不代表真机通过。
