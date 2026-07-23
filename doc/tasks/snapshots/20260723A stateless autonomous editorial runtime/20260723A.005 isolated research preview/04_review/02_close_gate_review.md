# Close Gate Review

Close Gate 于 2026-07-23 通过。

## 已验收

* production 与 debug 已统一调用 `runResearchDraftCore`，共享 source collection、topic radar、source context、Codex draft 和 content gate；production 只在 core 返回 ready 后继续 policy/final action。
* 唯一在线预览入口为 `just debug-online-research-preview --account ...`。旧 `debug-online-post-preview` CLI、recipe、operation mode、`draft_preview` action/event/summary 已物理删除，不保留 alias。
* debug 只打开 `:memory:` SQLite，传入空的近期发布历史；其 module graph 不含 production executor、online runner、X publisher、Telegram、lock、session 或 production DB 参数。
* debug credential scope 不解析 X official token；preflight 只要求账号/prompt、TwitterAPI.io credential 与 Codex runtime，不要求 real-posting 或 Telegram。
* stdout 只输出一个 `research_preview_v1` pretty JSON；progress/error 使用 stderr。报告包含查询、资料、候选主题、选题理由、草稿、content gate、provider usage 和三项 no-post guarantee，不包含 prompt plaintext、secret 或 provider raw body。
* `--db-file`、`--lock-dir`、`--allow-real-post` 和 session 参数均在读取配置或访问 provider 前失败；离线测试验证失败运行不创建文件。

## 验证

* focused tests：3 个 test files / 24 个 tests，通过。
* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just check`：通过。
* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just test`：通过，19 个 test files / 151 个 tests。
* Legacy Kill List 静态扫描：runtime、justfile、package 和 README 无旧 preview contract；旧名称只保留在断言其已退出的负例测试。
* 相对实现前 revision，`src/**` 新增 376 行、删除 570 行，满足新增不超过 400 行约束。

## 在线运行与残余边界

未执行 `debug-online-research-preview`，也未调用真实 Codex、TwitterAPI.io、X official API、OAuth、Telegram、浏览器自动化或 `x.com`。真实 provider schema、Codex usage 字段和文案质量仍需用户当轮明确要求后手动预览验证；该命令无法自动进入 production 或修改 prompt。
