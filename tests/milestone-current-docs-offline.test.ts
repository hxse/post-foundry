import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const currentDocs = [
  "README.md",
  "doc/tasks/active_specs/README.md",
  "doc/tasks/active_specs/stateless-editorial-runtime.md",
  "doc/tasks/active_specs/account-editorial-prompt.md",
  "doc/tasks/active_specs/autonomous-publishing.md",
  "doc/tasks/active_specs/isolated-research-preview.md",
  "doc/guides/README.md",
  "doc/guides/production-runbook.md",
  "doc/guides/prompt-tuning-and-research-preview.md"
];

describe("20260723A current docs and breaking cleanup", () => {
  it("keeps every local link in the current entrypoints resolvable", async () => {
    for (const name of currentDocs) {
      const content = await readFile(join(root, name), "utf8");
      for (const match of content.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
        const target = match[1].replace(/^<|>$/g, "").split("#")[0];
        if (!target || /^(?:https?:|mailto:)/.test(target)) continue;
        await expect(access(resolve(dirname(join(root, name)), target))).resolves.toBeUndefined();
      }
    }
  });

  it("publishes one final command and documentation contract", async () => {
    const [readme, agents, active, previewGuide, justfile] = await Promise.all([
      readFile(join(root, "README.md"), "utf8"),
      readFile(join(root, "AGENTS.md"), "utf8"),
      readFile(join(root, "doc/tasks/active_specs/README.md"), "utf8"),
      readFile(join(root, "doc/guides/prompt-tuning-and-research-preview.md"), "utf8"),
      readFile(join(root, "justfile"), "utf8")
    ]);
    for (const command of [
      "debug-online-research-preview",
      "prod-online-run-once",
      "prod-online-run-loop"
    ]) {
      expect(readme).toContain(command);
      expect(justfile).toContain(command);
    }
    expect(active).toContain("Stateless Editorial Runtime");
    expect(active).toContain("Account Editorial Prompt");
    expect(active).toContain("Autonomous Publishing");
    expect(active).toContain("Isolated Research Preview");
    expect(agents).toContain("at least 12 automatic examples");
    expect(agents).toContain("Selective Telegram notifications are limited");
    expect(agents).not.toMatch(/one-time operator prompt|哲理感/);
    expect(previewGuide).toContain("外层 Codex");
    expect(previewGuide).toContain("需要新的明确授权");

    const docsText = await Promise.all(
      currentDocs.map((name) => readFile(join(root, name), "utf8"))
    ).then((values) => values.join("\n"));
    expect(docsText).not.toMatch(
      /debug-online-post-preview|local-codex-reset-session|one-time-prompt|human_review|telegram_human_gate/
    );
  });

  it("keeps examples on the final prompt, posting, and notification schema", async () => {
    const accountExample = JSON.parse(
      await readFile(join(root, "secrets/accounts.local.example.json"), "utf8")
    ) as Record<string, unknown>;
    const profile = JSON.parse(
      await readFile(join(root, "secrets/profiles/zh-tech.example.json"), "utf8")
    ) as {
      posting: Record<string, unknown>;
      source: Record<string, unknown>;
      notifications: { telegram: Record<string, unknown> };
    };
    expect(JSON.stringify(accountExample)).not.toMatch(
      /one_time_prompt|codex_session|session_dir|session_max_age|account_memory/
    );
    expect(Object.keys(profile.posting).sort()).toEqual([
      "cooldown_minutes",
      "daily_max",
      "real_posting_enabled"
    ]);
    expect(Object.keys(profile.source)).toEqual(["max_requests_per_run"]);
    expect(Object.keys(profile.notifications.telegram).sort()).toEqual([
      "dedupe_hours",
      "enabled",
      "manual_candidate_daily_max",
      "transient_failure_threshold"
    ]);
  });

  it("removes legacy runtime symbols and limits Telegram send reachability", async () => {
    const sourceFiles = await filesUnder(join(root, "src"));
    const currentSourceFiles = sourceFiles.filter(
      (name) => name.endsWith(".ts") && !name.endsWith("lib/storage/migrations.ts")
    );
    const entries = await Promise.all(
      currentSourceFiles.map(async (name) => [name, await readFile(join(root, name), "utf8")] as const)
    );
    const sourceText = entries.map(([, content]) => content).join("\n");
    for (const legacy of [
      "one_time_prompt", "oneTimePrompt", "OneTimePromptContext", "composePromptForRun",
      "CodexSessionRecord", "codexSessionDir", "codexSessionMaxAgeHours", "resetCodexSession",
      "AccountMemory", "AccountReflection", "next_run_hints", "topic_memory", "lifetime_stats",
      "AutomationPolicyRoute", "ManualNotification", "telegram_human_gate",
      "ProductionOperationMode", "draft_preview", "recordDraftPreviewAction"
    ]) {
      expect(sourceText, legacy).not.toContain(legacy);
    }
    await expect(
      access(join(root, "src/lib/orchestration/production-source-collection-executor.ts"))
    ).rejects.toThrow();

    const senders = entries
      .filter(([, content]) => content.includes(".sendMessage("))
      .map(([name]) => name)
      .sort();
    expect(senders).toEqual([
      "src/cli/debug-tg-online.ts",
      "src/lib/notifications/selective-notification.ts"
    ]);
  });
});

async function filesUnder(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [relative(root, path)];
  }));
  return nested.flat();
}
