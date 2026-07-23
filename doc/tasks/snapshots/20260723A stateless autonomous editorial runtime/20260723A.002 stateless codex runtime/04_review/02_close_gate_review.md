# Close Gate Review

Close Gate 于 2026-07-23 通过。

## 已验收范围

* production、loop 和现有 debug draft 均使用同一个 `codex exec --ephemeral` generator contract。
* invocation 固定保留 approval never、可选 non-X search、read-only sandbox、JSONL、临时 output schema 和可选 model override，不存在 `resume` 或历史 thread 参数。
* JSONL parser 忽略 `thread.started.thread_id`，result、progress、ledger 和本地文件均不暴露 thread id。
* `CodexSessionRecord`、session store 读写/reset/path/expiration helper、session options 和 progress event 已删除。
* once/loop/debug 的 session CLI 与 just 参数已删除；reset CLI 文件与 `local-codex-reset-session` recipe 已删除，旧入口直接解析失败。
* README 与 AGENTS 的 Codex runtime 边界已同步为每轮 ephemeral；稳定性由完整 editorial prompt 提供。
* account memory 仍按阶段存在，未在本 task 扩展，由 `.003` 删除。

## 验证

* `nix shell --offline nixpkgs#nodejs_24 --command just test-offline-codex-draft-generator`：通过，8 个 tests。
* `nix shell --offline nixpkgs#nodejs_24 --command just test-offline-production-run-once`：通过，9 个 tests。
* `nix shell --offline nixpkgs#nodejs_24 --command just check`：通过。
* `nix shell --offline nixpkgs#nodejs_24 --command just test`：通过，21 个 test files / 163 个 tests。
* `just --dry-run`：once/loop 新入口可解析；旧 session 参数和 `local-codex-reset-session` 均按预期拒绝。
* 实现相对 task 实现前 revision 的 `src/**` 新增 6 行、删除 301 行，满足“不超过 400 行”约束。

## 在线运行

未执行真实 Codex model call、production、TwitterAPI.io、X official API、OAuth、Telegram、浏览器自动化或 `x.com`；所有 Codex invocation 由 fake runner 捕获。

## 残余风险

* 用户本地已有 ignored `data/codex-sessions/` 文件不会自动删除；新程序完全不发现、读取或写入它们。
* 当前仍存在 account memory request 字段和派生逻辑，由 `.003` 彻底删除。
* AGENTS 本次只同步 Codex stateless 边界；其余 milestone 最终措辞仍由 `.006` 完整复核。
