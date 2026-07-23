# Content Memory Removal Spec

## 任务边界

本任务完成后，当前源码、公开类型、运行主链、tests、package scripts、justfile、README/current docs 中不得存在 account memory、reflection、lessons、next-run hints、topic memory、lifetime stats 或 performance advice 注入。不得保留 disabled module、feature flag、兼容类型或空 memory object。

SQLite 中历史 `ai_runs` / `audit_events` 可能包含旧版本生成的 memory/reflection rows。新代码不删除用户审计历史，也不 special-case 迁移这些 row；它们只是通用历史记录，不会被读取为当前草稿上下文。历史 task 快照不回改。

## 任务规范

### 删除的模块与 contract

完整删除：

* `src/lib/memory/account-memory.ts`
* `AccountMemorySnapshot`
* `AccountReflection`
* `buildAccountMemory`
* `createAccountReflection`
* `recordAccountReflection`
* `DraftLlmMemoryContext` 与 compact-memory helper
* draft generator input 的 `memory`
* production executor 的 `memoryTraceLimit`
* `production_operation.memory.*` progress
* `memory_trace_count` summary
* `account_memory_reflection` AI run 和 `account_memory_reflected` event 写入
* account-memory focused test script/just recipe

删除必须贯穿 offline LLM adapter 和 production Codex provider，不能只从 production executor 断开。

### 最小 operational history

保留的历史输入统一命名为 `RecentPublishedPost`：

```ts
type RecentPublishedPost = {
  id: string;
  text: string;
  publishedAt: string;
};
```

它只能来自同一 `account_uuid` 已成功发布的 action/draft 事实，按 `publishedAt` 倒序并受明确 limit 限制。不得包含：

* policy outcome 统计
* gate/reject 原因
* performance/readback metrics
* prompt hash 历史集合
* trace event types
* lessons、hints 或自由文本建议

topic selection、source context 和 draft duplicate gate 可以读取该列表；Codex 只把它理解为“近期已发布内容，避免语义重复”，不能作为效果学习资料。

### Draft request

生产草稿输入最终只包括：

* 本轮 `EditorialPrompt`
* selected topic
* current evidence materials
* `RecentPublishedPost[]`
* deterministic guardrails
* requested timestamp

不提供可选 `memory` 字段。调用方传入额外 memory 属性必须在 TypeScript/schema 层失败，不能被 passthrough 或忽略。

### Readback 与 ledger

TwitterAPI.io readback 继续记录 tweet id、文本匹配、采集时间和公开 metrics，用于审计和人工观察。production 不读取 metrics 决定下轮选题或写法。通用 repository list APIs 可以保留，因为其他审计与 UI 仍使用；不得保留只为 memory 聚合服务的 repository facade。

### 失败语义

没有近期发布记录是正常空输入，不得伪造“需要更多历史”的 hint。历史 ledger row 缺失、损坏或来自旧版本时，只影响相应运行事实解析；draft 主链不得尝试构建 account memory，也不得因不存在 reflection 而失败。

## 示例

### 新 draft request

```ts
await generator.generateDraft({
  editorialPrompt,
  inputPackage: {
    topic: selectedTopic,
    materials,
    recentPublishedPosts: [
      {
        id: "tweet-123",
        text: "上一条已发布内容",
        publishedAt: "2026-07-22T08:00:00.000Z"
      }
    ]
  },
  requestedAt
});
```

允许 Codex 获得的提示语义只能是：

```text
以下是本账号近期已发布内容，仅用于避免主题和表达重复。
```

### 必须在类型或 schema 层失败

```ts
await generator.generateDraft({
  editorialPrompt,
  inputPackage,
  memory: {
    nextRunHints: ["repeat high-performing format"]
  }
});
```

### 空历史

新账号传入 `recentPublishedPosts: []`，继续完成本轮调研与草稿，不生成或记录任何默认 lesson。

## 测试

离线验证必须覆盖：

* account memory/reflection 源文件、exports、package script、just recipe 和 focused test 文件被删除。
* offline LLM adapter、production generator 和 executor 类型均不接受 memory。
* Codex stdin 不含 `memory`、`outcome_counts`、`lifetime_stats`、`topic_memory`、`recent_trace_hints` 或 `next_run_hints`。
* recent published posts 只来自同账号成功发布记录，并受排序/limit/account scope 约束。
* readback metrics 仍可写入和查询 ledger，但不会出现在下一次 draft request。
* 空发布历史正常运行，跨账号记录无法进入 request。
* 旧 memory property 通过 type/schema negative fixture 失败。
* 静态扫描只允许历史 task 快照和本 task Legacy Kill List 出现旧 memory/reflection 术语。
* focused tests、`just check`、`just test` 顺序通过且无 warning/error。

不运行真实 Codex、TwitterAPI.io、X API 或 production。
