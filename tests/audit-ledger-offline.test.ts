import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseAccountRegistryConfig, resolveAccountRef } from "../src/lib/accounts/registry";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";
import accountsExample from "./fixtures/accounts";

const now = "2026-07-23T02:00:00.000Z";

describe("autonomous audit ledger", () => {
  it("records run, decision, action, evidence and audit by account UUID", () => {
    const fixture = setup();
    try {
      fixture.repo.recordAiRun({
        id: "run-1",
        accountUuid: fixture.zh,
        traceId: "trace-1",
        purpose: "draft",
        model: "offline",
        status: "succeeded",
        startedAt: now,
        input: { topic: "AI" },
        output: { candidate: "candidate-1" }
      });
      fixture.repo.recordAiDecision({
        id: "decision-1",
        accountUuid: fixture.zh,
        aiRunId: "run-1",
        decisionType: "autonomous_publishing",
        outcome: "publish",
        rationale: { candidate_id: "candidate-1" },
        createdAt: now
      });
      fixture.repo.recordAiAction({
        id: "action-1",
        accountUuid: fixture.zh,
        decisionId: "decision-1",
        actionType: "x_official_auto_post",
        status: "succeeded",
        startedAt: now,
        finishedAt: now,
        input: { candidate_id: "candidate-1" },
        output: { tweet_id: "tweet-1" }
      });
      fixture.repo.recordEvidenceRef({
        id: "evidence-1",
        accountUuid: fixture.zh,
        decisionId: "decision-1",
        sourceType: "web_page",
        sourceRef: "source-1",
        sourceUrl: "https://example.com/source",
        capturedAt: now
      });
      fixture.repo.recordAuditEvent({
        id: "event-1",
        accountUuid: fixture.zh,
        eventType: "autonomous_publishing_completed",
        subjectType: "ai_action",
        subjectId: "action-1",
        actorType: "system",
        actorId: "test",
        traceId: "trace-1",
        occurredAt: now
      });

      expect(fixture.repo.listAiDecisionsForAccount(fixture.zh)).toMatchObject([{ outcome: "publish" }]);
      expect(fixture.repo.listAiActionsForAccount(fixture.zh)).toMatchObject([{ action_type: "x_official_auto_post" }]);
      expect(fixture.repo.listEvidenceRefsForAccount(fixture.zh)).toHaveLength(1);
      expect(fixture.repo.listAuditEventsForAccount(fixture.zh)).toHaveLength(1);
      expect(fixture.repo.listAiRunsForAccount(fixture.en)).toHaveLength(0);
    } finally {
      fixture.db.close();
    }
  });

  it("rejects cross-account references", () => {
    const fixture = setup();
    try {
      fixture.repo.recordAiRun({
        id: "run-en",
        accountUuid: fixture.en,
        traceId: "trace-en",
        purpose: "draft",
        model: "offline",
        status: "succeeded",
        startedAt: now,
        input: {},
        output: {}
      });
      expect(() =>
        fixture.repo.recordAiDecision({
          id: "bad-decision",
          accountUuid: fixture.zh,
          aiRunId: "run-en",
          decisionType: "autonomous_publishing",
          outcome: "skip",
          rationale: { reason: "invalid_post_text" },
          createdAt: now
        })
      ).toThrow(/different account_uuid/);
    } finally {
      fixture.db.close();
    }
  });

  it("rolls back a failed ledger transaction", () => {
    const fixture = setup();
    try {
      expect(() =>
        fixture.repo.transaction(() => {
          fixture.repo.recordAiRun({
            id: "rolled-back-run",
            accountUuid: fixture.zh,
            traceId: "trace-rollback",
            purpose: "draft",
            model: "offline",
            status: "succeeded",
            startedAt: now,
            input: {},
            output: {}
          });
          throw new Error("stop");
        })
      ).toThrow("stop");
      expect(fixture.repo.listAiRunsForAccount(fixture.zh)).toHaveLength(0);
    } finally {
      fixture.db.close();
    }
  });
});

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  applyRuntimeMigrations(db, () => new Date(now));
  const repo = new RuntimeRepository(db);
  const registry = parseAccountRegistryConfig(accountsExample);
  const zh = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
  const en = resolveAccountRef(registry, { accountKey: "en-tech" }).account;
  repo.upsertAccount(zh, now);
  repo.upsertAccount(en, now);
  return { db, repo, zh: zh.account_uuid, en: en.account_uuid };
}
