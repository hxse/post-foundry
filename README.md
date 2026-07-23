# PostFoundry

PostFoundry is a local, auditable workflow for operating a small number of owned X accounts with Codex as the long-running account operator.

## Codex Login In Podman

PostFoundry's target production drafting runtime is the Codex CLI, not an OpenAI API-key draft service. This section defines the supported Codex login path for Podman. Codex must be installed and logged in inside the container that runs the production commands.

Only this login path is supported:

```bash
just local-codex-login
```

That command runs:

```bash
codex login --device-auth
```

Open the device-auth URL in your browser, enter the one-time code, and finish login. Do not copy host `~/.codex/auth.json`, do not bind-mount the host `.codex` directory, and do not use OpenAI API-key auth as the supported Codex runtime path. Production drafting invokes the local Codex CLI directly.

### Three-Layer Codex Check

Run these from inside the same Podman container and the same user account that will run production.

1. Check the Codex CLI binary:

```bash
just local-codex-version
```

2. Check local login status:

```bash
just local-codex-status
```

3. Run a real Codex smoke only when you explicitly want an online check:

```bash
just debug-online-codex-smoke
```

The smoke command calls `codex exec` once and may consume Codex quota. It is manual-only and must not be part of `just test`, CI, Close Gate automation, or unattended setup. Production commands also call `codex exec` when they reach draft generation, so run `just local-codex-status` before production.

### Podman Example

```bash
podman exec -it -w /workspace/post-foundry <container> just local-codex-version
podman exec -it -w /workspace/post-foundry <container> just local-codex-login
podman exec -it -w /workspace/post-foundry <container> just local-codex-status
```

After that, run the online smoke only if you want to verify an actual Codex model call:

```bash
podman exec -it -w /workspace/post-foundry <container> just debug-online-codex-smoke
```

If the container is recreated without a persistent home or `CODEX_HOME`, you must run `just local-codex-login` again inside the new container.

### Production Draft Runtime

`prod-online-run-once` and `prod-online-run-loop` run a local preflight before opening the runtime DB or calling external providers. That preflight checks `codex --version` and `codex login status`. These production commands print `[post-foundry]` progress lines for preflight, Codex runtime checks, DB open, lock handling, source collection, draft generation, policy, and final action stages. Draft generation uses `codex --ask-for-approval never --search exec --ephemeral --sandbox read-only --json --output-schema ...` with the account prompt and source context on stdin.

Every production and debug draft starts a fresh `codex exec --ephemeral` invocation. PostFoundry does not resume Codex threads, persist thread ids, or expose session directory, age, or reset controls. Stable editorial behavior comes from the account prompt and its reference corpus rather than hidden conversation history.

Each account must reference one Markdown editorial prompt through `initial_prompt_path`. Account positioning, public X search seeds, source rules, topic rules, writing rules, and reference examples all live in that file; production and debug do not accept a second runtime prompt.

Draft context contains only that editorial prompt, the selected topic, current evidence, deterministic guardrails, and minimal recently published posts for duplicate avoidance. Ledger metrics, policy outcomes, and historical run-derived guidance are never converted into drafting context.

Use `just debug-online-research-preview --account zh-tech` to inspect one real TwitterAPI.io research and Codex drafting result. It reuses production's research/draft/content-gate core, then stops before publishing policy. The process uses an in-memory database and has no production lock, persistent Codex session, X writer, Telegram sender, or production DB argument. Its only stdout value is a `research_preview_v1` JSON report; progress and errors go to stderr.

Do not add OpenAI API keys to PostFoundry secrets for drafting. Codex CLI login is the supported runtime path.

### Autonomous Publishing

Production has three runner outcomes: a successful publish is `completed`, an editorial or frequency gate is `skipped`, and a provider, parse, ledger, or publish error is `failed`. It never creates an approval task or waits for an operator. Only an eligible plain-text post of at most 280 characters, with no URL, may reach X official create-post.

Account profiles keep only `posting.daily_max`, `posting.cooldown_minutes`, and `posting.real_posting_enabled`. Telegram is optional under `notifications.telegram`; missing credentials, a disabled notifier, rate limits, or send failures never change the content outcome. A draft containing exactly one non-short URL already present in the current source materials is skipped and may emit one deduplicated, daily-limited manual-post candidate notification. Other normal skips do not notify.

`just debug-online-research-preview --account ...` is manual-only and may consume TwitterAPI.io and Codex quota. It accepts only account, secrets-file, and source-limit arguments. Default tests remain fully offline and use fake providers; the command never edits the prompt or transitions into production.

## Safety Boundary

X data must never be read through browser automation or `x.com` pages. X official API is only for account actions such as posting and OAuth. Public X reads must use the configured public data provider, currently TwitterAPI.io. Non-X web research, such as Hacker News or project websites, is allowed for research and verification.
