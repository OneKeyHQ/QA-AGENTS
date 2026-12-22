# Find Address（BTC 自定义序号地址）实施方案

> 状态：可交接稿（供开发 / AI 直接实施）｜适用：OneKey v5｜范围：仅 BTC、仅接收分支；钱包类型同步支持 软件 HD + OneKey 硬件（USB & 蓝牙）+ OneKey QR/离线，排除 Ledger/第三方。
> 命名：`Find Address / 查找地址`、`手动找回` 为暂定名，最终命名见第 10 节「待 UX 确认」。
> 全文技术结论已对照当前代码核实（见第 11、12 节）。

### 如何使用本文档（给开发 / AI）

- 实现按第 9 节任务清单顺序推进，每个任务带「改动点 + 验收标准（DoD）」。
- 定位代码用第 7 节代码锚点表（`文件:行` 为参考，行号以实现时实际为准，按 symbol 名搜索更稳）。
- 数据结构以第 6 节数据契约为准。
- 第 2.2 节非目标 与 第 10 节待确认项 是硬边界：未列入的不要做；待确认项未定前用本文给出的默认值，不要自行编造行为。
- 第 7.2 节「认领 UTXO 门控」是本功能最关键的安全约束：普通发送绝不能自动花掉认领地址，必须测到。
- 文中「见 X.Y 节」表示跳转到对应编号小节。

---

## 0. 速读（上下文）

- 做什么：在某个 BTC 账户下，用户输入一个地址序号 N，派生出该账户 xpub 下的接收地址 `m/{type}'/0'/{account}'/0/N`，复制用于收款；可「认领」该地址，使其在地址列表显示、可花费、可移除。
- 为什么：BTC「藏币」。OneKey 的 BTC 余额来自后端对 xpub 的 gap-limit 扫描（连续约 20 个空地址即停扫），所以高序号地址（如序号 100）即使收款也不会被常规账户视图发现——天然藏住。要取用时，凭序号「找回」。
- v5 关键约束：账户是「一对多网络」的。所以不能像 v4 那样按 account/index 建账户（会让所有网络都多出地址）；本功能只在当前账户的 xpub 下变 address index，是「地址级查找」，不是「账户级创建」。
- 复用与新增：地址列表、单地址查询、选币、签名都已存在；本功能新增「派生 + 认领 + 持久化」，并通过门控把认领地址安全接入选币与签名（默认排除、仅选币展示 + 用户勾选时纳入，见 7.2 节）。
- 隐私边界：这是 gap-limit 级隐蔽，不是密码学级隐藏（密码学级隐藏是 Passphrase 隐藏钱包）。不在 UI 里解释机制，只提示「记住路径否则找不回」。

---

## 1. 背景

- v4：账户 = 单地址；「Manage Accounts ⋮ → Find an Address by Path」弹窗让用户选地址类型 + 填 `Account` + `Address_index`，派生一条地址，归入「Manually Added」。顶部有「记住路径否则取不回」告警。
- v5：账户 = 多网络（network-agnostic indexedAccount）。沿用 v4「建账户」做法会误导，故改为「当前账户内、按 address index 查找一条接收地址」。

---

## 2. 目标与非目标

### 2.1 目标

1. 当前 BTC 账户内，凭地址序号派生并展示对应接收地址。
2. 地址可复制（收款 / 藏币）。
3. 可认领进账户：在地址列表显示、可花费、可移除。
4. 复用现有界面（地址列表 / 选币 / 发送），不造并行 UI。

### 2.2 非目标（硬边界，未列入即不做）

- 不做密码学级隐藏（强隐私 = Passphrase 隐藏钱包，本功能不承担）。
- 不建账户、不动多网络 indexedAccount。
- 不提供 `account'` 维度工具（想用 account' 藏的用户自行「新建高 index 账户」，属已有能力，本功能不实现）。
- v1 仅 BTC；不做 EVM / Solana 等单地址链。
- v1 仅接收分支 change=0；找零分支 change=1 不做（开发有意固定 change=0，非疏漏）。
- 不做「导出 / 备份路径」独立 UI（见 10 节，post-v1）。
- 不做行入场动画等装饰。
- 不为隐藏认领余额改后端或改总额聚合——总额本就不含它（见 7.3 节）。
- 不在「手动找回」行内放「发送」动作；花费统一走「发送 → 选币 → 勾选」。

