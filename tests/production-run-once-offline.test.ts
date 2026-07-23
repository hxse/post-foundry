import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import accountsExample from "./fixtures/accounts";
import type { EditorialPrompt } from "../src/lib/accounts/account-prompt";
import { parseAccountRegistryConfig, resolveAccountRef } from "../src/lib/accounts/registry";
import { parseProductionOnlineRunLoopArgs, parseProductionOnlineRunOnceArgs } from "../src/lib/orchestration/production-runner-args";
import { runProductionLocalPreflight, runResearchPreviewLocalPreflight } from "../src/lib/orchestration/production-preflight";

const now = "2026-06-24T04:00:00.000Z";
const zhAccountUuid = "018f8a6d-7f31-7b0a-a8b2-1c0adca0e001";
const promptText = "账号定位：中文技术新闻。\n写作规则：事实优先、信息密集、判断克制。";
const promptSeeds = ["AI", "open_source", "frontier_tech"];
const projectRoot = process.cwd();
const execFileAsync = promisify(execFile);

describe("production run-once source context and topic integration", () => {
  it("parses production online args with real-config guardrails", () => {
    expect(
      parseProductionOnlineRunOnceArgs([
        "--account",
        "zh-tech",
        "--secrets-file",
        "secrets/accounts.local.json",
        "--db-file",
        "/tmp/post-foundry.sqlite",
        "--source-max-requests",
        "2",
        "--source-per-query-limit",
        "3"
      ])
    ).toMatchObject({
      account: "zh-tech",
      secretsFile: "secrets/accounts.local.json",
      dbFile: "/tmp/post-foundry.sqlite",
      sourceMaxRequests: 2,
      sourcePerQueryLimit: 3
    });

    expect(parseProductionOnlineRunOnceArgs(["--account", "zh-tech"])).toMatchObject({ account: "zh-tech" });
    expect(() => parseProductionOnlineRunOnceArgs(["--account", "zh-tech", "--config-file", "config/accounts.local.json"]))
      .toThrow("Unknown argument: --config-file");
    expect(() => parseProductionOnlineRunOnceArgs(["--account", "zh-tech", "--source-max-requests", "31"]))
      .toThrow("--source-max-requests must be an integer <= 30");
    expect(() => parseProductionOnlineRunLoopArgs(["--account", "zh-tech", "--interval-seconds", "299"]))
      .toThrow("--interval-seconds must be an integer >= 300");
    expect(() => parseProductionOnlineRunLoopArgs(["--account", "zh-tech", "--one-time-prompt", "临时提示"]))
      .toThrow("Unknown argument: --one-time-prompt");
    expect(() => parseProductionOnlineRunOnceArgs(["--account", "zh-tech", "--one-time-prompt", "临时提示"]))
      .toThrow("Unknown argument: --one-time-prompt");
    expect(() => parseProductionOnlineRunOnceArgs(["--account", "zh-tech", "--codex-session-dir", "data/codex-sessions"]))
      .toThrow("Unknown argument: --codex-session-dir");
    expect(() => parseProductionOnlineRunLoopArgs(["--account", "zh-tech", "--codex-session-max-age-hours", "72"]))
      .toThrow("Unknown argument: --codex-session-max-age-hours");
  });

  it("checks local production launch preflight before opening runtime DB or providers", async () => {
    const registry = registryWithProductionLaunchEnabled();
    let promptLoads = 0;

    await expect(
      runProductionLocalPreflight({
        registry,
        accountKey: "zh-tech",
        accountCredentials: {
          accountKey: "zh-tech",
          twitterApiIoApiKey: "tw-real-key",
          xOfficialAccessToken: "x-real-token"
        },
        checkCodexRuntime: () => readyCodexRuntime(),
        loadPrompt: () => {
          promptLoads += 1;
          return testPrompt();
        }
      })
    ).resolves.toMatchObject({
      status: "ready",
      accountKey: "zh-tech",
      accountUuid: zhAccountUuid,
      promptSha256: sha256(promptText)
    });
    expect(promptLoads).toBe(1);
  });

  it("allows research preview preflight without X posting or Telegram credentials", async () => {
    const registry = parseAccountRegistryConfig(accountsExample);
    let promptLoads = 0;

    const result = await runResearchPreviewLocalPreflight({
      registry,
      accountKey: "zh-tech",
      accountCredentials: {
        accountKey: "zh-tech",
        twitterApiIoApiKey: "tw-real-key"
      },
      checkCodexRuntime: () => readyCodexRuntime(),
      loadPrompt: () => {
        promptLoads += 1;
        return testPrompt();
      }
    });

    expect(result).toMatchObject({
      status: "ready",
      accountKey: "zh-tech",
      accountUuid: zhAccountUuid,
      promptSha256: sha256(promptText)
    });
    expect(result.checks.map((check) => check.key)).not.toEqual(
      expect.arrayContaining(["real_posting_enabled", "x_official_access_token"])
    );
    expect(promptLoads).toBe(1);
  });

  it("rejects incomplete production launch preflight before loading prompt", async () => {
    const registry = parseAccountRegistryConfig(accountsExample);
    let promptLoads = 0;

    await expect(
      runProductionLocalPreflight({
        registry,
        accountKey: "zh-tech",
        accountCredentials: {
          accountKey: "zh-tech",
          twitterApiIoApiKey: "replace-with-twitterapi-io-api-key",
          xOfficialAccessToken: "replace-with-x-oauth-access-token"
        },
        checkCodexRuntime: () => readyCodexRuntime(),
        loadPrompt: () => {
          promptLoads += 1;
          return testPrompt();
        }
      })
    ).rejects.toMatchObject({
      code: "missing_credentials",
      provider: "local",
      stage: "production_preflight"
    });
    expect(promptLoads).toBe(0);
  });

  it("normalizes production CLI startup failures to production_preflight before creating the runtime DB", async () => {
    const cases: Array<{
      name: string;
      account: string;
      profile?: unknown;
      secrets?: unknown;
    }> = [
      {
        name: "missing secrets",
        account: "zh-tech"
      },
      {
        name: "missing account",
        account: "missing-account",
        profile: productionProfile(),
        secrets: fullProductionSecrets({ withPrompt: true })
      },
      {
        name: "missing prompt",
        account: "zh-tech",
        profile: productionProfile(),
        secrets: fullProductionSecrets({ withPrompt: false })
      },
      {
        name: "bad profile",
        account: "zh-tech",
        profile: "{not-json",
        secrets: fullProductionSecrets({ withPrompt: true })
      }
    ];

    for (const item of cases) {
      await withProductionCliTempFiles(async ({ profilePath, secretsPath, dbPath }) => {
        if (typeof item.profile === "string") {
          await writeFile(profilePath, item.profile, "utf8");
        } else if (item.profile) {
          await writeJson(profilePath, item.profile);
        }
        if (item.secrets) {
          await writeJson(secretsPath, item.secrets);
        }

        const output = await expectProductionCliFailure({
          script: "src/cli/run-once-online.ts",
          account: item.account,
          secretsPath,
          dbPath
        });

        expect(output, item.name).toContain("stage: production_preflight");
        expect(output, item.name).not.toContain("stage: read_secrets");
        expect(output, item.name).not.toContain("stage: account_registry");
        await expect(access(dbPath), item.name).rejects.toThrow();
      });
    }
  });

  it("normalizes production loop preflight startup failures before creating the runtime DB", async () => {
    await withProductionCliTempFiles(async ({ profilePath, secretsPath, dbPath }) => {
      await writeJson(profilePath, productionProfile());
      await writeJson(secretsPath, fullProductionSecrets({ withPrompt: false }));

      const output = await expectProductionCliFailure({
        script: "src/cli/run-loop-online.ts",
        account: "zh-tech",
        secretsPath,
        dbPath,
        extraArgs: ["--max-iterations", "1"]
      });

      expect(output).toContain("stage: production_preflight");
      expect(output).not.toContain("stage: editorial_prompt");
      await expect(access(dbPath)).rejects.toThrow();
    });
  });

});

