import { createHash } from "node:crypto";
import { z } from "zod";
import { createAccountConfigSnapshot, resolveAccountRef, type AccountConfig, type AccountRegistry } from "../accounts/registry";
import type { EditorialPrompt } from "../accounts/account-prompt";
import { ApiError, isApiError } from "../api/errors";
import { loadRecentPublishedPosts } from "../context/recent-published-posts";
import type { PublicXSourceCollectionResult } from "../context/source-collection";
import type { SourceContextPackage } from "../context/source-ingestion";
import type { AiPostingDraft, DraftPostingGate } from "../drafts/ai-posting-pipeline";
import { deliverSelectiveNotification, type SelectiveNotificationDelivery, type SelectiveNotificationIntent, type TelegramNotificationSender } from "../notifications/selective-notification";
import { evaluateAutonomousPublishingPolicy, type AutonomousPublishingContext, type AutonomousPublishingDecision, type AutonomousSkipReason, type PostingCandidate } from "../policy/automation";
import type { ProductionDraftGenerator } from "../llm/production-draft-generator";
import type { PublicXDataProvider, PublicXPostSnapshot } from "../providers/public-x";
import type { XPostInput, XPostOutput } from "../providers/x-official-publisher";
import { reportProgress, type ProgressReporter } from "../progress";
import type { RuntimeRepository } from "../storage/repositories";
import type { TopicRadarPackage } from "../topics/topic-radar";
import type { OnlineOperationContext, OnlineOperationExecutor, OnlineOperationExecutorResult } from "./online-runner";
import { runResearchDraftCore } from "./research-draft-core";

export type ProductionAutoPoster = {
  createPost(input: XPostInput): Promise<XPostOutput>;
};

export type ProductionOperationExecutorInput = {
  repo: RuntimeRepository;
  registry: AccountRegistry;
  accountKey: string;
  publicXProvider: PublicXDataProvider;
  draftGenerator: ProductionDraftGenerator;
  autoPoster: ProductionAutoPoster;
  notificationSender?: TelegramNotificationSender;
  loadPrompt: () => Promise<EditorialPrompt> | EditorialPrompt;
  configSnapshotId?: string;
  maxQueries?: number;
  perQueryLimit?: number;
  candidatesLimit?: number;
  duplicateThreshold?: number;
  materialsLimit?: number;
  recentPublishedPostsLimit?: number;
  onProgress?: ProgressReporter;
};

export type PublicXEngagementMetrics = {
  likeCount?: number;
  repostCount?: number;
  replyCount?: number;
  quoteCount?: number;
  bookmarkCount?: number;
  viewCount?: number;
};

export type ProductionPostReadbackResult =
  | {
      status: "confirmed";
      tweetId: string;
      apiAuditId: string;
      evidenceRefId: string;
      auditEventId: string;
      metrics: PublicXEngagementMetrics;
      textMatchesCandidate: boolean;
    }
  | {
      status: "not_found";
      tweetId: string;
      apiAuditId: string;
      auditEventId: string;
    }
  | {
      status: "failed";
      tweetId: string;
      apiAuditId: string;
      auditEventId: string;
      error: string;
    };

export type ProductionOperationFinalAction =
  | { kind: "x_auto_post"; actionId: string; tweetId: string; readback: ProductionPostReadbackResult }
  | { kind: "production_skip"; actionId: string; reason: AutonomousSkipReason; stage: "source" | "topic" | "draft" | "policy"; notificationDelivery?: SelectiveNotificationDelivery };

export function createProductionOperationExecutor(input: ProductionOperationExecutorInput): OnlineOperationExecutor {
  return async (context) => {
    try {
      return await runProductionOperation(input, context);
    } catch (error) {
      try {
        await notifyProductionFailure(input, context, error);
      } catch {
        reportProgress(input.onProgress, "production_operation.failure_notification.failed");
      }
      throw error;
    }
  };
}

