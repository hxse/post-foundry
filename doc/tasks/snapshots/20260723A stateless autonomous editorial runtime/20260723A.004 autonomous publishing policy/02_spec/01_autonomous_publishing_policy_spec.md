# Autonomous Publishing Policy Spec

## 任务边界

本任务完成后，production 内容决策只有 `publish` 或 `skip`；不可恢复的配置/provider/解析/发布异常是 runner `failed`，不属于内容 decision。Telegram 是内容终态确定之后的可选、低频、best-effort 副作用。源码、schema、tests、justfile、README/current docs 中不得保留 human review、reject/defer route、人工处理状态或审批兼容层。

本任务允许历史 task 快照记录旧语义；既有数据库通过新 migration 删除 `human_reviews` 表。migration 必须显式说明破坏性数据退出，不修改已发布 migration 的内容或 id。

## 任务规范

### Preflight

production 在打开 runtime DB 和调用在线 provider 前必须验证：

* account 存在且 enabled
* public X source enabled 且 request cap 有效
* editorial prompt 完整
* Codex CLI installed/logged in
* TwitterAPI.io key 可用
* `posting.real_posting_enabled=true`
* X official access token 可用

缺任一项返回明确 preflight failure。Telegram credentials 不属于 production 成功运行的必要条件：未配置、部分配置或连接失败只让 notifier 变为 unavailable，不得阻止内容主链。`debug-online-telegram` 仍是显式、人工、可能在线的 connectivity 命令。research preview 的 preflight 不要求 Telegram、real posting 或 X access token。

### Posting profile

最终 profile：

```json
{
  "posting": {
    "daily_max": 4,
    "cooldown_minutes": 90,
    "real_posting_enabled": true
  },
  "source": {
    "max_requests_per_run": 30
  },
  "notifications": {
    "telegram": {
      "enabled": true,
      "manual_candidate_daily_max": 2,
      "dedupe_hours": 24,
      "transient_failure_threshold": 3
    }
  }
}
```

删除 `cadence_hours`、`daily_min`、`require_approval`。旧字段因 strict schema 直接失败，不做迁移读取。loop 间隔继续由 loop CLI/部署配置承担；系统不承诺每日最低发帖数。notification 配置是客观运行策略，不是编辑 prompt 或人工审批开关；`notifications.telegram` 缺失或 `enabled=false` 表示完全禁用通知，但不能禁用 production。

### Autonomous decision

```ts
type AutonomousPublishingDecision =
  | {
      outcome: "publish";
      candidateId: string;
      evaluatedAt: string;
    }
  | {
      outcome: "skip";
      candidateId?: string;
      reason: AutonomousSkipReason;
      stage: "source" | "topic" | "draft" | "policy";
      evaluatedAt: string;
    };
```

`AutonomousSkipReason` 至少覆盖：

* `no_source_materials`
* `no_eligible_topic`
* `insufficient_evidence`
* `invalid_post_text`
* `manual_publish_recommended`
* `post_contains_unverified_url`
* `post_too_long`
* `recent_duplicate`
* `daily_max_reached`
* `cooldown_active`

正常 skip 的 runner outcome 是 `skipped`，final action 统一为 `production_skip`，ledger 记录 stage/reason。不得创建 human review row、人工待办或等待状态。

通知意图是独立类型，不能加入 `AutonomousPublishingDecision.outcome`：

```ts
type SelectiveNotificationIntent =
  | {
      kind: "manual_publish_candidate";
      accountKey: string;
      candidateId: string;
      fingerprint: string;
      postText: string;
      verifiedUrl: string;
      reason: "contains_verified_url";
    }
  | {
      kind: "operator_incident";
      accountKey: string;
      fingerprint: string;
      incident:
        | "provider_auth_invalid"
        | "production_loop_terminated"
        | "persistent_provider_failure";
      summary: string;
    };
```

### Publish gate

只有同时满足以下条件才输出 `publish`：

* source/topic/draft 均成功
* post text 是自然 plain text，非空且不超过 X 自动短帖限制
* post text 本身不包含 URL
* evidence ids 全部来自本轮已知 materials
* 没有 debug/test/task/PostFoundry 标记、格式化报告、禁词或近期重复
* daily max 未达到且 cooldown 已结束

draft 的 `verification_urls` 是本轮来源元数据。默认成稿不拼 URL；若正文明确保留一个 URL，则该 URL 必须逐字存在于 `verification_urls`，正文除 URL 条件外还必须通过全部 publish gate，才可得到 `manual_publish_recommended` 和 `manual_publish_candidate`。未知 URL、多个 URL、短链或其余 gate 失败一律普通 skip，不通知。模型 output 中含混的 `urls` 字段退出，改为语义明确的 `verification_urls`。

### Failed

网络错误、provider unauthorized/rate limit（无法形成允许的部分 source collection 时）、Codex 非零退出/schema drift、ledger transaction error 和 X create-post error 返回 `failed`。发布成功后的 TwitterAPI.io readback `not_found` 或 `failed` 仍按发布已成功处理，并把 provider 延迟/失败记录在 readback，不得把已发布 action 改写为失败或重发。

### 选择性 Telegram 通知

保留：

