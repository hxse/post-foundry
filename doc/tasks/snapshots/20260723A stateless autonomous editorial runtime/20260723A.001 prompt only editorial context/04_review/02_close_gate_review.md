# Close Gate Review

Close Gate 于 2026-07-23 通过。

## 已验收范围

* 账号编辑上下文收口为 file-only `EditorialPrompt`；内联 `initial_prompt` 被 strict secrets schema 拒绝。
* Markdown 固定为七个有序章节，公开 X 搜索词只读取显式 bullet，不再扫描自由文本猜测。
* production preflight 校验 12 条无链接自动发布正例、6 类反例和 2 条单链接人工候选；人工候选必须声明 `skip + manual_publish_candidate`。
* prompt plaintext 只进入当次 Codex 请求；topic、draft、LLM audit 和 progress 仅保留 hash 与允许的相对路径元数据。
* `--one-time-prompt`、just 参数、runner/executor 字段、组合 helper 和 `one_time_prompt_sha256` 已删除；旧 CLI 参数在打开 DB 或调用 provider 前以 unknown argument 失败。
* once、loop、debug preview 和 source collection 共用同一个 loader 与同一组显式搜索种子。
* Codex session 与 account memory 未在本 task 扩展，分别留给 `.002` 和 `.003` 删除；最终新闻示例正文留给 `.006`。

## 验证

* `nix shell --offline nixpkgs#nodejs_24 --command just check`：通过。
* `nix shell --offline nixpkgs#nodejs_24 --command just test`：通过，21 个 test files / 164 个 tests。
* `bun test tests/account-prompt-offline.test.ts`：通过，7 个 tests / 85 个 assertions。
* `git diff --check`：通过。
* production once 与 debug preview 的 `--one-time-prompt` dry-run：均在 just 参数解析阶段拒绝；未执行 recipe。
* 静态 Legacy Kill List 搜索：生产源码、README 和 justfile 中无 once-only prompt 残留；只保留任务关系说明与旧参数失败测试。
* 实现相对 task 实现前 revision 的 `src/**` 新增 280 行、删除 294 行，满足“不超过 400 行”约束。

## 在线运行

未执行真实 Codex、TwitterAPI.io、X official API、OAuth、Telegram、浏览器自动化或 `x.com`；本任务只要求离线验证。

## 残余风险

公开 example prompt 只展示结构，且搜索种子保留显式 placeholder、corpus 数量不足，因此会被 production preflight 拒绝。`.006` 必须填入最终新闻推送 corpus 后才可作为本地生产 prompt 模板；这不是兼容路径。