async function runProductionOperation(
  input: ProductionOperationExecutorInput,
  context: OnlineOperationContext
): Promise<OnlineOperationExecutorResult> {
  reportProgress(input.onProgress, "production_operation.start", { account: input.accountKey, trace_id: context.traceId });
  if (context.accountKey !== input.accountKey) {
    throw productionOperationError("executor accountKey does not match runner context", {
      inputAccountKey: input.accountKey,
      contextAccountKey: context.accountKey
    });
  }

  const ids = idsFor(context.traceId);
  const { account } = resolveAccountRef(input.registry, { accountKey: input.accountKey });
  seedRegistry(input.repo, input.registry, context.startedAt);
  const configSnapshot = createAccountConfigSnapshot({
    registry: input.registry,
    ref: { accountKey: input.accountKey },
    capturedAt: context.startedAt
  });
  const configSnapshotId = input.configSnapshotId ?? input.repo.saveConfigSnapshot(configSnapshot);
  const shouldLoadPromptForSource = account.enabled && account.data_sources.public_x.enabled;
  const editorialPrompt = shouldLoadPromptForSource ? await input.loadPrompt() : undefined;
  const recentPublishedPosts = loadRecentPublishedPosts(input.repo, account.account_uuid, input.recentPublishedPostsLimit ?? 50);
  const research = await runResearchDraftCore({
    account,
    configSnapshot,
    configSnapshotId,
    editorialPrompt,
    publicXProvider: input.publicXProvider,
    draftGenerator: input.draftGenerator,
    repo: input.repo,
    recentPublishedPosts,
    limits: {
      maxQueries: input.maxQueries,
      perQueryLimit: input.perQueryLimit,
      candidatesLimit: input.candidatesLimit,
      duplicateThreshold: input.duplicateThreshold,
      materialsLimit: input.materialsLimit,
      recentPublishedPostsLimit: input.recentPublishedPostsLimit
    },
    traceId: context.traceId,
    generatedAt: context.startedAt,
    onProgress: input.onProgress
  });
  const { sourceCollection, topicSelection: topicRadar, sourceContext, draft, draftGate } = research;
  if (research.contentGate.status !== "ready") {
    const stage = research.contentGate.stage;
    const skipReason: AutonomousSkipReason = stage === "source"
      ? "no_source_materials"
      : stage === "topic"
        ? "no_eligible_topic"
        : research.contentGate.reasons.includes("recent_duplicate")
          ? "recent_duplicate"
          : research.contentGate.reasons.includes("post_text_too_long")
            ? "post_too_long"
            : "invalid_post_text";
    recordProductionSkip({
      repo: input.repo, accountUuid: account.account_uuid,
      aiRunId: stage === "draft" ? ids.draftRunId : ids.sourceCollectionRunId,
      actionId: ids.finalActionId, auditEventId: ids.finalActionAuditEventId,
      traceId: context.traceId, now: context.startedAt, stage, reason: skipReason
    });
    if (stage !== "draft") return summarizeEarlySkip(sourceCollection, configSnapshotId, stage, skipReason);
    if (!topicRadar || !sourceContext || !draft || !draftGate) {
      throw productionOperationError("research core returned an incomplete blocked draft");
    }
    return summarizeCompleted({
      sourceCollection, topicRadar, sourceContext, draft, draftGate,
      finalAction: { kind: "production_skip", actionId: ids.finalActionId, stage: "draft", reason: skipReason },
      configSnapshotId
    });
  }
  if (!topicRadar || !sourceContext || !draft || draftGate?.status !== "ready") {
    throw productionOperationError("research core returned an incomplete ready result");
  }

  reportProgress(input.onProgress, "production_operation.policy.start");
  const policyContext = buildProductionPolicyContext({
    repo: input.repo,
    accountUuid: account.account_uuid,
    evaluatedAt: context.startedAt
  });
  const evaluation = evaluateAutonomousPublishingPolicy({
    account,
    candidate: draftGate.candidate,
    context: policyContext
  });
  const policyDecision = evaluation.decision;
  reportProgress(input.onProgress, "production_operation.policy.decided", {
    outcome: policyDecision.outcome
  });
  recordPolicyEvaluation({
    repo: input.repo,
    accountUuid: account.account_uuid,
    decision: policyDecision,
    candidate: draftGate.candidate,
    policyContext,
    runId: ids.policyRunId,
    decisionId: ids.policyDecisionId,
    auditEventId: ids.policyAuditEventId,
    traceId: context.traceId,
    now: context.startedAt
  });

  const finalAction = await executeProductionFinalAction({
        repo: input.repo,
        decision: policyDecision,
        candidate: draftGate.candidate,
        autoPoster: input.autoPoster,
        notificationSender: input.notificationSender,
        notificationIntent: evaluation.notificationIntent,
        notificationConfig: account.notifications.telegram,
        publicXProvider: input.publicXProvider,
        policyDecisionId: ids.policyDecisionId,
        actionId: ids.finalActionId,
        auditEventId: ids.finalActionAuditEventId,
        notificationActionId: ids.notificationActionId,
        notificationAuditEventId: ids.notificationAuditEventId,
        readbackApiAuditId: ids.postReadbackApiAuditId,
        readbackEvidenceRefId: ids.postReadbackEvidenceRefId,
        readbackAuditEventId: ids.postReadbackAuditEventId,
        traceId: context.traceId,
        now: context.startedAt,
        onProgress: input.onProgress
      });
  reportProgress(input.onProgress, "production_operation.final_action.done", { kind: finalAction.kind });

  return summarizeCompleted({
    sourceCollection,
    topicRadar,
    sourceContext,
    draft,
    draftGate,
    policyDecision,
    finalAction,
    configSnapshotId
  });
}

