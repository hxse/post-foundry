# Stateless Autonomous Editorial Runtime Spec

## 任务边界

本 root task 冻结最终 milestone contract，不直接承载实现。最终交付必须同时满足：

* 账号 prompt 是唯一编辑状态。
* 每次 production 和 debug 草稿调用都是跨运行无状态的 Codex 调用。
* production 不存在人工内容审批终态，只能发布或跳过。
* Telegram 只保留为低频、单向、非阻塞通知副作用，不构成人工审批、待办或恢复运行机制。
* debug preview 与真实生产调研、选题、草稿和 gate 同源，但结构上不具备发帖能力。
* 内容 memory、reflection、Codex session、once-only prompt、Telegram 人工内容 gate、处理状态及其旧代码和测试全部退出。
* 最小运行状态继续支持近期去重、频率限制、API 审计和发布读回，但不得注入为模型经验。

停止线是六个子任务全部通过各自 Gate，Legacy Kill List 清零，current docs 与最终源码一致，默认离线 Gate 无 warning/error。非 X 新数据源扩展、自动互动、自动修改 prompt 和效果优化算法不属于本 milestone。

## 任务规范

### 核心术语

* **编辑状态**：决定账号选题、语气、事实标准和成稿形态的内容规则。唯一载体是账号 prompt。
* **运行状态**：已发布文本及 hash、tweet id、发布时间、频率计数、API audit、trace、provider 结果和读回指标等客观事实。
* **无状态草稿运行**：当前 Codex 调用不恢复任何旧 thread，也不把 thread id 保存给下次运行。
* **自动发布**：候选同时通过 draft gate、证据约束和发布策略后，经 X 官方 API 发布。
* **安全跳过**：任何不满足发布条件的运行在写明结构化原因后结束，不创建人工内容队列。
* **选择性通知**：主流程已经得到 `skip` 或 `failed` 后，对明确 allowlist 中的高价值人工发帖候选或可操作异常尝试一次 best-effort Telegram 通知；通知结果不改变主流程终态。
* **调研预览**：显式在线、可能计费、永不发帖的单次调研和草稿输出。

### 最终生产主链

```text
account profile + editorial prompt
  -> local preflight
  -> public X source collection
  -> topic selection and non-X verification
  -> current-run source context
  -> ephemeral Codex draft
  -> deterministic draft/evidence/policy gates
  -> publish | skip
  -> optional selective Telegram notification
  -> public-provider readback when published
  -> operational audit only
```

Codex 输入可以包含近期已发布正文，用于本轮重复检测和选题避让；不得包含从历史 ledger 派生的 lessons、next-run hints、topic memory、performance advice、reflection 或旧模型对话。production 不得自动修改 prompt。

### 最终 CLI

正式保留：

* `just prod-online-run-once --account <account_key>`
* `just prod-online-run-loop --account <account_key>`
* `just debug-online-research-preview --account <account_key>`
* `just debug-online-telegram [--send --message <自然通知文案>]`

同时保留 Telegram connectivity 的显式人工 debug 入口，但它不进入默认测试或生产自动调用。旧 session 参数、session reset 命令、once-only prompt 参数和旧 post preview 命令不提供兼容 alias。调用旧入口必须直接失败。

### 发布与跳过语义

自动发布候选必须是自然 plain text、满足自动发帖长度、无 URL、引用已知 evidence、未命中近期重复或禁词，并通过账号启用、真实发帖开关、每日上限和 cooldown 检查。带链接、超长、格式化、证据不足、重复或风格 gate 失败都返回 `skip`，不得进入人工审批或待办。

只有“正文包含经本轮 evidence 核验的链接，且移除自动发布资格之外已经通过全部事实、风格、长度、重复和安全 gate”的候选可以附带 `manual_publish_candidate` 通知意图。程序发送通知后仍立即结束为 `skip`；不等待回复、不记录人工决定、不重试发帖。普通 skip 不通知。

