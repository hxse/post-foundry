# PostFoundry

PostFoundry is a local, auditable workflow for operating a small number of owned X accounts. It collects public material, selects one evidence-backed topic, drafts a concise technology news bulletin with Codex, and either publishes safely or skips.

## Safety Boundary

X official API is used only for posting and OAuth. Public X search, reading, and post readback use TwitterAPI.io. Browser automation, Playwright, cookies, logged-in pages, and opening `x.com` for verification are forbidden. Non-X official sites, papers, documentation, company blogs, Hacker News, and reputable media may be used as research sources.

PostFoundry does not automate likes, follows, engagement farming, unsolicited replies, trend manipulation, or multi-account influence operations.

## Local Setup

Create ignored local files from the committed examples:

```bash
cp secrets/accounts.local.example.json secrets/accounts.local.json
cp secrets/profiles/zh-tech.example.json secrets/profiles/zh-tech.json
cp secrets/prompts/zh-tech.example.md secrets/prompts/zh-tech.md
```

Fill the TwitterAPI.io and X OAuth credentials, then adjust the account profile and editorial prompt. Telegram credentials are optional.

Production drafting uses the Codex CLI inside the same container and user that runs PostFoundry:

```bash
just local-codex-version
just local-codex-login
just local-codex-status
```

`local-codex-login` runs `codex login --device-auth`; complete authorization in your own browser. Do not copy host `~/.codex/auth.json`, bind-mount the host `.codex` directory, or configure an OpenAI API key as the drafting runtime.

Every draft uses a fresh `codex exec --ephemeral --sandbox read-only` invocation. Stable editorial behavior comes from the complete account prompt and its reference corpus. The draft input contains only that prompt, the current topic/evidence, deterministic guardrails, and minimal same-account recent posts for duplicate avoidance.

## Offline Gate

```bash
just check
just test
```

These commands use fake/offline providers. They do not call Codex, TwitterAPI.io, Telegram, X OAuth, or X posting.

## Isolated Research Preview

When the user explicitly wants one real, potentially billable no-post trial:

```bash
just debug-online-research-preview --account zh-tech
```

The command shares production’s source/topic/draft/content-gate core, but uses only an in-memory database and stops before publishing policy. It has no production lock, X writer, Telegram sender, or production DB argument. stdout is one `research_preview_v1` JSON object; progress and errors go to stderr. The command never edits the prompt or starts production.

## Production

Keep `posting.real_posting_enabled=false` while preparing the account. After reviewing the prompt, credentials, topics, and frequency limits, enable it in the local profile and explicitly run:

```bash
just prod-online-run-once --account zh-tech
just prod-online-run-loop --account zh-tech
```

Production outcomes are:

* `completed`: an eligible no-link plain-text post was published;
* `skipped`: source, topic, content, duplicate, daily-max, or cooldown rules chose not to publish;
* `failed`: a provider, parser, ledger, or X write operation failed.

No run waits for an operator. A candidate containing exactly one verified non-short source URL is skipped and may emit a deduplicated, daily-limited Telegram notification so the operator can publish it independently. Provider authentication failures and repeated provider incidents may also notify. Telegram remains optional and best-effort; ordinary skips and one-off transient errors are silent.

## Documentation

* [Current active specs](doc/tasks/active_specs/README.md)
* [Production runbook](doc/guides/production-runbook.md)
* [Prompt tuning and research preview](doc/guides/prompt-tuning-and-research-preview.md)

All `debug-online-*` and `prod-online-*` commands may consume quota or create external side effects. Run them only when the user explicitly requests the specific online action.