async function executeProductionFinalAction(input: {
  repo: RuntimeRepository;
  decision: AutonomousPublishingDecision;
  candidate: PostingCandidate;
  autoPoster: ProductionAutoPoster;
  notificationSender?: TelegramNotificationSender;
  notificationIntent?: SelectiveNotificationIntent;
  notificationConfig: AccountConfig["notifications"]["telegram"];
  publicXProvider: PublicXDataProvider;
  policyDecisionId: string;
  actionId: string;
  auditEventId: string;
  notificationActionId: string;
  notificationAuditEventId: string;
  readbackApiAuditId: string;
  readbackEvidenceRefId: string;
  readbackAuditEventId: string;
  traceId: string;
  now: string;
  onProgress?: ProgressReporter;
}): Promise<ProductionOperationFinalAction> {
  if (input.decision.outcome === "publish") {
    reportProgress(input.onProgress, "production_operation.x_auto_post.start", { candidate_id: input.candidate.id });
    const { posted, readback } = await createXPostWithLedger({ ...input, decision: input.decision });
    reportProgress(input.onProgress, "production_operation.x_auto_post.done", { readback_status: readback.status });
    return {
      kind: "x_auto_post",
      actionId: input.actionId,
      tweetId: posted.tweetId,
      readback
    };
  }

  recordProductionSkip({
    repo: input.repo, accountUuid: input.decision.accountUuid, decisionId: input.policyDecisionId,
    actionId: input.actionId, auditEventId: input.auditEventId, traceId: input.traceId, now: input.now,
    stage: input.decision.stage, reason: input.decision.reason
  });
  const delivery = input.notificationIntent
    ? await deliverSelectiveNotification({
      repo: input.repo, sender: input.notificationSender, config: input.notificationConfig, intent: input.notificationIntent,
      accountUuid: input.decision.accountUuid, decisionId: input.policyDecisionId,
      actionId: input.notificationActionId, auditEventId: input.notificationAuditEventId,
      traceId: input.traceId, now: input.now
    })
    : undefined;
  return { kind: "production_skip", actionId: input.actionId, stage: input.decision.stage, reason: input.decision.reason, notificationDelivery: delivery };
}

