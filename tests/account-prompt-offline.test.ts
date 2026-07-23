import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadEditorialPrompt } from "../src/lib/accounts/account-prompt";
import { ApiError } from "../src/lib/api/errors";

describe("editorial prompt loading", () => {
  it("loads one structured Markdown file and exposes deterministic search seeds", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      const promptText = validPrompt(["OpenAI API", "open source AI agent", "NVIDIA inference"]);
      await writeFile(promptPath, `\n${promptText}\n`, "utf8");
      await writeFileSecrets(secretsPath);

      await expect(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root })).resolves.toEqual({
        accountKey: "zh-tech",
        source: "file",
        prompt: promptText,
        promptSha256: sha256(promptText),
        promptPath: "secrets/prompts/zh-tech.md",
        publicXSearchSeeds: ["OpenAI API", "open source AI agent", "NVIDIA inference"]
      });
    });
  });

  it("rejects inline prompts and missing prompt paths", async () => {
    await withTempWorkspace(async ({ root, secretsPath }) => {
      await writeSecrets(secretsPath, { "zh-tech": { initial_prompt: "inline prompt" } });
      await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "invalid_request");

      await writeSecrets(secretsPath, { "zh-tech": {} });
      await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "missing_credentials");
    });
  });

  it("rejects missing, reordered, unknown, and empty required sections", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      await writeFileSecrets(secretsPath);
      const cases = [
        validPrompt().replace(/^## 写作规则[\s\S]*?(?=^## 合格参考示例)/m, ""),
        validPrompt().replace("## 来源与事实规则", "## 临时规则"),
        validPrompt().replace(
          /## 来源与事实规则[\s\S]*?(?=^## 选题规则)/m,
          "## 选题规则\n\n选择具体变化。\n\n## 来源与事实规则\n\n核验事实。\n\n"
        ),
        validPrompt().replace("## 写作规则\n\n事实在前，判断在后。", "## 写作规则\n\n")
      ];

      for (const prompt of cases) {
        await writeFile(promptPath, prompt, "utf8");
        await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "invalid_request");
      }
    });
  });

  it("rejects malformed, duplicate, excessive, and placeholder search seeds without leaking text", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      await writeFileSecrets(secretsPath);
      const cases = [
        validPrompt(["A"]),
        validPrompt(["A".repeat(81)]),
        validPrompt(["OpenAI API", "openai api"]),
        validPrompt(Array.from({ length: 31 }, (_, index) => `topic-${index + 1}`)),
        validPrompt(["replace_with_private_topic"]),
        validPrompt(["PostFoundry debug test"]),
        validPrompt(["OpenAI API"]).replace("- OpenAI API", "OpenAI API")
      ];

      for (const prompt of cases) {
        await writeFile(promptPath, prompt, "utf8");
        const error = await captureLocalError(
          loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }),
          "invalid_request"
        );
        expect(error.message).not.toContain("replace_with_private_topic");
        expect(error.message).not.toContain("PostFoundry debug test");
      }
    });
  });

  it("ignores headings inside fenced examples", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      const prompt = validPrompt().replace(
        "输入事实：第 1 条更新已经发布。",
        "输入事实：第 1 条更新已经发布。\n\n```md\n# 示例正文里的标题\n## 不是结构章节\n### 示例 99\n```"
      );
      await writeFile(promptPath, prompt, "utf8");
      await writeFileSecrets(secretsPath);

      await expect(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root })).resolves.toMatchObject({
        publicXSearchSeeds: ["OpenAI API", "open source AI agent"]
      });
    });
  });

  it("enforces the reference corpus counts, fields, coverage, and manual-link route", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      await writeFileSecrets(secretsPath);
      const cases = [
        validPrompt().replace(/^### 示例 12[\s\S]*?(?=^### 人工发帖候选 1)/m, ""),
        validPrompt().replace("类别：市场数据", "类别：产品发布"),
        validPrompt().replaceAll("类别：市场数据", "类别：产品发布"),
        validPrompt().replace("合格输出：第 1 条更新已经发布。", "合格输出：https://example.com/auto"),
        validPrompt().replace("已核验 URL：https://example.com/source-1", "已核验 URL：https://example.com/other"),
        validPrompt().replace("下游结果：skip + manual_publish_candidate", "下游结果：auto_post"),
        validPrompt().replace("编辑说明：链接需要读者直接访问。", ""),
        validPrompt().replace(/^### 反例 6[\s\S]*$/m, "")
      ];

      for (const prompt of cases) {
        await writeFile(promptPath, prompt, "utf8");
        await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "invalid_request");
      }
    });
  });

  it("rejects paths outside secrets, non-Markdown files, absolute paths, and escaping symlinks", async () => {
    await withTempWorkspace(async ({ root, secretsPath, promptPath }) => {
      for (const initialPromptPath of [
        "config/zh-tech.md",
        "secrets/prompts/zh-tech.txt",
        join(root, "secrets", "prompts", "zh-tech.md")
      ]) {
        await writeSecrets(secretsPath, { "zh-tech": { initial_prompt_path: initialPromptPath } });
        await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "invalid_request");
      }

      await writeFile(join(root, "outside.md"), validPrompt(), "utf8");
      await symlink(join(root, "outside.md"), promptPath);
      await writeFileSecrets(secretsPath);
      await expectLocalError(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root }), "invalid_request");
    });
  });
});

