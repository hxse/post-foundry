import type { EditorialPrompt } from "../accounts/account-prompt";
import type { AccountConfig, AccountConfigSnapshot } from "../accounts/registry";
import { ApiError } from "../api/errors";
import { derivePublicXSearchQueriesFromPrompt } from "../context/source-queries";
import { collectAccountPublicXSourceBatch, type PublicXSourceCollectionResult } from "../context/source-collection";
import { buildSourceContext, createDraftInputPackageFromSourceContext, recordSourceContextIngestion, type RecentPublishedPostInput, type SourceContextPackage } from "../context/source-ingestion";
import { evaluateDraftForPosting, parseAiPostingDraftOutput, recordDraftRun, type AiPostingDraft, type DraftPostingGate } from "../drafts/ai-posting-pipeline";
import type { ProductionDraftGenerationResult, ProductionDraftGenerator } from "../llm/production-draft-generator";
import type { PublicXDataProvider } from "../providers/public-x";
import { reportProgress, type ProgressReporter } from "../progress";
import type { RuntimeRepository } from "../storage/repositories";
import { buildTopicRadar, recordTopicRadarSelection, type TopicRadarPackage } from "../topics/topic-radar";

export type ResearchLimits = {
  maxQueries?: number; perQueryLimit?: number; candidatesLimit?: number; duplicateThreshold?: number;
  materialsLimit?: number; recentPublishedPostsLimit?: number;
};
export type ResearchContentGateResult = { status: "ready" | "blocked" | "empty"; stage: "source" | "topic" | "draft"; reasons: string[] };
export type ResearchProviderUsage = { publicXRequestUnits: number; codexInputTokens?: number; codexOutputTokens?: number };

export type ResearchDraftInput = {
  account: AccountConfig; configSnapshot: AccountConfigSnapshot; configSnapshotId?: string; editorialPrompt?: EditorialPrompt;
  publicXProvider: PublicXDataProvider; draftGenerator: ProductionDraftGenerator; repo: RuntimeRepository;
  recentPublishedPosts: RecentPublishedPostInput[]; limits: ResearchLimits; traceId: string; generatedAt: string;
  onProgress?: ProgressReporter;
};

export type ResearchDraftResult = {
  sourceCollection: PublicXSourceCollectionResult; topicSelection?: TopicRadarPackage; sourceContext?: SourceContextPackage;
  draft?: AiPostingDraft; draftGate?: DraftPostingGate; contentGate: ResearchContentGateResult; usage: ResearchProviderUsage;
};