async function notifyProductionFailure(
  input: ProductionOperationExecutorInput,
  context: OnlineOperationContext,
  error: unknown
): Promise<void> {
  if (!isApiError(error) || error.provider === "local" || error.provider === "telegram") return;
  const authFailure = ["missing_credentials", "unauthorized", "forbidden"].includes(error.code);
  const persistentFailure = ["rate_limited", "network_error", "provider_error", "provider_schema_drift", "x_api_error", "x_schema_drift"].includes(error.code);
  if (!authFailure && !persistentFailure) return;
  const { account } = resolveAccountRef(input.registry, { accountKey: input.accountKey });
  const runIds = new Set(input.repo.listAiRunsForAccount(account.account_uuid).map((run) => run.id));
  const ids = idsFor(context.traceId);
  const aiRunId = [ids.draftRunId, ids.sourceCollectionRunId].find((id) => runIds.has(id));
  if (!aiRunId) return;
  const incident = authFailure ? "provider_auth_invalid" as const : "persistent_provider_failure" as const;
  const fingerprint = sha256([account.account_uuid, incident, error.provider, error.stage].join("\n"));
  await deliverSelectiveNotification({
    repo: input.repo,
    sender: input.notificationSender,
    config: account.notifications.telegram,
    intent: {
      kind: "operator_incident",
      accountKey: account.account_key,
      fingerprint,
      incident,
      summary: `${error.provider} ${error.stage} failed with ${error.code}`
    },
    accountUuid: account.account_uuid,
    aiRunId,
    actionId: `${context.traceId}:incident-notification-action`,
    auditEventId: `${context.traceId}:incident-notification-event`,
    traceId: context.traceId,
    now: context.startedAt
  });
}

async function createXPostWithLedger(input: {
  repo: RuntimeRepository;
  decision: Extract<AutonomousPublishingDecision, { outcome: "publish" }>;
  candidate: PostingCandidate;
  autoPoster: ProductionAutoPoster;
  publicXProvider: PublicXDataProvider;
  policyDecisionId: string;
  actionId: string;
  auditEventId: string;
  readbackApiAuditId: string;
  readbackEvidenceRefId: string;
  readbackAuditEventId: string;
  traceId: string;
  now: string;
  onProgress?: ProgressReporter;
}): Promise<{ posted: Extract<XPostOutput, { status: "posted" }>; readback: ProductionPostReadbackResult }> {
  try {
    reportProgress(input.onProgress, "production_operation.x_official_api.create_post.start");
    const result = await input.autoPoster.createPost({
      accountKey: input.decision.accountKey,
      text: input.candidate.text,
      dryRun: false
    });
    if (result.status !== "posted") {
      throw productionOperationError("production auto poster returned dry_run for auto_post branch");
    }
    input.repo.transaction(() => {
      input.repo.recordAiAction({
        id: input.actionId,
        accountUuid: input.decision.accountUuid,
        decisionId: input.policyDecisionId,
        actionType: "x_official_auto_post",
        status: "succeeded",
        startedAt: input.now,
        finishedAt: input.now,
        input: {
          candidate_id: input.candidate.id,
          post_text_sha256: sha256(input.candidate.text),
          policy_outcome: input.decision.outcome
        },
        output: {
          tweet_id: result.tweetId,
          text_length: result.textLength
        }
      });
      input.repo.recordAuditEvent({
        id: input.auditEventId,
        accountUuid: input.decision.accountUuid,
        eventType: "x_official_auto_post_created",
        subjectType: "ai_action",
        subjectId: input.actionId,
        actorType: "system",
        actorId: "production_operation",
        traceId: input.traceId,
        occurredAt: input.now,
        metadata: {
          candidate_id: input.candidate.id,
          policy_decision_id: input.policyDecisionId,
          tweet_id: result.tweetId,
          post_text_sha256: sha256(input.candidate.text)
        }
      });
    });
    reportProgress(input.onProgress, "production_operation.x_official_api.create_post.done", { text_length: result.textLength });
    reportProgress(input.onProgress, "production_operation.public_x_readback.start", { provider: "twitterapi.io" });
    const readback = await readBackPublishedPost({
      repo: input.repo,
      provider: input.publicXProvider,
      accountUuid: input.decision.accountUuid,
      policyDecisionId: input.policyDecisionId,
      actionId: input.actionId,
      apiAuditId: input.readbackApiAuditId,
      evidenceRefId: input.readbackEvidenceRefId,
      auditEventId: input.readbackAuditEventId,
      traceId: input.traceId,
      now: input.now,
      tweetId: result.tweetId,
      candidateText: input.candidate.text
    });
    reportProgress(input.onProgress, "production_operation.public_x_readback.done", { status: readback.status });
    return { posted: result, readback };
  } catch (error) {
    recordXPostFailedAction({
      ...input,
      error: errorMessage(error)
    });
    throw error;
  }
}

