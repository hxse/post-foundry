# Autonomous Publishing

## 运行结果

production 的内容终态只有：

* `publish`：候选通过全部内容与频率检查，调用 X official create-post；
* `skip`：当前资料、topic、正文或频率条件不适合发布；
* `failed`：provider、解析、ledger 或 X write 出错，runner 以失败结束。

一次运行不要求必须发帖。正常 skip 是完整终态，不会等待外部处理。

## 自动发布条件

候选必须同时满足：

* 账号启用且 `real_posting_enabled=true`；
* topic 属于账号允许范围，不命中排除项或禁用短语；
* 正文为自然纯文本、最多 280 字符，没有调试痕迹或 Markdown；
* evidence id 非空且全部属于本轮 source context；
* 正文没有 URL；
* 未命中同账号近期重复；
* 未达到 `daily_max`，且已经走完 `cooldown_minutes`。

任一条件不满足即记录带 stage/reason 的 `production_skip`。发布成功后使用
TwitterAPI.io 按 tweet id 读回；provider 尚未索引时记录延迟风险，不访问网页。

## 链接候选

正文恰好包含一个在本轮 source metadata 中逐字核验、且不是短链的 URL，并已通过
其他内容 gate 时，decision 为 `skip/manual_publish_recommended`。系统可以发送
`manual_publish_candidate` Telegram 通知，运营者自行决定是否发布；程序不等待、
不追踪处理结果，也不把通知发送结果改写为内容决策。

## Selective Telegram Notification

Telegram 是可选、低频、best-effort 副作用。允许的 intent 只有：

* `manual_publish_candidate`；
* provider 鉴权失效；
* 相同 provider/stage 连续达到阈值的 persistent failure。

人工候选受滚动 24 小时 `manual_candidate_daily_max` 限制；所有 intent 按 fingerprint
和 `dedupe_hours` 去重；persistent failure 只有达到
`transient_failure_threshold` 才发送。普通 skip、单次瞬时错误、恢复消息和日汇总
均不通知。

Telegram 未配置、关闭、被去重、超预算或发送失败时，只记录
`not_configured`、`suppressed` 或 `failed` delivery。production 的原始
publish/skip/failed 结果和退出码保持不变。

## 配置

账号 profile 的发布配置只有：

* `posting.daily_max`
* `posting.cooldown_minutes`
* `posting.real_posting_enabled`
* `notifications.telegram.enabled`
* `notifications.telegram.manual_candidate_daily_max`
* `notifications.telegram.dedupe_hours`
* `notifications.telegram.transient_failure_threshold`
