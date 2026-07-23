import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { parseAccountRegistryConfig, resolveAccountRef } from "../src/lib/accounts/registry";
import {
  deliverSelectiveNotification,
  type SelectiveNotificationConfig,
  type SelectiveNotificationIntent,
  type TelegramNotificationSender
} from "../src/lib/notifications/selective-notification";
import { RuntimeRepository } from "../src/lib/storage/repositories";
import { applyRuntimeMigrations } from "../src/lib/storage/sqlite";
import accountsExample from "./fixtures/accounts";

const now = "2026-07-23T02:00:00.000Z";
const config: SelectiveNotificationConfig = {
  enabled: true,
  manual_candidate_daily_max: 2,
  dedupe_hours: 24,
  transient_failure_threshold: 3
};

describe("selective Telegram notification", () => {
  it("sends a candidate once and deduplicates by account plus fingerprint", async () => {
    const fixture = setup();
    try {
      const sender = fakeSender();
      const first = await deliver(fixture, sender, candidate("same"), "a");
      const second = await deliver(fixture, sender, candidate("same"), "b");
      expect(first).toMatchObject({ status: "sent" });
      expect(second).toEqual({ status: "suppressed", reason: "deduplicated" });
      expect(sender.sendMessage).toHaveBeenCalledTimes(1);
    } finally {
      fixture.db.close();
    }
  });

  it("applies a rolling manual-candidate limit", async () => {
    const fixture = setup();
    try {
      const sender = fakeSender();
      const limited = { ...config, manual_candidate_daily_max: 1 };
      await deliver(fixture, sender, candidate("one"), "a", limited);
      const result = await deliver(fixture, sender, candidate("two"), "b", limited);
      expect(result).toEqual({ status: "suppressed", reason: "daily_limit" });
      expect(sender.sendMessage).toHaveBeenCalledTimes(1);
    } finally {
      fixture.db.close();
    }
  });

  it("waits for the transient-failure threshold but sends actionable incidents immediately", async () => {
    const fixture = setup();
    try {
      const sender = fakeSender();
      const persistent: SelectiveNotificationIntent = {
        kind: "operator_incident",
        accountKey: "zh-tech",
        fingerprint: "provider-x",
        incident: "persistent_provider_failure",
        summary: "检查 provider 状态"
      };
      expect(await deliver(fixture, sender, persistent, "a")).toMatchObject({ reason: "below_failure_threshold" });
      expect(await deliver(fixture, sender, persistent, "b")).toMatchObject({ reason: "below_failure_threshold" });
      expect(await deliver(fixture, sender, persistent, "c")).toMatchObject({ status: "sent" });
      expect(
        await deliver(
          fixture,
          sender,
          {
            kind: "operator_incident",
            accountKey: "zh-tech",
            fingerprint: "auth-x",
            incident: "provider_auth_invalid",
            summary: "刷新凭据"
          },
          "d"
        )
      ).toMatchObject({ status: "sent" });
      expect(sender.sendMessage).toHaveBeenCalledTimes(2);
    } finally {
      fixture.db.close();
    }
  });

  it("records disabled, missing sender, and sender failure without throwing", async () => {
    const fixture = setup();
    try {
      const sender = fakeSender();
      const disabled = await deliver(fixture, sender, candidate("disabled"), "a", { ...config, enabled: false });
      const missing = await deliver(fixture, undefined, candidate("missing"), "b");
      sender.sendMessage.mockRejectedValueOnce(new Error("telegram unavailable"));
      const failed = await deliver(fixture, sender, candidate("failed"), "c");
      expect(disabled).toEqual({ status: "suppressed", reason: "disabled" });
      expect(missing).toEqual({ status: "not_configured" });
      expect(failed).toEqual({ status: "failed", error: "telegram unavailable" });
      expect(fixture.repo.listAiActionsForAccount(fixture.accountUuid)).toHaveLength(3);
    } finally {
      fixture.db.close();
    }
  });
});

function candidate(fingerprint: string): SelectiveNotificationIntent {
  return {
    kind: "manual_publish_candidate",
    accountKey: "zh-tech",
    candidateId: `candidate-${fingerprint}`,
    fingerprint,
    postText: "一条带来源链接的候选正文。",
    verifiedUrl: "https://example.com/source",
    reason: "contains_verified_url"
  };
}

async function deliver(
  fixture: ReturnType<typeof setup>,
  sender: TelegramNotificationSender | undefined,
  intent: SelectiveNotificationIntent,
  suffix: string,
  notificationConfig = config
) {
  return deliverSelectiveNotification({
    repo: fixture.repo,
    sender,
    config: notificationConfig,
    intent,
    accountUuid: fixture.accountUuid,
    aiRunId: "notification-run",
    actionId: `notification-action-${suffix}`,
    auditEventId: `notification-event-${suffix}`,
    traceId: `trace-${suffix}`,
    now
  });
}

function fakeSender() {
  return {
    sendMessage: vi.fn(async () => ({ messageId: 1, chatId: "offline" }))
  };
}

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  applyRuntimeMigrations(db, () => new Date(now));
  const repo = new RuntimeRepository(db);
  const registry = parseAccountRegistryConfig(accountsExample);
  const account = resolveAccountRef(registry, { accountKey: "zh-tech" }).account;
  repo.upsertAccount(account, now);
  repo.recordAiRun({
    id: "notification-run",
    accountUuid: account.account_uuid,
    traceId: "notification-trace",
    purpose: "selective_notification",
    model: "none",
    status: "succeeded",
    startedAt: now,
    input: {},
    output: {}
  });
  return { db, repo, accountUuid: account.account_uuid };
}