async function readBackPublishedPost(input: {
  repo: RuntimeRepository;
  provider: PublicXDataProvider;
  accountUuid: string;
  policyDecisionId: string;
  actionId: string;
  apiAuditId: string;
  evidenceRefId: string;
  auditEventId: string;
  traceId: string;
  now: string;
  tweetId: string;
  candidateText: string;
}): Promise<ProductionPostReadbackResult> {
  try {
    const snapshot = await input.provider.getPostById(input.tweetId);
    if (!snapshot) {
      input.repo.transaction(() => {
        input.repo.recordApiCallAudit({
          id: input.apiAuditId,
          accountUuid: input.accountUuid,
          provider: "twitterapi.io",
          operation: "public_x_post_readback",
          status: "succeeded",
          requestUnits: 1,
          startedAt: input.now,
          finishedAt: input.now,
          metadata: {
            tweet_id: input.tweetId,
            readback_status: "not_found"
          }
        });
        input.repo.recordAuditEvent({
          id: input.auditEventId,
          accountUuid: input.accountUuid,
          eventType: "x_post_readback_not_found",
          subjectType: "ai_action",
          subjectId: input.actionId,
          actorType: "provider",
          actorId: "twitterapi.io",
          traceId: input.traceId,
          occurredAt: input.now,
          metadata: {
            tweet_id: input.tweetId,
            policy_decision_id: input.policyDecisionId,
            readback_status: "not_found"
          }
        });
      });
      return {
        status: "not_found",
        tweetId: input.tweetId,
        apiAuditId: input.apiAuditId,
        auditEventId: input.auditEventId
      };
    }

    const metrics = metricsFromPublicXSnapshot(snapshot);
    const textSha256 = sha256(snapshot.text);
    const expectedTextSha256 = sha256(input.candidateText);
    const textMatchesCandidate = textSha256 === expectedTextSha256;
    input.repo.transaction(() => {
      input.repo.recordApiCallAudit({
        id: input.apiAuditId,
        accountUuid: input.accountUuid,
        provider: "twitterapi.io",
        operation: "public_x_post_readback",
        status: "succeeded",
        requestUnits: 1,
        startedAt: input.now,
        finishedAt: input.now,
        metadata: {
          tweet_id: input.tweetId,
          readback_status: "confirmed",
          text_matches_candidate: textMatchesCandidate
        }
      });
      input.repo.recordEvidenceRef({
        id: input.evidenceRefId,
        accountUuid: input.accountUuid,
        decisionId: input.policyDecisionId,
        sourceType: "public_x_post",
        provider: "twitterapi.io",
        sourceRef: `tweet:${snapshot.id}`,
        sourceUrl: snapshot.url,
        title: `Published X post ${snapshot.id}`,
        capturedAt: input.now,
        metadata: {
          tweet_id: snapshot.id,
          author_handle: snapshot.authorHandle,
          author_id: snapshot.authorId,
          created_at: snapshot.createdAt,
          text_sha256: textSha256,
          expected_text_sha256: expectedTextSha256,
          text_matches_candidate: textMatchesCandidate,
          metrics
        }
      });
      input.repo.recordAuditEvent({
        id: input.auditEventId,
        accountUuid: input.accountUuid,
        eventType: "x_post_readback_confirmed",
        subjectType: "ai_action",
        subjectId: input.actionId,
        actorType: "provider",
        actorId: "twitterapi.io",
        traceId: input.traceId,
        occurredAt: input.now,
        metadata: {
          tweet_id: snapshot.id,
          policy_decision_id: input.policyDecisionId,
          evidence_ref_id: input.evidenceRefId,
          readback_status: "confirmed",
          text_matches_candidate: textMatchesCandidate,
          metrics
        }
      });
    });
    return {
      status: "confirmed",
      tweetId: snapshot.id,
      apiAuditId: input.apiAuditId,
      evidenceRefId: input.evidenceRefId,
      auditEventId: input.auditEventId,
      metrics,
      textMatchesCandidate
    };
  } catch (error) {
    const message = errorMessage(error);
    input.repo.transaction(() => {
      input.repo.recordApiCallAudit({
        id: input.apiAuditId,
        accountUuid: input.accountUuid,
        provider: "twitterapi.io",
        operation: "public_x_post_readback",
        status: "failed",
        requestUnits: 1,
        startedAt: input.now,
        finishedAt: input.now,
        metadata: {
          tweet_id: input.tweetId,
          readback_status: "failed",
          error: message
        }
      });
      input.repo.recordAuditEvent({
        id: input.auditEventId,
        accountUuid: input.accountUuid,
        eventType: "x_post_readback_failed",
        subjectType: "ai_action",
        subjectId: input.actionId,
        actorType: "provider",
        actorId: "twitterapi.io",
        traceId: input.traceId,
        occurredAt: input.now,
        metadata: {
          tweet_id: input.tweetId,
          policy_decision_id: input.policyDecisionId,
          readback_status: "failed",
          error: message
        }
      });
    });
    return {
      status: "failed",
      tweetId: input.tweetId,
      apiAuditId: input.apiAuditId,
      auditEventId: input.auditEventId,
      error: message
    };
  }
}

