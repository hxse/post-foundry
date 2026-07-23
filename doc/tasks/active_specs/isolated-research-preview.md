# Isolated Research Preview

## 入口

```bash
just debug-online-research-preview --account zh-tech
```

这是唯一正式 no-post 在线调研入口。它真实调用 TwitterAPI.io 与 Codex，可能产生
费用，只能由用户当轮明确运行。

## 允许参数

* `--account`
* `--secrets-file`
* `--source-max-requests`
* `--source-per-query-limit`

其他参数在读取配置或调用 provider 前失败。

## 能力边界

preview 与 production 调用同一个 `runResearchDraftCore`，因此 source、topic、draft
和 content gate 具有同一语义。preview 随后直接构造报告，不进入 publishing policy。

该进程：

* 只打开 `:memory:` SQLite；
* 传入空的近期发布历史；
* 不打开 production DB 或 account lock；
* 不读取 X official credential；
* 不构造 X publisher、Telegram sender 或 final-action executor；
* 不创建持久 Codex 状态；
* 不修改 prompt。

进程退出后内部 trace 被丢弃，production 的频率、去重和发布历史不受影响。

## Report

stdout 只包含一个 pretty JSON object，`kind` 固定为 `research_preview_v1`；progress
和 error 写入 stderr。报告包含：

* account key、prompt SHA-256 和生成时间；
* no-post/无 production mutation guarantee；
* 搜索词、request units 和规范化 source materials；
* topic candidates、selected topic 和 selection reason；
* 候选正文、evidence ids、verification URLs 和 internal notes；
* `ready`、`blocked` 或 `empty` content gate；
* public X request units 与可用的 Codex token usage。

报告不包含 secret、prompt 明文或 provider raw body。它用于调 prompt，不代表当时
production 的 cooldown、daily max 和近期重复决策。