export async function runResearchDraftCore(input: ResearchDraftInput): Promise<ResearchDraftResult> {
  const ids = researchIds(input.traceId);
  const sourceQueries = input.editorialPrompt ? derivePublicXSearchQueriesFromPrompt(input.editorialPrompt) : [];
  reportProgress(input.onProgress, "research.source_collection.start", { query_count: sourceQueries.length });
  const sourceCollection = await collectAccountPublicXSourceBatch({
    repo: input.repo, account: input.account, provider: input.publicXProvider, traceId: input.traceId,
    runId: ids.sourceRun, auditEventId: ids.sourceEvent, configSnapshotId: input.configSnapshotId,
    collectedAt: input.generatedAt, sourceQueries, maxQueries: input.limits.maxQueries,
    perQueryLimit: input.limits.perQueryLimit
  });
  const finish = (
    contentGate: ResearchContentGateResult,
    extra: Partial<Pick<ResearchDraftResult, "topicSelection" | "sourceContext" | "draft" | "draftGate">> = {},
    generation?: ProductionDraftGenerationResult
  ): ResearchDraftResult => ({
    sourceCollection, ...extra, contentGate,
    usage: {
      publicXRequestUnits: sourceCollection.requestUnits, codexInputTokens: generation?.usage?.inputTokens,
      codexOutputTokens: generation?.usage?.outputTokens
    }
  });
  if (sourceCollection.status === "skipped" || sourceCollection.materials.length === 0) {
    return finish({ status: "empty", stage: "source", reasons: ["no_source_materials"] });
  }
  if (!input.editorialPrompt) {
    throw researchError("editorial prompt is required when source materials are available");
  }

  let topicSelection: TopicRadarPackage;
  try {
    topicSelection = buildTopicRadar({
      account: input.account, configSnapshot: input.configSnapshot, configSnapshotId: input.configSnapshotId,
      prompt: input.editorialPrompt, materials: sourceCollection.materials,
      recentPublishedPosts: input.recentPublishedPosts, observedAt: input.generatedAt,
      candidatesLimit: input.limits.candidatesLimit,
      duplicateThreshold: input.limits.duplicateThreshold
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.stage !== "topic_radar" || !/no .*topic/i.test(error.message)) throw error;
    return finish({ status: "blocked", stage: "topic", reasons: ["no_eligible_topic"] });
  }
  recordTopicRadarSelection({
    repo: input.repo, radar: topicSelection, runId: ids.topicRun, auditEventId: ids.topicEvent,
    traceId: input.traceId, startedAt: input.generatedAt, finishedAt: input.generatedAt, model: "topic-radar-production-v0",
    actorId: "research_draft_core"
  });

  const sourceContext = buildSourceContext({
    account: input.account, topic: topicSelection.selectedTopic, materials: sourceCollection.materials,
    recentPublishedPosts: input.recentPublishedPosts, collectedAt: input.generatedAt,
    materialsLimit: input.limits.materialsLimit,
    recentPublishedPostsLimit: input.limits.recentPublishedPostsLimit
  });
  recordSourceContextIngestion({
    repo: input.repo, sourceContext, runId: ids.contextRun, auditEventId: ids.contextEvent,
    traceId: input.traceId, startedAt: input.generatedAt, finishedAt: input.generatedAt,
    actorId: "research_draft_core"
  });
  const draftInput = createDraftInputPackageFromSourceContext({
    account: input.account, configSnapshot: input.configSnapshot,
    configSnapshotId: input.configSnapshotId, prompt: input.editorialPrompt, sourceContext
  });
  reportProgress(input.onProgress, "research.draft_generation.start", { provider: input.draftGenerator.providerName, model: input.draftGenerator.model });
  const { generation, draft } = await generateDraft({
    repo: input.repo, generator: input.draftGenerator, inputPackage: draftInput, prompt: input.editorialPrompt,
    traceId: input.traceId, now: input.generatedAt, runId: ids.draftRun, auditEventId: ids.draftEvent,
    apiAuditId: ids.llmAudit
  });
  recordDraftRun({
    repo: input.repo, inputPackage: draftInput, draft, runId: ids.draftRun, auditEventId: ids.draftEvent,
    traceId: input.traceId, startedAt: input.generatedAt, finishedAt: input.generatedAt,
    model: `${input.draftGenerator.providerName}:${input.draftGenerator.model}`,
    actorId: "research_draft_core"
  });
  const draftGate = evaluateDraftForPosting({ draft, recentPublishedPosts: draftInput.recentPublishedPosts, duplicateThreshold: input.limits.duplicateThreshold });
  const reasons = draftGate.status === "blocked" ? draftGate.reasons.map((reason) => reason.code) : [];
  return finish(
    { status: draftGate.status === "ready" ? "ready" : "blocked", stage: "draft", reasons },
    { topicSelection, sourceContext, draft, draftGate },
    generation
  );
}

export function buildResearchPreviewReport(input: { accountKey: string; promptSha256: string; generatedAt: string; result: ResearchDraftResult }) {
  const { result } = input;
  return {
    kind: "research_preview_v1" as const,
    accountKey: input.accountKey,
    promptSha256: input.promptSha256,
    generatedAt: input.generatedAt,
    guarantees: { postingCapability: "absent" as const, productionStateMutated: false as const, persistentCodexSession: false as const },
    source: {
      queries: result.sourceCollection.queries,
      requestUnits: result.sourceCollection.requestUnits,
      materials: result.sourceCollection.materials.map((material) => ({
        id: material.id, provider: material.provider, title: material.title, sourceUrl: material.sourceUrl,
        summary: material.summary ?? material.text ?? "",
        capturedAt: material.capturedAt, engagement: material.engagement
      }))
    },
    topics: {
      candidates: result.topicSelection?.candidates ?? [], selected: result.topicSelection?.selectedTopic,
      selectionReason: result.topicSelection?.selection.rationale
    },
    draft: result.draft && {
      postText: result.draft.postText, evidenceIds: result.draft.evidenceIds, verificationUrls: result.draft.verificationUrls,
      internalNotes: result.draft.internalNotes
    },
    contentGate: { status: result.contentGate.status, reasons: result.contentGate.reasons },
    usage: result.usage
  };
}

async function generateDraft(input: {
  repo: RuntimeRepository; generator: ProductionDraftGenerator;
  inputPackage: Parameters<ProductionDraftGenerator["generateDraft"]>[0]["inputPackage"];
  prompt: EditorialPrompt; traceId: string; now: string; runId: string; auditEventId: string; apiAuditId: string;
}): Promise<{ generation: ProductionDraftGenerationResult; draft: AiPostingDraft }> {
  let generation: ProductionDraftGenerationResult | undefined;
  try {
    generation = await input.generator.generateDraft({ inputPackage: input.inputPackage, prompt: input.prompt, requestedAt: input.now });
    input.repo.recordApiCallAudit({
      id: input.apiAuditId, accountUuid: input.inputPackage.account.accountUuid,
      provider: input.generator.providerName, operation: "llm_draft_generation", status: "succeeded",
      requestUnits: 1, startedAt: input.now, finishedAt: input.now,
      metadata: {
        model: input.generator.model, provider_response_id: generation.providerResponseId, input_tokens: generation.usage?.inputTokens,
        output_tokens: generation.usage?.outputTokens
      }
    });
    return { generation, draft: parseAiPostingDraftOutput({ inputPackage: input.inputPackage, output: generation.output }) };
  } catch (error) {
    input.repo.transaction(() => {
      if (!generation) {
        input.repo.recordApiCallAudit({
          id: input.apiAuditId, accountUuid: input.inputPackage.account.accountUuid,
          provider: input.generator.providerName, operation: "llm_draft_generation", status: "failed",
          requestUnits: 1, startedAt: input.now, finishedAt: input.now,
          metadata: { model: input.generator.model, error: errorMessage(error) }
        });
      }
      input.repo.recordAiRun({
        id: input.runId, accountUuid: input.inputPackage.account.accountUuid, traceId: input.traceId, purpose: "ai_posting_draft",
        model: `${input.generator.providerName}:${input.generator.model}`,
        status: "failed", startedAt: input.now, finishedAt: input.now, input: input.inputPackage, error: errorMessage(error)
      });
      input.repo.recordAuditEvent({
        id: input.auditEventId, accountUuid: input.inputPackage.account.accountUuid,
        eventType: "ai_draft_failed", subjectType: "ai_run", subjectId: input.runId,
        actorType: "ai", actorId: "research_draft_core", traceId: input.traceId, occurredAt: input.now,
        metadata: { provider: input.generator.providerName, model: input.generator.model, error: errorMessage(error) }
      });
    });
    throw error;
  }
}

function researchIds(traceId: string) {
  return {
    sourceRun: `${traceId}:source-collection-run`, sourceEvent: `${traceId}:source-collection-event`,
    topicRun: `${traceId}:topic-run`, topicEvent: `${traceId}:topic-event`,
    contextRun: `${traceId}:source-context-run`, contextEvent: `${traceId}:source-context-event`,
    llmAudit: `${traceId}:llm-api-audit`, draftRun: `${traceId}:draft-run`,
    draftEvent: `${traceId}:draft-event`
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function researchError(message: string): ApiError {
  return new ApiError({ code: "invalid_request", provider: "local", stage: "research_draft_core", message });
}
