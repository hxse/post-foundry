# Isolated Research Preview Spec

## 任务边界

本任务交付一个且只有一个正式在线调研预览入口：

```bash
just debug-online-research-preview --account <account_key>
```

它真实调用公开 X provider 和 Codex，属于显式在线、可能计费、用户当轮主动执行的 debug。它不得访问 X official API、production DB、production lock 或任何 notification/publishing dependency。旧 `debug-online-post-preview` 不保留 alias。

## 任务规范

### Shared research core

抽取与 provider 无关的：

```ts
type ResearchDraftInput = {
  account: AccountConfig;
  editorialPrompt: EditorialPrompt;
  publicXProvider: PublicXDataProvider;
  draftGenerator: ProductionDraftGenerator;
  repo: RuntimeRepository;
  recentPublishedPosts: RecentPublishedPost[];
  limits: ResearchLimits;
};

type ResearchDraftResult = {
  sourceCollection: PublicXSourceCollectionResult;
  topicSelection?: TopicRadarPackage;
  sourceContext?: SourceContextPackage;
  draft?: AiPostingDraft;
  contentGate: ResearchContentGateResult;
  usage: ResearchProviderUsage;
};
```

production 与 debug 都调用该 core。core 不接受 `autoPoster`、X access token、operation mode、production final action 或 account lock。source empty、topic unavailable 和 draft blocked 作为结构化 content gate 结果返回，由 production 映射为 skip，由 debug 原样展示。

### Debug preflight 与 args

允许参数：

* `--account`
* `--secrets-file`
* `--source-max-requests`
* `--source-per-query-limit`

不接受：

* `--db-file`
* `--lock-dir` 及 lock 参数
* session 参数
* one-time prompt
* `--allow-real-post`
* X token/publisher 参数

preflight 验证 account/profile/prompt、TwitterAPI.io credential、Codex CLI/version/login 和 source limits。它不要求 `real_posting_enabled=true`，也不解析 X official access token。

### 状态隔离

debug 打开 `:memory:` SQLite 并应用当前 migrations，仅用于让共享 core 在一次进程内记录 evidence/audit。它传入 `recentPublishedPosts: []`，不读取 production DB，因此报告专注当前 prompt 和资料，不把生产历史当隐藏输入。

debug 不创建 `data/post-foundry.sqlite`、lock file、Codex session file 或其他持久运行状态。CLI 退出后 in-memory trace 被丢弃。provider request count、Codex usage 和关键 stage 进入最终 report，供用户判断成本和结果。

### Report contract

stdout 最终只输出一个 pretty JSON object；progress 和错误写 stderr。report：

```ts
type ResearchPreviewReport = {
  kind: "research_preview_v1";
  accountKey: string;
  promptSha256: string;
  generatedAt: string;
  guarantees: {
    postingCapability: "absent";
    productionStateMutated: false;
    persistentCodexSession: false;
  };
  source: {
    queries: string[];
    requestUnits: number;
    materials: Array<{
      id: string;
      provider?: string;
      title?: string;
      sourceUrl?: string;
      summary: string;
      capturedAt: string;
      engagement?: SourceEngagementMetrics;
    }>;
  };
  topics: {
    candidates: TopicRadarCandidate[];
    selected?: CandidateTopic;
    selectionReason?: string;
  };
  draft?: {
    postText: string;
    evidenceIds: string[];
    verificationUrls: string[];
    internalNotes?: string;
  };
  contentGate: {
    status: "ready" | "blocked" | "empty";
    reasons: string[];
  };
  usage: {
    publicXRequestUnits: number;
    codexInputTokens?: number;
    codexOutputTokens?: number;
  };
};
```

report 不包含 secret、access token、完整 editorial prompt 或 provider raw body。候选 post text、source summary 和 URLs 是该 debug 的必要可见输出。

### 外层 Codex 调 prompt

外层 Codex 只有在用户当前明确要求执行在线 debug 时才能运行该命令。它可以：

1. 读取 report。
2. 对照 prompt contract 判断搜索、选题、事实和文风问题。
3. 用正常文件编辑修改对应 `secrets/prompts/*.md`。
4. 在用户授权范围内再次运行 preview。

它不得从 preview 自动进入 production、真实发帖、OAuth 或 X 页面验证，也不得让 debug CLI 自己修改 prompt。

### 旧 preview 退出

删除：

* `debug-online-post-preview`
* `src/cli/debug-online-post-preview.ts`
* `ProductionOperationMode`
* production executor `mode`
* `draft_preview` final action
* `recordDraftPreviewAction`
* `draft_preview_noop`
* debug preview 对 production DB、lock 和 final action 的依赖

## 示例

### 用户运行

```bash
just debug-online-research-preview --account zh-tech
```

stdout 摘要示意：

```json
{
  "kind": "research_preview_v1",
  "accountKey": "zh-tech",
  "guarantees": {
    "postingCapability": "absent",
    "productionStateMutated": false,
    "persistentCodexSession": false
  },
  "draft": {
    "postText": "候选新闻推送正文",
    "evidenceIds": ["source-1"],
    "verificationUrls": []
  },
  "contentGate": {
    "status": "ready",
    "reasons": []
  }
}
```

### 必须失败

```bash
just debug-online-research-preview --account zh-tech --db-file data/post-foundry.sqlite
just debug-online-research-preview --account zh-tech --allow-real-post
just debug-online-post-preview --account zh-tech
```

前两个在本地参数解析失败；第三个 recipe 不存在。失败前不得访问 provider。

## 测试

默认离线 fake tests 必须证明：

* production 与 debug 调用同一 research core，并对相同 fixture 产生相同 source/topic/draft/content gate。
* debug CLI module graph/constructor 不引用或构造 X publisher、X access token、production operation final action。
* fake X poster 不存在于 debug input type；不能靠传 noop poster 满足类型。
* debug 使用 `:memory:`，运行前后 production DB row counts、lock dir 和 filesystem session 均不变。
* debug preflight 不要求 X write credential/real-posting，仍要求 TwitterAPI.io 与 Codex。
* stdout report 符合 schema，stderr progress 不破坏 JSON，secret/prompt plaintext/raw body 被排除。
* source empty、topic unavailable、draft blocked 和 ready 均生成可读 report。
* 旧 preview command、CLI、mode、action 和 ledger event 被删除。
* focused tests、`just check`、`just test` 顺序通过且无 warning/error。

真实 debug 只在用户当轮明确要求时手动运行，不属于本 task 自动 Close Gate。
