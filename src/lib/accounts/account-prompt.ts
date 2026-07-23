import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { ApiError } from "../api/errors";
import { defaultSecretsPath, loadSecretsFile, type CredentialEnv } from "../api/secrets";

const editorialPromptSections = [
  "账号定位",
  "公开 X 搜索种子",
  "来源与事实规则",
  "选题规则",
  "写作规则",
  "合格参考示例",
  "不合格示例与改写"
] as const;

const qualifiedExampleCategories = ["产品发布", "开源项目", "论文", "公司动态", "市场数据", "不确定消息"] as const;
const rejectedExampleCategories = ["感慨式空话", "强行反转", "营销号", "报告腔", "事实不足", "模板重复"] as const;

export type EditorialPrompt = {
  accountKey: string;
  source: "file";
  prompt: string;
  promptSha256: string;
  promptPath: string;
  publicXSearchSeeds: string[];
};

export async function loadEditorialPrompt(params: {
  accountKey?: string;
  secretsPath?: string;
  env?: CredentialEnv;
  cwd?: string;
}): Promise<EditorialPrompt> {
  const env = params.env ?? process.env;
  const accountKey = params.accountKey ?? env.X_DEBUG_ACCOUNT_KEY;
  if (!accountKey) {
    throw promptError("missing_credentials", "account_key is required for editorial prompt loading");
  }

  const secretsPath = params.secretsPath ?? env.POST_FOUNDRY_SECRETS_FILE ?? defaultSecretsPath;
  const secrets = await loadSecretsFile(secretsPath);
  const account = secrets.accounts[accountKey];
  if (!account) {
    throw promptError("missing_credentials", `account is missing in secrets: ${accountKey}`);
  }

  const promptPath = account.initial_prompt_path?.trim();
  if (!promptPath) {
    throw promptError("missing_credentials", `initial_prompt_path is missing for account: ${accountKey}`);
  }

  const resolved = await resolvePromptPath({
    cwd: params.cwd ?? process.cwd(),
    promptPath
  });
  let raw: string;
  try {
    raw = await readFile(resolved.absolutePath, "utf8");
  } catch (error) {
    throw new ApiError({
      code: "missing_credentials",
      provider: "local",
      stage: "editorial_prompt",
      message: `editorial prompt file is missing: ${resolved.promptPath}`,
      details: error
    });
  }

  const prompt = raw.trim();
  if (!prompt) {
    throw promptError("invalid_request", `editorial prompt file is empty: ${resolved.promptPath}`);
  }
  const publicXSearchSeeds = parseEditorialPrompt(prompt);

  return {
    accountKey,
    source: "file",
    prompt,
    promptSha256: sha256(prompt),
    promptPath: resolved.promptPath,
    publicXSearchSeeds
  };
}

function parseEditorialPrompt(prompt: string): string[] {
  const lines = prompt.split(/\r?\n/);
  const headings: Array<{ name: string; line: number }> = [];
  let fence: "```" | "~~~" | undefined;

  for (const [line, value] of lines.entries()) {
    const fenceMatch = /^\s*(```|~~~)/.exec(value);
    if (fenceMatch) {
      const marker = fenceMatch[1] as "```" | "~~~";
      fence = fence === marker ? undefined : fence ?? marker;
      continue;
    }
    if (fence) {
      continue;
    }
    const heading = /^#{1,2}[ \t]+(.+?)[ \t]*$/.exec(value);
    if (heading) {
      headings.push({ name: heading[1], line });
    }
  }

  const names = headings.map((heading) => heading.name);
  if (
    headings.length !== editorialPromptSections.length ||
    names.some((name, index) => name !== editorialPromptSections[index]) ||
    lines.slice(0, headings[0]?.line ?? 0).some((line) => line.trim())
  ) {
    throw promptError("invalid_request", "editorial prompt sections must exactly match the required order");
  }

  const sections = new Map<string, string>();
  for (const [index, heading] of headings.entries()) {
    const content = lines.slice(heading.line + 1, headings[index + 1]?.line ?? lines.length).join("\n").trim();
    if (!content) {
      throw promptError("invalid_request", `editorial prompt section is empty: ${heading.name}`);
    }
    sections.set(heading.name, content);
  }

  validateReferenceCorpus(
    sections.get("合格参考示例") ?? "",
    sections.get("不合格示例与改写") ?? ""
  );
  return parsePublicXSearchSeeds(sections.get("公开 X 搜索种子") ?? "");
}

