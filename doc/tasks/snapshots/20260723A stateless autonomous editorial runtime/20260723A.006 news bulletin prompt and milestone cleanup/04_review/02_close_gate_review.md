# Close Gate Review

Close Gate 于 2026-07-23 通过，`20260723A` milestone 同步完成。

## 文档到实现映射

* `secrets/prompts/zh-tech.example.md` 落地完整新闻推送 prompt：7 个固定章节、
  12 个自动发布正例、2 个带链接人工候选和 6 组反例改写。
* `src/lib/accounts/account-prompt.ts` 在 production loader 处强制章节顺序、搜索种子、
  六类正例各至少 2 条、人工候选 URL 一致性和反例覆盖；不只依赖静态文档约定。
* `src/lib/orchestration/production-operation-executor.ts` 保持无人值守
  publish/skip/failed 主链，并把 provider 鉴权失效和达到阈值的同类 incident 接入
  selective notification；通知失败不会覆盖原始运行失败。
* `src/lib/api/real-post-text-policy.ts` 只拦截明确测试发帖痕迹，不再误伤
  “官方测试显示”这类正常新闻事实。
* production 与 preview 继续共用 `runResearchDraftCore`；preview 的 in-memory、
  no publisher、no lock、no production DB 边界由既有行为测试和本轮 current docs
  门禁共同覆盖。

## AI Post-review

人工完整通读 example prompt 与规范性代表例库，未发现阻断项：

* 先给主体、变化和数字，再给影响对象或证据直接支持的限制；
* 六类新闻各有两条正例，句数、开头、判断力度和结尾不使用单一模板；
* 12 个自动正例均不含 URL，2 个 `.invalid` 链接例均明确
  `skip / manual_publish_candidate`；
* 反例覆盖空泛感慨、强行反转、营销夸张、报告腔、事实不足和模板重复，并给出
  恢复事实边界的改写；
* 教学材料明确不得成为本轮 evidence，未包含真实秘密、placeholder 或调试痕迹。

旧测试中仍充当合格文案的感慨式 fixture 已改为事实型新闻；明确标记为“不合格输出”
的反例继续保留，用于防止错误文风回流。

## Current Docs Gate

已建立并逐项复核：

* stateless editorial runtime
* account editorial prompt
* autonomous publishing
* isolated research preview
* production runbook
* prompt tuning / outer Codex guide
* README 最短入口
* AGENTS 完整运行边界

离线门禁会解析上述 Markdown 本地链接，并核对最终 just command、example profile、
prompt/secrets 字段和 AGENTS 关键约束。current docs 只描述最终态，不保留迁移叙事。

## Breaking Legacy Review

* 物理删除未被 production 使用的
  `production-source-collection-executor.ts` 及其旧 test-only oracle。
* 删除 `createSkippedOnlineOperationExecutor` / `not_wired` 和不可达的
  `production_loop_terminated` notification intent。
* runner tests 不再把 `defer` 当作 final action；旧 session fixture 和旧感慨式正例
  已删除。
* one-time prompt、Codex session lifecycle、account memory/reflection、human approval、
  旧 posting 字段和旧 preview symbol 在 current source/package/just/README/AGENTS/
  active specs/guides 中均为零。
* 历史 migration 保留旧表定义与 destructive drop，以支持已有数据库升级；负向 args、
  schema 和 path tests 只证明旧入口会失败，不构成兼容实现。
* Telegram runtime 发送点只有 selective notification；另保留用户显式运行的
  connectivity debug。

## 验证

* focused prompt/current-doc tests：3 个 test files / 14 个 tests，通过。
* 受影响内容、policy、notification、production tests：7 个 test files /
  72 个 tests，通过。
* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just check`：通过，
  无 warning。
* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just test`：通过，
  21 个 test files / 156 个 tests。
* Current Docs / Legacy Kill 静态门禁：通过。
* 相对 `.005`，`src/**` 新增 67 行、删除 260 行，满足新增不超过 400 行约束。

## 在线运行与残余边界

未执行 `debug-online-research-preview`、真实 Codex、TwitterAPI.io、X official API、
OAuth、Telegram、真实发帖、浏览器自动化或 `x.com`。离线 contract 已验证；真实
provider schema、token 权限、Telegram 投递和当前模型在完整 corpus 下的主观文案
质量，仍需用户当轮明确授权后手动观察。preview 不会自动编辑 prompt 或进入
production。
