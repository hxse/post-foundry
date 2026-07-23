import type { RecentPublishedPostInput } from "./source-ingestion";
import type { RuntimeRepository, StoredAiAction, StoredAiRun } from "../storage/repositories";

type PublicationFact = {
  tweetId: string;
  publishedAt: string;
};

export function loadRecentPublishedPosts(
  repo: RuntimeRepository,
  accountUuid: string,
  limit = 50
): RecentPublishedPostInput[] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("recentPublishedPostsLimit must be a positive integer");
  }
  const runs = repo.listAiRunsForAccount(accountUuid);
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const policyRunsByDecisionId = new Map(
    repo.listAiDecisionsForAccount(accountUuid).map((decision) => [decision.id, decision.ai_run_id])
  );
  const publications = new Map<string, PublicationFact>();

  for (const action of repo.listAiActionsForAccount(accountUuid)) {
    if (action.action_type !== "x_official_auto_post" || action.status !== "succeeded") {
      continue;
    }
    const traceId = traceIdForAction(action, policyRunsByDecisionId, runsById);
    const input = parseObject(action.input_json);
    const output = parseObject(action.output_json);
    const draftId = stringValue(input.candidate_id);
    const tweetId = stringValue(output.tweet_id);
    if (!traceId || !draftId || !tweetId) {
      continue;
    }
    publications.set(`${traceId}:${draftId}`, {
      tweetId,
      publishedAt: action.finished_at ?? action.started_at
    });
  }

  return runs
    .filter((run) => run.purpose === "ai_posting_draft" && run.status === "succeeded")
    .map((run): RecentPublishedPostInput | undefined => {
      const output = parseObject(run.output_json);
      const draftId = stringValue(output.draft_id);
      const text = stringValue(output.post_text);
      const publication = draftId ? publications.get(`${run.trace_id}:${draftId}`) : undefined;
      if (!text || !publication) {
        return undefined;
      }
      return {
        id: publication.tweetId,
        accountUuid,
        text,
        publishedAt: publication.publishedAt
      };
    })
    .filter((post): post is RecentPublishedPostInput => Boolean(post))
    .sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt) || left.id.localeCompare(right.id))
    .slice(0, limit);
}

function traceIdForAction(
  action: StoredAiAction,
  policyRunsByDecisionId: Map<string, string>,
  runsById: Map<string, StoredAiRun>
): string | undefined {
  const runId = action.ai_run_id ?? (action.decision_id ? policyRunsByDecisionId.get(action.decision_id) : undefined);
  return runId ? runsById.get(runId)?.trace_id : undefined;
}

function parseObject(value: string | null): Record<string, unknown> {
  try {
    const parsed = value ? JSON.parse(value) as unknown : undefined;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
