# 执行计划

## 阶段 1：先收窄 draft request

* 在 production draft generator 和 offline adapter 类型中删除 memory。
* 用 fake provider 捕获完整 stdin/request，证明旧 memory 字段没有旁路。
* 把近期发布记录改为明确的 `RecentPublishedPost`，锁定同账号、成功发布、倒序和 limit contract。

## 阶段 2：删除 memory/reflection 全链

* 从 production executor 删除 memory build、progress、summary 和参数。
* 从 Codex prompt builder、LLM adapter schema/sanitize/compact helper 删除 memory。
* 删除 memory module、focused tests、package script 和 just recipe。
* 删除只服务 reflection 的 AI run/event/evidence 写入逻辑。

### Legacy Kill List

* `src/lib/memory/`
* `AccountMemory*`
* `AccountReflection`
* `buildAccountMemory`
* `createAccountReflection`
* `recordAccountReflection`
* `DraftLlmMemoryContext`
* `compactMemory`
* `memoryTraceLimit`
* `production_operation.memory.*`
* `memory_trace_count`
* `account_memory_*`
* `nextRunHints` / `next_run_hints`
* `topicMemory` / `topic_memory`
* `lifetimeStats` / `lifetime_stats`
* `test-offline-account-memory`

本 task 内全部清零，不保留 feature flag、stub 或 deprecated export。

## 阶段 3：保留客观状态并验证

* 补 recent published posts 的 account-scope、排序、limit、空历史和跨账号负例。
* 保持发布频率、API audit、readback 和通用 ledger tests 通过。
* 同步 draft request/current docs，删除 account memory current spec。
* 顺序运行 focused draft/production/storage tests、`just check`、`just test`。
* 静态扫描源码、tests、justfile、package、README/current docs；旧历史 task 快照排除在删除范围外。

## 进入下一任务的条件

只有新 draft request 完全不接受 memory、模块和测试入口已经物理删除、近期历史边界清楚且 ledger 安全功能未回归，才能进入 `20260723A.004`。