function parsePublicXSearchSeeds(section: string): string[] {
  const lines = section.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 1 || lines.length > 30) {
    throw promptError("invalid_request", "public X search seeds must contain between 1 and 30 bullets");
  }

  const seeds: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const bullet = /^[-*][ \t]+(.+)$/.exec(line);
    const seed = bullet?.[1].trim();
    if (!seed || seed.length < 2 || seed.length > 80 || containsForbiddenSeedMarker(seed)) {
      throw promptError("invalid_request", "public X search seeds contain an invalid bullet");
    }
    const key = seed.toLowerCase();
    if (seen.has(key)) {
      throw promptError("invalid_request", "public X search seeds must be unique ignoring case");
    }
    seen.add(key);
    seeds.push(seed);
  }
  return seeds;
}

function validateReferenceCorpus(qualifiedSection: string, rejectedSection: string): void {
  const qualifiedBlocks = parseLevelThreeBlocks(qualifiedSection);
  const rejectedBlocks = parseLevelThreeBlocks(rejectedSection);
  const automaticExamples = qualifiedBlocks.filter((block) => /^示例 [1-9]\d*$/.test(block.title));
  const manualCandidates = qualifiedBlocks.filter((block) => /^人工发帖候选 [1-9]\d*$/.test(block.title));
  const rejectedExamples = rejectedBlocks.filter((block) => /^反例 [1-9]\d*$/.test(block.title));

  if (
    automaticExamples.length < 12 ||
    manualCandidates.length < 2 ||
    rejectedExamples.length < 6 ||
    automaticExamples.length + manualCandidates.length !== qualifiedBlocks.length ||
    rejectedExamples.length !== rejectedBlocks.length ||
    !hasUniqueTitles([...qualifiedBlocks, ...rejectedBlocks])
  ) {
    throw promptError("invalid_request", "editorial prompt reference corpus has invalid example counts or headings");
  }

  for (const block of automaticExamples) {
    requireFields(block.body, ["类别", "输入事实", "合格输出"]);
    if (findUrls(block.body).length > 0) {
      throw promptError("invalid_request", "automatic-post reference examples must not contain URLs");
    }
  }
  requireCoverage(automaticExamples, "类别", qualifiedExampleCategories, 2);

  for (const block of manualCandidates) {
    requireFields(block.body, ["输入事实", "已核验 URL", "合格输出", "下游结果", "编辑说明"]);
    const verifiedUrls = findUrls(readField(block.body, "已核验 URL"));
    const outputUrls = findUrls(readField(block.body, "合格输出"));
    const downstream = readField(block.body, "下游结果");
    if (
      verifiedUrls.length !== 1 ||
      outputUrls.length !== 1 ||
      verifiedUrls[0] !== outputUrls[0] ||
      !/\bskip\b/.test(downstream) ||
      !/\bmanual_publish_candidate\b/.test(downstream)
    ) {
      throw promptError("invalid_request", "manual-publish reference examples have invalid link or downstream metadata");
    }
  }

  for (const block of rejectedExamples) {
    requireFields(block.body, ["问题类型", "输入事实", "不合格输出", "问题", "合格改写"]);
  }
  requireCoverage(rejectedExamples, "问题类型", rejectedExampleCategories);
}