---

## 3. 设计决策（指令）

| #   | 决策                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 路径形态固定为 `m/{type}'/0'/{account}'/0/N`。`type` = 当前地址类型（purpose'），`account'` = 当前账户，`change` = 0，唯一可变量是 address index N。                                                                |
| D2  | 认领写入新增字段 `findAddresses`（见 6.1 节，不复用 v4 的 `customAddresses`）；认领标识 = (地址类型, 序号)。同序号在不同地址类型下是不同地址，互不影响。                                                            |
| D3  | 认领记录仅本地，不上 Cloud Sync。当前 Cloud Sync 账户 payload 仅 `{name, accountId}`，结构上不含任何地址字段，本地化默认满足；新增字段同样不得加入同步 payload，并加回归保护。                                      |
| D4  | 认领余额不计入首页 / 组合总额，只在「手动找回」分区单独显示。无需特殊处理：总额来自后端 gap 限定 `balance`，本就不含 gap 之外的地址；认领余额走独立单地址查询（见 7.3 节）。                                        |
| D5  | 认领 UTXO 门控（最关键安全约束）：认领 UTXO 默认不进任何自动选币 / 余额 / 发送池；只在「① 选币显式展示（opt-in 开关）→ ② 用户勾选 → ③ 对所选项做构建与签名路径解析」时纳入。普通发送绝不能自动花掉它（见 7.2 节）。 |
| D6  | 同步支持 软件 HD + OneKey 硬件（USB & 蓝牙，同一套硬件 keyring，传输层透明）+ OneKey QR/离线。收款侧三类均要求「在设备 / 离线设备屏上核对认领地址」（藏币信任关键，能力现成）。花费侧三类均要可签 off-gap relPath；其中 OneKey 硬件 PSBT 签名有一处既存缺陷需修复（见 9 节 T6、7.2 节、12 节）。Ledger / 第三方不覆盖。                                                                              |
| D7  | 本功能只对 gap 之外（未被发现）的序号有效。查找时若该地址已在 gap 已发现集，拦截并提示「已在账户中，无需手动找回」（见 8 节）。                                                                                     |
| D8  | 认领地址「后来被自动发现」（落入 gap 内被扫到）时，去重为一行并归入「已使用」、自动移出「手动找回」。                                                                                                               |

---

## 4. 用户流程与交互

```
地址列表（接收）── ⋮ ──▶ [查找地址]
        │
        ▼
┌─ 查找地址 dialog（纯输入）──────────┐
│ ⚠ 顶部 warning alert（常驻）          │
│ 账户       Account #1        (只读)   │
│ 地址类型    Native SegWit     (只读)   │
│ 地址序号    [   100   ]               │
│ 完整路径    m/84'/0'/0'/0/100  (实时)  │
│           [ 查找 ]                    │
└───────────────────────────────────────┘
        │ 点「查找」(本地派生，瞬时)
        ▼
  弹窗立即关闭 → 地址进「手动找回」分区(置顶)
  行内先占位、再异步拉单地址余额
        │
        ├─▶ 复制地址（收款 / 藏币）
        ├─▶ 发送 → 打开「选币」→ 勾选该认领 UTXO → 花费
        └─▶ ⋯ → 移除（二次确认；移除 = 重新隐藏）
```

交互契约

1. 入口：地址列表头部 `⋮` 的「查找地址」。
2. dialog 纯输入，不显示结果卡片（地址只有一个「家」= 列表，避免双重表示）。
3. 查找 = 直接进列表：派生是本地瞬时操作 → 弹窗立即关闭 → 新行落在置顶分区首行；若不在视野（tab / 滚动位置），做 scroll-to 或 toast「已添加 · 序号 N」→ 行内余额三态（loading 占位 / 有值 / 出错可重试）。
4. 花费需显式两步：认领地址默认不出现在普通发送里；要花它，用户须打开「选币」并勾选（见 7.2 节）。
5. 可逆：有「移除」，故不需要「提交前预览」。

---

## 5. 界面与文案

### 5.1 查找 dialog

