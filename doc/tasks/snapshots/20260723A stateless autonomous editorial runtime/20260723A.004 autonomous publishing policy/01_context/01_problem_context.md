# 问题背景与方案取舍

## 使用场景

production loop 会在无人看守的容器中长期运行。运营者通过 prompt 和预览提前调好账号，生产时不应因为某条候选有链接或稍长就挂起等待 Telegram；也不能为了“全自动”而强行发布资料不足或格式不合格的内容。

## 当前痛点

当前 policy 输出 `auto_post`、`human_review`、`reject`、`defer`，并再映射到四种 route。链接、长帖或 `require_approval` 进入 Telegram，导致 production preflight 无条件要求 bot token 和 chat id。Telegram 实际只发通知，没有批准回调；把它命名为 `human_review` 会让控制流和存储假装存在一条并不存在的审批闭环。

profile 中 `cadence_hours`、`daily_min`、`daily_max`、`cooldown_minutes` 和 `require_approval` 同时存在，但实际主链只执行 daily max 与 cooldown；loop cadence 来自 CLI，daily min 不会触发补发。这些字段给人一种系统已经实现排程目标的错觉。

## 候选方案

### 保留四路 policy，只把 human review 映射成 skip

改动较小，但 outcome、route、人工处理表和旧字段仍会形成多余抽象，最终动作需要继续理解旧语义。

### 删除 Telegram 全链

控制流最少，但会丢掉一个成本上合理的运营入口：带链接内容不值得通过昂贵 API 自动发布时，可以通知运营者自行发布。它也无法承接少量真正需要人行动的生产异常。

### publish/skip 主流程加选择性通知副作用

候选完全合格才发布；正常不发是 skip；系统异常是 failed。带链接但其余条件完全合格的候选先确定为 skip，再 best-effort 通知。异常只有命中明确 allowlist、去重和阈值后才通知。Telegram 不参与终态，也不产生人工处理状态。

## 取舍结论

采用 publish/skip/failed 加选择性通知。无人值守的含义是“不需要人工才能结束一次运行”，不是“完全不能通知人”或“无论质量如何都发”。保留通用 Telegram sender，但删除旧 human-review workflow，并以新的窄接口承载通知意图；通知发送成功、缺少配置或失败都不能让主流程等待，也不能让程序追踪运营者之后是否发布。