function parseLevelThreeBlocks(section: string): Array<{ title: string; body: string }> {
  const blocks: Array<{ title: string; lines: string[] }> = [];
  let current: { title: string; lines: string[] } | undefined;
  let fence: "```" | "~~~" | undefined;

  for (const line of section.split(/\r?\n/)) {
    const fenceMatch = /^\s*(```|~~~)/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] as "```" | "~~~";
      fence = fence === marker ? undefined : fence ?? marker;
    }
    const heading = fence ? undefined : /^###[ \t]+(.+?)[ \t]*$/.exec(line);
    if (heading) {
      current = { title: heading[1], lines: [] };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  return blocks.map((block) => ({ title: block.title, body: block.lines.join("\n").trim() }));
}

function requireCoverage(
  blocks: Array<{ body: string }>,
  field: string,
  requiredValues: readonly string[],
  minimum = 1
): void {
  const values = blocks.map((block) => readField(block.body, field));
  if (requiredValues.some((value) => values.filter((candidate) => candidate === value).length < minimum)) {
    throw promptError("invalid_request", "editorial prompt reference corpus does not cover all required categories");
  }
}

function requireFields(body: string, fields: readonly string[]): void {
  if (fields.some((field) => !readField(body, field))) {
    throw promptError("invalid_request", "editorial prompt reference corpus has a missing field");
  }
}

function readField(body: string, field: string): string {
  return new RegExp(`^${field}：[ \\t]*(\\S.*)$`, "m").exec(body)?.[1].trim() ?? "";
}

function findUrls(value: string): string[] {
  return value.match(/https?:\/\/[^\s]+/gi) ?? [];
}

function hasUniqueTitles(blocks: Array<{ title: string }>): boolean {
  return new Set(blocks.map((block) => block.title)).size === blocks.length;
}

function containsForbiddenSeedMarker(seed: string): boolean {
  return /replace[-_\s]*with|placeholder|\{[^{}]+\}|postfoundry|\b(?:debug|smoke|test|todo|tbd)\b|占位|待填写|调试|测试/i.test(seed);
}

async function resolvePromptPath(params: { cwd: string; promptPath: string }): Promise<{
  absolutePath: string;
  promptPath: string;
}> {
  if (isAbsolute(params.promptPath)) {
    throw promptError("invalid_request", "initial_prompt_path must be relative and under secrets/");
  }

  if (extname(params.promptPath) !== ".md") {
    throw promptError("invalid_request", "initial_prompt_path must point to a .md file");
  }

  const cwd = resolve(params.cwd);
  const secretsRoot = resolve(cwd, "secrets");
  const absolutePath = resolve(cwd, params.promptPath);
  const pathWithinSecrets = relative(secretsRoot, absolutePath);
  if (!pathWithinSecrets || pathWithinSecrets.startsWith("..") || isAbsolute(pathWithinSecrets)) {
    throw promptError("invalid_request", "initial_prompt_path must stay under secrets/");
  }

  let realSecretsRoot: string;
  let realPromptPath: string;
  try {
    realSecretsRoot = await realpath(secretsRoot);
    realPromptPath = await realpath(absolutePath);
  } catch (error) {
    throw new ApiError({
      code: "missing_credentials",
      provider: "local",
      stage: "editorial_prompt",
      message: `editorial prompt file is missing: ${relative(cwd, absolutePath).split(sep).join("/")}`,
      details: error
    });
  }

  const realPathWithinSecrets = relative(realSecretsRoot, realPromptPath);
  if (!realPathWithinSecrets || realPathWithinSecrets.startsWith("..") || isAbsolute(realPathWithinSecrets)) {
    throw promptError("invalid_request", "initial_prompt_path must resolve under secrets/");
  }

  return {
    absolutePath: realPromptPath,
    promptPath: relative(cwd, absolutePath).split(sep).join("/")
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function promptError(code: "invalid_request" | "missing_credentials", message: string): ApiError {
  return new ApiError({
    code,
    provider: "local",
    stage: "editorial_prompt",
    message
  });
}