- 顶部 warning alert（常驻）：
  > 请记住你的路径设置
  > 使用自定义序号的地址，请务必记住你的设置（地址类型 + 账户 + 序号），否则将无法找回这笔资产。
- 账户：只读，显示账户名 + 路径（`m/84'/0'/0'`）。
- 地址类型：只读，沿用外层地址列表当前选中的类型。dialog 内不放可改的类型选择器（类型选择器只在外层列表，避免两个 source of truth 导致「在 Native SegWit 视图下却切到 Taproot 找地址、认领后看不到」）。
- 地址序号：唯一可输入项，整数 `0 ~ 2147483647 (2^31-1)`，非法值表单拦截。
- 完整路径预览：随序号实时拼出 `m/{type}'/0'/{account}'/0/N`，是用户唯一要记住的凭据（已含类型 / 账户 / 序号）。
- 主按钮：「查找」。

### 5.2 「手动找回」分区

```
地址列表 · 接收                  [Native SegWit ▾]  ⋮
──────────────────────────────────────
手动找回 · 2                  ← 置顶；非空才显示；严格限 当前账户 + 当前地址类型
  bc1q…(序号 100)   0.05 BTC   ⧉  ⋯
  bc1q…(序号 50)    0.01 BTC   ⧉  ⋯
──────────────────────────────────────
下一个   bc1qw2…55fd9p             ⧉
──────────────────────────────────────
已使用 · 5
  bc1q477u…        0.0006 BTC   ⧉
  …
```

- 行：地址（缩略）+ 序号标识 + 余额 + 复制 + `⋯`（移除）。
- 余额走独立单地址查询（见 7.1 节），与首页总额数据流分离；三态：loading / 有值 / 出错（重试或显「—」）。刷新时机：进入分区 / 下拉刷新；允许短暂陈旧。
- 移除：二次确认，文案「移除后将重新隐藏，再次取用需凭序号重新查找」。
- 分区内固定一句说明：「这些地址的币需在发送时通过『选币』选择后才能使用。」
- 选币内标识：打开「选币」时，认领 UTXO 以专门标签（如「手动找回」）展示，与普通 UTXO 区分。

---

## 6. 数据契约

### 6.1 持久化字段（新增，不复用 v4）

不复用 v4 的 `IDBUtxoAccount.customAddresses`（规避迁移碰撞）。新增专用字段：

```ts
// 挂在 IDBUtxoAccount 上
findAddresses?: IDBBtcFindAddress[];

interface IDBBtcFindAddress {
  deriveType: string; // 地址类型标识（与该账户 deriveType 枚举一致），与 index 共同构成认领身份
  index: number;      // address_index N
  path: string;       // 完整路径 m/{type}'/0'/{account}'/0/N
  address: string;    // 派生出的地址
}
```

- 认领身份 = (deriveType, index)，写入 / 移除以此去重。
- 与 v4 `customAddresses` 完全隔离：不同字段、不同结构，互不读写。
- 这是一次本地 DB schema 变更：必须同时新增到 Realm schema 与 IndexedDB schema，并 bump `LOCAL_DB_VERSION`（见 9 节 T2）。
- 该字段仅本地：不得加入 Cloud Sync 的账户同步 payload（见 D3）。

### 6.2 认领 UTXO 的识别（用于门控与展示）

- 判定某 UTXO 是否为认领：其地址命中本账户 `findAddresses` 的地址集合（或路径命中 `findAddresses[].path`）。
- 在「选币」展示时，在 UTXO 对象上附带标记 `isCustomClaimed?: boolean`，仅用于 UI 区分与门控判断，不用于余额聚合（总额本就不含它，见 7.3 节）。

### 6.3 新增 service 方法（签名以实现为准）

- `findBtcAddressByIndex({ accountId, networkId, deriveType, index }): Promise<{ path: string; address: string }>` —— 用 `deriveAddressesByPaths` 派生。
- `claimBtcFindAddress({ accountId, deriveType, index })` / `unclaimBtcFindAddress({ accountId, deriveType, index })` —— 写 / 删 `findAddresses`。
- `getBtcFindAddresses({ accountId, networkId, deriveType }): Promise<Array<{ index; path; address; balance? }>>` —— 读 `findAddresses` + 逐条单地址查询余额。
- `isBtcAddressAlreadyDiscovered({ accountId, networkId, address })` —— 用 `getBTCFreshAddressMap()` / `getKeyByAddress()` 判断地址是否已在 gap 已发现集；用于查找时拦截 gap 之内的无意义认领（见 8 节）。

