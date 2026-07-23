# Production Runbook

## 1. 准备本地文件

从 example 创建被 gitignore 的本地配置：

```bash
cp secrets/accounts.local.example.json secrets/accounts.local.json
cp secrets/profiles/zh-tech.example.json secrets/profiles/zh-tech.json
cp secrets/prompts/zh-tech.example.md secrets/prompts/zh-tech.md
```

填写 TwitterAPI.io、X OAuth 和可选 Telegram credentials。根据账号定位修改 profile
topics 与 prompt 搜索种子/规则/例库。准备阶段保持
`posting.real_posting_enabled=false`。

## 2. 准备 Codex

在实际运行 production 的同一个 Podman 容器和用户下执行：

```bash
just local-codex-version
just local-codex-login
just local-codex-status
```

登录使用 `codex login --device-auth`。由用户在自己的浏览器完成 device authorization；
不要复制或挂载宿主机 Codex 凭据。

## 3. 离线检查

```bash
just check
just test
```

这些命令不访问真实 provider。失败时先修复 schema、prompt corpus 或代码，不用 online
调用代替离线 Gate。

## 4. 可选 no-post 预览

用户明确同意真实 TwitterAPI.io/Codex 调用后：

```bash
just debug-online-research-preview --account zh-tech
```

检查 report 的搜索词、资料、选题、证据、正文和 content gate。该命令没有发帖能力，
也不读取 production history。调优方法见
[Prompt Tuning and Research Preview](./prompt-tuning-and-research-preview.md)。

## 5. 启用发布

确认 prompt、topic、频率与 credentials 后，把本地 profile 的
`posting.real_posting_enabled` 设为 `true`。先由用户显式执行一次：

```bash
just prod-online-run-once --account zh-tech
```

成功发布是 `completed`，正常不发是 `skipped`，provider/ledger/write 错误是
`failed`。发帖读回只看 TwitterAPI.io；新帖尚未索引时等待 provider，不打开 x.com。

## 6. 无人值守循环

一次运行验收后：

```bash
just prod-online-run-loop --account zh-tech
```

默认每 8 小时一轮。可用 `--interval-seconds`、`--jitter-seconds` 和 `--sleep-utc`
调整节奏。account lock 防止同账号并发运行；不要为提高频率启动多个实例。

## 7. Telegram

Telegram 未配置不阻断 production。它只用于已核验链接人工候选、provider 鉴权失效
和达到连续失败阈值的 provider incident，并受去重/预算限制。普通 skip 和单次错误
不发通知。

只有用户明确要求 connectivity check 时运行：

```bash
just debug-online-telegram --send --message "一条自然、低调的连接测试通知"
```

## 故障处理

* preflight 失败：检查账号启用状态、prompt、Codex 登录和 provider credentials。
* `skipped`：查看 stage/reason；这是正常内容结果。
* `failed`：按 trace id 检查 API audit 与 action ledger，修复原始 provider 或配置问题。
* readback `not_found`：视为 provider 索引延迟，不改用网页确认。
* Telegram `suppressed/failed`：不重跑内容动作；只在确有通知需求时修复 notifier。
