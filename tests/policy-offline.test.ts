import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseAccountRegistryConfig, resolveAccountRef, type AccountConfig } from "../src/lib/accounts/registry";
import {
  evaluateAutonomousPublishingPolicy,
  recordAutonomousPublishingDecision,
  type PostingCandidate
} from "../src/lib/policy/automation";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";
import accountsExample from "./fixtures/accounts";

const now = "2026-07-23T02:00:00.000Z";

describe("autonomous publishing policy", () => {
  it("publishes only eligible no-link text", () => {
    const evaluation = evaluateAutonomousPublishingPolicy({
      account: account(),
      candidate: candidate(),
      context: context()
    });
    expect(evaluation).toMatchObject({ decision: { outcome: "publish" } });
    expect(evaluation.notificationIntent).toBeUndefined();
  });

  it("turns one verified non-short URL into an independent notification intent", () => {
    const url = "https://example.com/report";
    const evaluation = evaluateAutonomousPublishingPolicy({
      account: account(),
      candidate: candidate({ text: `AI 产品的变化可看原始说明：${url}`, verificationUrls: [url] }),
      context: context()
    });
    expect(evaluation.decision).toMatchObject({ outcome: "skip", reason: "manual_publish_recommended", stage: "policy" });
    expect(evaluation.notificationIntent).toMatchObject({
      kind: "manual_publish_candidate",
      verifiedUrl: url,
      reason: "contains_verified_url"
    });
  });

  it.each([
    ["unknown URL", { text: "AI 资料：https://unknown.invalid/a" }, "post_contains_unverified_url"],
    [
      "multiple URLs",
      {
        text: "AI 资料：https://example.com/a https://example.com/b",
        verificationUrls: ["https://example.com/a", "https://example.com/b"]
      },
      "post_contains_unverified_url"
    ],
    ["short URL", { text: "AI 资料：https://go.t.co/a", verificationUrls: ["https://go.t.co/a"] }, "post_contains_unverified_url"],
    ["too long", { text: `AI ${"判断".repeat(150)}` }, "post_too_long"],
    ["missing evidence", { evidenceIds: [] }, "insufficient_evidence"],
    ["excluded topic", { text: "politics 不属于这个账号。", topicTags: ["politics"] }, "invalid_post_text"],
    ["ASCII topic boundary", { text: "A daily writing routine.", topicTags: [] }, "invalid_post_text"]
  ])("skips %s without notification", (_label, patch, reason) => {
    const evaluation = evaluateAutonomousPublishingPolicy({
      account: account(),
      candidate: candidate(patch),
      context: context()
    });
    expect(evaluation.decision).toMatchObject({ outcome: "skip", reason });
    expect(evaluation.notificationIntent).toBeUndefined();
  });

  it("enforces daily maximum and cooldown", () => {
    const daily = evaluateAutonomousPublishingPolicy({
      account: account(),
      candidate: candidate({
        text: "AI 资料：https://example.com/report",
        verificationUrls: ["https://example.com/report"]
      }),
      context: { ...context(), postedTodayCount: account().posting.daily_max }
    });
    const cooldown = evaluateAutonomousPublishingPolicy({
      account: account(),
      candidate: candidate(),
      context: { ...context(), lastPostedAt: "2026-07-23T01:30:00.000Z" }
    });
    expect(daily.decision).toMatchObject({ outcome: "skip", reason: "daily_max_reached" });
    expect(cooldown.decision).toMatchObject({ outcome: "skip", reason: "cooldown_active" });
    expect(daily.notificationIntent).toBeUndefined();
    expect(cooldown.notificationIntent).toBeUndefined();
  });

  it("records publish/skip decisions without approval state", () => {
    const db = openDb();
    try {
      const repo = new RuntimeRepository(db);
      const configured = account();
      repo.upsertAccount(configured, now);
      repo.recordAiRun({
        id: "policy-run",
        accountUuid: configured.account_uuid,
        traceId: "trace",
        purpose: "autonomous_publishing",
        model: "policy",
        status: "succeeded",
        startedAt: now,
        input: {},
        output: {}
      });
      const decision = evaluateAutonomousPublishingPolicy({
        account: configured,
        candidate: candidate(),
        context: context()
      }).decision;
      recordAutonomousPublishingDecision({
        repo,
        decision,
        aiRunId: "policy-run",
        decisionId: "policy-decision",
        auditEventId: "policy-event",
        traceId: "trace",
        createdAt: now
      });
      expect(repo.listAiDecisionsForAccount(configured.account_uuid)).toMatchObject([
        { id: "policy-decision", outcome: "publish" }
      ]);
    } finally {
      db.close();
    }
  });
});

function candidate(patch: Partial<PostingCandidate> = {}): PostingCandidate {
  return {
    id: "candidate-1",
    text: "Northstar 发布 CodeKit 3.0，旧插件 API 将在 90 天后移除。",
    verificationUrls: [],
    topicTags: ["AI"],
    evidenceIds: ["evidence-1"],
    ...patch
  };
}

function context() {
  return {
    evaluatedAt: now,
    postedTodayCount: 0,
    lastPostedAt: "2026-07-22T20:00:00.000Z"
  };
}

function account(): AccountConfig {
  const registry = parseAccountRegistryConfig(accountsExample);
  const value = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
  return { ...value, posting: { ...value.posting, real_posting_enabled: true } };
}

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  applyRuntimeMigrations(db, () => new Date(now));
  return db;
}