---

## 7. 代码锚点与门控集成

> `文件:行` 为定位参考；行号以实现时为准，按 symbol 搜索更稳。

### 7.1 已存在、直接复用

| 能力                               | Symbol                                                                                                          | 位置                                                                                                         | 本功能用法                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 按路径派生地址                     | `deriveAddressesByPaths({dbAccount,paths})`                                                                     | `btc/Vault.ts:1934`                                                                                          | 传 `["m/84'/0'/0'/0/100"]` 得地址                                                 |
| 单地址余额 / UTXO 查询（已支持）   | `ServiceAccountProfile.fetchAccountDetails({networkId,accountId,accountAddress,withUTXOList})`                  | `ServiceAccountProfile.ts:203`；`accountAddress?` 见 `shared/types/address.ts:46`；端点 `VaultBase.ts:~1406` | 单查认领地址余额（与单地址观察账户同路径）                                        |
| 地址列表 UI                        | `BtcAddresses`                                                                                                  | `kit/src/views/Receive/pages/BtcAddresses.tsx`（service 调用 约 363/383/407/433/453 行）                     | 加「手动找回」分区                                                                |
| 列表数据源                         | `ServiceFreshAddress`（`xpubDerivedTokens`）                                                                    | `ServiceFreshAddress.ts:~253`                                                                                | gap 扫描结果；认领地址不在其中                                                    |
| UTXO 池（门控核心）                | `_collectUTXOsInfoByApi`                                                                                        | `btc/Vault.ts:1288`                                                                                          | 加 `includeClaimedAddresses`（默认 false）；见 7.2 节                             |
| 选币 UI / 数据源（opt-in）         | `CoinControl` / `ServiceAccountProfile.getAccountUtxos` → `_collectUTXOsInfoByApi`                              | `kit/src/views/Send/pages/CoinControl/index.tsx`；`ServiceAccountProfile.ts:~1654`                           | 传 `includeClaimedAddresses:true` 才展示认领 UTXO                                 |
| 选币选择状态                       | `selectedUtxoKeys`（`txid:vout`）atom                                                                           | `states/jotai/contexts/sendConfirm/atoms.ts:133`                                                             | 用户勾选的认领 UTXO 经此进入花费                                                  |
| 自动选币（默认须排除认领）         | `_buildTransferParamsWithCoinSelector`（filter `if(hasSelectedUtxos)` 约 984 行）                               | `btc/Vault.ts:~976`                                                                                          | 无 selection 时整池自动选；须默认排除认领                                         |
| 可用额 / Max                       | `SendAmountInputContainer.maxBalance`                                                                           | `kit/src/views/Send/pages/SendAmountInput/SendAmountInputContainer.tsx`                                      | 有 selection 时取 `selectedUtxoTotalValue`，否则取账户余额；联动现成（见 7.3 节） |
| 签名路径解析（软件 + 硬件）        | `_getRelPathsToAddressByApi`；`KeyringHardwareBtcBase.signTransaction`；`KeyringHardwareLedger.signTransaction` | `btc/Vault.ts:1338`；`KeyringHardwareBtcBase.ts:~84`；`KeyringHardwareLedger.ts:~229`                        | 对被花费的认领地址，加「从 `findAddresses` 解析路径」的兜底                       |
| 签名（任意 relPath，仅软件已核实） | `KeyringSoftwareBase.baseSignTransactionBtc → coreApi.signTransaction`                                          | `KeyringSoftwareBase.ts:89`                                                                                  | 给 UTXO + relPath 即可签                                                          |
| 显示余额来源                       | `ProviderApiBtc.getBalance` → 后端 `balance` 字段                                                               | `ProviderApiBtc.ts:~350`                                                                                     | gap 限定，不含认领地址（见 7.3 节）                                               |
| 已发现集查询                       | `simpleDb.btcFreshAddress.getBTCFreshAddressMap()` / `getKeyByAddress()`                                        | `SimpleDbEntityBTCFreshAddress.ts:57 / 114`                                                                  | 查找时判断序号是否已在 gap 内（见 8 节）                                          |
| 单地址账户先例                     | `KeyringWatchingBase.basePrepareUtxoWatchingAccounts`                                                           | `KeyringWatchingBase.ts:45`                                                                                  | 证明单地址查询可行                                                                |
| 账户记录类型 / Realm schema        | `IDBUtxoAccount` / `RealmSchemaAccount`                                                                         | `dbs/local/types.ts:325`；`RealmSchemaAccount.ts`                                                            | 新增 `findAddresses` 字段（见 6.1 节、9 节 T2）                                   |
| Cloud Sync 账户 payload            | `ICloudSyncPayloadAccount` = {name,accountId}                                                                   | `CloudSyncFlowManagerAccount.ts:44`；`primeCloudSyncTypes.ts:361`                                            | 不含地址字段；加回归保护，确保 `findAddresses` 不上云                             |