function validPrompt(seeds = ["OpenAI API", "open source AI agent"]): string {
  const qualifiedCategories = ["产品发布", "开源项目", "论文", "公司动态", "市场数据", "不确定消息"];
  const rejectedCategories = ["感慨式空话", "强行反转", "营销号", "报告腔", "事实不足", "模板重复"];
  const qualifiedExamples = Array.from({ length: 12 }, (_, index) => [
    `### 示例 ${index + 1}`,
    `类别：${qualifiedCategories[index % qualifiedCategories.length]}`,
    `输入事实：第 ${index + 1} 条更新已经发布。`,
    `合格输出：第 ${index + 1} 条更新已经发布。`
  ].join("\n"));
  const manualCandidates = Array.from({ length: 2 }, (_, index) => [
    `### 人工发帖候选 ${index + 1}`,
    `输入事实：第 ${index + 1} 个原始来源已经核验。`,
    `已核验 URL：https://example.com/source-${index + 1}`,
    `合格输出：原始材料值得直接阅读 https://example.com/source-${index + 1}`,
    "下游结果：skip + manual_publish_candidate",
    "编辑说明：链接需要读者直接访问。"
  ].join("\n"));
  const rejectedExamples = rejectedCategories.map((category, index) => [
    `### 反例 ${index + 1}`,
    `问题类型：${category}`,
    `输入事实：第 ${index + 1} 条更新已经发布。`,
    "不合格输出：时代变了。",
    "问题：缺少具体事实。",
    `合格改写：第 ${index + 1} 条更新已经发布。`
  ].join("\n"));

  return [
    "# 账号定位",
    "",
    "面向中文技术从业者推送可核验的技术动态。",
    "",
    "## 公开 X 搜索种子",
    "",
    ...seeds.map((seed) => `- ${seed}`),
    "",
    "## 来源与事实规则",
    "",
    "关键事实必须能在本轮 evidence 中核验。",
    "",
    "## 选题规则",
    "",
    "优先具体发布、价格和兼容性变化。",
    "",
    "## 写作规则",
    "",
    "事实在前，判断在后。",
    "",
    "## 合格参考示例",
    "",
    ...qualifiedExamples,
    ...manualCandidates,
    "",
    "## 不合格示例与改写",
    "",
    ...rejectedExamples
  ].join("\n");
}

async function withTempWorkspace(
  body: (paths: { root: string; secretsPath: string; promptPath: string }) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "post-foundry-editorial-prompt-"));
  const secretsPath = join(root, "secrets", "accounts.local.json");
  const promptPath = join(root, "secrets", "prompts", "zh-tech.md");
  try {
    await mkdir(join(root, "secrets", "prompts"), { recursive: true });
    await body({ root, secretsPath, promptPath });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function writeFileSecrets(path: string): Promise<void> {
  await writeSecrets(path, {
    "zh-tech": {
      initial_prompt_path: "secrets/prompts/zh-tech.md"
    }
  });
}

async function writeSecrets(path: string, accounts: Record<string, unknown>): Promise<void> {
  await writeFile(path, JSON.stringify({ version: 1, accounts }, null, 2), "utf8");
}

async function captureLocalError(
  promise: Promise<unknown>,
  code: "invalid_request" | "missing_credentials"
): Promise<ApiError> {
  try {
    await promise;
    throw new Error("expected ApiError");
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.provider).toBe("local");
    expect(apiError.code).toBe(code);
    return apiError;
  }
}

async function expectLocalError(
  promise: Promise<unknown>,
  code: "invalid_request" | "missing_credentials"
): Promise<void> {
  await captureLocalError(promise, code);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