function metricsFromPublicXSnapshot(snapshot: PublicXPostSnapshot): PublicXEngagementMetrics {
  return {
    likeCount: snapshot.likeCount,
    repostCount: snapshot.repostCount,
    replyCount: snapshot.replyCount,
    quoteCount: snapshot.quoteCount,
    bookmarkCount: snapshot.bookmarkCount,
    viewCount: snapshot.viewCount
  };
}

function recordPolicyEvaluation(input: {
  repo: RuntimeRepository;
  accountUuid: string;
  decision: AutonomousPublishingDecision;
  candidate: PostingCandidate;
  policyContext: AutonomousPublishingContext;
  runId: string;
  decisionId: string;
  auditEventId: string;
  traceId: string;
  now: string;
}): void {
  input.repo.transaction(() => {
    input.repo.recordAiRun({
      id: input.runId,
      accountUuid: input.accountUuid,
      traceId: input.traceId,
      purpose: "autonomous_publishing",
      model: "autonomous-policy-v1",
      status: "succeeded",
      startedAt: input.now,
      finishedAt: input.now,
      input: {
        candidate: input.candidate,
        policy_context: input.policyContext
      },
      output: {
        candidate_id: input.decision.candidateId,
        outcome: input.decision.outcome,
        reason: input.decision.outcome === "skip" ? input.decision.reason : undefined,
        stage: input.decision.outcome === "skip" ? input.decision.stage : undefined
      }
    });
    input.repo.recordAiDecision({
      id: input.decisionId,
      accountUuid: input.decision.accountUuid,
      aiRunId: input.runId,
      decisionType: "autonomous_publishing",
      outcome: input.decision.outcome,
      confidence: 1,
      rationale: {
        candidate_id: input.decision.candidateId,
        reason: input.decision.outcome === "skip" ? input.decision.reason : undefined,
        stage: input.decision.outcome === "skip" ? input.decision.stage : undefined
      },
      createdAt: input.now
    });
    input.repo.recordAuditEvent({
      id: input.auditEventId,
      accountUuid: input.decision.accountUuid,
      eventType: "autonomous_publishing_decided",
      subjectType: "ai_decision",
      subjectId: input.decisionId,
      actorType: "system",
      actorId: "production_operation_policy",
      traceId: input.traceId,
      occurredAt: input.now,
      metadata: {
        candidate_id: input.decision.candidateId,
        outcome: input.decision.outcome,
        reason: input.decision.outcome === "skip" ? input.decision.reason : undefined
      }
    });
  });
}

