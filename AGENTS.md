# PostFoundry Agent Rules

## Project Vision

PostFoundry 的最终目标是让 Codex 中的 AI 成为少量自有 X 账号的无人值守技术新闻运营助手：持续发现热点、查找和核验资料、形成选题、生成草稿、按安全边界发布，并读取表现数据形成可审计事实。

这个项目不是水军系统、刷量系统或批量账号操控系统。它不做自动点赞、关注、骚扰式回复、互赞互转、趋势操纵、网页登录自动化或反检测浏览器。账号内容应像可靠编辑发出的自然新闻推送：事实优先、信息密集、判断克制，同时系统必须保持可审计、可配置、可回放，并且不伪造互动、不绕过平台规则。

后续任务如果在“工程基础设施”和“运营闭环”之间取舍，应优先服务这个闭环：

* 发现公开热点和高质量资料，包括 X 公开数据、Hacker News、项目官网、论文/文档、公司博客、主流科技媒体和市场公开信息。
* 按账号定位筛选、排序和去重。
* 生成符合账号定位、证据边界和参考例库的新闻推送草稿。
* 在安全边界内排程和发帖。
* 用第三方公开数据 API 读取表现和评论。
* 把表现和评论保存为客观审计事实，由运营者或外层 Codex 显式调整账号 prompt。

## X Access Boundary

严禁使用浏览器自动化、MCP 浏览器、Playwright、网页登录态、cookie、密码、反检测浏览器或模拟真人轨迹访问 `x.com` 做读取、验证、发帖或账号操作。

PostFoundry 的 X 边界固定为：

* X 官方 API 只用于发帖、OAuth token 校验、OAuth token 交换 / 刷新等官方允许的账号动作。
* 第三方公开数据 API 只用于读取公开 X 数据；当前第一版 adapter 是 TwitterAPI.io。
* 真实发帖后的读回验证必须使用第三方公开数据 API，例如 TwitterAPI.io `GET /twitter/tweets` 按 tweet id 查询，不得打开 `x.com` 页面人工观察或用 MCP 截图确认。
* 真实发帖测试禁止发布带有 `test`、`smoke test`、`PostFoundry`、task 编号、调试痕迹或明显机器人语气的文案。即使是测试，也只能发布来自当轮已核验资料、自然克制且具有真实新闻价值的正文；没有合格材料时必须 skip，不得为了测试编造文案。
* 任何默认测试、debug、验收、排障和报告都不得要求 agent 打开 `x.com`。
* OAuth 首次授权如果需要浏览器登录，只能由用户在自己的浏览器中手动完成；agent 只允许生成 / 打印授权 URL 和监听本地 callback，不得代开、代登、截图或读取页面。

如果第三方公开数据 API 暂时未索引新内容，应记录为 provider 延迟或未覆盖风险；不得退回浏览器访问 `x.com`。

非 X 网页资料可以作为研究和核验来源，例如 Hacker News、项目官网、论文/文档、公司博客、主流科技媒体和市场公开信息。这个例外不改变 X 边界：任何 X 数据读取仍然必须走 X 官方 API 或第三方公开数据 API，不得打开 `x.com`。

## Codex Runtime Boundary

PostFoundry production drafting uses the Codex CLI runtime available in the current environment, not an OpenAI API-key draft service. In Podman or other containers, the only supported auth setup is logging in inside that container with `just local-codex-login`, which runs `codex login --device-auth`. Do not document or implement copying host `~/.codex/auth.json`, bind-mounting the host `.codex` directory, or using OpenAI API-key auth as the supported path for this project.

Use `just local-codex-version` and `just local-codex-status` for local checks. `just debug-online-codex-smoke` performs a real Codex model call and is manual-only. Production draft generation also calls `codex exec`; default tests and Close Gate must use fake/offline runners rather than real Codex calls.

Production and debug drafting must use a fresh `codex exec --ephemeral` invocation every time. PostFoundry must not resume Codex threads, persist thread ids, read or write session metadata, or expose session directory, age, and reset controls. Stable editorial behavior comes from the complete account prompt and current-run inputs, not hidden conversation history.

The account prompt is the only persistent editorial state. Production must not derive or inject editorial guidance from the ledger. It may pass minimal same-account recently published posts only for topic and wording duplicate avoidance.

The committed example prompt defines the minimum corpus contract: at least 12 automatic examples covering six news categories, two verified-link manual candidates, and six rejected-output rewrites. Production and preview must never edit an account prompt. A user or outer Codex may edit it only through an explicit file-edit request.

## Autonomous Publishing Boundary

Production content decisions are only `publish` or `skip`; provider, parse, ledger, and X write errors are runner failures. Production must never create an approval task, wait for a Telegram reply, or track whether an operator later posts a candidate.

Automatic X posting is allowed only for eligible no-link plain text within the short-post limit and account frequency guards. A body containing exactly one non-short URL from current-run verified source metadata must be skipped; it may produce a deduplicated, daily-limited Telegram candidate notification. Telegram is optional and best-effort, so missing credentials or notifier failure must not change the content decision, runner outcome, or exit code. Ordinary skips and one-off transient errors must not notify.

Selective Telegram notifications are limited to verified-link manual candidates, provider authentication failures, and repeated same-provider/stage incidents that reach the configured threshold. The program only sends the notification; it never waits for, polls, or records the operator's later handling.

## Isolated Research Preview Boundary

`just debug-online-research-preview --account ...` is the only supported no-post online research entrypoint. It may accept only account, secrets-file, source request budget, and per-query limit arguments. It must use in-memory storage and the shared research/draft/content-gate core, and must not construct a production lock, production database, X writer, Telegram sender, or final-action executor.

The preview prints one `research_preview_v1` JSON report to stdout and progress/errors to stderr. It does not edit the prompt or continue into production. A user may explicitly ask an outer Codex to run one preview, analyze the report, and edit a named prompt file; that authorization does not include another preview, production, X API, OAuth, Telegram, or any other online action.

## Online And Cost-Bearing Runs

在线测试、真实外部服务调用和可能计费的命令不得自动化运行。`debug-online-*`、`prod-online-*`、`debug-online-codex-smoke`、`codex exec` 真实模型调用、X OAuth token endpoint 调用、真实发帖、第三方 API 读回验证和任何 TwitterAPI.io / X official 在线请求，都只能在用户当前明确要求时手动执行。

这些命令不得进入默认 `just test`、CI、定时回归、"run all"、agent 自主 Close Gate 或自动补验流程。默认验证只允许使用离线入口，例如 `just check`、`just test` 和 `test-offline-*`。如果在线验证没有执行，报告应写清未执行原因和残余风险，而不是自动调用付费或真实 API 补齐。
