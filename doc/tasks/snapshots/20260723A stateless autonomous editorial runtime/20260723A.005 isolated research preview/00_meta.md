# 20260723A.005 Isolated Research Preview

## 任务概括

本任务建立唯一的真实 no-post 调研入口 `just debug-online-research-preview`。它与 production 复用 source、topic、draft 和 content gate，到此为止；debug 进程不加载 production DB，不获取 production lock，不解析 X write token，也不构造 publisher 或 final-action executor。

## 任务级别

三星任务。该入口会真实调用 TwitterAPI.io 与 Codex，可能计费，同时必须提供结构上不可误发的保证；它还要求拆分当前大型 production executor、删除旧 preview mode/CLI 并冻结稳定的调研报告 contract。

## 范围

### 范围内

* 抽取 production/debug 共用的 research-draft-content-gate core。
* 新建 `debug-online-research-preview` CLI/just recipe 和结构化 stdout report。
* 使用 in-memory runtime repository，保证 production DB、频率和发布历史不变。
* debug preflight 只要求 prompt、TwitterAPI.io 和 Codex runtime，不要求 X write credentials。
* 物理删除旧 `debug-online-post-preview`、production preview mode 和 draft preview ledger action。
* 为用户手动调 prompt 和外层 Codex 显式调 prompt 写清操作边界。

### 范围外

* 不自动修改 prompt；修改仍由用户或外层 Codex 的显式文件编辑完成。
* 不允许该命令接受 real-post 开关、X token、production DB 或 lock 参数。
* 不把真实在线 debug 加入默认测试、CI、Close Gate 或自动回归。
* 不在文档阶段实际运行 Codex、TwitterAPI.io 或其他在线服务。