function recordProductionSkip(input: { repo: RuntimeRepository; accountUuid: string; aiRunId?: string; decisionId?: string; actionId: string; auditEventId: string; traceId: string; now: string; stage: "source" | "topic" | "draft" | "policy"; reason: AutonomousSkipReason }): void {
  input.repo.transaction(() => {
    input.repo.recordAiAction({
      id: input.actionId, accountUuid: input.accountUuid, aiRunId: input.aiRunId, decisionId: input.decisionId,
      actionType: "production_skip", status: "skipped", startedAt: input.now, finishedAt: input.now,
      input: { stage: input.stage, reason: input.reason },
      output: { online: true }
    });
    input.repo.recordAuditEvent({
      id: input.auditEventId, accountUuid: input.accountUuid, eventType: "production_skip",
      subjectType: "ai_action", subjectId: input.actionId, actorType: "system", actorId: "production_operation",
      traceId: input.traceId, occurredAt: input.now,
      metadata: { stage: input.stage, reason: input.reason }
    });
  });
}

function recordXPostFailedAction(input: {
  repo: RuntimeRepository;
  decision: Extract<AutonomousPublishingDecision, { outcome: "publish" }>;
  candidate: PostingCandidate;
  policyDecisionId: string;
  actionId: string;
  auditEventId: string;
  traceId: string;
  now: string;
  error: string;
}): void {
  input.repo.transaction(() => {
    input.repo.recordAiAction({
      id: input.actionId,
      accountUuid: input.decision.accountUuid,
      decisionId: input.policyDecisionId,
      actionType: "x_official_auto_post",
      status: "failed",
      startedAt: input.now,
      finishedAt: input.now,
      input: {
        candidate_id: input.candidate.id,
        post_text_sha256: sha256(input.candidate.text),
        policy_outcome: input.decision.outcome
      },
      error: input.error
    });
    input.repo.recordAuditEvent({
      id: input.auditEventId,
      accountUuid: input.decision.accountUuid,
      eventType: "x_official_auto_post_failed",
      subjectType: "ai_action",
      subjectId: input.actionId,
      actorType: "system",
      actorId: "production_operation",
      traceId: input.traceId,
      occurredAt: input.now,
      metadata: {
        candidate_id: input.candidate.id,
        policy_decision_id: input.policyDecisionId,
        post_text_sha256: sha256(input.candidate.text),
        error: input.error
      }
    });
  });
}


function buildProductionPolicyContext(input: {
  repo: RuntimeRepository;
  accountUuid: string;
  evaluatedAt: string;
}): AutonomousPublishingContext {
  const actions = input.repo.listAiActionsForAccount(input.accountUuid);
  const todayPrefix = input.evaluatedAt.slice(0, 10);
  const postedActions = actions.filter((action) => action.action_type === "x_official_auto_post" && action.status === "succeeded");
  const postedToday = postedActions.filter((action) => action.started_at.startsWith(todayPrefix));
  const lastPostedAt = postedActions.map((action) => action.finished_at ?? action.started_at).sort().at(-1);

  return {
    evaluatedAt: input.evaluatedAt,
    postedTodayCount: postedToday.length,
    lastPostedAt
  };
}

