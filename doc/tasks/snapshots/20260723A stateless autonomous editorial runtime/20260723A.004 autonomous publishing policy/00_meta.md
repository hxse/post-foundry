# 20260723A.004 Autonomous Publishing Policy

## 任务概括

本任务把正式生产改成真正无人值守的 fail-closed 流程：配置不完整直接失败，资料或内容不满足条件就安全跳过，只有完全通过确定性 gate 的候选才自动发布。删除 Telegram 人工内容 gate、human review 状态和四路 policy，但保留一个独立、可选、低频的 Telegram 通知副作用，用于提醒运营者自行发布合格的带链接候选或处理少量可操作异常。

## 任务级别

三星任务。它改变真实发帖控制流、公开 policy 类型、profile/secrets schema、preflight、provider construction、SQLite schema/migration、CLI/debug、tests 和最终动作语义；错误实现可能误发真实内容或把失败静默当跳过。

## 范围

### 范围内

* 冻结 `publish` / `skip` / `failed` 的 production 结果与失败边界。
* 删除 `human_review`、`reject`、`defer`、route 和人工审批配置。
* 把旧 manual notification workflow 破坏性替换为 selective notification policy；保留通用 Telegram provider、可选 secrets 和人工 connectivity debug。
* 冻结通知 allowlist、候选/异常分类、去重、限流、best-effort 失败语义和最小审计字段。
* 删除 `human_reviews` runtime schema/repository/health，并用新 migration 明确移除旧表。
* 删除未实际控制生产的 `daily_min` 与 `cadence_hours`，保留 `daily_max`、`cooldown_minutes` 和 `real_posting_enabled`。
* 继续保证 X official 只写、TwitterAPI.io 只读与读回验证。

### 范围外

* 不建立人工审批渠道、通知队列、回调、按钮、人工处理状态或 failure dashboard。
* 不把 Telegram 变成逐条错误转发器；普通 skip、单次瞬时异常和 notifier 自身错误不得通知。
* 不实现“每轮必须发帖”、自动重试到成功或绕过 gate。
* 不实现新的在线调研 preview；由 `20260723A.005` 承接。
* 不执行真实 API、Telegram、Codex 或发帖验证。