### 7.2 认领 UTXO 门控（最关键，按调用点分流）

`_collectUTXOsInfoByApi` 是被多处复用的 UTXO 池。新增 `includeClaimedAddresses?: boolean`（默认 false），按调用点分流：

| 调用点                                      | 位置                            | 用途                  | 对认领 UTXO 的处理                                                                                      |
| ------------------------------------------- | ------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| `_buildTransferParamsWithCoinSelector`      | `btc/Vault.ts:976`              | 普通发送 / 自动选币池 | 默认排除。仅当 `selectedUtxoKeys` 含认领 UTXO 时，才把这些被选中的认领 UTXO 并入池再按 selection 过滤。 |
| `getAccountUtxos`（→ 选币 UI）              | `ServiceAccountProfile.ts:1654` | 选币展示              | opt-in 传 true 展示认领 UTXO（打标签）。用户勾选才进 `selectedUtxoKeys`。                               |
| `_getRelPathsToAddressByApi` / 硬件 keyring | `btc/Vault.ts:1338` 等          | 签名路径解析          | 对 tx 输入里出现的认领地址，从 `findAddresses` 兜底解析 relPath（仿现有 fresh-address 兜底）。          |
| `buildDecodedPsbtTx`                        | `btc/Vault.ts:412`              | PSBT 解码展示         | 只读展示，不改。                                                                                        |
| `precheckUnsignedTx`                        | `btc/Vault.ts:1551`             | 冻结 / 铭文预检       | 不改。                                                                                                  |

安全要求（必须测到）：在不打开选币的普通发送里，认领地址永远不进候选池、不被自动选币选中、不被 Send Max 卷入。

逐输入路径解析（各钱包类型，签名能花的命门）：被选中的认领 UTXO 进入交易后，其输入路径必须正确传到签名层。已核实四类的现状：

- 软件 HD：经 `prepareBtcSignExtraInfo` → `_getRelPathsToAddressByApi` 的 `addressToPath` 解析，逐输入路径正确 ✅。
- OneKey QR / 离线：同样经 `prepareBtcSignExtraInfo` 的 `addressToPath` 构建 PSBT，逐输入路径正确 ✅。
- OneKey 硬件（USB & 蓝牙）Legacy（非 PSBT）签名：直接用每个输入 UTXO 自带 path，任意 index 可签 ✅。
- OneKey 硬件 PSBT 签名：❌ 既存缺陷——`KeyringHardwareBtcBase` 的 PSBT 分支把每个输入路径写死为 `dbAccount.path/{relPath ?? '0/0'}`（约 253、277 行），未读 `addressToPath`，off-gap 输入会被喂错路径。修复见 9 节 T6。（此缺陷影响所有「用非首地址 UTXO 的 PSBT 硬件签名」，非本功能独有。）

统一注入点：上述解析都以「认领 UTXO（带 path）已注入 `_collectUTXOsInfoByApi` 结果」为前提（同 T5 的门控注入）。软硬件共用这一个注入点，注入做对，四类的路径解析即可拿到认领地址 path。

### 7.3 余额与可用额模型（回答「余额在哪显示 / 可用额怎么联动」）

四个层面各取各的数据源，互不污染：

