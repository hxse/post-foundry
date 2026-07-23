# Stateless Editorial Runtime

## 目标

PostFoundry 为少量自有 X 账号执行可审计的技术新闻运营闭环。每轮从账号配置、
账号 editorial prompt 和本轮公开资料开始，完成检索、选题、草稿、确定性内容
检查与发布决策。

## 唯一内容输入

草稿生成只消费：

* 账号 Markdown editorial prompt；
* 本轮选中的 topic 与 evidence；
* 输出 schema 和确定性 guardrails；
* 同账号少量近期已发布正文，仅用于选题和措辞去重。

账号 prompt 是唯一持久编辑状态。数据库中的调用记录、成本、发布结果、互动数据
和读回指标是客观审计事实，不会转化为写作建议或注入草稿上下文。调整账号定位、
来源偏好、写作规则或参考例库必须显式编辑 prompt 文件。

## Codex 调用

production 与 research preview 每次创建全新的
`codex exec --ephemeral --sandbox read-only` 调用。Codex 使用当前容器内的 CLI
登录态；项目 secrets 不保存 OpenAI API key。默认测试使用 fake runner，不调用
真实模型。

## 内容主链

`runResearchDraftCore` 是 production 与 research preview 的共同内容主链：

1. 从 prompt 的公开 X 搜索种子收集资料。
2. 对当前资料评分、去重并选择 topic。
3. 生成最小 source context。
4. 调用 Codex 生成结构化 draft。
5. 执行正文格式、证据、URL、长度和近期重复检查。

content gate 返回 `ready`、`blocked` 或 `empty`。preview 在这里生成报告并结束；
production 只有在 `ready` 时才进入频率策略和最终动作。

## 运行状态

production SQLite 只保存账号配置快照、provider audit、evidence、AI run、发布决策、
动作、读回和通知去重所需事实。账号级 operation lock 防止并发发布。所有正文、
证据和动作均以 trace id 可回放。

## X 边界

X official API 只用于发帖和 OAuth。公开 X 搜索、帖子读取与发帖读回只使用
TwitterAPI.io。任何运行、验收或排障都不得用浏览器、cookie 或网页登录态访问
`x.com`。

## 在线边界

`debug-online-*` 和 `prod-online-*` 都可能产生费用或真实外部副作用，只能由用户
当轮明确运行。`just check`、`just test` 和 CI 必须保持离线。
