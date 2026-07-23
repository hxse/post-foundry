# 20260723A.002 Stateless Codex Runtime

* Status: closed, Close Gate passed
* Parent task: 20260723A stateless autonomous editorial runtime
* Closed: 2026-07-23

## 任务概括

本任务把所有正式草稿生成收口为无状态 Codex CLI 调用：每次运行使用 `codex exec --ephemeral`，不恢复旧 thread，不保存 thread id，也不提供 session 目录、过期、reset 或兼容读取能力。

## 任务级别

三星任务。它破坏性修改 production/debug Codex invocation、公开 CLI 参数、本地数据目录、provider 类型、preflight、progress、tests、README 和运行语义；错误实现可能让 debug 历史悄悄污染真实生产。

## 范围

### 范围内

* 冻结 production/debug 共用的 stateless Codex invocation contract。
* 删除 session record、读写/reset/path/expiration helper 和 `resume` 分支。
* 删除所有 session CLI/just 参数、reset 命令、progress、测试和文档推荐。
* 保留 Codex CLI version/login preflight、read-only sandbox、non-X search、JSONL parse、output schema、usage 和 provider audit。
* 用离线 fake runner 证明每次 invocation 都不含任何历史 thread。

### 范围外

* 不删除 account memory；由 `20260723A.003` 承接。
* 不改变 production 发布策略；由 `20260723A.004` 承接。
* 不执行真实 Codex model call 或其他在线验证。
* 不自动删除用户现有 ignored `data/codex-sessions/` 文件；新源码不再发现、读取或写入它们。
