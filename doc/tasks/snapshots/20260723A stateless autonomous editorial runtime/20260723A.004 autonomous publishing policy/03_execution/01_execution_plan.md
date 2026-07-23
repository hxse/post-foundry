# 执行计划

## 阶段 1：先建立 publish/skip 决策

* 新建精简 decision/result 类型和 skip reason enum。
* 让 source empty、topic unavailable、draft blocked、daily max 和 cooldown 统一产生 `production_skip`。
* 用 fake poster 锁定只有 publish branch 有写入能力。
* 把 provider/parse/ledger/publish exception 与正常 skip 分开测试。

## 阶段 2：替换人工内容链并清理旧 profile

* 从 policy outcome、route 和 storage 删除 human review/人工等待语义。
* 保留通用 Telegram provider、可选 secrets 与 connectivity debug；从 production preflight 删除 Telegram 强依赖。
* 用新的 selective notification module 直接取代旧 manual notification workflow，不保留 wrapper、alias 或兼容 export。
* 实现已核验单链接候选、可操作 incident、fingerprint 去重、每日限流和连续失败阈值。
* 删除 `cadence_hours`、`daily_min`、`require_approval` 及旧 fixture。
* 将 internal evidence URL 重命名为 `verification_urls`；正文 URL 一律不自动发，只有已核验单链接且其余 gate 全通过时通知。

## 阶段 3：清理 storage

* 新增顺序 migration 删除 `human_reviews`。
* 从 Drizzle/runtime schema、repository types/methods、health snapshot 和 UI counts 删除 human review。
* 覆盖从 `0002` 升级和从空 DB 全量 migration 两条路径。

### Legacy Kill List

* `human_review`
* `telegram_human_gate`
* `requiresHumanReview`
* `AutomationPolicyRoute`
* `reject` / `defer` policy outcomes
* `ManualNotification*`
* `links_route_to_human_review_downstream`
* production 强制 Telegram preflight
* notification queue / approval callback / pending 状态
* `humanReviews` / `human_reviews`
* `cadence_hours`
* `daily_min`
* `require_approval`
* draft output `urls` 的发布路由语义

本 task Close Gate 前全部清零，不保留 disabled old workflow、deprecated schema 或兼容 profile。`TelegramNotifier`、`telegram-text-policy`、optional credentials 和 `debug-online-telegram` 是明确保留的通用通知基础设施，不得误删，也不得继续依赖 `human_review` 类型。

## 阶段 4：验证与文档

* 同步 profile、production policy、storage 和 CLI current docs。
* 顺序运行 focused account/policy/production/storage/API tests、`just check`、`just test`。
* 静态扫描 human review/旧 outcome/旧 profile 字段，并证明 Telegram 只从 selective notification module 调用。
* 用 fake sender 验证 allowlist、去重、限流、阈值、optional credentials 和 best-effort 失败语义。
* 不运行任何在线命令；真实 provider 权限风险记录为残余风险。

## 进入下一任务的条件

只有 production 的所有终态都能唯一归类为 completed publish、normal skip 或 failed，human review/schema 遗留已物理删除，且 Telegram 无法阻塞主流程或绕过低频策略，才能进入 `20260723A.005`。
