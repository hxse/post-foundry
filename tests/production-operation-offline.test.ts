import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import accountsExample from "./fixtures/accounts";
import type { EditorialPrompt } from "../src/lib/accounts/account-prompt";
import { createAccountConfigSnapshot, parseAccountRegistryConfig, resolveAccountRef, type AccountConfig, type AccountRegistry } from "../src/lib/accounts/registry";
import { ApiError } from "../src/lib/api/errors";
import { loadRecentPublishedPosts } from "../src/lib/context/recent-published-posts";
import { createProductionOperationExecutor } from "../src/lib/orchestration/production-operation-executor";
import { buildResearchPreviewReport, runResearchDraftCore } from "../src/lib/orchestration/research-draft-core";
import { runOnlineOperationOnce } from "../src/lib/orchestration/online-runner";
import type { ProductionDraftGenerationInput, ProductionDraftGenerator } from "../src/lib/llm/production-draft-generator";
import type { PublicXDataProvider, PublicXPostSnapshot, PublicXSearchInput } from "../src/lib/providers/public-x";
import type { TelegramSendMessageInput, TelegramSentMessage } from "../src/lib/providers/telegram-notifier";
import type { XPostInput, XPostOutput } from "../src/lib/providers/x-official-publisher";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";

const now = "2026-06-24T04:00:00.000Z";
const promptText = "账号定位：中文技术新闻。\n写作规则：事实优先、信息密集、判断克制。";

