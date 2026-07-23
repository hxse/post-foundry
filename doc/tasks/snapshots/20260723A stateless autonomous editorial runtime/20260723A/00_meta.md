# 20260723A Stateless Autonomous Editorial Runtime

## 任务概括

本任务冻结 PostFoundry 下一版生产架构：账号 prompt 是唯一编辑状态，Codex 每次运行都从完整 prompt 和本轮资料重新开始；生产流程无人值守，只会自动发布合格内容或安全跳过；值得人工自行发布的带链接候选和少量可操作异常可以触发低频 Telegram 通知，但程序不等待、不追踪人工处理；单独的在线 debug 入口复用真实调研与生成主链，但永远不发帖，供用户或外层 Codex 观察结果并修改 prompt。

## 任务级别

三星任务。本次改动会破坏性修改生产控制流、Codex 调用方式、持久状态边界、策略终态、debug CLI、通知策略、测试和文档真值，并要求删除旧 session、memory/reflection、Telegram 人工审批语义及所有兼容痕迹。

## 范围

### 范围内

* 冻结“prompt 是唯一编辑状态、ledger 只保存客观运行事实”的边界。
* 删除跨运行 Codex session、账号内容 memory/reflection 和一次性 prompt 旁路。
* 把生产终态收口为自动发布或安全跳过，不再等待人工内容审批。
* 保留低频、单向、best-effort Telegram 通知，只服务已通过其他 gate 的带链接人工发帖候选和少量可操作异常。
* 建立与生产调研/草稿主链同源、但结构上不可能发帖的 debug preview。
* 把账号文风改为事实优先、信息密度高、判断克制的自然新闻推送，并冻结充足正反例。
* 在最后子任务完成全仓 Legacy Kill List、current docs、离线 Gate 和 milestone review。

### 范围外

* 不改变 X 官方 API 只写、TwitterAPI.io 只读公开 X 数据的边界。
* 不增加自动点赞、关注、回复、转发、隐藏回复、浏览器自动化或任何互动操控。
* 不在本轮文档 change 中修改实现代码或执行在线、计费、真实 Codex、TwitterAPI.io、Telegram、OAuth、X API 或真实发帖命令。
* 不回改旧 task 快照；历史关系只追加到 task index。
* 不删除去重、频率限制、API 审计、tweet id、发布时间和读回结果等必要运行事实。
