# 执行计划

## 阶段 1：抽取共享 research core

* 从 production executor 提取 source、topic、source context、draft 和 content gate。
* shared core 的输入类型不包含 final action、publisher、operation mode 或 lock。
* 用现有 fake provider fixtures 对比抽取前后 production 内容结果。

## 阶段 2：建立隔离 debug CLI

* 新建 focused args parser、debug preflight 和 in-memory repository。
* 构造 TwitterAPI.io adapter 与 ephemeral Codex generator，不解析 X credentials。
* 将 stable JSON report 写 stdout，progress/error 写 stderr。
* 添加结构测试，保证 publisher module 不进入 debug dependency graph。

## 阶段 3：删除旧 preview

删除旧 CLI/just recipe、production preview mode、preview final action、ledger event、summary 字段和测试 fixture。

### Legacy Kill List

* `debug-online-post-preview`
* `debug-online-post-preview.ts`
* `ProductionOperationMode`
* `mode: "preview"`
* `draft_preview`
* `draft_preview_noop`
* `recordDraftPreviewAction`
* `debug_draft_preview_created`
* preview 对 `--db-file`、lock、X poster 或 production executor 的依赖

本 task Close Gate 前清零，不保留 alias 或 hidden compatibility flag。

## 阶段 4：验证与使用文档

* focused offline tests 覆盖 shared core parity、no publisher、in-memory isolation、report schema 和 secret redaction。
* 同步 debug current spec/guide 与 justfile 注释，明确该命令真实在线且可能计费。
* 顺序运行 focused tests、`just check`、`just test`。
* 不自主执行真实 preview；若用户另行明确要求，手动结果只能作为在线残余风险补充，不能替代离线 Gate。

## 进入下一任务的条件

只有 debug no-post 已由类型、依赖构造、filesystem/DB 检查和 fake spy 共同证明，旧 preview 全部退出，才能进入 `20260723A.006`。