function summarizeCompleted(input: {
  sourceCollection: PublicXSourceCollectionResult;
  topicRadar: TopicRadarPackage;
  sourceContext: SourceContextPackage;
  draft: AiPostingDraft;
  draftGate: DraftPostingGate;
  policyDecision?: AutonomousPublishingDecision;
  finalAction: ProductionOperationFinalAction;
  configSnapshotId: string;
}): OnlineOperationExecutorResult {
  return {
    outcome: outcomeForFinalAction(input.finalAction),
    finalAction: finalActionLabel(input.finalAction),
    summary: {
      executor: "production_operation_v0",
      online: true,
      provider: "twitterapi.io",
      source_collection_status: input.sourceCollection.status,
      query_count: input.sourceCollection.queries.length,
      request_units: input.sourceCollection.requestUnits,
      raw_count: input.sourceCollection.rawCount,
      material_count: input.sourceCollection.materials.length,
      duplicate_material_count: input.sourceCollection.duplicateMaterialCount,
      api_audit_ids: input.sourceCollection.apiAuditIds,
      selected_topic_id: input.topicRadar.selectedTopic.id,
      selected_topic_label: input.topicRadar.selectedTopic.label,
      candidate_count: input.topicRadar.candidates.length,
      source_context_material_count: input.sourceContext.materials.length,
      recent_published_post_count: input.sourceContext.recentPublishedPosts.length,
      draft_id: input.draft.id,
      draft_gate_status: input.draftGate.status,
      policy_outcome: input.policyDecision?.outcome,
      skip_reason: input.policyDecision?.outcome === "skip" ? input.policyDecision.reason : undefined,
      final_action_kind: input.finalAction.kind,
      tweet_id: input.finalAction.kind === "x_auto_post" ? input.finalAction.tweetId : undefined,
      post_readback_status: input.finalAction.kind === "x_auto_post" ? input.finalAction.readback.status : undefined,
      post_readback_text_matches_candidate:
        input.finalAction.kind === "x_auto_post" && input.finalAction.readback.status === "confirmed"
          ? input.finalAction.readback.textMatchesCandidate
          : undefined,
      post_readback_like_count:
        input.finalAction.kind === "x_auto_post" && input.finalAction.readback.status === "confirmed" ? input.finalAction.readback.metrics.likeCount : undefined,
      post_readback_view_count:
        input.finalAction.kind === "x_auto_post" && input.finalAction.readback.status === "confirmed" ? input.finalAction.readback.metrics.viewCount : undefined,
      telegram_delivery_status:
        input.finalAction.kind === "production_skip" ? input.finalAction.notificationDelivery?.status : undefined,
      config_snapshot_id: input.configSnapshotId
    }
  };
}

function summarizeEarlySkip(
  sourceCollection: PublicXSourceCollectionResult,
  configSnapshotId: string,
  stage: "source" | "topic",
  reason: AutonomousSkipReason
): OnlineOperationExecutorResult {
  return {
    outcome: "skipped",
    finalAction: "production_skip",
    summary: {
      executor: "production_operation_v0",
      online: true,
      provider: "twitterapi.io",
      source_collection_status: sourceCollection.status,
      skip_stage: stage,
      skipped_reason: reason,
      query_count: sourceCollection.queries.length,
      request_units: sourceCollection.requestUnits,
      raw_count: sourceCollection.rawCount,
      material_count: sourceCollection.materials.length,
      duplicate_material_count: sourceCollection.duplicateMaterialCount,
      api_audit_ids: sourceCollection.apiAuditIds,
      config_snapshot_id: configSnapshotId
    }
  };
}

function idsFor(traceId: string) {
  return {
    sourceCollectionRunId: `${traceId}:source-collection-run`,
    draftRunId: `${traceId}:draft-run`,
    policyRunId: `${traceId}:policy-run`,
    policyDecisionId: `${traceId}:policy-decision`,
    policyAuditEventId: `${traceId}:policy-event`,
    finalActionId: `${traceId}:final-action`,
    finalActionAuditEventId: `${traceId}:final-action-event`,
    notificationActionId: `${traceId}:notification-action`,
    notificationAuditEventId: `${traceId}:notification-event`,
    postReadbackApiAuditId: `${traceId}:post-readback-api-audit`,
    postReadbackEvidenceRefId: `${traceId}:post-readback-evidence`,
    postReadbackAuditEventId: `${traceId}:post-readback-event`
  };
}

function seedRegistry(repo: RuntimeRepository, registry: AccountRegistry, now: string): void {
  for (const account of registry.config.accounts) {
    repo.upsertAccount(account, now);
  }
  for (const identity of registry.config.x_identities) {
    repo.upsertXIdentity(identity);
  }
}

function outcomeForFinalAction(finalAction: ProductionOperationFinalAction): "completed" | "skipped" | "failed" {
  return finalAction.kind === "production_skip" ? "skipped" : "completed";
}

function finalActionLabel(finalAction: ProductionOperationFinalAction): string {
  if (finalAction.kind === "x_auto_post") {
    return "x_official_auto_post";
  }
  return "production_skip";
}


function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) {
    return {};
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function stringValue(value: unknown): string | undefined {
  const parsed = z.string().trim().min(1).safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.code}:${error.stage}:${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function productionOperationError(message: string, details?: unknown): ApiError {
  return new ApiError({
    code: "invalid_request",
    provider: "local",
    stage: "production_operation_executor",
    message,
    details
  });
}
