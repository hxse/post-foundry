import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import accountsExample from "./fixtures/accounts";
import type { EditorialPrompt } from "../src/lib/accounts/account-prompt";
import {
  createAccountConfigSnapshot,
  parseAccountRegistryConfig,
  resolveAccountRef,
  type AccountConfig
} from "../src/lib/accounts/registry";
import { ApiError } from "../src/lib/api/errors";
import {
  createDraftRunInputPackage,
  evaluateDraftForPosting,
  type DraftEvidenceMaterial,
  type DraftRunInputPackage,
  type RecentPublishedPost
} from "../src/lib/drafts/ai-posting-pipeline";
import {
  buildDraftLlmRequest,
  recordDraftLlmAdapterRun,
  runOfflineDraftLlmAdapter,
  type DraftLlmAdapterResult,
  type DraftLlmRequest,
  type OfflineDraftLlmProvider
} from "../src/lib/llm/draft-adapter";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";

const now = "2026-06-24T01:00:00.000Z";
const promptText = "SECRET ACCOUNT PROMPT: 事实优先、信息密集、判断克制。";

describe("LLM draft adapter boundary", () => {
  it("builds a prompt-safe request and parses offline fixture draft output", async () => {
    const { account, inputPackage } = buildInputPackage();
    const provider = fakeProvider(validDraftOutput("draft-llm-1"));

    const result = await runOfflineDraftLlmAdapter({
      provider,
      inputPackage,
      requestedAt: now
    });
    const gate = evaluateDraftForPosting({
      draft: result.draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(provider.requests).toHaveLength(1);
    expect(JSON.stringify(result.request)).not.toContain(promptText);
    expect(JSON.stringify(result.request)).not.toContain("SECRET ACCOUNT PROMPT");
    expect(result.request.prompt.promptSha256).toBe(sha256(promptText));
    expect(result.request.recentPublishedPosts).toEqual(inputPackage.recentPublishedPosts);
    expect(result.draft).toMatchObject({
      id: "draft-llm-1",
      accountUuid: account.account_uuid,
      topicId: inputPackage.topic.id,
      evidenceIds: ["material-ai-agent-x"]
    });
    expect(gate.status).toBe("ready");
  });

  it("records adapter runs without storing prompt plaintext", async () => {
    const db = openMigratedTestDb();
    try {
      const { repo, account, inputPackage } = seedRuntime(db);
      const result = await runOfflineDraftLlmAdapter({
        provider: fakeProvider(validDraftOutput("draft-llm-record-1")),
        inputPackage,
        requestedAt: now
      });

      recordDraftLlmAdapterRun({
        repo,
        result,
        runId: "run-llm-draft-1",
        auditEventId: "event-llm-draft-1",
        traceId: "trace-llm-draft-1",
        startedAt: now,
        finishedAt: "2026-06-24T01:00:02.000Z"
      });

      const runs = repo.listAiRunsForAccount(account.account_uuid);
      expect(runs).toMatchObject([
        {
          id: "run-llm-draft-1",
          purpose: "llm_draft_generation",
          model: "offline-fixture-llm-v0",
          status: "succeeded"
        }
      ]);
      expect(runs[0].input_json).not.toContain(promptText);
      expect(runs[0].output_json).not.toContain(promptText);
      expect(runs[0].input_json).toContain(sha256(promptText));
      expect(runs[0].output_json).toContain("draft-llm-record-1");
      expect(repo.listAuditEventsForAccount(account.account_uuid)).toMatchObject([
        {
          id: "event-llm-draft-1",
          event_type: "llm_draft_generated",
          subject_type: "ai_run",
          subject_id: "run-llm-draft-1"
        }
      ]);
    } finally {
      db.close();
    }
  });

  it("rejects tampered adapter result before ledger write", async () => {
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      provider: {
        ...result.provider,
        provider: promptText
      }
    }));
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      provider: {
        ...result.provider,
        model: promptText
      }
    }));
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      rawOutputSha256: promptText
    }));
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      draft: {
        ...result.draft,
        id: promptText
      }
    }));
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      usage: {
        ...result.usage,
        secret: promptText
      }
    }));
    await expectTamperedAdapterResultRejected((result) => ({
      ...result,
      draft: {
        ...result.draft,
        topicId: "topic-other"
      }
    }));
  });

  it("rejects invalid provider output before draft gate or policy", async () => {
    const { inputPackage } = buildInputPackage();

    await expect(
      runOfflineDraftLlmAdapter({
        provider: fakeProvider({
          draft_id: "draft-bad-evidence",
          post_text: "AI 判断要建立在能回看的资料上。",
          topic_tags: ["AI"],
          evidence_ids: ["missing-material"]
        }),
        inputPackage,
        requestedAt: now
      })
    ).rejects.toMatchObject({
      provider: "local",
      stage: "ai_posting_pipeline",
      code: "invalid_request"
    });
  });

  it("rejects non-offline providers and removed draft-context properties", async () => {
    const { inputPackage } = buildInputPackage();
    const provider = {
      ...fakeProvider(validDraftOutput("draft-unsafe-provider")),
      mode: "online_debug"
    } as unknown as OfflineDraftLlmProvider;

    await expect(
      runOfflineDraftLlmAdapter({
        provider,
        inputPackage,
        requestedAt: now
      })
    ).rejects.toMatchObject({
      provider: "local",
      stage: "llm_draft_adapter",
      code: "invalid_request"
    });

    const removedProperty = ["mem", "ory"].join("");
    expect(() =>
      buildDraftLlmRequest({
        inputPackage,
        requestedAt: now,
        [removedProperty]: {}
      } as unknown as Parameters<typeof buildDraftLlmRequest>[0])
    ).toThrow(ApiError);
  });
});

