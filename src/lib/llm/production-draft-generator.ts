import type { EditorialPrompt } from "../accounts/account-prompt";
import type { DraftRunInputPackage } from "../drafts/ai-posting-pipeline";

export type ProductionDraftGenerationInput = {
  inputPackage: DraftRunInputPackage;
  prompt: EditorialPrompt;
  requestedAt: string;
};

export type ProductionDraftGenerationUsage = {
  inputTokens?: number;
  outputTokens?: number;
};

export type ProductionDraftGenerationResult = {
  output: unknown;
  usage?: ProductionDraftGenerationUsage;
  providerResponseId?: string;
};

export type ProductionDraftGenerator = {
  providerName: string;
  model: string;
  generateDraft(input: ProductionDraftGenerationInput): Promise<ProductionDraftGenerationResult>;
};
