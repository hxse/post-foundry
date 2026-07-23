import type { EditorialPrompt } from "../accounts/account-prompt";

export type PublicXSourceQueryOptions = {
  maxQueries?: number;
};

export function derivePublicXSearchQueriesFromPrompt(
  prompt: EditorialPrompt,
  options: PublicXSourceQueryOptions = {}
): string[] {
  return prompt.publicXSearchSeeds.slice(0, options.maxQueries ?? 30);
}
