import { randomUUID } from "node:crypto";
import { loadEditorialPrompt } from "../lib/accounts/account-prompt";
import { createAccountConfigSnapshot, loadAccountRegistryFromSecretsFile, resolveAccountRef } from "../lib/accounts/registry";
import { isApiError } from "../lib/api/errors";
import { redactSecrets } from "../lib/api/redaction";
import { resolvePublicXCredentials } from "../lib/api/secrets";
import { normalizeProductionPreflightError, runResearchPreviewLocalPreflight } from "../lib/orchestration/production-preflight";
import { buildResearchPreviewReport, runResearchDraftCore } from "../lib/orchestration/research-draft-core";
import { checkCodexCliRuntime, CodexCliDraftGenerator } from "../lib/providers/codex-draft-generator";
import { TwitterApiIoPublicXAdapter } from "../lib/providers/twitterapi-io";
import { RuntimeRepository } from "../lib/storage/repositories";
import { openRuntimeDatabase } from "../lib/storage/sqlite";
import { printCliProgress } from "./progress-log";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  printCliProgress({ event: "debug_online_research_preview.start", fields: { account: args.account } });
  let registry: Awaited<ReturnType<typeof loadAccountRegistryFromSecretsFile>>;
  let credentials: Awaited<ReturnType<typeof resolvePublicXCredentials>>;
  let prompt: Awaited<ReturnType<typeof loadEditorialPrompt>>;
  const loadPrompt = () => loadEditorialPrompt({ accountKey: args.account, secretsPath: args.secretsFile });
  try {
    registry = await loadAccountRegistryFromSecretsFile({ secretsPath: args.secretsFile });
    credentials = await resolvePublicXCredentials({ accountKey: args.account, secretsPath: args.secretsFile });
    prompt = await loadPrompt();
    await runResearchPreviewLocalPreflight({
      registry, accountKey: args.account, accountCredentials: credentials,
      checkCodexRuntime: () => checkCodexCliRuntime({ cwd: process.cwd(), onProgress: printCliProgress }),
      loadPrompt: () => prompt, onProgress: printCliProgress
    });
  } catch (error) {
    throw normalizeProductionPreflightError(error);
  }

  const generatedAt = new Date().toISOString();
  const { account } = resolveAccountRef(registry, { accountKey: args.account });
  const db = openRuntimeDatabase({ path: ":memory:" });
  try {
    const repo = new RuntimeRepository(db);
    repo.upsertAccount(account, generatedAt);
    const configSnapshot = createAccountConfigSnapshot({
      registry, ref: { accountKey: args.account }, capturedAt: generatedAt
    });
    const result = await runResearchDraftCore({
      account, configSnapshot, configSnapshotId: repo.saveConfigSnapshot(configSnapshot), editorialPrompt: prompt,
      publicXProvider: new TwitterApiIoPublicXAdapter({ apiKey: credentials.twitterApiIoApiKey! }),
      draftGenerator: new CodexCliDraftGenerator({ cwd: process.cwd(), onProgress: printCliProgress }),
      repo, recentPublishedPosts: [],
      limits: { maxQueries: args.sourceMaxRequests, perQueryLimit: args.sourcePerQueryLimit },
      traceId: `research-preview:${randomUUID()}`, generatedAt, onProgress: printCliProgress
    });
    console.log(JSON.stringify(buildResearchPreviewReport({
      accountKey: args.account, promptSha256: prompt.promptSha256, generatedAt, result
    }), null, 2));
  } finally {
    db.close();
  }
}

type ResearchPreviewArgs = { account: string; secretsFile?: string; sourceMaxRequests: number; sourcePerQueryLimit: number };

export function parseArgs(argv: string[]): ResearchPreviewArgs {
  const parsed: Partial<ResearchPreviewArgs> = { sourceMaxRequests: 30, sourcePerQueryLimit: 5 };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[++index];
    if (!value) throw new Error(`${flag} requires a value`);
    if (flag === "--account") parsed.account = value;
    else if (flag === "--secrets-file") parsed.secretsFile = value;
    else if (flag === "--source-max-requests") parsed.sourceMaxRequests = boundedInteger(value, flag, 30);
    else if (flag === "--source-per-query-limit") parsed.sourcePerQueryLimit = boundedInteger(value, flag, 10);
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!parsed.account) throw new Error("--account is required");
  return { account: parsed.account, secretsFile: parsed.secretsFile, sourceMaxRequests: parsed.sourceMaxRequests ?? 30, sourcePerQueryLimit: parsed.sourcePerQueryLimit ?? 5 };
}

function boundedInteger(value: string, flag: string, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${flag} must be an integer between 1 and ${maximum}`);
  }
  return parsed;
}

main().catch((error: unknown) => {
  if (isApiError(error)) {
    console.error(`ERROR ${error.code}`);
    console.error(`provider: ${error.provider}`);
    console.error(`stage: ${error.stage}`);
    console.error(`reason: ${redactSecrets(error.message)}`);
  } else {
    console.error(redactSecrets(String(error)));
  }
  process.exitCode = 1;
});
