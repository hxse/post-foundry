# Close Gate Review

Close Gate 于 2026-07-23 通过。

## 已验收

* production 内容终态已收口为 `publish` 或带 stage/reason 的 `skip`；provider、解析、ledger 和 X write 异常继续由 runner 明确标记为 `failed`。
* 只有无链接、短文本、证据与账号边界合格且未触发 daily max/cooldown 的候选可调用 X official create-post；source empty、无合格 topic、资料不足、无效正文、未知/短/多链接、重复和频率限制统一写入 `production_skip`。
* draft output 已使用 `verification_urls`，且只保留本轮 source materials 中逐字存在的 URL。单个已核验非短链候选先完成 `skip`，再触发可选 Telegram 副作用。
* selective notification 已覆盖候选去重、滚动 24 小时上限、incident 去重、连续失败阈值、disabled/not-configured/failed 状态；通知结果不改写内容 decision 或 runner outcome。
* production preflight 不再依赖 Telegram；profile 旧 posting 字段 strict fail，Telegram 配置和凭据均可缺失。
* 旧通知工作流、旧离线 policy fixture、审批状态 repository/schema/health/UI 已物理删除。顺序 migration 删除旧表和 decision 审批列，不修改既有 migration。
* README、AGENTS、profile example、package/just entry 和 current task index 已同步无人值守边界。

## 验证

* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just check`：通过。
* `nix shell --offline nixpkgs#bun nixpkgs#nodejs_24 --command just test`：通过，18 个 test files / 146 个 tests。
* Legacy Kill List 静态扫描：runtime 源码、package、justfile、README、AGENTS 和 profile 无旧 contract；旧字段仅存在于不可修改的历史 migration 以及验证 strict rejection/drop migration 的负例测试。
* 相对实现前 revision，`src/**` 新增 383 行、删除 2023 行，满足不超过 400 行约束。

## 在线运行与残余边界

未执行真实 Codex、TwitterAPI.io、X official API、OAuth、Telegram、浏览器自动化或 `x.com`。Telegram provider 权限、真实频道投递与 X token 有效性仍需用户显式运行对应 online 命令验证；任何 online 失败不得以浏览器访问 X 作为回退。
