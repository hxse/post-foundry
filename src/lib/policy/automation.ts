import { createHash } from "node:crypto";
import { z } from "zod";
import type { AccountConfig } from "../accounts/registry";
import type { SelectiveNotificationIntent } from "../notifications/selective-notification";
import type { RuntimeRepository } from "../storage/repositories";

export type AutonomousSkipReason = "no_source_materials" | "no_eligible_topic" | "insufficient_evidence" | "invalid_post_text" | "manual_publish_recommended" | "post_contains_unverified_url" | "post_too_long" | "recent_duplicate" | "daily_max_reached" | "cooldown_active";

export type AutonomousPublishingDecision =
  | { accountUuid: string; accountKey: string; outcome: "publish"; candidateId: string; evaluatedAt: string }
  | { accountUuid: string; accountKey: string; outcome: "skip"; candidateId?: string; reason: AutonomousSkipReason; stage: "source" | "topic" | "draft" | "policy"; evaluatedAt: string };
export type PostingCandidate = { id: string; text: string; verificationUrls: string[]; topicTags: string[]; evidenceIds: string[] };
export type AutonomousPublishingContext = { evaluatedAt: string; postedTodayCount: number; lastPostedAt?: string };
export type AutonomousPublishingEvaluation = { decision: AutonomousPublishingDecision; notificationIntent?: SelectiveNotificationIntent };

const maxPostTextLength = 280;
const urlPattern = /https?:\/\/[^\s)]+/gi;
const hardBannedPatterns = [/postfoundry/i, /smoke\s+test/i, /\bdebug\b/i, /\btask\s+\d{8}[a-z](?:\.\d{3})?\b/i, /(^|\n)\s*(#{1,6}\s+|[-*]\s+|\d+[.)]\s+|>\s+)|```|\*\*/u];
const shortLinkHosts = new Set(["bit.ly", "t.co", "tinyurl.com", "goo.gl", "ow.ly", "buff.ly", "is.gd"]);

const candidateSchema = z.object({
  id: z.string().trim().min(1), text: z.string().trim().min(1),
  verificationUrls: z.array(z.string().url()).default([]),
  topicTags: z.array(z.string().trim().min(1)).default([]),
  evidenceIds: z.array(z.string().trim().min(1)).default([])
}).strict();
const contextSchema = z.object({
  evaluatedAt: z.string().datetime(), postedTodayCount: z.number().int().nonnegative(),
  lastPostedAt: z.string().datetime().optional()
}).strict();

export function evaluateAutonomousPublishingPolicy(input: { account: AccountConfig; candidate: unknown; context: unknown }): AutonomousPublishingEvaluation {
  const candidate = candidateSchema.parse(input.candidate);
  const context = contextSchema.parse(input.context);
  const skip = (reason: AutonomousSkipReason): AutonomousPublishingEvaluation => ({
    decision: { accountUuid: input.account.account_uuid, accountKey: input.account.account_key, outcome: "skip", candidateId: candidate.id, reason, stage: "policy", evaluatedAt: context.evaluatedAt }
  });
  if (candidate.text.length > maxPostTextLength) return skip("post_too_long");
  if (!candidate.evidenceIds.length) return skip("insufficient_evidence");
  if (!isTextEligible(input.account, candidate)) return skip("invalid_post_text");
  if (context.postedTodayCount >= input.account.posting.daily_max) return skip("daily_max_reached");
  if (cooldownRemainingMinutes(input.account, context) > 0) return skip("cooldown_active");

  const bodyUrls = unique(candidate.text.match(urlPattern) ?? []);
  if (bodyUrls.length > 0) {
    const candidateHost = bodyUrls.length === 1 ? new URL(bodyUrls[0]).hostname.toLowerCase() : "";
    const verifiedUrl =
      bodyUrls.length === 1 &&
      candidate.verificationUrls.includes(bodyUrls[0]) &&
      ![...shortLinkHosts].some((host) => candidateHost === host || candidateHost.endsWith(`.${host}`))
        ? bodyUrls[0]
        : undefined;
    if (!verifiedUrl) return skip("post_contains_unverified_url");
    const decision = skip("manual_publish_recommended");
    return {
      ...decision,
      notificationIntent: {
        kind: "manual_publish_candidate",
        accountKey: input.account.account_key,
        candidateId: candidate.id,
        fingerprint: sha256([input.account.account_uuid, candidate.text, verifiedUrl].join("\n")),
        postText: candidate.text,
        verifiedUrl,
        reason: "contains_verified_url"
      }
    };
  }
  return {
    decision: {
      accountUuid: input.account.account_uuid,
      accountKey: input.account.account_key,
      outcome: "publish",
      candidateId: candidate.id,
      evaluatedAt: context.evaluatedAt
    }
  };
}

export function recordAutonomousPublishingDecision(input: { repo: RuntimeRepository; decision: AutonomousPublishingDecision; aiRunId: string; decisionId: string; auditEventId: string; traceId: string; createdAt: string; actorId?: string }): void {
  input.repo.transaction(() => {
    input.repo.recordAiDecision({
      id: input.decisionId, accountUuid: input.decision.accountUuid, aiRunId: input.aiRunId,
      decisionType: "autonomous_publishing", outcome: input.decision.outcome, confidence: 1,
      rationale:
        input.decision.outcome === "publish"
          ? { candidate_id: input.decision.candidateId }
          : { candidate_id: input.decision.candidateId, stage: input.decision.stage, reason: input.decision.reason },
      createdAt: input.createdAt
    });
    input.repo.recordAuditEvent({
      id: input.auditEventId, accountUuid: input.decision.accountUuid,
      eventType: "autonomous_publishing_decided", subjectType: "ai_decision", subjectId: input.decisionId, actorType: "ai",
      actorId: input.actorId ?? "autonomous_publishing_policy",
      traceId: input.traceId,
      occurredAt: input.createdAt,
      metadata: { outcome: input.decision.outcome }
    });
  });
}

function isTextEligible(account: AccountConfig, candidate: PostingCandidate): boolean {
  const normalized = `${candidate.text}\n${candidate.topicTags.join("\n")}`.toLowerCase();
  const included = account.topics.include.length === 0 || account.topics.include.some((topic) => containsTopic(normalized, topic));
  const excluded = account.topics.exclude.some((topic) => containsTopic(normalized, topic));
  const banned = [...account.style.banned_phrases.map((phrase) => new RegExp(escapeRegExp(phrase), "i")), ...hardBannedPatterns].some(
    (pattern) => pattern.test(candidate.text)
  );
  return account.enabled && account.posting.real_posting_enabled && included && !excluded && !banned;
}

function containsTopic(text: string, topic: string): boolean {
  return /^[\x00-\x7f]+$/i.test(topic)
    ? new RegExp(`(^|[^a-z0-9])${escapeRegExp(topic)}([^a-z0-9]|$)`, "i").test(text)
    : text.includes(topic.toLowerCase());
}

function cooldownRemainingMinutes(account: AccountConfig, context: AutonomousPublishingContext): number {
  if (!context.lastPostedAt) return 0;
  const elapsed = Date.parse(context.evaluatedAt) - Date.parse(context.lastPostedAt);
  return Math.max(0, Math.ceil((account.posting.cooldown_minutes * 60_000 - elapsed) / 60_000));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