function registryWithProductionLaunchEnabled() {
  return parseAccountRegistryConfig(productionLaunchConfig());
}

function productionLaunchConfig(): typeof accountsExample {
  const config = JSON.parse(JSON.stringify(accountsExample)) as typeof accountsExample;
  const account = config.accounts.find((candidate) => candidate.account_key === "zh-tech");
  if (!account) {
    throw new Error("missing zh-tech account fixture");
  }
  account.posting.real_posting_enabled = true;
  return config;
}

function productionProfile() {
  return {
    posting: {
      daily_max: 4,
      cooldown_minutes: 90,
      real_posting_enabled: true
    },
    source: {
      max_requests_per_run: 30
    }
  };
}

function fullProductionSecrets(input: { withPrompt: boolean }) {
  return {
    version: 1,
    global_providers: {
      twitterapi_io: {
        api_key: "tw-real-key"
      },
      telegram: {
        bot_token: "123456:telegram-real-token",
        notification_channel_chat_id: "@post_foundry_ops"
      }
    },
    accounts: {
      "zh-tech": {
        profile_path: "secrets/profiles/zh-tech.json",
        ...(input.withPrompt ? { initial_prompt_path: "secrets/prompts/zh-tech.md" } : {}),
        x_official: {
          access_token: "x-real-token"
        }
      }
    }
  };
}

