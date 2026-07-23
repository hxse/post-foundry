# 20260723A.003 Content Memory Removal

* Status: closed, Close Gate passed
* Parent task: 20260723A stateless autonomous editorial runtime
* Closed: 2026-07-23

## 任务概括

本任务彻底删除 PostFoundry 的内容 memory/reflection 层。SQLite ledger 只继续承载客观运行事实；草稿生成只显式接收 editorial prompt、本轮资料和最小近期发布记录，不接收 lessons、hints、topic memory、performance advice 或历史 trace summary。

## 任务级别

三星任务。它删除一个千行级核心模块及其公共类型，修改 LLM adapter、Codex prompt、production executor、运行 summary、tests、package/just 入口和历史数据解释边界。

## 范围

### 范围内

* 删除 `src/lib/memory/account-memory.ts` 和所有 account memory/reflection exports。
* 从 production draft generation 与 offline adapter contract 删除 memory 输入。
* 删除 memory 构建、progress、summary、AI run/event 写入和相关测试命令。
* 保留并明确命名最小 `RecentPublishedPost` operational history，只用于近期重复检测和选题避让。
* 保留 ledger 中发布、API audit、policy/action 和 readback 客观记录，但不再派生编辑建议。

### 范围外

* 不清除既有 SQLite 数据库中的历史 audit rows；新代码不再识别或生成 memory/reflection event。
* 不删除通用 ledger、readback、频率计数和近期发布事实。
* 不改变 Telegram/human-review 生产终态；由 `20260723A.004` 删除审批语义，并把 Telegram 收口为低频非阻塞通知。
* 不执行在线服务或真实发帖。
