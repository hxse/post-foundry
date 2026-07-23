# 执行计划

## 阶段 1：建立 prompt parser 和类型真值

* 将账号 prompt loader 收口为 file-only `EditorialPrompt`。
* 增加固定章节解析、搜索种子校验和 placeholder 拒绝。
* 用同一 loader 同时服务 preflight、source collection 和 draft request。
* 先补 parser 正反例与 plaintext redaction 测试，再替换调用点。

## 阶段 2：删除 once-only prompt

从 justfile、CLI args、once entrypoint、production executor、draft audit、summary、README 和 tests 删除所有一次性 prompt 输入与 hash。未知旧参数必须在本地参数解析阶段失败。

### Legacy Kill List

* `one_time_prompt`
* `oneTimePrompt`
* `OneTimePromptContext`
* `normalizeOneTimePrompt`
* `composePromptForRun`
* `one_time_prompt_sha256`
* `--one-time-prompt`

本 task Close Gate 前清零以上符号和文案。Codex session 与 account memory 不属于本 task 的临时兼容实现，分别由 `.002`、`.003` 删除；本 task 禁止新增围绕它们的 adapter。

## 阶段 3：文档与验证

* 同步 prompt example 的结构，但只在 `.006` 填入最终 corpus。
* 同步必要 active spec；用户完整指南留给 `.006` milestone 收口。
* 顺序运行 focused account-prompt/runner tests、`just check`、`just test`。
* 用静态搜索证明 once-only prompt 只允许出现在历史 task 快照和本 task Legacy Kill List 中。

## 进入下一任务的条件

只有 file-only prompt、确定性搜索种子和旧 once-only prompt 失败语义全部通过，才能进入 `20260723A.002`。不得以 deprecated 参数仍可运行为阶段完成。
