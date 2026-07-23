# News Bulletin Prompt and Milestone Cleanup Spec

## 任务边界

本任务完成最终 prompt corpus、current docs 和 whole-repo breaking cleanup。它不是继续扩功能的兜底 task；停止线是：

* prompt 满足已冻结结构、示例数量和新闻推送编辑 contract。
* `20260723A.001` 至 `.005` 的 Legacy Kill List 在当前源码/current docs 中全部清零。
* 无兼容 alias、parallel module、deprecated field、disabled old code 或旧测试 oracle。
* 文档、CLI、secrets、源码和 tests 使用同一最终术语。
* focused/full offline Gate、AI post-review、Current Docs Gate 与 Breaking Close Gate 完成。

真实在线文案质量试跑不是自动 Close Gate 条件；未运行时必须明确残余风险。

## 任务规范

### 新闻推送目标

成稿应像可靠编辑给技术从业者推送一条值得知道的更新：

* 先说清主体和发生了什么，优先给版本、数字、价格、时间、兼容性或范围等事实锚点。
* 再说明相对过去的变化、影响对象、使用门槛或重要限制。
* 判断必须能从 evidence 推出，可以明确但要克制；没有必要时不强行加入观点。
* 事实与判断不能混成未经证实的肯定句。
* 资料不足、只有传闻、没有明确变化或与近期内容重复时，应该 skip。

默认是 2–4 个自然句子和一个核心事件，不使用标题、Markdown、列表、hashtag 或 emoji。自动发布正例不含 URL；只有原始链接本身具有发布价值、URL 来自本轮 evidence 且正文其余条件完全合格时，才允许保留一个 URL，并明确成为人工发帖候选。必要英文术语、项目名、公司名、版本号和单位自然保留。长度以发布 gate 为硬上限，不用堆背景填满字符。

### 禁止文风

prompt 与 gate 共同禁止：

* 没有主体和事实的感慨。
* 为了显得有洞见强行使用“不是 X，而是 Y”。
* “真正值得关注的是”“这件事被低估了”“别只看”“远比想象中”等空泛转折。
* “重磅、颠覆、炸裂、史诗级、遥遥领先”等营销词。
* 咨询报告、政策解读、摘要标题、分点结论和抽象名词堆叠。
* 无 evidence 的因果、市场影响、公司动机或未来预测。
* 每条都使用同一开头、同一句数或同一种结尾。

这些短语不是简单全文黑名单；若事实语境确实需要“不是”或“值得关注”，仍应由整体风格 gate 判断。prompt 例子不得把它们当默认句式。

### 合格 corpus

`合格参考示例` 至少 12 条，以下六类每类至少 2 条：

1. 产品或模型发布
2. 开源项目/release/兼容性变化
3. 论文或 benchmark
4. 公司、定价或商业策略变化
5. 市场、算力或公开数据
6. 安全事件、限制条件或尚有不确定性的消息

每条包含：

* `输入事实`
* `合格输出`
* 可选 `编辑说明`，只解释该例独特取舍，不重复全局规则

示例必须在句式、长短、判断力度和结尾方式上有差异。教学事实使用虚构实体或明确历史静态材料，并在 corpus 顶部声明“示例事实不得作为本轮 evidence，不得复用专名、数字或句子”。

### 带链接人工候选 corpus

在 12 条自动发布正例之外，至少增加 2 条带链接人工候选。每条必须包含：

* `输入事实`
* `已核验 URL`
* `合格输出`
* `下游结果：skip / manual_publish_candidate`
* `编辑说明`

URL 使用 `.invalid` 教学域名或明确的历史静态官方链接，不得把示例 URL 当作本轮 evidence。示例必须让模型学会：链接只有在读者确实需要直接访问原始发布、迁移说明或安全公告时才保留；带链接不代表内容不合格，但永远不能进入自动 X API 发布分支。

### 不合格 corpus

至少 6 组，分别覆盖：

1. 空泛感慨
2. 强行反转
3. 营销夸张
4. 报告腔和抽象名词
5. 无证据推断
6. 固定模板重复

每组包含 `输入事实`、`不合格输出`、`问题`、`合格改写`。反例只能用于识别错误，prompt 必须明确禁止模仿不合格文本。

### 代表性例库

本 task 的规范性示例独立放在
[`02_representative_prompt_examples.md`](./02_representative_prompt_examples.md)。
该文件是本 spec 的组成部分，不是可选说明；实现和 Document Gate 必须同时审阅。

### Prompt 版本与调优

prompt plaintext 仍位于 ignored `secrets/prompts/*.md`。代码库提交 example prompt 和结构测试，不提交真实账号完整策略。runtime ledger 记录 prompt hash，不保存 plaintext。

用户调优流程：

