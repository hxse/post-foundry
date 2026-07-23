# 20260723A.001 Prompt-Only Editorial Context

* Status: closed, Close Gate passed
* Parent task: 20260723A stateless autonomous editorial runtime
* Closed: 2026-07-23

## 任务概括

本任务把账号 Markdown prompt 冻结为唯一编辑状态：账号方向、搜索种子、来源优先级、选题标准、事实规则、写作规则和参考示例都从该文件显式加载。删除 `--one-time-prompt` 以及运行时拼接临时自然语言的全部入口，不保留 alias、ignore 或兼容解析。

## 任务级别

三星任务。它改变 production/debug CLI、账号 prompt 文件 contract、搜索词派生、草稿请求输入、审计 hash、测试和用户维护方式，并破坏性删除已公开的一次性 prompt 参数。

## 范围

### 范围内

* 定义自包含 editorial prompt 的必需章节和公开 X 搜索种子语法。
* 保持 prompt plaintext 只从本地 ignored secrets 路径加载，ledger 只记录 hash 和允许的路径元数据。
* 删除 once-only prompt 参数、组合逻辑、hash 字段、文档和测试。
* 提供 prompt 结构的离线校验与正反例。
* 为 `20260723A.006` 的新闻推送示例 corpus 冻结数量和位置 contract。

### 范围外

* 本任务不删除 Codex session；由 `20260723A.002` 承接。
* 本任务不删除 account memory/reflection；由 `20260723A.003` 承接。
* 本任务不重写最终新闻推送示例正文；由 `20260723A.006` 承接。
* 本任务不执行在线调研、真实 Codex 或发帖。