describe("production v0 operation loop", () => {
  it("runs source, topic, context, LLM draft, policy, and X auto-post through one production trace", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakePublicXProvider();
      const draftGenerator = fakeDraftGenerator(naturalDraftOutput("draft-prod-auto-1"));
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-auto-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: publicX,
          draftGenerator,
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "completed",
        finalAction: "x_official_auto_post",
        summary: {
          executor: "production_operation_v0",
          source_collection_status: "succeeded",
          draft_id: "draft-prod-auto-1",
          draft_gate_status: "ready",
          policy_outcome: "publish",
          final_action_kind: "x_auto_post",
          tweet_id: "tweet-prod-1",
          post_readback_status: "confirmed",
          post_readback_text_matches_candidate: true,
          post_readback_like_count: 12,
          post_readback_view_count: 1200
        }
      });
      expect(publicX.calls).toEqual([{ query: "AI", limit: 2 }]);
      expect(publicX.lookups).toEqual(["tweet-prod-1"]);
      expect(draftGenerator.requests).toHaveLength(1);
      expect(draftGenerator.requests[0].prompt.prompt).toBe(promptText);
      expect(autoPoster.posts).toEqual([
        {
          accountKey: "zh-tech",
          text: naturalDraftOutput("draft-prod-auto-1").post_text,
          dryRun: false
        }
      ]);
      expect(notifier.messages).toHaveLength(0);

      const runs = repo.listAiRunsForAccount(account.account_uuid);
      expect(runs.map((run) => run.purpose)).toEqual(
        expect.arrayContaining(["public_x_source_collection", "topic_radar_selection", "source_context_ingestion", "ai_posting_draft", "autonomous_publishing"])
      );
      expect(JSON.stringify(runs)).not.toContain(promptText);
      expect(JSON.stringify(runs)).toContain(sha256(promptText));
      expect(repo.listApiCallAuditForAccount(account.account_uuid).map((audit) => `${audit.provider}:${audit.operation}:${audit.status}`)).toEqual(
        expect.arrayContaining([
          "twitterapi.io:public_x_search:succeeded",
          "codex:llm_draft_generation:succeeded",
          "twitterapi.io:public_x_post_readback:succeeded"
        ])
      );
      expect(repo.listAiDecisionsForAccount(account.account_uuid)).toMatchObject([
        {
          outcome: "publish"
        }
      ]);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "x_official_auto_post",
          status: "succeeded"
        }
      ]);
      expect(repo.listAuditEventsForAccount(account.account_uuid).map((event) => event.event_type)).toEqual(
        expect.arrayContaining([
          "topic_selected",
          "source_context_built",
          "ai_draft_created",
          "autonomous_publishing_decided",
          "x_official_auto_post_created",
          "x_post_readback_confirmed"
        ])
      );
      expect(repo.listEvidenceRefsForAccount(account.account_uuid)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "trace-prod-v0-auto-1:post-readback-evidence",
            source_type: "public_x_post",
            provider: "twitterapi.io",
            source_ref: "tweet:tweet-prod-1"
          })
        ])
      );
      const recentPublishedPosts = loadRecentPublishedPosts(repo, account.account_uuid, 1);
      expect(recentPublishedPosts).toEqual([
        {
          id: "tweet-prod-1",
          accountUuid: account.account_uuid,
          text: naturalDraftOutput("draft-prod-auto-1").post_text,
          publishedAt: now
        }
      ]);
      expect(JSON.stringify(recentPublishedPosts)).not.toContain("likeCount");
      const enAccount = resolveAccountRef(registry, { accountKey: "en-tech" }).account;
      expect(loadRecentPublishedPosts(repo, enAccount.account_uuid, 1)).toEqual([]);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });


  it("builds a report through the shared research core without policy or publishing actions", async () => {
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakePublicXProvider();
      const draftOutput = naturalDraftOutput("draft-prod-preview-1");
      const draftGenerator = fakeDraftGenerator(draftOutput);
      repo.upsertAccount(account, now);
      const configSnapshot = createAccountConfigSnapshot({ registry, ref: { accountKey: "zh-tech" }, capturedAt: now });
      const result = await runResearchDraftCore({
        account,
        configSnapshot,
        configSnapshotId: repo.saveConfigSnapshot(configSnapshot),
        editorialPrompt: initialPrompt("zh-tech"),
        publicXProvider: publicX,
        draftGenerator,
        repo,
        recentPublishedPosts: [],
        limits: { maxQueries: 1, perQueryLimit: 2 },
        traceId: "trace-research-preview-1",
        generatedAt: now
      });
      const report = buildResearchPreviewReport({
        accountKey: "zh-tech",
        promptSha256: initialPrompt("zh-tech").promptSha256,
        generatedAt: now,
        result
      });
      expect(report).toMatchObject({
        kind: "research_preview_v1",
        accountKey: "zh-tech",
        guarantees: {
          postingCapability: "absent",
          productionStateMutated: false,
          persistentCodexSession: false
        }
      });
      expect(report.contentGate).toEqual({ status: "ready", reasons: [] });
      expect(report.draft?.postText).toBe(draftOutput.post_text);
      expect(report.usage.publicXRequestUnits).toBe(1);
      for (const contentGate of [
        { status: "empty", stage: "source", reasons: ["no_source_materials"] },
        { status: "blocked", stage: "topic", reasons: ["no_eligible_topic"] },
        { status: "blocked", stage: "draft", reasons: ["formatted_post_text"] }
      ] as const) {
        const gatedReport = buildResearchPreviewReport({
          accountKey: "zh-tech",
          promptSha256: initialPrompt("zh-tech").promptSha256,
          generatedAt: now,
          result: { ...result, contentGate: { ...contentGate, reasons: [...contentGate.reasons] } }
        });
        expect(gatedReport.contentGate).toEqual({ status: contentGate.status, reasons: [...contentGate.reasons] });
      }
      expect(JSON.stringify(report)).not.toContain(promptText);
      expect(JSON.stringify(report)).not.toContain("rawBody");
      expect(publicX.calls).toEqual([{ query: "AI", limit: 2 }]);
      expect(publicX.lookups).toHaveLength(0);
      expect(repo.listAiDecisionsForAccount(account.account_uuid)).toHaveLength(0);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toHaveLength(0);
      expect(repo.listApiCallAuditForAccount(account.account_uuid).map((audit) => audit.operation)).toEqual(
        expect.arrayContaining(["public_x_search", "llm_draft_generation"])
      );
    } finally {
      db.close();
    }
  });

  it("keeps the posted action succeeded when third-party readback has not indexed the post yet", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakePublicXProvider({ readback: "missing" });
      const autoPoster = fakeAutoPoster();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-readback-missing-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: publicX,
          draftGenerator: fakeDraftGenerator(naturalDraftOutput("draft-prod-readback-missing-1")),
          autoPoster,
          notificationSender: fakeNotifier(),
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "completed",
        finalAction: "x_official_auto_post",
        summary: {
          final_action_kind: "x_auto_post",
          tweet_id: "tweet-prod-1",
          post_readback_status: "not_found"
        }
      });
      expect(publicX.lookups).toEqual(["tweet-prod-1"]);
      expect(autoPoster.posts).toHaveLength(1);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "x_official_auto_post",
          status: "succeeded"
        }
      ]);
      expect(repo.listAuditEventsForAccount(account.account_uuid).map((event) => event.event_type)).toEqual(
        expect.arrayContaining(["x_official_auto_post_created", "x_post_readback_not_found"])
      );
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records failed readback without failing the posted action", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakePublicXProvider({ readback: "failed" });
      const autoPoster = fakeAutoPoster();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-readback-failed-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: publicX,
          draftGenerator: fakeDraftGenerator(naturalDraftOutput("draft-prod-readback-failed-1")),
          autoPoster,
          notificationSender: fakeNotifier(),
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "completed",
        finalAction: "x_official_auto_post",
        summary: {
          final_action_kind: "x_auto_post",
          tweet_id: "tweet-prod-1",
          post_readback_status: "failed"
        }
      });
      expect(publicX.lookups).toEqual(["tweet-prod-1"]);
      expect(autoPoster.posts).toHaveLength(1);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "x_official_auto_post",
          status: "succeeded"
        }
      ]);
      expect(repo.listApiCallAuditForAccount(account.account_uuid).map((audit) => [audit.provider, audit.operation, audit.status].join(":"))).toEqual(
        expect.arrayContaining(["twitterapi.io:public_x_post_readback:failed"])
      );
      expect(repo.listAuditEventsForAccount(account.account_uuid).map((event) => event.event_type)).toEqual(
        expect.arrayContaining(["x_official_auto_post_created", "x_post_readback_failed"])
      );
      expect(repo.listEvidenceRefsForAccount(account.account_uuid).map((ref) => ref.id)).not.toContain("trace-prod-v0-readback-failed-1:post-readback-evidence");
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("skips a verified-link draft and sends a selective notification without X posting", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-link-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: fakePublicXProvider(),
          draftGenerator: fakeDraftGenerator({
            draft_id: "draft-prod-link-1",
            post_text: "AI 工作流的讨论可以先看这份资料：https://x.com/ai_builder/status/tweet-ai-1",
            verification_urls: ["https://x.com/ai_builder/status/tweet-ai-1"],
            topic_tags: ["AI"],
            evidence_ids: ["public-x:tweet-ai-1"],
            internal_notes: "link branch"
          }),
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "skipped",
        finalAction: "production_skip",
        summary: {
          policy_outcome: "skip",
          skip_reason: "manual_publish_recommended",
          final_action_kind: "production_skip",
          telegram_delivery_status: "sent"
        }
      });
      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(1);
      expect(notifier.messages[0].text).toContain("https://x.com/ai_builder/status/tweet-ai-1");
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "production_skip",
          status: "skipped"
        },
        {
          action_type: "telegram_selective_notification",
          status: "succeeded"
        }
      ]);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("notifies immediate auth incidents and only the third repeated provider failure", async () => {
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const notifier = fakeNotifier();
      const failure = { code: "network_error" as const, provider: "twitterapi.io" as const, stage: "search" };
      const provider: PublicXDataProvider = {
        searchPosts: async () => { throw new ApiError({ ...failure, message: "offline provider failure" }); },
        getPostById: async () => undefined
      };
      const operation = createProductionOperationExecutor({
        repo,
        registry,
        accountKey: "zh-tech",
        publicXProvider: provider,
        draftGenerator: fakeDraftGenerator(naturalDraftOutput("unused")),
        autoPoster: fakeAutoPoster(),
        notificationSender: notifier,
        loadPrompt: () => initialPrompt("zh-tech"),
        maxQueries: 1
      });

      for (let index = 1; index <= 3; index += 1) {
        await expect(operation({
          accountKey: "zh-tech",
          traceId: `trace-persistent-provider-${index}`,
          entrypoint: "prod-online-run-once",
          startedAt: now
        })).rejects.toMatchObject(failure);
      }
      expect(notifier.messages).toHaveLength(1);
      expect(notifier.messages[0].text).toContain("persistent_provider_failure");

      const authOperation = createProductionOperationExecutor({
        repo,
        registry,
        accountKey: "zh-tech",
        publicXProvider: {
          searchPosts: async () => {
            throw new ApiError({ code: "unauthorized", provider: "twitterapi.io", stage: "search", message: "offline auth failure" });
          },
          getPostById: async () => undefined
        },
        draftGenerator: fakeDraftGenerator(naturalDraftOutput("unused-auth")),
        autoPoster: fakeAutoPoster(),
        notificationSender: notifier,
        loadPrompt: () => initialPrompt("zh-tech"),
        maxQueries: 1
      });
      await expect(authOperation({
        accountKey: "zh-tech",
        traceId: "trace-provider-auth",
        entrypoint: "prod-online-run-once",
        startedAt: now
      })).rejects.toMatchObject({ code: "unauthorized" });
      expect(notifier.messages).toHaveLength(2);
      expect(notifier.messages[1].text).toContain("provider_auth_invalid");
    } finally {
      db.close();
    }
  });

  it("stops formatted drafts at the draft gate before policy and final providers", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-blocked-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: fakePublicXProvider(),
          draftGenerator: fakeDraftGenerator({
            draft_id: "draft-prod-blocked-1",
            post_text: "结论：\n- AI 工作流需要记录判断\n- 再复盘结果",
            verification_urls: [],
            topic_tags: ["AI"],
            evidence_ids: ["public-x:tweet-ai-1"],
            internal_notes: "formatted branch"
          }),
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "skipped",
        finalAction: "production_skip",
        summary: {
          draft_gate_status: "blocked",
          final_action_kind: "production_skip"
        }
      });
      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(0);
      expect(repo.listAiDecisionsForAccount(account.account_uuid)).toHaveLength(0);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "production_skip",
          status: "skipped"
        }
      ]);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records a failed draft run when successful LLM output cannot be parsed", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();

      await expect(
        runOnlineOperationOnce({
          accountKey: "zh-tech",
          lockDir: dir,
          traceId: "trace-prod-v0-parse-failed-1",
          now: fixedNow(now),
          enableHeartbeat: false,
          operation: createProductionOperationExecutor({
            repo,
            registry,
            accountKey: "zh-tech",
            publicXProvider: fakePublicXProvider(),
            draftGenerator: fakeDraftGenerator({
              draft_id: "draft-prod-parse-failed-1",
              post_text: "AI 判断需要证据，但证据引用也必须能被回放。",
              verification_urls: [],
              topic_tags: ["AI"],
              evidence_ids: ["missing-evidence-id"],
              internal_notes: "invalid evidence branch"
            }),
            autoPoster,
            notificationSender: notifier,
            loadPrompt: () => initialPrompt("zh-tech"),
            maxQueries: 1,
            perQueryLimit: 2
          })
        })
      ).rejects.toThrow(/draft references unknown evidence id/);

      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(0);
      expect(repo.listApiCallAuditForAccount(account.account_uuid).map((audit) => [audit.provider, audit.operation, audit.status].join(":"))).toEqual(
        expect.arrayContaining(["twitterapi.io:public_x_search:succeeded", "codex:llm_draft_generation:succeeded"])
      );
      expect(repo.listAiRunsForAccount(account.account_uuid)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "trace-prod-v0-parse-failed-1:draft-run",
            purpose: "ai_posting_draft",
            status: "failed"
          })
        ])
      );
      expect(repo.listAuditEventsForAccount(account.account_uuid)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "trace-prod-v0-parse-failed-1:draft-event",
            event_type: "ai_draft_failed"
          })
        ])
      );
      expect(repo.listAiDecisionsForAccount(account.account_uuid)).toHaveLength(0);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toHaveLength(0);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records a normal policy skip for ineligible drafts", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-skip-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: fakePublicXProvider(),
          draftGenerator: fakeDraftGenerator({
            draft_id: "draft-prod-skip-1",
            post_text: "politics 话题不应该混进这个账号。",
            verification_urls: [],
            topic_tags: ["politics"],
            evidence_ids: ["public-x:tweet-ai-1"],
            internal_notes: "skip branch"
          }),
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => initialPrompt("zh-tech"),
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "skipped",
        finalAction: "production_skip",
        summary: {
          policy_outcome: "skip",
          skip_reason: "invalid_post_text",
          final_action_kind: "production_skip"
        }
      });
      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(0);
      expect(repo.listAiDecisionsForAccount(account.account_uuid)).toMatchObject([
        {
          outcome: "skip"
        }
      ]);
      expect(repo.listAiActionsForAccount(account.account_uuid)).toMatchObject([
        {
          action_type: "production_skip",
          status: "skipped"
        }
      ]);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("stops before prompt and downstream providers when source collection is skipped", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithPublicXDisabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakePublicXProvider();
      const draftGenerator = fakeDraftGenerator(naturalDraftOutput("draft-should-not-run"));
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();
      let promptLoads = 0;

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-source-skip-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: publicX,
          draftGenerator,
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => {
            promptLoads += 1;
            return initialPrompt("zh-tech");
          },
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "skipped",
        finalAction: "production_skip",
        summary: {
          source_collection_status: "skipped",
          skipped_reason: "no_source_materials"
        }
      });
      expect(publicX.calls).toHaveLength(0);
      expect(promptLoads).toBe(0);
      expect(draftGenerator.requests).toHaveLength(0);
      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(0);
      expect(repo.listAiRunsForAccount(account.account_uuid).map((run) => run.purpose)).toEqual(["public_x_source_collection"]);
      expect(repo.listApiCallAuditForAccount(account.account_uuid)).toHaveLength(0);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("stops before downstream providers when source collection returns no materials", async () => {
    const dir = await tempDir();
    const db = openMigratedTestDb();
    try {
      const repo = new RuntimeRepository(db);
      const registry = registryWithRealPostingEnabled("zh-tech");
      const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
      const publicX = fakeEmptyPublicXProvider();
      const draftGenerator = fakeDraftGenerator(naturalDraftOutput("draft-should-not-run"));
      const autoPoster = fakeAutoPoster();
      const notifier = fakeNotifier();
      let promptLoads = 0;

      const result = await runOnlineOperationOnce({
        accountKey: "zh-tech",
        lockDir: dir,
        traceId: "trace-prod-v0-source-empty-1",
        now: fixedNow(now),
        enableHeartbeat: false,
        operation: createProductionOperationExecutor({
          repo,
          registry,
          accountKey: "zh-tech",
          publicXProvider: publicX,
          draftGenerator,
          autoPoster,
          notificationSender: notifier,
          loadPrompt: () => {
            promptLoads += 1;
            return initialPrompt("zh-tech");
          },
          maxQueries: 1,
          perQueryLimit: 2
        })
      });

      expect(result).toMatchObject({
        outcome: "skipped",
        finalAction: "production_skip",
        summary: {
          source_collection_status: "succeeded",
          skipped_reason: "no_source_materials",
          material_count: 0
        }
      });
      expect(publicX.calls).toEqual([{ query: "AI", limit: 2 }]);
      expect(promptLoads).toBe(1);
      expect(draftGenerator.requests).toHaveLength(0);
      expect(autoPoster.posts).toHaveLength(0);
      expect(notifier.messages).toHaveLength(0);
      expect(repo.listAiRunsForAccount(account.account_uuid).map((run) => run.purpose)).toEqual(["public_x_source_collection"]);
      expect(repo.listApiCallAuditForAccount(account.account_uuid).map((audit) => [audit.provider, audit.operation, audit.status].join(":"))).toEqual([
        "twitterapi.io:public_x_search:succeeded"
      ]);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function registryWithRealPostingEnabled(accountKey: string): AccountRegistry {
  const config = JSON.parse(JSON.stringify(accountsExample)) as typeof accountsExample;
  const account = config.accounts.find((candidate) => candidate.account_key === accountKey);
  if (!account) {
    throw new Error(`missing account fixture: ${accountKey}`);
  }
  account.posting.real_posting_enabled = true;
  return parseAccountRegistryConfig(config);
}

function registryWithPublicXDisabled(accountKey: string): AccountRegistry {
  const config = JSON.parse(JSON.stringify(accountsExample)) as typeof accountsExample;
  const account = config.accounts.find((candidate) => candidate.account_key === accountKey);
  if (!account) {
    throw new Error(`missing account fixture: ${accountKey}`);
  }
  account.posting.real_posting_enabled = true;
  account.data_sources.public_x.enabled = false;
  return parseAccountRegistryConfig(config);
}

function fakePublicXProvider(options: { readback?: "confirmed" | "missing" | "failed" } = {}): PublicXDataProvider & {
  calls: PublicXSearchInput[];
  lookups: string[];
} {
  const calls: PublicXSearchInput[] = [];
  const lookups: string[] = [];
  return {
    calls,
    lookups,
    searchPosts: async (input) => {
      calls.push(input);
      const posts = [
        {
          id: "tweet-ai-1",
          text: "Northstar released CodeKit 3.0 and published a 90-day plugin migration window.",
          authorId: "author-ai-1",
          authorHandle: "ai_builder",
          createdAt: "2026-06-24T03:50:00.000Z",
          likeCount: 100,
          repostCount: 10,
          replyCount: 2,
          quoteCount: 1,
          bookmarkCount: 5,
          viewCount: 1000,
          url: "https://x.com/ai_builder/status/tweet-ai-1"
        }
      ].slice(0, input.limit);
      return {
        sourceProvider: "twitterapi.io",
        rawCount: posts.length,
        posts
      };
    },
    getPostById: async (id) => {
      lookups.push(id);
      if (options.readback === "missing") {
        return undefined;
      }
      if (options.readback === "failed") {
        throw new Error("TwitterAPI.io readback failed");
      }
      return publishedPostSnapshot(id, naturalDraftOutput("draft-prod-auto-1").post_text);
    }
  };
}

function fakeEmptyPublicXProvider(): PublicXDataProvider & { calls: PublicXSearchInput[]; lookups: string[] } {
  const calls: PublicXSearchInput[] = [];
  const lookups: string[] = [];
  return {
    calls,
    lookups,
    searchPosts: async (input) => {
      calls.push(input);
      return {
        sourceProvider: "twitterapi.io",
        rawCount: 0,
        posts: []
      };
    },
    getPostById: async (id) => {
      lookups.push(id);
      return undefined;
    }
  };
}

function publishedPostSnapshot(id: string, text: string): PublicXPostSnapshot {
  return {
    id,
    text,
    authorHandle: "example_author",
    authorId: "author-prod-1",
    createdAt: now,
    likeCount: 12,
    repostCount: 3,
    replyCount: 2,
    quoteCount: 1,
    bookmarkCount: 4,
    viewCount: 1200,
    url: `https://x.com/example_author/status/${id}`
  };
}

function fakeDraftGenerator(output: unknown): ProductionDraftGenerator & { requests: ProductionDraftGenerationInput[] } {
  const requests: ProductionDraftGenerationInput[] = [];
  return {
    providerName: "codex",
    model: "offline-production-llm",
    requests,
    generateDraft: async (input) => {
      requests.push(input);
      return {
        output,
        usage: {
          inputTokens: 100,
          outputTokens: 30
        },
        providerResponseId: "resp-offline-1"
      };
    }
  };
}

function fakeAutoPoster(): { posts: XPostInput[]; createPost(input: XPostInput): Promise<XPostOutput> } {
  const posts: XPostInput[] = [];
  return {
    posts,
    createPost: async (input) => {
      posts.push(input);
      return {
        status: "posted",
        accountKey: input.accountKey,
        tweetId: `tweet-prod-${posts.length}`,
        textLength: input.text.length
      };
    }
  };
}

function fakeNotifier(): { messages: TelegramSendMessageInput[]; sendMessage(input: TelegramSendMessageInput): Promise<TelegramSentMessage> } {
  const messages: TelegramSendMessageInput[] = [];
  return {
    messages,
    sendMessage: async (input) => {
      messages.push(input);
      return {
        messageId: 9100 + messages.length,
        chatId: "offline-channel"
      };
    }
  };
}

function naturalDraftOutput(draftId: string) {
  return {
    draft_id: draftId,
    post_text: "Northstar 发布 CodeKit 3.0，旧插件 API 将在 90 天后移除。现有插件需要安排迁移。",
    verification_urls: [],
    topic_tags: ["AI"],
    evidence_ids: ["public-x:tweet-ai-1"],
    internal_notes: "offline production fixture draft"
  };
}

function initialPrompt(accountKey: string): EditorialPrompt {
  return {
    accountKey,
    source: "file",
    prompt: promptText,
    promptSha256: sha256(promptText),
    promptPath: "secrets/prompts/test.md",
    publicXSearchSeeds: ["AI", "open_source", "frontier_tech"]
  };
}

function openMigratedTestDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  applyRuntimeMigrations(db, () => new Date(now));
  return db;
}

function fixedNow(value: string): () => Date {
  return () => new Date(value);
}

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "post-foundry-production-operation-"));
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