```text
复制/维护真实 prompt
  -> 显式运行 debug-online-research-preview
  -> 审查 source/topic/evidence/draft/gate
  -> 用户或外层 Codex 编辑 prompt
  -> 再次显式 preview
  -> 满意后由无人值守 production 使用
```

生产不得自动写 prompt。debug 也不得写 prompt；外层 Codex 的文件编辑是用户明确委托的独立动作。

### Milestone current docs

最终至少提供：

* `doc/tasks/active_specs/` 下的 stateless editorial runtime、account prompt、autonomous publishing 和 research preview 当前规范；若合并为更少文件，必须保持边界可定位。
* 面向用户的 production runbook。
* 面向用户/外层 Codex 的 prompt tuning 与 no-post preview guide。
* README 的最短正确入口。
* 与最终设计一致并经人工完整审阅的 `AGENTS.md`。

current docs 只能写最终态，不介绍旧 session、memory、Telegram 审批链或 preview mode 的迁移历史；必须正面说明 selective Telegram notification 的 allowlist、低频限制和非阻塞语义。

### Whole-repo Legacy Kill List

最终当前源码和 current docs 中不得存在：

* once-only prompt 入口或 hash
* Codex session store/resume/reset/age/dir
* account memory/reflection/lessons/hints
* human review/telegram human gate/approval state/旧 manual notification workflow
* reject/defer/route 旧 policy
* old posting profile 字段
* old debug post preview/mode/action
* 感慨式 prompt 和旧推荐 CLI
* disabled implementation、compat parser、alias、fallback、dual-write 或仅为旧测试保留的 helper

`TelegramNotifier`、Telegram 文本安全策略、optional credentials 和 `debug-online-telegram` 是最终设计明确保留的通用基础设施，不属于 legacy。它们只能被新的 selective notification module 使用，不能保留旧 human-review wrapper 或无条件 preflight。

历史 task snapshots 允许保留原文；task index 必须用新 task 的单向 relation 表达取代关系。

## 示例

### 最终用户入口

```bash
just local-codex-status
just debug-online-telegram --send --message "一条自然、低调的连接测试通知"
just debug-online-research-preview --account zh-tech
just prod-online-run-once --account zh-tech
just prod-online-run-loop --account zh-tech
```

没有 session reset、one-time prompt、Telegram 审批命令或旧 preview 命令。Telegram connectivity debug 只能由用户当轮明确运行。

### 外层 Codex 请求示例

```text
请运行 just debug-online-research-preview --account zh-tech，
只分析 report，不执行 production 或真实发帖。
根据 report 修改 secrets/prompts/zh-tech.md，
重点减少空泛判断并提高第一句事实密度。
```

该请求构成当轮在线 debug 和本地 prompt 编辑授权，但不构成 production、X API 或 OAuth 授权。

### 不允许的兼容

以下实现均不能通过 Close Gate：

```ts
if (args.codexSessionDir) {
  console.warn("ignored");
}

const memory = options.memory ?? emptyMemory();

case "human_review":
  return { outcome: "skip" };
```

正确做法是删除旧字段、类型和分支，让旧调用尽早失败。

## 测试

### Prompt corpus

离线结构测试必须验证：

* 所有必需章节存在、顺序正确且非空。
* 合格示例总数和六类覆盖满足 contract。
* 不合格示例数量和六类问题覆盖满足 contract。
* 每个正例含输入事实和合格输出；每个反例含输入事实、不合格输出、问题和合格改写。
* 至少 2 个带链接人工候选含已核验 URL、合格输出、下游结果和编辑说明，且不计入自动发布正例。
* example prompt 不含 placeholder、真实秘密或被禁止的默认营销/感慨指令。
* output rules 明确 no Markdown/list/hashtag/emoji、evidence-first、默认 no URL，以及已核验单链接只能进入人工候选。

### Breaking cleanup

* 对每个 Legacy Kill List 词项建立静态搜索/类型/args/schema 失败证据。
* 验证新 just command 列表、secrets/profile examples、README、guides、active specs、AGENTS、source 和 tests 一致。
* 验证旧 CLI/参数/配置/property/import 不会被忽略或映射到新语义。
* 验证 source tree 没有 unused parallel module，默认测试不再引用旧 fixtures/oracles。
* 验证 Telegram 基础设施仍存在，但只有 selective notification 路径可达；普通 skip、瞬时错误、重复 fingerprint 和通知预算耗尽均不发送。
* `jj diff` 只包含当前 task 应有的最终 corpus/current docs/cleanup，不回改历史 snapshots。

### Gate

按顺序执行 focused prompt/current-doc tests、`just check`、`just test`、legacy scan 和 AI post-review。warning/error 均阻断干净完成。

真实 `debug-online-research-preview`、Codex model call、TwitterAPI.io、X official API、OAuth 和真实发帖不进入默认 Gate。若用户当轮未明确要求，最终报告必须写明未运行及真实文案质量残余风险。
