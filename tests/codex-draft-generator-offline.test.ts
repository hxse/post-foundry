import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { EditorialPrompt } from "../src/lib/accounts/account-prompt";
import { isApiError } from "../src/lib/api/errors";
import type { DraftRunInputPackage } from "../src/lib/drafts/ai-posting-pipeline";
import {
  checkCodexCliRuntime,
  CodexCliDraftGenerator,
  type CodexExecInvocation,
  type CodexExecResult
} from "../src/lib/providers/codex-draft-generator";
import type { ProgressEvent } from "../src/lib/progress";

const now = "2026-06-24T04:00:00.000Z";
const promptText = "账号方向：AI、open_source。\n发帖原则：自然、具体、可复盘。";
const draftOutput = {
  draft_id: "draft-codex-1",
  post_text: "AI 工具真正有价值的地方，是把一次判断变成下一次能复用的流程。",
  verification_urls: [],
  topic_tags: ["AI"],
  evidence_ids: ["public-x:tweet-ai-1"],
  internal_notes: "codex offline fixture"
};

describe("Codex CLI draft generator", () => {
  it("uses one ephemeral invocation and ignores returned thread metadata", async () => {
    const invocations: CodexExecInvocation[] = [];
    const progress: ProgressEvent[] = [];
    const generator = new CodexCliDraftGenerator({
      command: "codex-test",
      cwd: "/workspace/post-foundry",
      model: "gpt-codex-test",
      enableSearch: true,
      onProgress: (event) => progress.push(event),
      runner: async (invocation) => {
        invocations.push(invocation);
        const schemaPath = invocation.args[invocation.args.indexOf("--output-schema") + 1];
        const schema = JSON.parse(await readFile(schemaPath, "utf8")) as { required: string[] };
        expect(schema.required).toEqual(["draft_id", "post_text", "verification_urls", "topic_tags", "evidence_ids", "internal_notes"]);
        return okJsonl({ hidden: "thread metadata is ignored" }, draftOutput, { input_tokens: 120, output_tokens: 30 });
      }
    });

    await expect(generator.generateDraft(generationInput())).resolves.toMatchObject({
      output: draftOutput,
      usage: { inputTokens: 120, outputTokens: 30 },
      providerResponseId: expect.stringMatching(/^codex:[a-f0-9]{24}$/)
    });

    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      command: "codex-test",
      cwd: "/workspace/post-foundry",
      timeoutMs: 180_000
    });
    expect(invocations[0].args).toEqual([
      "--ask-for-approval",
      "never",
      "--search",
      "exec",
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--json",
      "--output-schema",
      expect.stringContaining("ai-posting-draft-output.schema.json"),
      "--model",
      "gpt-codex-test",
      "-"
    ]);
    expect(invocations[0].args).not.toContain("resume");
    expect(invocations[0].stdin).toContain("Never open x.com");
    expect(invocations[0].stdin).toContain("non-X web search");
    expect(invocations[0].stdin).toContain("账号方向：AI、open_source。");
    expect(invocations[0].stdin).toContain("public-x:tweet-ai-1");
    expect(invocations[0].stdin).toContain("recent_published_posts");
    expect(invocations[0].stdin).toContain("上一条已经写过 agent 工作流");
    const removedContextKeys = [
      ["mem", "ory"],
      ["outcome", "_counts"],
      ["lifetime", "_stats"],
      ["topic", "_memory"],
      ["recent", "_trace_hints"],
      ["next", "_run_hints"]
    ].map((parts) => parts.join(""));
    for (const key of removedContextKeys) {
      expect(invocations[0].stdin).not.toContain(key);
    }
    expect(progress).toContainEqual({
      event: "codex_exec.start",
      fields: {
        account: "zh-tech",
        mode: "ephemeral",
        search: true,
        timeout_ms: 180_000
      }
    });
    expect(JSON.stringify(progress)).not.toContain("thread");
  });

  it("keeps repeated and concurrent account calls independent and leaves legacy session files untouched", async () => {
    const root = await tempDir();
    const legacyDir = join(root, "data", "codex-sessions");
    const legacyPath = join(legacyDir, "legacy.json");
    const invocations: CodexExecInvocation[] = [];
    try {
      await mkdir(legacyDir, { recursive: true });
      await writeFile(legacyPath, "{\"threadId\":\"must-not-be-read\"}\n", "utf8");
      const generator = new CodexCliDraftGenerator({
        command: "codex-test",
        cwd: root,
        runner: async (invocation) => {
          invocations.push(invocation);
          return okJsonl("historical-thread-" + invocations.length, draftOutput);
        }
      });

      await Promise.all([
        generator.generateDraft(generationInput("zh-tech")),
        generator.generateDraft(generationInput("en-tech"))
      ]);
      await generator.generateDraft(generationInput("zh-tech"));

      expect(invocations).toHaveLength(3);
      expect(invocations.every((invocation) => invocation.args.includes("--ephemeral"))).toBe(true);
      expect(invocations.every((invocation) => !invocation.args.includes("resume"))).toBe(true);
      expect(invocations.every((invocation) => !invocation.args.some((arg) => arg.startsWith("historical-thread-")))).toBe(true);
      await expect(readFile(legacyPath, "utf8")).resolves.toBe("{\"threadId\":\"must-not-be-read\"}\n");
      await expect(readdir(legacyDir)).resolves.toEqual(["legacy.json"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps ephemeral mode when non-X web search is disabled", async () => {
    const invocations: CodexExecInvocation[] = [];
    const generator = new CodexCliDraftGenerator({
      enableSearch: false,
      runner: async (invocation) => {
        invocations.push(invocation);
        return okJsonl("ignored-thread", draftOutput);
      }
    });

    await generator.generateDraft(generationInput());

    expect(invocations[0].args).toEqual([
      "--ask-for-approval",
      "never",
      "exec",
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--json",
      "--output-schema",
      expect.stringContaining("ai-posting-draft-output.schema.json"),
      "--config",
      "web_search=\"disabled\"",
      "-"
    ]);
    expect(invocations[0].stdin).toContain("Do not use web search");
  });

  it("maps codex exec nonzero exits to provider errors", async () => {
    const generator = new CodexCliDraftGenerator({
      runner: async () => ({
        stdout: "",
        stderr: "not logged in",
        exitCode: 1
      })
    });

    await expect(generator.generateDraft(generationInput())).rejects.toMatchObject({
      code: "provider_error",
      provider: "codex",
      stage: "codex_exec"
    });
  });

  it("keeps missing executable and timeout failures inside the Codex provider boundary", async () => {
    const missingExecutable = Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" });
    await expect(
      new CodexCliDraftGenerator({
        runner: async () => {
          throw missingExecutable;
        }
      }).generateDraft(generationInput())
    ).rejects.toMatchObject({
      code: "missing_credentials",
      provider: "codex",
      stage: "codex_exec"
    });

    await expect(
      new CodexCliDraftGenerator({
        runner: async () => {
          throw new Error("Codex CLI timed out after 10ms");
        }
      }).generateDraft(generationInput())
    ).rejects.toMatchObject({
      code: "provider_error",
      provider: "codex",
      stage: "codex_exec"
    });
  });

  it("rejects non-JSON final Codex messages", async () => {
    const generator = new CodexCliDraftGenerator({
      runner: async () => okJsonl("thread-1", "not json")
    });

    await expect(generator.generateDraft(generationInput())).rejects.toMatchObject({
      code: "provider_schema_drift",
      provider: "codex",
      stage: "codex_output_parse"
    });
  });

  it("checks Codex CLI version and login status without drafting", async () => {
    const invocations: CodexExecInvocation[] = [];
    const result = await checkCodexCliRuntime({
      command: "codex-test",
      cwd: "/workspace/post-foundry",
      runner: async (invocation) => {
        invocations.push(invocation);
        if (invocation.args.join(" ") === "--version") {
          return ok("codex 1.2.3");
        }
        if (invocation.args.join(" ") === "login status") {
          return ok("Logged in with ChatGPT");
        }
        throw new Error("unexpected codex invocation");
      }
    });

    expect(result).toEqual({
      status: "ready",
      command: "codex-test",
      version: "codex 1.2.3",
      loginStatus: "Logged in with ChatGPT"
    });
    expect(invocations.map((invocation) => invocation.args)).toEqual([["--version"], ["login", "status"]]);
  });

  it("rejects an explicit not-logged-in status", async () => {
    let caught: unknown;
    try {
      await checkCodexCliRuntime({
        runner: async (invocation) => (invocation.args[0] === "--version" ? ok("codex 1.2.3") : ok("Not logged in"))
      });
    } catch (error) {
      caught = error;
    }
    expect(isApiError(caught)).toBe(true);
    expect(caught).toMatchObject({
      code: "missing_credentials",
      provider: "codex",
      stage: "codex_preflight_login"
    });
  });
});

function generationInput(accountKey = "zh-tech") {
  return {
    inputPackage: inputPackage(accountKey),
    prompt: editorialPrompt(accountKey),
    requestedAt: now
  };
}

function inputPackage(accountKey: string): DraftRunInputPackage {
  return {
    kind: "ai_posting_draft_input_v1",
    account: {
      accountUuid: "018f8a6d-7f31-7b0a-a8b2-1c0adca0e001",
      accountKey,
      configVersion: 1,
      configHash: sha256("config"),
      language: "zh-CN",
      topics: {
        include: ["AI"],
        exclude: []
      },
      style: {
        voice: "natural",
        rules: ["concise"],
        banned_phrases: ["PostFoundry"]
      }
    },
    prompt: {
      source: "file",
      promptSha256: sha256(promptText),
      promptPath: "secrets/prompts/test.md"
    },
    topic: {
      id: "topic-ai",
      label: "AI workflow continuity",
      reason: "high engagement source",
      keywords: ["AI"]
    },
    materials: [
      {
        id: "public-x:tweet-ai-1",
        sourceType: "public_x_post",
        provider: "twitterapi.io",
        sourceRef: "tweet:tweet-ai-1",
        summary: "AI operators are turning judgment into reusable workflow context.",
        capturedAt: now
      }
    ],
    recentPublishedPosts: [
      {
        id: "tweet-recent-1",
        text: "上一条已经写过 agent 工作流",
        publishedAt: "2026-06-23T04:00:00.000Z"
      }
    ],
    guardrails: {
      externalPostTextMode: "natural_plain_text",
      structuredInternalPayloadAllowed: true,
      forbidFormattedExternalPost: true,
      requireEvidenceIds: true,
      requireRecentDuplicateCheck: true,
      linkHandling: "verification_urls_are_metadata_only"
    }
  };
}

function editorialPrompt(accountKey: string): EditorialPrompt {
  return {
    accountKey,
    source: "file",
    prompt: promptText,
    promptSha256: sha256(promptText),
    promptPath: "secrets/prompts/test.md",
    publicXSearchSeeds: ["AI"]
  };
}

function okJsonl(
  threadId: unknown,
  output: unknown,
  usage: { input_tokens?: number; output_tokens?: number } = { input_tokens: 10, output_tokens: 5 }
): CodexExecResult {
  const finalText = typeof output === "string" ? output : JSON.stringify(output);
  return ok(
    [
      JSON.stringify({ type: "thread.started", thread_id: threadId }),
      JSON.stringify({ type: "item.completed", item: { id: "item-1", type: "agent_message", text: finalText } }),
      JSON.stringify({ type: "turn.completed", usage })
    ].join("\n") + "\n"
  );
}

function ok(stdout: string): CodexExecResult {
  return {
    stdout,
    stderr: "",
    exitCode: 0
  };
}

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "post-foundry-codex-test-"));
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
