# Document Gate Review

## 总体判断

本轮只审阅文档。任务把“无 session”收敛为可观察的 invocation、类型、CLI、filesystem 和审计 contract，而不是只要求调用方不主动 resume。所有旧 session 生命周期能力均有明确删除清单，并保留了与 session 无关的 Codex 登录和结构化输出边界。

## Gate 结论

已通过。用户于 2026-07-23 明确要求切换到本 task 并落地代码，视为批准进入实现。

## Findings and Solutions

未发现阻断问题。

## 需要人工拍板

无。`--ephemeral` 与彻底删除 PostFoundry session store 是 root task 已确认的直接实现。

## AI 可直接修

无。

## 未覆盖与残余风险

* 未用当前环境真实 Codex CLI 验证参数组合；实现阶段默认仍只能用 fake runner 进入 Close Gate。
* 用户本地可能遗留 ignored session 文件；新程序不读写它们，但不会执行破坏性自动删除。
* account memory 仍在当前源码 request 中，明确由 `20260723A.003` 删除。

## 审阅范围

覆盖 generator invocation、JSONL thread event、session filesystem、once/loop args、reset CLI/just recipe、preflight、progress、audit 和离线 fake runner tests。