function buildInputPackage(): {
  account: AccountConfig;
  inputPackage: DraftRunInputPackage;
} {
  const registry = parseAccountRegistryConfig(accountsExample);
  const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
  const snapshot = createAccountConfigSnapshot({
    registry,
    ref: { accountKey: "zh-tech" },
    capturedAt: now
  });
  return {
    account,
    inputPackage: createDraftRunInputPackage({
      account,
      configSnapshot: snapshot,
      configSnapshotId: "snapshot-llm-zh-1",
      prompt: initialPrompt(account.account_key),
      topic: {
        id: "topic-ai-agent-workflow",
        label: "Northstar Agent 2.0 release",
        reason: "官方发布资料给出了新版本、支持范围和迁移期限。",
        keywords: ["AI", "agent_release"]
      },
      materials: draftMaterials(),
      recentPublishedPosts: recentPublishedPosts()
    })
  };
}

function seedRuntime(db: DatabaseSync): {
  repo: RuntimeRepository;
  account: AccountConfig;
  inputPackage: DraftRunInputPackage;
} {
  const repo = new RuntimeRepository(db);
  const registry = parseAccountRegistryConfig(accountsExample);
  for (const account of registry.config.accounts) {
    repo.upsertAccount(account, now);
  }
  const { account, inputPackage } = buildInputPackage();
  return {
    repo,
    account,
    inputPackage
  };
}

async function expectTamperedAdapterResultRejected(
  tamper: (result: DraftLlmAdapterResult) => unknown
): Promise<void> {
  const db = openMigratedTestDb();
  try {
    const { repo, account, inputPackage } = seedRuntime(db);
    const result = await runOfflineDraftLlmAdapter({
      provider: fakeProvider(validDraftOutput("draft-llm-tamper-1")),
      inputPackage,
      requestedAt: now
    });

    expect(() =>
      recordDraftLlmAdapterRun({
        repo,
        result: tamper(result) as DraftLlmAdapterResult,
        runId: "run-llm-draft-tamper-1",
        auditEventId: "event-llm-draft-tamper-1",
        traceId: "trace-llm-draft-tamper-1",
        startedAt: now,
        finishedAt: "2026-06-24T01:00:02.000Z"
      })
    ).toThrow(ApiError);
    expect(repo.listAiRunsForAccount(account.account_uuid)).toEqual([]);
    expect(repo.listAuditEventsForAccount(account.account_uuid)).toEqual([]);
  } finally {
    db.close();
  }
}

function initialPrompt(accountKey: string): EditorialPrompt {
  return {
    accountKey,
    source: "file",
    prompt: promptText,
    promptSha256: sha256(promptText),
    promptPath: "secrets/prompts/test.md",
    publicXSearchSeeds: ["AI"]
  };
}

function draftMaterials(): DraftEvidenceMaterial[] {
  return [
    {
      id: "material-ai-agent-x",
      sourceType: "public_x_post",
      provider: "twitterapi.io",
      sourceRef: "tweet:ai-agent-workflow",
      title: "Northstar Agent 2.0 release",
      summary: "Northstar 发布 Agent 2.0，并公布新版本支持范围。",
      capturedAt: "2026-06-24T00:45:00.000Z"
    },
    {
      id: "material-ai-agent-web",
      sourceType: "web_page",
      provider: "web_news_fixture",
      sourceRef: "article:ai-agent-workflow",
      sourceUrl: "https://example.com/ai-agent-workflow",
      title: "Northstar Agent 2.0 migration notes",
      summary: "官方迁移说明确认旧插件接口将在 90 天后移除。",
      capturedAt: "2026-06-24T00:50:00.000Z"
    }
  ];
}

function recentPublishedPosts(): RecentPublishedPost[] {
  return [
    {
      id: "recent-post-1",
      text: "AtlasDB 2.4 默认启用新存储格式，旧版本无法直接读取。",
      publishedAt: "2026-06-23T16:00:00.000Z",
    }
  ];
}

function fakeProvider(output: unknown): OfflineDraftLlmProvider & {
  requests: DraftLlmRequest[];
} {
  const requests: DraftLlmRequest[] = [];
  return {
    provider: "offline_fixture_llm",
    model: "offline-fixture-llm-v0",
    mode: "offline_fixture",
    requests,
    generateDraft: async (request) => {
      requests.push(request);
      return {
        output,
        usage: {
          inputTokens: 500,
          outputTokens: 80,
          costUsd: 0
        }
      };
    }
  };
}

function validDraftOutput(draftId: string) {
  return {
    draft_id: draftId,
    post_text: "Northstar 发布 Agent 2.0，首批支持三种代码托管平台。旧插件接口将在 90 天后移除。",
    topic_tags: ["AI", "agent_workflow"],
    evidence_ids: ["material-ai-agent-x"],
    internal_notes: "offline fixture response"
  };
}

function openMigratedTestDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  applyRuntimeMigrations(db, () => new Date(now));
  return db;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