provider、Codex、解析或 X API 失败属于运行失败；它们与正常 `skip` 必须在 CLI 退出码和 ledger 中可区分。发布失败不得伪装成已跳过，读回暂未索引则记录 provider 延迟，不得访问 `x.com`。

### 低频 Telegram 通知

通知配置是可选运行配置，缺失或发送失败不得阻断自动发帖、改变 `skip`/`failed` 结果或产生递归告警。允许通知的事件只有：

* `manual_publish_candidate`：带一个已核验链接，且除自动 URL 限制外已经完全合格的成稿。
* `operator_incident`：需要运营者行动的鉴权失效、生产循环终止，或同一 provider/Codex 错误连续出现达到阈值。

无题材、证据不足、普通风格失败、重复、超长、daily max、cooldown、单次网络超时、单次解析失败和 Telegram 自身失败均不通知。人工候选按账号和候选 fingerprint 去重并限制每日数量；异常按 incident fingerprint 抑制重复。ledger 只记录通知类型、fingerprint、发送时间和 delivery status，不保存“待处理”“已批准”或人工发布结果。

### Prompt contract

账号 prompt 必须是完整、自包含的编辑真值，至少包含账号范围、来源优先级、选题标准、事实与不确定性规则、新闻推送写作规则、禁用表达、输出约束、正例和反例改写。最终示例 corpus 至少包含 12 条覆盖不同新闻类型的正例，以及 6 组不合格示例与合格改写。

“稳定”指选题标准、事实密度、语气、格式和失败边界稳定，不要求逐字一致。prompt 不得要求模型强行制造感慨、反直觉结论或固定转折模板。

### 数据和审计边界

保留的运行状态不得使用 `memory`、`reflection`、`lesson` 等编辑语义命名。草稿生成器只能获得本轮资料、prompt 和明确标为 duplicate-avoidance 的近期发布记录。API audit、trace 和 readback 继续按账号隔离。

## 示例

### 自动生产

```bash
just prod-online-run-once --account zh-tech
```

合格候选会自动发布；资料不足或 candidate 不合格时输出类似：

```text
outcome=skipped
final_action=content_skipped
skip_reason=insufficient_evidence
```

### 调研预览

```bash
just debug-online-research-preview --account zh-tech
```

输出必须包含搜索词、候选主题、关键 evidence、入选理由、候选 post text 和 gate 结果，并明确包含：

```text
posting_capability=absent
production_state_mutated=false
```

### 必须失败的旧入口

```bash
just local-codex-reset-session --account zh-tech
just prod-online-run-once --account zh-tech --codex-session-max-age-hours 72
just prod-online-run-once --account zh-tech --one-time-prompt "临时方向"
just debug-online-post-preview --account zh-tech
```

这些入口在 milestone 完成后必须不存在，而不是输出 deprecation warning 后继续工作。

## 测试

每个子任务只运行离线 fake provider / fake Codex 验证。milestone Close Gate 至少证明：

* production 和 debug invocation 都不含 `resume`、thread id、session store 或跨运行历史。
* 草稿请求中不存在 account memory/reflection/lessons/next-run hints。
* 符合条件的 candidate 唯一进入 X official 发布分支。
* 链接、长帖、格式错误、重复和证据不足均安全跳过；只有其余 gate 全部通过的已核验单链接候选可以调用一次 Telegram sender。
* 普通 skip、瞬时异常和重复 notification fingerprint 不调用 Telegram；通知缺失或失败不改变主流程结果。
* `human_review`、`telegram_human_gate`、人工队列、批准回调和处理状态均不存在。
* debug preview 在类型、依赖构造和测试 spy 三层证明无法创建 X post。
* 旧 CLI、旧参数、旧 secrets 字段、旧模块 import 和旧术语在默认检查或 focused test 中失败。
* prompt corpus 的结构、示例数量、禁用表达和输出 contract 有离线结构测试。
* `just check` 与 `just test` 全量通过，warning 和 error 均为零。

真实 Codex、TwitterAPI.io、X official API、OAuth、读回和任何在线命令不进入自动 Close Gate；只有用户当轮明确要求时才能手动运行。