| 层面                           | 是否含认领余额 | 数据源 / 机制                                                                                                                                                         |
| ------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首页 / 组合总额                | 否             | 后端 `balance` 字段（`ProviderApiBtc.getBalance` → `fetchAccountDetails().balance`），gap 限定扫描，本就不含 off-gap 地址（实测一致）。D4 自动成立，不改后端 / 聚合。 |
| 「手动找回」分区               | 是（仅此处）   | 对每条认领地址做独立单地址查询展示其余额。                                                                                                                            |
| 发送页默认可用额               | 否             | 未开选币时走默认 UTXO 池（门控已排除认领，见 7.2 节）。                                                                                                               |
| 发送页可用额 / Max（已选币后） | 是（仅所选）   | 选币选中后，可用额 / Max = 所选 UTXO 之和（`selectedUtxoTotalValue`）。现成行为。                                                                                     |

要点：

- 可用额 / Max 联动是现成的：`SendAmountInputContainer.maxBalance` 在有 selection 时取 `selectedUtxoTotalValue`（选币列表里被勾选 UTXO 之和），否则取账户余额。认领 UTXO 一旦在选币里被勾选，其值自动计入 → Max Send 按新值校验。注意可用额 = 所选之和（只选 1.0 → Max 1.0；选 0.5 + 1.0 → Max 1.5），非「余额 + 所选」。
- 不造新可用额模型，沿用 coin-control「可用 = 所选之和」语义。

### 7.4 发现与花费入口

- 发现入口 = 「手动找回」分区（地址列表内），不是发送页 / 首页——藏的币在常规流程里不冒头，但用户有确定的地方查看与管理。
- 花费路径：发送 → 打开「选币」→ 勾选该认领 UTXO（opt-in 展示）→ 发送。
- 分区内固定说明文案把花费路径教给已看到 stash 的用户（见 5.2 节）。

---

## 8. 边界与异常

| 场景                                         | 处理                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 普通发送是否会动到认领地址                   | 绝不。门控默认排除（见 7.2 节），仅显式选币勾选才纳入。核心安全用例，必须测。                                                                                                                                                                                           |
| 序号落在已发现范围内（gap 之内）             | 本功能只对 off-gap 序号有效。查找时用 `getBTCFreshAddressMap()` 判断该地址是否已在已发现集（fresh / change 的 used / unused）；已在 → 不创建条目，提示「这条地址已在你的账户中，无需手动找回」并定位过去。认知：gap 之内藏不住（余额照常显示），仅 off-gap 才需本功能。 |
| 首页总额是否含认领余额                       | 否。总额来自后端 gap 余额，天然不含；认领余额只在「手动找回」分区单独显示（见 7.3 节）。                                                                                                                                                                                |
| 选币选中认领 UTXO 后可用额 / Max             | 联动：发送页可用额 / Max = 所选 UTXO 之和（现成行为）；只选 1.0 → Max 1.0，选 0.5 + 1.0 → Max 1.5（见 7.3 节）。                                                                                                                                                        |
| 认领地址后来被自动发现（auto + manual 碰撞） | 按地址去重为一行。归入「已使用」、自动移出「手动找回」（已不隐蔽）。                                                                                                                                                                                                    |
| 重复认领同一 (类型, 序号)                    | 幂等去重。                                                                                                                                                                                                                                                              |
| 移除仍有余额的地址                           | 二次确认 + 警告（重新隐藏，需凭序号找回）。                                                                                                                                                                                                                             |
| 「下一个 / Next」是否考虑认领序号            | 不考虑；Next 仍按 gap 扫描连续区，不受 out-of-band 认领影响。                                                                                                                                                                                                           |
| 序号非法（负 / 超 2^31-1 / 非整数）          | 表单拦截。                                                                                                                                                                                                                                                              |
| 余额为 0 的认领地址                          | 正常（先拿地址后存币），允许认领，作预留接收地址。                                                                                                                                                                                                                      |
| 同序号不同地址类型                           | 不同地址；认领身份 = (类型, 序号)；某类型下认领 N 不出现在别的类型列表。                                                                                                                                                                                                |
| 待确认交易 / 链重组                          | 余额走独立单地址查询，刷新非同周期，允许短暂陈旧；进入分区 / 下拉刷新。                                                                                                                                                                                                 |
| 多账户                                       | 认领按账户存储；切账户分区随之切换，不串账户。                                                                                                                                                                                                                          |
| 找零分支（change=1）                         | v1 不支持；change 固定 0（有意，非疏漏）。                                                                                                                                                                                                                              |

