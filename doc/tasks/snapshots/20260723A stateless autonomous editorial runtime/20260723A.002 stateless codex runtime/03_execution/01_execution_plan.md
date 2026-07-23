# 执行计划

## 阶段 1：先冻结无状态 invocation

* 修改 fake runner contract，先用测试锁定 `--ephemeral`、无 `resume`、无 thread 输出。
* 简化 JSONL parser，只返回 final message 和 usage。
* 保持 read-only/search/output-schema/error contract 不变。

## 阶段 2：删除 session 实现与调用面

* 从 provider options、constructor 和 generator 主链删除 session 分支。
* 删除 session store 类型、读写、reset、path、age 和 sanitize helpers。
* 从 once/loop args、CLI construction 和 justfile 删除 session 参数。
* 删除 reset CLI 文件和仅服务 session 的测试。

### Legacy Kill List

* `CodexSessionRecord`
* `sessionDir` / `codexSessionDir`
* `sessionMaxAgeHours` / `codexSessionMaxAgeHours`
* `resetSession`
* `readCodexSession` / `writeCodexSession` / `resetCodexSession`
* `codexSessionFilePath`
* `codex_session_*`
* `local-codex-reset-session`
* Codex `resume`
* `codex_session.new/reuse/reset/updated` progress

本 task Close Gate 前以上源码、测试、CLI 和 current docs 痕迹必须清零。历史 task 快照不回改，用户现有 ignored session 文件不由程序删除。

## 阶段 3：验证和文档

* focused tests 先覆盖 invocation、args parser、preflight 和 no-filesystem-side-effect。
* 同步 Codex runtime current spec；README/AGENTS 的最终整体措辞由 `.006` 复核，但旧可运行命令和参数必须在本 task 即时删除。
* 顺序运行 focused tests、`just check`、`just test`。
* 静态扫描 session/thread/resume 旧词，逐项区分 Codex 原始 JSONL fixture 中不可避免的 `thread.started` 与禁止的 PostFoundry session lifecycle。

## 进入下一任务的条件

每次草稿生成都已被证明为全新 ephemeral invocation，旧 CLI 无法调用，PostFoundry 不再读写 session metadata 后，才能进入 `20260723A.003`。
