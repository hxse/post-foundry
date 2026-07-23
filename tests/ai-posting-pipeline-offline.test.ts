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
  parseAiPostingDraftOutput,
  recordDraftRun,
  type AiPostingDraft,
  type DraftEvidenceMaterial,
  type DraftRunInputPackage,
  type RecentPublishedPost
} from "../src/lib/drafts/ai-posting-pipeline";
import { evaluateAutonomousPublishingPolicy } from "../src/lib/policy/automation";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";

const now = "2026-06-23T05:00:00.000Z";
const promptText = "SECRET ACCOUNT PROMPT: 事实优先、信息密集、判断克制。";

describe("AI posting pipeline baseline", () => {
  it("builds an auditable draft input package without persisting prompt plaintext", () => {
    const { account, inputPackage } = buildDraftInputPackage();
    const serialized = JSON.stringify(inputPackage);

    expect(inputPackage.kind).toBe("ai_posting_draft_input_v1");
    expect(inputPackage.account).toMatchObject({
      accountUuid: account.account_uuid,
      accountKey: "zh-tech",
      configVersion: account.config_version,
      language: "zh-CN"
    });
    expect(inputPackage.account.configHash).toMatch(/^[a-f0-9]{64}$/);
    expect(inputPackage.prompt).toEqual({
      source: "file",
      promptSha256: sha256(promptText),
      promptPath: "secrets/prompts/test.md"
    });
    expect(inputPackage.materials.map((material) => material.id)).toEqual(["material-hot-post-1", "material-news-1"]);
    expect(inputPackage.recentPublishedPosts).toHaveLength(2);
    expect(serialized).not.toContain(promptText);
    expect(serialized).not.toContain("SECRET ACCOUNT PROMPT");
  });

  it("keeps draft input valid when account profile omits structured topics", () => {
    const registry = parseAccountRegistryConfig(accountsExample);
    const baseAccount = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
    const account: AccountConfig = {
      ...baseAccount,
      topics: {
        include: [],
        exclude: baseAccount.topics.exclude
      }
    };
    const snapshot = createAccountConfigSnapshot({
      registry,
      ref: { accountKey: "zh-tech" },
      capturedAt: now
    });
    const prompt: EditorialPrompt = {
      accountKey: "zh-tech",
      source: "file",
      prompt: promptText,
      promptSha256: sha256(promptText),
      promptPath: "secrets/prompts/test.md",
      publicXSearchSeeds: ["AI"]
    };

    const inputPackage = createDraftRunInputPackage({
      account,
      configSnapshot: snapshot,
      prompt,
      topic: {
        id: "topic-frontier-tech",
        label: "前沿科技",
        reason: "prompt-derived topic selected from public X materials",
        keywords: ["前沿科技", "AI"]
      },
      materials: draftMaterials(),
      recentPublishedPosts: []
    });

    expect(inputPackage.account.topics.include).toEqual(["前沿科技", "AI"]);
    expect(() =>
      parseAiPostingDraftOutput({
        inputPackage,
        output: {
          draft_id: "draft-frontier-tech",
          post_text: "Northstar 发布了 CodeKit 3.0，官方测试中冷启动从 1.8 秒降到 0.9 秒。",
          topic_tags: ["前沿科技", "AI"],
          evidence_ids: ["material-hot-post-1"]
        }
      })
    ).not.toThrow();
  });

  it("parses natural draft output and prepares a policy candidate", () => {
    const { inputPackage } = buildDraftInputPackage();
    const draft = parseAiPostingDraftOutput({
      inputPackage,
      output: {
        draft_id: "draft-zh-1",
        post_text: "Northstar 发布 CodeKit 3.0，官方测试中冷启动从 1.8 秒降到 0.9 秒。旧插件 API 将在 90 天后移除。",
        topic_tags: ["AI", "devtools"],
        evidence_ids: ["material-hot-post-1"],
        internal_notes: "内部记录可以结构化，但 post_text 必须自然。"
      }
    });
    const gate = evaluateDraftForPosting({
      draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("ready");
    expect(gate.status === "ready" ? gate.candidate : undefined).toEqual({
      id: "draft-zh-1",
      text: "Northstar 发布 CodeKit 3.0，官方测试中冷启动从 1.8 秒降到 0.9 秒。旧插件 API 将在 90 天后移除。",
      verificationUrls: [],
      topicTags: ["AI", "devtools"],
      evidenceIds: ["material-hot-post-1"]
    });
  });

  it("blocks formatted or debug-looking external post text before policy evaluation", () => {
    const { inputPackage } = buildDraftInputPackage();
    const draft = parseAiPostingDraftOutput({
      inputPackage,
      output: {
        draft_id: "draft-format-1",
        post_text: "结论：\n- AI 工作流要先记录判断\n- 再复盘结果",
        topic_tags: ["AI"],
        evidence_ids: ["material-hot-post-1"]
      }
    });
    const gate = evaluateDraftForPosting({
      draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("blocked");
    expect(gate.status === "blocked" ? gate.reasons.map((reason) => reason.code) : []).toContain("formatted_post_text");

    const stiltedDraft = parseAiPostingDraftOutput({
      inputPackage,
      output: {
        draft_id: "draft-stilted-1",
        post_text: "后量子密码学迁移最容易被想成算法升级，其实更像一次全网资产盘点：哪些系统在用旧加密、哪些数据要长期保密、哪些供应商会拖慢节奏。2030/2031 这种时间表看着远，放到政府和大企业 IT 里并不宽裕。",
        topic_tags: ["前沿科技", "AI"],
        evidence_ids: ["material-hot-post-1"]
      }
    });
    const stiltedGate = evaluateDraftForPosting({
      draft: stiltedDraft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });
    expect(stiltedGate.status).toBe("blocked");
    expect(stiltedGate.status === "blocked" ? stiltedGate.reasons.map((reason) => reason.code) : []).toContain("stilted_post_text");

    const debugDraft = parseAiPostingDraftOutput({
      inputPackage,
      output: {
        draft_id: "draft-debug-1",
        post_text: "PostFoundry .009 smoke test",
        topic_tags: ["AI"],
        evidence_ids: ["material-hot-post-1"]
      }
    });
    const debugGate = evaluateDraftForPosting({
      draft: debugDraft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });
    expect(debugGate.status).toBe("blocked");
    expect(debugGate.status === "blocked" ? debugGate.reasons.map((reason) => reason.code) : []).toContain("debug_post_text");
  });

  it("lets policy skip drafts above the automatic post limit", () => {
    const { inputPackage } = buildDraftInputPackage();
    const draft: AiPostingDraft = {
      id: "draft-long-1",
      accountUuid: inputPackage.account.accountUuid,
      accountKey: inputPackage.account.accountKey,
      topicId: inputPackage.topic.id,
      postText: `AI ${"产品判断需要把资料、上下文、假设和复盘都连起来，".repeat(18)}`,
      verificationUrls: [],
      topicTags: ["AI"],
      evidenceIds: ["material-hot-post-1"]
    };
    const gate = evaluateDraftForPosting({
      draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("ready");
    const decision = evaluateAutonomousPublishingPolicy({
      account: withRealPostingEnabled(accountByKey("zh-tech")),
      candidate: gate.status === "ready" ? gate.candidate : undefined,
      context: basePolicyContext()
    });
    expect(decision.decision).toMatchObject({ outcome: "skip", reason: "post_too_long", candidateId: draft.id });
  });

  it("blocks extreme drafts before policy", () => {
    const { inputPackage } = buildDraftInputPackage();
    const draft: AiPostingDraft = {
      id: "draft-extreme-long-1",
      accountUuid: inputPackage.account.accountUuid,
      accountKey: inputPackage.account.accountKey,
      topicId: inputPackage.topic.id,
      postText: `AI ${"很长".repeat(12_501)}`,
      verificationUrls: [],
      topicTags: ["AI"],
      evidenceIds: ["material-hot-post-1"]
    };
    const gate = evaluateDraftForPosting({
      draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("blocked");
    expect(gate.status === "blocked" ? gate.reasons.map((reason) => reason.code) : []).toContain("post_text_too_long");
  });

  it("reuses the real-post debug marker policy for draft post text", () => {
    const { inputPackage } = buildDraftInputPackage();
    const examples = [
      ".009",
      "dry-run draft",
      "testing the posting pipeline",
      "这是一条验收发帖",
      "调试一下 AI 发帖"
    ];

    for (const [index, text] of examples.entries()) {
      const draft = parseAiPostingDraftOutput({
        inputPackage,
        output: {
          draft_id: `draft-debug-marker-${index}`,
          post_text: text,
          topic_tags: ["AI"],
          evidence_ids: ["material-hot-post-1"]
        }
      });
      const gate = evaluateDraftForPosting({
        draft,
        recentPublishedPosts: inputPackage.recentPublishedPosts
      });

      expect(gate.status).toBe("blocked");
      expect(gate.status === "blocked" ? gate.reasons.map((reason) => reason.code) : []).toContain("debug_post_text");
    }
  });

  it("blocks obvious semantic repetition against recent account posts", () => {
    const { inputPackage } = buildDraftInputPackage();
    const duplicateDraft = parseAiPostingDraftOutput({
      inputPackage,
      output: {
        draft_id: "draft-duplicate-1",
        post_text: "Lumen 发布 Voice Mini，模型包为 420 MB，首批支持普通话和英语。",
        topic_tags: ["AI"],
        evidence_ids: ["material-hot-post-1"]
      }
    });
    const gate = evaluateDraftForPosting({
      draft: duplicateDraft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("blocked");
    expect(gate.duplicateCheck.status).toBe("duplicate");
    expect(gate.status === "blocked" ? gate.reasons.map((reason) => reason.code) : []).toContain("recent_duplicate");
  });

  it("feeds ready candidates into the autonomous policy schema", () => {
    const { account, inputPackage } = buildDraftInputPackage();
    const draft = naturalDraft(inputPackage);
    const gate = evaluateDraftForPosting({
      draft,
      recentPublishedPosts: inputPackage.recentPublishedPosts
    });

    expect(gate.status).toBe("ready");
    const decision = evaluateAutonomousPublishingPolicy({
      account: withRealPostingEnabled(account),
      candidate: gate.status === "ready" ? gate.candidate : undefined,
      context: basePolicyContext()
    });

    expect(decision.decision).toMatchObject({ outcome: "publish", candidateId: draft.id });
  });

  it("records draft runs, evidence refs, and audit events without storing prompt plaintext", () => {
    const db = openMigratedTestDb();
    try {
      const { repo, account, inputPackage } = seedDraftRuntime(db);
      const draft = naturalDraft(inputPackage);
      const pollutedInputPackage = {
        ...inputPackage,
        leakedPrompt: promptText,
        account: {
          ...inputPackage.account,
          leakedPrompt: promptText
        },
        prompt: {
          ...inputPackage.prompt,
          prompt: promptText,
          plaintext: promptText
        },
        topic: {
          ...inputPackage.topic,
          leakedPrompt: promptText
        }
      } as unknown as DraftRunInputPackage;

      recordDraftRun({
        repo,
        inputPackage: pollutedInputPackage,
        draft,
        runId: "run-draft-zh-1",
        auditEventId: "event-draft-zh-1",
        traceId: "trace-draft-zh-1",
        startedAt: now,
        finishedAt: "2026-06-23T05:00:05.000Z"
      });

      const runs = repo.listAiRunsForAccount(account.account_uuid);
      expect(runs).toMatchObject([
        {
          id: "run-draft-zh-1",
          purpose: "ai_posting_draft",
          status: "succeeded"
        }
      ]);
      expect(runs[0].input_json).not.toContain(promptText);
      expect(runs[0].input_json).not.toContain("SECRET ACCOUNT PROMPT");
      expect(runs[0].input_json).not.toContain("leakedPrompt");
      expect(runs[0].input_json).not.toContain("plaintext");
      expect(runs[0].input_json).toContain(sha256(promptText));
      expect(runs[0].output_json).toContain(draft.postText);
      expect(repo.listEvidenceRefsForAccount(account.account_uuid)).toHaveLength(1);
      expect(repo.listAuditEventsForAccount(account.account_uuid)).toMatchObject([
        {
          id: "event-draft-zh-1",
          event_type: "ai_draft_created",
          subject_type: "ai_run",
          subject_id: "run-draft-zh-1"
        }
      ]);
    } finally {
      db.close();
    }
  });

  it("rejects drafts that cite evidence not present in the input package", () => {
    const { inputPackage } = buildDraftInputPackage();

    expectLocalError(() =>
      parseAiPostingDraftOutput({
        inputPackage,
        output: {
          draft_id: "draft-bad-evidence",
          post_text: "AI 判断要建立在能回看的资料上。",
          topic_tags: ["AI"],
          evidence_ids: ["missing-material"]
        }
      })
    );
  });
});

function buildDraftInputPackage(): {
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
  const prompt: EditorialPrompt = {
    accountKey: "zh-tech",
    source: "file",
    prompt: promptText,
    promptSha256: sha256(promptText),
    promptPath: "secrets/prompts/test.md",
    publicXSearchSeeds: ["AI"]
  };

  return {
    account,
    inputPackage: createDraftRunInputPackage({
      account,
      configSnapshot: snapshot,
      configSnapshotId: "snapshot-zh-tech-1",
      prompt,
      topic: {
        id: "topic-ai-workflow-context",
        label: "AI workflow context",
        reason: "官方发布资料给出了 CodeKit 3.0 的性能数据和插件迁移期限。",
        keywords: ["CodeKit", "release", "devtools"]
      },
      materials: draftMaterials(),
      recentPublishedPosts: recentPublishedPosts()
    })
  };
}

function seedDraftRuntime(db: DatabaseSync): {
  repo: RuntimeRepository;
  account: AccountConfig;
  inputPackage: DraftRunInputPackage;
} {
  const repo = new RuntimeRepository(db);
  const registry = parseAccountRegistryConfig(accountsExample);
  for (const account of registry.config.accounts) {
    repo.upsertAccount(account, now);
  }

  const { account, inputPackage } = buildDraftInputPackage();
  return {
    repo,
    account,
    inputPackage
  };
}

function naturalDraft(inputPackage: DraftRunInputPackage): AiPostingDraft {
  return parseAiPostingDraftOutput({
    inputPackage,
    output: {
      draft_id: "draft-zh-record-1",
      post_text: "Northstar 发布 CodeKit 3.0，官方测试中冷启动从 1.8 秒降到 0.9 秒。旧插件 API 将在 90 天后移除。",
      topic_tags: ["AI", "devtools"],
      evidence_ids: ["material-hot-post-1"],
      internal_notes: "structured audit note"
    }
  });
}

function draftMaterials(): DraftEvidenceMaterial[] {
  return [
    {
      id: "material-hot-post-1",
      sourceType: "public_x_post",
      provider: "twitterapi.io",
      sourceRef: "tweet:example-hot-post-1",
      title: "CodeKit 3.0 release",
      summary: "Northstar 发布 CodeKit 3.0，并公布冷启动性能数据。",
      capturedAt: "2026-06-23T04:45:00.000Z"
    },
    {
      id: "material-news-1",
      sourceType: "web_page",
      provider: "manual_fixture",
      sourceRef: "release:codekit-3",
      sourceUrl: "https://example.com/codekit-3",
      title: "CodeKit 3.0 migration notes",
      summary: "官方迁移说明确认旧插件 API 将在 90 天后移除。",
      capturedAt: "2026-06-23T04:50:00.000Z"
    }
  ];
}

function recentPublishedPosts(): RecentPublishedPost[] {
  return [
    {
      id: "recent-post-1",
      text: "Lumen 发布 Voice Mini，模型包为 420 MB，首批支持普通话和英语。",
      publishedAt: "2026-06-22T10:00:00.000Z",
    },
    {
      id: "recent-post-2",
      text: "AtlasDB 2.4 默认启用新存储格式，旧版本无法直接读取。",
      publishedAt: "2026-06-22T16:00:00.000Z",
    }
  ];
}

function accountByKey(accountKey: string): AccountConfig {
  const registry = parseAccountRegistryConfig(accountsExample);
  return resolveAccountRef(registry, { accountKey }).account;
}

function withRealPostingEnabled(account: AccountConfig): AccountConfig {
  return {
    ...account,
    posting: {
      ...account.posting,
      real_posting_enabled: true
    }
  };
}

function basePolicyContext() {
  return {
    evaluatedAt: now,
    postedTodayCount: 0,
    lastPostedAt: "2026-06-22T20:00:00.000Z"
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
    expect(apiError.stage).toBe("ai_posting_pipeline");
  }
}