async function withProductionCliTempFiles(
  body: (paths: { root: string; profilePath: string; secretsPath: string; dbPath: string }) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "post-foundry-prod-cli-"));
  try {
    await mkdir(join(root, "secrets", "profiles"), { recursive: true });
    await mkdir(join(root, "secrets", "prompts"), { recursive: true });
    await writeFile(join(root, "secrets", "prompts", "zh-tech.md"), structuredPromptText(), "utf8");
    await body({
      root,
      profilePath: join(root, "secrets", "profiles", "zh-tech.json"),
      secretsPath: join(root, "secrets", "accounts.local.json"),
      dbPath: join(root, "runtime.sqlite")
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value, null, 2), "utf8");
}

async function expectProductionCliFailure(input: {
  script: string;
  account: string;
  secretsPath: string;
  dbPath: string;
  extraArgs?: string[];
}): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    ...process.env
  };
  delete env.TWITTERAPI_IO_API_KEY;
  delete env.X_DEBUG_ACCESS_TOKEN;
  delete env.X_DEBUG_REFRESH_TOKEN;
  delete env.TELEGRAM_BOT_TOKEN;
  delete env.TELEGRAM_NOTIFICATION_CHANNEL_CHAT_ID;

  try {
    await execFileAsync(
      "bun",
      [
        "run",
        join(projectRoot, input.script),
        "--account",
        input.account,
        "--secrets-file",
        input.secretsPath,
        "--db-file",
        input.dbPath,
        ...(input.extraArgs ?? [])
      ],
      {
        cwd: dirname(dirname(input.secretsPath)),
        env,
        timeout: 10_000
      }
    );
  } catch (error: unknown) {
    const cliError = error as Error & { code?: number; stdout?: string; stderr?: string };
    const output = `${cliError.stdout ?? ""}\n${cliError.stderr ?? ""}`;
    expect(cliError.code).toBe(1);
    return output;
  }

  throw new Error("production CLI should have failed during local preflight");
}

function testPrompt(): EditorialPrompt {
  return {
    accountKey: "zh-tech",
    source: "file",
    prompt: promptText,
    promptSha256: sha256(promptText),
    promptPath: "secrets/prompts/zh-tech.md",
    publicXSearchSeeds: promptSeeds
  };
}

function structuredPromptText(): string {
  const qualifiedCategories = ["产品发布", "开源项目", "论文", "公司动态", "市场数据", "不确定消息"];
  const rejectedCategories = ["感慨式空话", "强行反转", "营销号", "报告腔", "事实不足", "模板重复"];
  const qualifiedExamples = Array.from({ length: 12 }, (_, index) =>
    `### 示例 ${index + 1}\n类别：${qualifiedCategories[index % qualifiedCategories.length]}\n输入事实：更新 ${index + 1}。\n合格输出：更新 ${index + 1} 已发布。`
  );
  const manualCandidates = Array.from({ length: 2 }, (_, index) =>
    `### 人工发帖候选 ${index + 1}\n输入事实：来源 ${index + 1} 已核验。\n已核验 URL：https://example.com/${index + 1}\n合格输出：原始材料见 https://example.com/${index + 1}\n下游结果：skip + manual_publish_candidate\n编辑说明：链接需要读者直接访问。`
  );
  const rejectedExamples = rejectedCategories.map((category, index) =>
    `### 反例 ${index + 1}\n问题类型：${category}\n输入事实：更新 ${index + 1}。\n不合格输出：重磅。\n问题：夸张。\n合格改写：更新 ${index + 1} 已发布。`
  );

  return [
    "# 账号定位",
    "中文技术账号。",
    "## 公开 X 搜索种子",
    ...promptSeeds.map((seed) => `- ${seed}`),
    "## 来源与事实规则",
    "核验关键事实。",
    "## 选题规则",
    "优先具体变化。",
    "## 写作规则",
    "事实在前。",
    "## 合格参考示例",
    ...qualifiedExamples,
    ...manualCandidates,
    "## 不合格示例与改写",
    ...rejectedExamples
  ].join("\n\n");
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function readyCodexRuntime() {
  return {
    status: "ready" as const,
    command: "codex",
    version: "codex test",
    loginStatus: "logged in"
  };
}
