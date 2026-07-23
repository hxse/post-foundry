# Document Gate Review

## 总体判断

本轮只审阅文档。任务没有把“全自动”误写成“每轮强制发帖”，而是明确区分配置失败、正常内容跳过和系统失败。修订后又进一步区分了“人工审批终态”和“单向通知副作用”：前者彻底删除，后者以 allowlist、去重、限流和 best-effort 失败语义保留。

## Gate 结论

通过。用户于 2026-07-23 明确要求切换到本 task 并落地代码，视为批准本任务的破坏性重构范围。

## Findings and Solutions

初版把“不等待人工”错误扩大成“删除 Telegram 全链”。用户明确了带链接候选应通知人工自行发布，其他异常也只在真正值得打扰时通知。修订后的 spec 保留通用 notifier/secrets/connectivity debug，删除 human review table、route、等待和处理状态，并增加低噪声测试 contract。

## 需要人工拍板

无。用户已经拍板：带链接且其余 gate 合格的候选可以低频通知；程序立即 `skip`，不等待、不跟踪；其他异常只按窄 allowlist 通知。

## AI 可直接修

无。实现等待人工确认。

## 未覆盖与残余风险

* 未修改代码或真实迁移数据库，尚未证明 drop migration 对已有本地 DB 的实际影响。
* 删除 `human_reviews` 会丢弃旧人工处理记录；这是明确 breaking scope，不提供数据兼容导出。
* 初始 `manual_candidate_daily_max=2`、`dedupe_hours=24`、`transient_failure_threshold=3` 是低噪声默认值，真实运营仍需在后续人工 online 观察中验证，但实现不得因此退回无上限通知。
* 在线 token 有效性仍不能由离线 preflight 证明。

## 审阅范围

覆盖 policy outcomes、draft gate、production executor、preflight、profile/secrets、selective notification、Telegram provider/CLI、storage schema/migration/repository/health 和离线测试。
