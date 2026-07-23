# 执行计划

## 阶段拆分

| 顺序 | Task | 交付目标 | 阶段性旧能力 | 删除责任 |
| --- | --- | --- | --- | --- |
| 1 | `20260723A.001` | 冻结 prompt-only 编辑上下文，删除 once-only prompt 旁路 | session 与 account memory 尚在旧生产代码中 | `.002`、`.003` |
| 2 | `20260723A.002` | Codex 改为每次 ephemeral 调用，删除 session 全链 | account memory 尚存在 | `.003` |
| 3 | `20260723A.003` | 删除 account memory/reflection，只保留运行事实 | Telegram human gate 尚存在 | `.004` |
| 4 | `20260723A.004` | 生产终态收口为 publish/skip，把 Telegram 重构为低频非阻塞通知 | 旧 debug preview 尚存在 | `.005` |
| 5 | `20260723A.005` | 建立隔离 research preview，删除旧 preview | 旧 prompt 文案和跨仓文档痕迹可能尚在 | `.006` |
| 6 | `20260723A.006` | 落地新闻推送示例 corpus，清零全仓 legacy，完成 milestone Gate | 无 | 本 task 强制清零 |

每个子任务必须独立形成一个 `task <task_id> <title>` jj change。子任务只允许实现自己冻结的目标，不建立永久兼容层；表中的阶段性旧能力仅表示尚未轮到删除，不是被接受的最终 contract。

## Legacy Kill List

| 旧能力或术语 | 典型位置 | 最迟删除 Task |
| --- | --- | --- |
| `--one-time-prompt` 及组合 prompt hash | once CLI、runner args、executor、tests、README | `.001` |
| Codex session record、session dir/max age/reset、`resume` | provider、CLI、justfile、tests、README、AGENTS | `.002` |
| account memory、reflection、lessons、next-run hints、performance advice injection | memory module、draft types、executor、tests、task/current docs | `.003` |
| `human_review`、`telegram_human_gate`、人工处理状态、无条件 Telegram preflight、旧 manual notification workflow | policy、executor、storage、tests、examples | `.004` |
| `debug-online-post-preview` 与生产 DB/session 污染路径 | justfile、CLI、executor mode、tests、README | `.005` |
| 感慨式 prompt、强制“刺点”、固定反转模板、全部旧推荐文档引用 | example prompt、README、AGENTS、tests、remaining source comments | `.006` |

若实现中出现临时 adapter、旧字段读取、alias 或 dual-write，必须在引入它的 task `03_execution` 中登记具体路径，并写明同一 task 收尾删除，或明确由上表中的后续 task 删除。`.006` Close Gate 不允许任何临时兼容继续存在。

## 文档和真值同步

root 与子任务快照只记录各自最终设计，不回改旧快照。实现阶段由相关子任务同步必要 current spec；用户入口、README、AGENTS 和完整 milestone 术语在 `.006` 统一核对。`AGENTS.md` 的修改必须单独交由人工完整审阅后再进入对应 change。

## 验证计划

每个实现 task 依次运行 focused offline test、`just check`、`just test`，不得并行执行正式 Gate。删除旧入口时增加静态搜索和负向 CLI/类型测试，不能只依赖“当前没有调用”。在线 debug 和 production 不进入自动验证。

最终旧痕迹扫描至少覆盖：

```text
codex session / thread resume / one-time prompt
account memory / reflection / lesson / next-run hint
human review / telegram human gate / approval callback / notification queue
debug-online-post-preview
旧 prompt 感慨式术语与旧 CLI 示例
```

只有源码、tests、justfile、secrets examples、README、AGENTS、active specs、guides 和 task index 全部与新 contract 一致，milestone 才能进入 Close Gate。