* 通用 `TelegramNotifier` 与 Telegram 文本安全策略
* Telegram secrets 和 optional credential resolver
* 手动 `debug-online-telegram` CLI/just recipe
* fake sender 离线测试

旧 `manual-notification` workflow 必须由新的 selective notification module 直接取代，不保留 wrapper 或兼容导出。新 module 只能消费 `SelectiveNotificationIntent`，并执行以下规则：

* `manual_publish_candidate` 必须已经通过除“自动正文不得含 URL”外的所有 gate。
* 相同 account + candidate fingerprint 在 `dedupe_hours` 内最多通知一次。
* 每账号滚动 24 小时最多发送 `manual_candidate_daily_max` 条人工发帖候选。
* 鉴权失效和 production loop 终止属于立即可操作 incident，同一 fingerprint 在 `dedupe_hours` 内只通知一次。
* 普通 provider/Codex 瞬时错误只有同一 fingerprint 连续达到 `transient_failure_threshold` 才转成 `persistent_provider_failure`，之后按去重窗口只通知一次。
* 不发送 recovery、daily summary、普通 skip 或每次 retry 消息。
* Telegram 未配置、被限流或发送失败只记录 `not_configured`、`suppressed` 或 `failed` delivery status，不改变 content decision、runner outcome 或退出码。
* notifier 自身失败不得再生成 notification intent。

通知正文只包含账号、简短原因、候选正文与已核验链接，或 incident code 与一段可操作摘要。禁止审批按钮、“待处理”措辞、堆栈全文、完整 source dump 和高频进度消息。

ledger 可以复用 generic action/audit 存储记录 event kind、fingerprint、attempted_at、delivery status 和 provider message id，用于去重与审计；不得记录 approved/rejected/pending、人工回复、人工是否发帖或人工发布 tweet id。

删除：

* policy `human_review`/route/requiresHumanReview
* repository human review types/methods
* runtime schema/health 的 `human_reviews`
* 旧 manual notification planner/delivery 类型和以 human-review 为 oracle 的测试
* production 对 Telegram credentials 的强制 preflight
* `links_route_to_human_review_downstream` 等旧 schema/术语

新增 migration 在既有 migration 之后执行 `DROP TABLE IF EXISTS human_reviews`。Drizzle/runtime schema 不再声明该表。

## 示例

### 发布

```text
source=ready
draft_gate=ready
policy=publish
final_action=x_official_auto_post
outcome=completed
```

### 带链接人工发帖候选

候选正文包含一个来自本轮 `verification_urls` 的 URL，并通过其余全部 gate：

```text
policy=skip
skip_stage=policy
skip_reason=manual_publish_recommended
final_action=production_skip
outcome=skipped
notification_intent=manual_publish_candidate
notification_delivery=sent
```

即使 Telegram 未配置或发送失败，前三行主结果也不变。程序不会等待用户回复，也不会写 human review row。

通知示例：

```text
人工发帖候选 · zh-tech
原因：正文包含已核验来源链接，自动 API 已跳过
正文：AtlasDB 发布了迁移说明，旧存储格式用户需要先生成快照。https://example.invalid/atlasdb-migration
```

### 不值得通知的正常跳过

```text
policy=skip
skip_reason=cooldown_active
notification_intent=none
outcome=skipped
```

资料不足、重复、超长、普通格式错误和未知 URL 同样不得调用 Telegram。

### 系统失败

X official create post 返回 401：

```text
outcome=failed
provider=x_official
stage=create_post
```

它不能记录成 `production_skip`，也不能自动重试发布。

### 必须失败的旧配置

```json
{
  "posting": {
    "daily_max": 4,
    "cooldown_minutes": 90,
    "real_posting_enabled": true,
    "require_approval": false
  }
}
```

strict profile parser 必须报告 unknown key。

## 测试

离线测试必须覆盖：

* preflight 不再要求 Telegram，production 仍严格要求 X write credentials，research debug 不要求。
* Telegram 配置缺失、部分配置和 fake sender 失败均不阻断 production，也不改写主 outcome。
* profile 的 notification absent/disabled/enabled 正例，以及 `cadence_hours`、`daily_min`、`require_approval` 旧字段负例。
* 每个 skip reason 都不调用 X poster；只有 `manual_publish_recommended` 且满足全部前置 gate 时可产生通知意图。
* 只有 publish branch 调用 X poster，且恰好一次。
* provider/parse/ledger/X errors 是 failed，不被正常 skip 掩盖。
* 已核验单 URL、未知 URL、多个 URL、短链、超长和其他 gate 失败的通知分流正确。
* manual candidate 24 小时去重、每账号每日上限、incident 去重和连续失败阈值。
* cooldown/daily max/no topic/duplicate/单次 provider error/Telegram failure 调用 notification sender 零次或不递归。
* readback not_found/failed 不触发重发。
* migration 从已有 `0002` 数据库删除 `human_reviews`，新数据库最终也不存在该表。
* `TelegramNotifier`、optional secrets、connectivity debug 和 fake tests 被保留；旧 manual notification workflow 与 human-review imports 被物理删除。
* human_review/reject/defer/route/requiresHumanReview 旧 contract 不再通过 type/schema tests。
* focused policy/production/storage tests、`just check`、`just test` 顺序通过且无 warning/error。

不运行 Telegram、真实 X、TwitterAPI.io、Codex 或 production。
