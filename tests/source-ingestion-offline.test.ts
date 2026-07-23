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
  buildSourceContext,
  createDraftInputPackageFromSourceContext,
  recordSourceContextIngestion,
  type RecentPublishedPostInput,
  type SourceMaterialInput
} from "../src/lib/context/source-ingestion";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";

const now = "2026-06-23T06:00:00.000Z";
const promptText = "SECRET ACCOUNT PROMPT: 事实优先、信息密集、判断克制。";

describe("source ingestion baseline", () => {
  it("builds source context for one account and converts it to a draft input package", () => {
    const account = accountByKey("zh-tech");
    const sourceContext = buildSourceContext({
      account,
      topic: agentWorkflowReleaseTopic(),
      materials: sourceMaterials(account),
      recentPublishedPosts: recentPublishedPosts(account),
      collectedAt: now,
      materialsLimit: 2,
      recentPublishedPostsLimit: 2
    });
    const draftInput = createDraftInputPackageFromSourceContext({
      account,
      configSnapshot: accountSnapshot("zh-tech"),
      configSnapshotId: "snapshot-source-zh-1",
      prompt: initialPrompt("zh-tech"),
      sourceContext
    });

    expect(sourceContext).toMatchObject({
      kind: "source_context_v1",
      accountUuid: account.account_uuid,
      accountKey: "zh-tech",
      collectedAt: now
    });
    expect(sourceContext.materials.map((material) => material.id)).toEqual(["material-hot-x-1", "material-web-1"]);
    expect(sourceContext.materials.map((material) => material.id)).not.toContain("material-excluded-politics");
    expect(sourceContext.recentPublishedPosts.map((post) => post.id)).toEqual(["recent-2", "recent-1"]);
    expect(draftInput.materials.map((material) => material.id)).toEqual(["material-hot-x-1", "material-web-1"]);
    expect(draftInput.recentPublishedPosts.map((post) => post.id)).toEqual(["recent-2", "recent-1"]);
    expect(JSON.stringify(draftInput)).not.toContain(promptText);
    expect(JSON.stringify(draftInput)).toContain(sha256(promptText));
  });

  it("rejects cross-account source materials and recent posts", () => {
    const zh = accountByKey("zh-tech");
    const en = accountByKey("en-tech");

    expectLocalError(() =>
      buildSourceContext({
        account: zh,
        topic: agentWorkflowReleaseTopic(),
        materials: [
          {
            ...sourceMaterials(zh)[0],
            accountUuid: en.account_uuid
          }
        ],
        recentPublishedPosts: recentPublishedPosts(zh),
        collectedAt: now
      })
    );

    expectLocalError(() =>
      buildSourceContext({
        account: zh,
        topic: agentWorkflowReleaseTopic(),
        materials: [sourceMaterials(zh)[0]],
        recentPublishedPosts: [
          {
            ...recentPublishedPosts(zh)[0],
            accountUuid: en.account_uuid
          }
        ],
        collectedAt: now
      })
    );
  });

  it("rejects duplicate source material ids and empty post-material context", () => {
    const account = accountByKey("zh-tech");
    const material = sourceMaterials(account)[0];

    expectLocalError(() =>
      buildSourceContext({
        account,
        topic: agentWorkflowReleaseTopic(),
        materials: [material, material],
        recentPublishedPosts: recentPublishedPosts(account),
        collectedAt: now
      })
    );

    expectLocalError(() =>
      buildSourceContext({
        account,
        topic: agentWorkflowReleaseTopic(),
        materials: [sourceMaterials(account).find((candidate) => candidate.id === "material-excluded-politics") as SourceMaterialInput],
        recentPublishedPosts: recentPublishedPosts(account),
        collectedAt: now
      })
    );
  });

  it("rejects invalid source context limits", () => {
    const account = accountByKey("zh-tech");
    for (const materialsLimit of [0, -1, 1.5]) {
      expectLocalError(() =>
        buildSourceContext({
          account,
          topic: agentWorkflowReleaseTopic(),
          materials: sourceMaterials(account),
          recentPublishedPosts: recentPublishedPosts(account),
          collectedAt: now,
          materialsLimit
        })
      );
    }

    for (const recentPublishedPostsLimit of [0, -1, 1.5]) {
      expectLocalError(() =>
        buildSourceContext({
          account,
          topic: agentWorkflowReleaseTopic(),
          materials: sourceMaterials(account),
          recentPublishedPosts: recentPublishedPosts(account),
          collectedAt: now,
          recentPublishedPostsLimit
        })
      );
    }
  });

  it("records source context ingestion into the audit ledger", () => {
    const db = openMigratedTestDb();
    try {
      const { repo, account } = seedAccounts(db);
      const sourceContext = buildSourceContext({
        account,
        topic: agentWorkflowReleaseTopic(),
        materials: sourceMaterials(account),
        recentPublishedPosts: recentPublishedPosts(account),
        collectedAt: now,
        materialsLimit: 2,
        recentPublishedPostsLimit: 2
      });

      recordSourceContextIngestion({
        repo,
        sourceContext,
        runId: "run-source-zh-1",
        auditEventId: "event-source-zh-1",
        traceId: "trace-source-zh-1",
        startedAt: now,
        finishedAt: "2026-06-23T06:00:05.000Z"
      });

      const runs = repo.listAiRunsForAccount(account.account_uuid);
      expect(runs).toMatchObject([
        {
          id: "run-source-zh-1",
          purpose: "source_context_ingestion",
          model: "source-ingestion-offline-v0",
          status: "succeeded"
        }
      ]);
      expect(runs[0].input_json).toContain("material-hot-x-1");
      expect(runs[0].output_json).toContain("recent_published_post_hashes");
      expect(repo.listEvidenceRefsForAccount(account.account_uuid)).toHaveLength(2);
      expect(repo.listEvidenceRefsForAccount(accountByKey("en-tech").account_uuid)).toHaveLength(0);
      expect(repo.listAuditEventsForAccount(account.account_uuid)).toMatchObject([
        {
          id: "event-source-zh-1",
          event_type: "source_context_built",
          subject_type: "ai_run",
          subject_id: "run-source-zh-1"
        }
      ]);
    } finally {
      db.close();
    }
  });

  it("rejects source context packages whose material scores do not match materials", () => {
    const db = openMigratedTestDb();
    try {
      const { repo, account } = seedAccounts(db);
      const sourceContext = buildSourceContext({
        account,
        topic: agentWorkflowReleaseTopic(),
        materials: sourceMaterials(account),
        recentPublishedPosts: recentPublishedPosts(account),
        collectedAt: now,
        materialsLimit: 2
      });

      expectLocalError(() =>
        recordSourceContextIngestion({
          repo,
          sourceContext: {
            ...sourceContext,
            materialScores: {
              [sourceContext.materials[0].id]: sourceContext.materialScores[sourceContext.materials[0].id]
            }
          },
          runId: "run-source-bad-score-1",
          auditEventId: "event-source-bad-score-1",
          traceId: "trace-source-bad-score-1",
          startedAt: now,
          finishedAt: "2026-06-23T06:00:05.000Z"
        })
      );

      expectLocalError(() =>
        recordSourceContextIngestion({
          repo,
          sourceContext: {
            ...sourceContext,
            materialScores: {
              ...sourceContext.materialScores,
              "unknown-material": 1
            }
          },
          runId: "run-source-bad-score-2",
          auditEventId: "event-source-bad-score-2",
          traceId: "trace-source-bad-score-2",
          startedAt: now,
          finishedAt: "2026-06-23T06:00:05.000Z"
        })
      );

      expect(repo.listAiRunsForAccount(account.account_uuid)).toHaveLength(0);
      expect(repo.listEvidenceRefsForAccount(account.account_uuid)).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});

function accountByKey(accountKey: string): AccountConfig {
  const registry = parseAccountRegistryConfig(accountsExample);
  return resolveAccountRef(registry, { accountKey }).account;
}

function accountSnapshot(accountKey: string) {
  const registry = parseAccountRegistryConfig(accountsExample);
  return createAccountConfigSnapshot({
    registry,
    ref: { accountKey },
    capturedAt: now
  });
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

function agentWorkflowReleaseTopic() {
  return {
    id: "topic-agent-workflow-release",
    label: "AI agent workflow release",
    reason: "官方资料确认新版本、支持范围和迁移期限。",
    keywords: ["AI", "workflow", "release"]
  };
}

function sourceMaterials(account: AccountConfig): SourceMaterialInput[] {
  return [
    {
      id: "material-web-1",
      accountUuid: account.account_uuid,
      sourceType: "web_page",
      provider: "manual_fixture",
      sourceRef: "release:agent-workflow-2",
      sourceUrl: "https://example.com/agent-workflow-2",
      title: "Agent Workflow 2.0 migration notes",
      summary: "官方迁移说明确认旧插件接口将在 90 天后移除。",
      capturedAt: "2026-06-23T05:45:00.000Z",
      topicTags: ["AI", "workflow", "release"]
    },
    {
      id: "material-hot-x-1",
      accountUuid: account.account_uuid,
      sourceType: "public_x_post",
      provider: "twitterapi.io",
      sourceRef: "tweet:hot-ai-workflow",
      title: "Agent Workflow 2.0 release",
      text: "Northstar released Agent Workflow 2.0 with support for three code hosting platforms.",
      capturedAt: "2026-06-23T05:50:00.000Z",
      topicTags: ["AI", "workflow", "release"],
      authorHandle: "example_author",
      engagement: {
        likeCount: 800,
        repostCount: 120,
        replyCount: 30,
        bookmarkCount: 140,
        viewCount: 100_000
      }
    },
    {
      id: "material-excluded-politics",
      accountUuid: account.account_uuid,
      sourceType: "manual_note",
      provider: "manual_fixture",
      sourceRef: "note:politics-ai",
      summary: "politics 相关争议不进入这个账号的选题。",
      capturedAt: "2026-06-23T05:55:00.000Z",
      topicTags: ["politics", "AI"]
    }
  ];
}

function recentPublishedPosts(account: AccountConfig): RecentPublishedPostInput[] {
  return [
    {
      id: "recent-1",
      accountUuid: account.account_uuid,
      text: "Lumen 发布 Voice Mini，模型包为 420 MB，首批支持普通话和英语。",
      publishedAt: "2026-06-22T10:00:00.000Z",
    },
    {
      id: "recent-2",
      accountUuid: account.account_uuid,
      text: "AtlasDB 2.4 默认启用新存储格式，旧版本无法直接读取。",
      publishedAt: "2026-06-22T16:00:00.000Z",
    },
    {
      id: "recent-3",
      accountUuid: account.account_uuid,
      text: "CloudForge 下月把计费单位从请求次数改成计算时间。",
      publishedAt: "2026-06-21T16:00:00.000Z",
    }
  ];
}

function seedAccounts(db: DatabaseSync): {
  repo: RuntimeRepository;
  account: AccountConfig;
} {
  const repo = new RuntimeRepository(db);
  const registry = parseAccountRegistryConfig(accountsExample);
  for (const account of registry.config.accounts) {
    repo.upsertAccount(account, now);
  }

  return {
    repo,
    account: resolveAccountRef(registry, { accountKey: "zh-tech" }).account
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

function expectLocalError(fn: () => unknown): void {
  try {
    fn();
    throw new Error("expected ApiError");
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.provider).toBe("local");
    expect(apiError.code).toBe("invalid_request");
    expect(apiError.stage).toBe("source_ingestion");
  }
}
