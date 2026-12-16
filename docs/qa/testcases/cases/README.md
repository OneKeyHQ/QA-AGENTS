# 测试用例文件夹（自动落盘）

> **强制规范**：所有生成的测试用例文件必须统一保存到本目录（`docs/qa/testcases/cases/`），并按模块自动分类到对应的子目录。
>
> **权威来源**：目录映射规则以 `docs/qa/qa-rules.md` 第 7.0 节为准。

本目录用于存放生成的结构化测试用例文件。

## 目录结构

```
docs/qa/testcases/
├── cases/                          # 测试用例根目录（允许上传 GitHub）
│   ├── account/                    # 账户模型（HD钱包、硬件钱包、观察账户、派生、备份）
│   ├── transfer/                   # 各链转账用例（软件 / 硬件钱包按文件名区分）
│   ├── wallet/                     # Wallet 模块（首页、Token、NFT、历史、法币；不含转账）
│   ├── swap/                       # Swap 模块
│   ├── market/                     # Market 模块（行情、Swap Pro Mode）
│   ├── perps/                      # Perps 合约模块
│   ├── prime/                      # Prime 模块
│   ├── referral/                   # 返佣模块
│   ├── defi/                       # DeFi 模块（借贷、质押）
│   ├── browser/                    # Browser/DApp 模块
│   ├── utility/                    # 通用业务（设置、地址簿、通知、扫码、升级）
│   ├── hardware/                   # 硬件钱包交互（Swap、派生、设备功能）
│   ├── other/                      # 其他未分类模块（兜底）
│   └── README.md                   # 本文件
├── checklist/                      # Checklist 文件（排除 GitHub）
├── performance/                    # 性能报告（排除 GitHub）
└── api/                            # API 测试用例（允许上传 GitHub）
```

## 模块自动分类规则

按 [用例总纲 §7.0](../../qa-rules.md) 的模块名、别名和二级功能归档。去掉日期和下划线后优先匹配最长模块名。各链转账（含 HW）统一归到 `transfer/`，合约归到 `perps/`。更新现有文件时保留路径和 Jira 映射。

### 示例

- `2026-01-07_Transfer-Stellar-转账dApp-HD钱包.md` → `transfer/`
- `2026-01-04_Market-Token收藏取消收藏.md` → `market/`
- `2025-12-31_DeFi-Borrow首页测试.md` → `defi/`
- `2026-01-03_Perps-限价单最优价格BBO.md` → `perps/`
- `2026-01-04_Hyperliquid-ApproveAgent推荐绑定.md` → `perps/`
- `2026-01-16_Hardware-设备管理5.20.0改版测试.md` → `hardware/`
- `2026-01-07_Account-助记词备份测试.md` → `account/`

## 命名规范

- 文件名格式：`YYYY-MM-DD_<模块>-<测试主题>.md`
- 转账模块特殊规则：软件钱包和硬件钱包分开输出，**统一落到 `transfer/` 目录**，按文件名后缀区分
  - HD 钱包：`YYYY-MM-DD_Transfer-<链名>-转账dApp-HD钱包.md` → `transfer/`
  - HW 钱包：`YYYY-MM-DD_Transfer-<链名>-转账dApp-HW钱包.md` → `transfer/`
  - 参考：`2026-01-07_Transfer-Stellar-转账dApp-HD钱包.md`、`2026-04-08_Transfer-Cosmos转账-软件钱包.md`

## 内容规范

- 文件内容必须遵守：`docs/qa/qa-rules.md`
- 文件内必须可直接渲染为 Markdown 表格（禁止在最外层包裹 ``` 代码块）
- 表格单元格内多行内容必须使用 `<br>` 分隔

## 历史用例与执行版本

- Perps 条件单只执行 [03-20 新版](perps/2026-03-20_Perps-条件单模式合并测试.md)，对应 Jira Test OK-12145。[03-12 旧版](perps/2026-03-12_Perps-条件单.md) 仅保留历史，不纳入回归执行、不单独同步；替代关系已登记在 `docs/qa/jira-test-mapping.json` 的 `excluded_files`。

## GitHub 上传规则

- ✅ `docs/qa/testcases/cases/` - 允许上传
- ✅ `docs/qa/testcases/api/` - 允许上传
- ❌ `docs/qa/testcases/checklist/` - 排除上传（内部使用）
- ❌ `docs/qa/testcases/performance/` - 排除上传（内部使用）