---

## 9. 实现任务清单（按序，含验收标准）

- [ ] T1 派生 + 单地址查询 + 已发现检测（service）
  - 改动：`findBtcAddressByIndex`（用 `deriveAddressesByPaths`）；认领余额用 `fetchAccountDetails({accountAddress,withUTXOList})`；`isBtcAddressAlreadyDiscovered`（用 `getBTCFreshAddressMap`）。
  - DoD：序号 100 → 正确地址；单地址余额 / UTXO 能取到；gap 之内的序号被识别为「已在账户中」并拦截（不创建条目）。
- [ ] T2 认领持久化（新增 `findAddresses` 字段）
  - 改动：新增 `IDBUtxoAccount.findAddresses`（结构见 6.1 节）到 Realm schema 与 IndexedDB schema，bump `LOCAL_DB_VERSION`；`claimBtcFindAddress` / `unclaimBtcFindAddress` 写 / 删，身份 = (deriveType, index)。
  - DoD：重启保留；Realm 与 IndexedDB 定义一致、版本已 bump；不进 Cloud Sync（加回归测试）；与 v4 `customAddresses` 完全无交互。
- [ ] T3 查找 dialog UI
  - 改动：`⋮` 入口；账户 / 类型只读；序号输入（0 ~ 2^31-1）；路径实时预览；顶部 warning alert；查找按钮。
  - DoD：文案走 Lokalise；非法输入拦截；点查找瞬时关闭并写入。
- [ ] T4 「手动找回」分区（BtcAddresses）
  - 改动：置顶、非空才显示、限当前账户 + 类型；行 = 地址 + 序号 + 余额（三态）+ 复制 + 移除（二次确认）；碰撞去重（见 8 节）；分区说明文案。
  - DoD：三态可见；移除可逆；切账户 / 类型分区跟随；gap 内碰撞按 D8 归入「已使用」。
- [ ] T5 门控 + 选币 / 签名接入（最关键）
  - 改动：`_collectUTXOsInfoByApi` 加 `includeClaimedAddresses`（默认 false）；按 7.2 节分流——自动选币默认排除、选币展示 opt-in、被选中的认领 UTXO 在构建时并入、签名路径在 `_getRelPathsToAddressByApi` / 硬件 keyring 从 `findAddresses` 兜底解析。
  - DoD（三条都要）：① 普通发送（不开选币）永不包含认领 UTXO（含 Send Max）——自动化测试覆盖；② 打开选币勾选认领 UTXO → 能构建并签名成功一笔交易（端到端「可选 + 可签」），**软件 / OneKey 硬件(USB) / OneKey 硬件(蓝牙) / OneKey QR 四类各回归一遍**；③ 选中认领 UTXO 后，发送页可用额 / Max = 所选 UTXO 之和（见 7.3 节，复用现成 `selectedUtxoTotalValue` 逻辑，验证联动正确）。
- [ ] T6 修复 OneKey 硬件 PSBT 逐输入路径
  - 改动：`KeyringHardwareBtcBase` 的 PSBT 签名分支（约 200–326 行）开头调用 `prepareBtcSignExtraInfo({ unsignedTx })`，按输入地址从 `btcExtraInfo.addressToPath` 取真实 fullPath，替换约 253、277 行写死的 `dbAccount.path/{relPath ?? '0/0'}`（对齐 QR/软件已有正确实现）。USB 与蓝牙共用此 keyring，改一次两种传输均生效。
  - DoD：OneKey 硬件（USB 与蓝牙各测）对 off-gap 输入的 PSBT 签名成功；非首地址 UTXO 的普通 PSBT 签名亦正确（回归既存隐患）。
- [ ] T7 收款地址设备核对（三类硬件/离线必做）
  - 改动：查找/认领或复制收款地址时，提供「在设备/离线设备屏上核对该地址」入口——OneKey 硬件用 `btcGetAddress({ receiveAddressPath, showOnOneKey:true })`；QR 用 `verifyQrWalletAddressByTwoWayScan({ customFullPath })`。
  - DoD：OneKey 硬件（USB & 蓝牙）与 QR 均能在设备/离线端核对认领地址。

