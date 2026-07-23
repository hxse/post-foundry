import type { TelegramSendMessageInput, TelegramSentMessage } from "../providers/telegram-notifier";
import type { RuntimeRepository } from "../storage/repositories";

export type SelectiveNotificationIntent =
  | { kind: "manual_publish_candidate"; accountKey: string; candidateId: string; fingerprint: string; postText: string; verifiedUrl: string; reason: "contains_verified_url" }
  | { kind: "operator_incident"; accountKey: string; fingerprint: string; incident: "provider_auth_invalid" | "production_loop_terminated" | "persistent_provider_failure"; summary: string };
export type SelectiveNotificationConfig = { enabled: boolean; manual_candidate_daily_max: number; dedupe_hours: number; transient_failure_threshold: number };
export type TelegramNotificationSender = { sendMessage(input: TelegramSendMessageInput): Promise<TelegramSentMessage> };
export type SelectiveNotificationDelivery =
  | { status: "sent"; messageId: number }
  | { status: "not_configured" }
  | { status: "suppressed"; reason: "disabled" | "deduplicated" | "daily_limit" | "below_failure_threshold" }
  | { status: "failed"; error: string };

type DeliveryInput = { repo: RuntimeRepository; sender?: TelegramNotificationSender; config: SelectiveNotificationConfig; intent: SelectiveNotificationIntent; accountUuid: string; aiRunId?: string; decisionId?: string; actionId: string; auditEventId: string; traceId: string; now: string };

export async function deliverSelectiveNotification(input: DeliveryInput): Promise<SelectiveNotificationDelivery> {
  const history = input.repo
    .listAiActionsForAccount(input.accountUuid)
    .filter((action) => action.action_type === "telegram_selective_notification")
    .map((action) => ({ action, metadata: parseObject(action.input_json) }));
  const now = Date.parse(input.now);
  const duplicate = history.some(
    ({ action, metadata }) =>
      action.status === "succeeded" &&
      Date.parse(action.started_at) >= now - input.config.dedupe_hours * 3_600_000 &&
      metadata.fingerprint === input.intent.fingerprint
  );
  const sentToday = history.filter(
    ({ action, metadata }) =>
      action.status === "succeeded" &&
      Date.parse(action.started_at) >= now - 86_400_000 &&
      metadata.intent_kind === "manual_publish_candidate"
  ).length;
  const failures = history.filter(
    ({ metadata }) =>
      metadata.incident === "persistent_provider_failure" && metadata.fingerprint === input.intent.fingerprint
  ).length;
  let delivery: SelectiveNotificationDelivery;
  if (!input.config.enabled) delivery = { status: "suppressed", reason: "disabled" };
  else if (!input.sender) delivery = { status: "not_configured" };
  else if (duplicate) delivery = { status: "suppressed", reason: "deduplicated" };
  else if (input.intent.kind === "manual_publish_candidate" && sentToday >= input.config.manual_candidate_daily_max)
    delivery = { status: "suppressed", reason: "daily_limit" };
  else if (
    input.intent.kind === "operator_incident" &&
    input.intent.incident === "persistent_provider_failure" &&
    failures + 1 < input.config.transient_failure_threshold
  )
    delivery = { status: "suppressed", reason: "below_failure_threshold" };
  else {
    try {
      const sent = await input.sender.sendMessage({ text: notificationText(input.intent), disableWebPagePreview: true });
      delivery = { status: "sent", messageId: sent.messageId };
    } catch (error) {
      delivery = { status: "failed", error: error instanceof Error ? error.message : String(error) };
    }
  }
  input.repo.transaction(() => {
    input.repo.recordAiAction({
      id: input.actionId, accountUuid: input.accountUuid, aiRunId: input.aiRunId, decisionId: input.decisionId,
      actionType: "telegram_selective_notification",
      status: delivery.status === "sent" ? "succeeded" : delivery.status === "failed" ? "failed" : "skipped",
      startedAt: input.now, finishedAt: input.now,
      input: {
        intent_kind: input.intent.kind, fingerprint: input.intent.fingerprint,
        incident: input.intent.kind === "operator_incident" ? input.intent.incident : undefined
      },
      output: delivery, error: delivery.status === "failed" ? delivery.error : undefined
    });
    input.repo.recordAuditEvent({
      id: input.auditEventId, accountUuid: input.accountUuid, eventType: "telegram_selective_notification",
      subjectType: "ai_action", subjectId: input.actionId, actorType: "system", actorId: "selective_notification",
      traceId: input.traceId, occurredAt: input.now,
      metadata: { intent_kind: input.intent.kind, fingerprint: input.intent.fingerprint, delivery_status: delivery.status }
    });
  });
  return delivery;
}

function notificationText(intent: SelectiveNotificationIntent): string {
  return intent.kind === "manual_publish_candidate"
    ? [`人工发帖候选 · ${intent.accountKey}`, "原因：正文包含已核验来源链接，自动 API 已跳过", `正文：${intent.postText}`, `链接：${intent.verifiedUrl}`].join("\n")
    : [`运营提醒 · ${intent.accountKey}`, `事件：${intent.incident}`, `建议：${intent.summary}`].join("\n");
}

function parseObject(value: string): Record<string, unknown> {
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
}
