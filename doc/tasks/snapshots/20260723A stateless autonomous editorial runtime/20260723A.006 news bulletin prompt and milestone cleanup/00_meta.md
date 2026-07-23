# 20260723A.006 News Bulletin Prompt and Milestone Cleanup

## 任务概括

本任务交付最终新闻推送 editorial prompt 与参考 corpus，并对整个 stateless autonomous editorial runtime milestone 做破坏性收口：同步 README、guides、active specs 和 AGENTS，清扫所有旧代码、旧入口、旧测试、旧配置和旧术语，完成离线全量 Gate 与 milestone review。

## 任务级别

三星任务。它决定真实账号成稿风格，并承担连续六个 breaking task 的最终真值一致性、旧链清零和发布准备；遗漏会让旧 session/memory/人审路径或错误文风继续 quietly 存在。

## 范围

### 范围内

* 重写 example editorial prompt，落地至少 12 个自动发布正例、2 个带链接人工候选示例和 6 组不合格示例/改写。
* 冻结事实优先、信息密度高、判断克制、没有明显机器模板的新闻推送文风。
* 增加 prompt corpus 的离线结构和禁用表达测试。
* 完成 root Legacy Kill List 全仓扫描，删除前五个 task 遗留的兼容和旧推荐。
* 确认 Telegram 只保留新的低频 selective notification 路径，旧审批、等待、人工状态和广播式报错路径全部清零。
* 建立或同步 current active specs、production/debug/prompt tuning guides、README 和 secrets examples。
* 对 AGENTS 做人工完整审阅后更新项目愿景、Codex runtime 和在线 debug 边界。
* 完成 milestone 文档到代码映射、post-review、全量离线 Gate 和残余风险报告。

### 范围外

* 不自动根据线上表现改 prompt，不建立 prompt mutation agent 或自动 A/B 测试。
* 不要求 Close Gate 自动调用真实 Codex、TwitterAPI.io、X API 或任何可能计费的在线命令。
* 不回改旧 task 快照。
* 不在本轮文档 change 中修改实现或执行在线验证。