---

## 10. 待确认（仅以下两类，其余均已在本文定死）

需 UX / 产品最终确认（确认前用本文暂定值，不阻塞 P0 开发）：

1. 命名：功能名（查找地址 / Find Address）、分区名（手动找回 / 自定义地址 / 已找回）、选币内标签名。
2. 文案定稿：第 5 节所有中文串的最终措辞（先按本文暂定值在 Lokalise 建 key）。

已定死、不再讨论：钱包范围（软件 + OneKey 硬件 USB&蓝牙 + QR 同步支持，排除 Ledger/第三方，见 D6）、收款地址设备核对（必做，T7）、碰撞归属（D8）、是否上云（D3，不上云）、是否计入总额（D4，不计入）、字段（D2，新增 `findAddresses`）、是否做导出 / 行内发送（2.2 节，不做）。

---

## 11. i18n / 埋点

- i18n：所有文案先在 Lokalise 建 key，再 `yarn fetch:locale`；不要直接改本地 i18n 文件。需要的 key：告警标题、告警正文、分区标题「手动找回」、分区说明、移除二次确认、「已添加」toast、余额出错重试、「已在账户中」提示、选币内「手动找回」标签。
- 埋点：`find_address_opened`、`find_address_claimed`（带类型）、`claimed_address_removed`、`claimed_address_copied`、`spend_from_claimed`。用既有 `@LogToServer` / `defaultLogger` 接入。

---

## 12. 已核实事实（备查）

1. gap-limit 隐藏成立：实测高序号收款后该账户视图不显示其余额。
2. 派生：`deriveAddressesByPaths` 可派生任意高序号接收地址。
3. 单地址查询已存在：`fetchAccountDetails({accountAddress,withUTXOList})`，与单地址观察账户同路径，无需后端新增。
4. 软件 keyring 可签任意 relPath：`KeyringSoftwareBase → coreApi.signTransaction`，无路径限制。
4b. 钱包类型支持矩阵（已核实）：
   - 收款（设备/离线核对任意路径）：软件 ✅｜OneKey 硬件 USB&蓝牙 `btcGetAddress({receiveAddressPath,showOnOneKey})` ✅｜QR `verifyQrWalletAddressByTwoWayScan({customFullPath})` ✅。
   - 花费（签 off-gap relPath）：软件 ✅｜QR `KeyringQr` 经 `prepareBtcSignExtraInfo.addressToPath` 构建 PSBT ✅｜OneKey 硬件 Legacy(非 PSBT) 直接用 UTXO path ✅｜OneKey 硬件 PSBT ❌ 写死 `relPath ?? '0/0'`（`KeyringHardwareBtcBase` 约 253/277 行，未读 `addressToPath`），需修复（T6），且为既存普遍隐患。
   - 传输层（USB/蓝牙）对签名/取地址逻辑透明，共用同一硬件 keyring，修一次双传输生效。
5. Cloud Sync 账户 payload 仅 `{name, accountId}`，结构上不含地址字段。
6. 普通发送自动选币的池 = `_collectUTXOsInfoByApi` 全集（`_buildTransferParamsWithCoinSelector` 在无 `selectedUtxoKeys` 时不过滤）——故认领 UTXO 必须默认排除，否则会被自动花掉。
7. 显示 / 总额余额来自后端 `balance` 字段（gap 限定），本就不含认领地址——D4 自动成立。
8. 可用额 / Max 联动现成：`SendAmountInputContainer.maxBalance` 在有 selection 时取 `selectedUtxoTotalValue`（被勾选 UTXO 之和），否则取账户余额。
9. 已发现检测可行：`simpleDb.btcFreshAddress.getBTCFreshAddressMap()` / `getKeyByAddress()` 可按地址判断是否已在 gap 已发现集。
10. `_collectUTXOsInfoByApi` 调用点：自动选币（976，默认排除）、选币展示（getAccountUtxos:1654，opt-in）、签名路径（1338 + 硬件 keyring，兜底解析）、PSBT 解码（412）/ 冻结预检（1551）只读不改。
