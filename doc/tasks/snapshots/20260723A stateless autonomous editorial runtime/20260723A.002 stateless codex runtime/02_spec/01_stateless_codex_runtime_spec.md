# Stateless Codex Runtime Spec

## 任务边界

本任务完成时，正式源码、CLI、justfile、tests、README/current docs 中不得存在 PostFoundry 管理的 Codex thread/session 概念。所有草稿调用都必须从本轮完整 request 开始，并在进程退出后不留下可供下轮恢复的 PostFoundry session metadata。

account memory 仍可能作为显式 request 字段存在到 `20260723A.003`，这是下一任务的删除范围；本任务只保证 Codex 自身没有跨调用隐藏历史。不得为了过渡保留 no-op session 参数、deprecated reset command 或旧 JSON reader。

## 任务规范

### 唯一 invocation

新草稿调用使用等价于以下参数：

```text
codex
  --ask-for-approval never
  --search
  exec
  --ephemeral
  --sandbox read-only
  --json
  --output-schema <temporary-schema-path>
  -
```

若显式关闭 web search，可追加当前 Codex CLI 支持的 disabled config，但不能改变 ephemeral、read-only、approval never、JSONL 和 output schema 不变量。可选 model override 保留。

参数数组不得包含 `resume`、thread id、session path 或从历史 invocation 派生的任何值。JSONL 中即使返回 `thread.started.thread_id`，parser 也不得把它暴露给 production result、progress、ledger 或本地文件。

### Generator contract

`CodexCliDraftGeneratorOptions` 只保留 command、cwd、model、enableSearch、timeout、runner、clock/progress 等当次调用配置。以下字段退出：

* `sessionDir`
* `sessionMaxAgeHours`
* `resetSession`

以下类型和函数退出：

* `CodexSessionRecord`
* `readCodexSession`
* `writeCodexSession`
* `resetCodexSession`
* `codexSessionFilePath`
* session expiration/sanitize/filename helpers

generator 不执行任何 `data/` 目录读写。临时 output schema 继续在系统临时目录中创建并在当次调用结束后删除。

### CLI 与 justfile

once、loop 和 debug 删除：

* `--codex-session-dir`
* `--codex-session-max-age-hours`

删除 `src/cli/reset-codex-session.ts` 与 `just local-codex-reset-session`。旧参数必须在本地 parser 阶段失败；旧 recipe 必须不存在。

`just local-codex-version`、`just local-codex-login`、`just local-codex-status` 和显式在线 smoke 可以继续存在，因为它们验证当前容器的 Codex 安装/认证，不是 session lifecycle。

### 审计和 progress

API audit 继续记录 provider、model、provider response fingerprint 和 token usage，但不记录 thread id。progress 可以说明 `mode=ephemeral`，不得输出 `session=new/reuse/reset/updated`。

### 失败语义

Codex executable 缺失、未登录、超时、非零退出、JSONL/schema drift 和结构化 draft 解析失败保持明确 provider/stage 错误。session 文件损坏、account key 不匹配、session age 非法等错误类别全部退出，因为新代码不访问 session 文件。

## 示例

### Fake runner 捕获

```ts
const calls: CodexExecInvocation[] = [];
const generator = new CodexCliDraftGenerator({
  runner: async (invocation) => {
    calls.push(invocation);
    return fakeSuccessfulCodexJsonl();
  }
});

await generator.generateDraft(firstInput);
await generator.generateDraft(secondInput);

expect(calls).toHaveLength(2);
expect(calls.every((call) => call.args.includes("--ephemeral"))).toBe(true);
expect(calls.every((call) => !call.args.includes("resume"))).toBe(true);
```

### 必须失败的旧调用

```bash
just prod-online-run-once --account zh-tech --codex-session-dir data/codex-sessions
just prod-online-run-loop --account zh-tech --codex-session-max-age-hours 72
just local-codex-reset-session --account zh-tech
```

前两个在本地参数解析失败；第三个 recipe 不存在。任何失败都不得打开 runtime DB 或调用外部 provider。

## 测试

离线测试必须证明：

* new/second/concurrent account invocation 均使用 `--ephemeral`，且 args 不含 `resume` 或历史 thread id。
* parser 忽略 JSONL thread id，只消费 final agent message 和 usage。
* generator 不读写 session 目录，测试不再创建 session fixture。
* once、loop、未来 debug preview 都不接受 session 参数。
* reset CLI、recipe、exports、progress event 和 README 推荐全部删除。
* 缺 executable、timeout、非零退出和 JSON/schema drift 仍按原 provider 边界失败。
* 静态搜索只允许历史 task 快照和本 task Legacy Kill List 出现旧 session 术语。
* focused fake-runner tests、`just check`、`just test` 顺序通过且无 warning/error。

本 task 不运行真实 Codex、production 或其他在线命令。
