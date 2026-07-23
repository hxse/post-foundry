import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEditorialPrompt } from "../src/lib/accounts/account-prompt";

const roots: string[] = [];
const examplePath = join(process.cwd(), "secrets/prompts/zh-tech.example.md");

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("news bulletin prompt corpus", () => {
  it("loads the committed example through the production parser", async () => {
    const root = await mkdtemp(join(tmpdir(), "post-foundry-prompt-corpus-"));
    roots.push(root);
    const promptPath = join(root, "secrets/prompts/zh-tech.md");
    const secretsPath = join(root, "secrets/accounts.local.json");
    await mkdir(join(root, "secrets/prompts"), { recursive: true });
    await writeFile(promptPath, await readFile(examplePath, "utf8"), "utf8");
    await writeFile(secretsPath, JSON.stringify({
      version: 1,
      accounts: { "zh-tech": { initial_prompt_path: "secrets/prompts/zh-tech.md" } }
    }), "utf8");

    await expect(loadEditorialPrompt({ accountKey: "zh-tech", secretsPath, cwd: root })).resolves.toMatchObject({
      accountKey: "zh-tech",
      publicXSearchSeeds: expect.arrayContaining(["AI model release", "software supply chain security"])
    });
  });

  it("freezes 12 diverse auto examples, 2 manual candidates, and 6 rewrites", async () => {
    const prompt = await readFile(examplePath, "utf8");
    const qualified = blocks(section(prompt, "合格参考示例", "不合格示例与改写"));
    const rejected = blocks(section(prompt, "不合格示例与改写"));
    const automatic = qualified.filter((block) => /^示例 \d+$/.test(block.title));
    const manual = qualified.filter((block) => /^人工发帖候选 \d+$/.test(block.title));
    expect(automatic).toHaveLength(12);
    expect(manual).toHaveLength(2);
    expect(rejected).toHaveLength(6);

    const categories = automatic.map((block) => field(block.body, "类别"));
    for (const category of ["产品发布", "开源项目", "论文", "公司动态", "市场数据", "不确定消息"]) {
      expect(categories.filter((value) => value === category)).toHaveLength(2);
    }
    const sentenceCounts = new Set<number>();
    for (const block of automatic) {
      const output = field(block.body, "合格输出");
      expect(field(block.body, "输入事实")).not.toBe("");
      expect(output.length).toBeLessThanOrEqual(280);
      expect(output).not.toMatch(/https?:\/\/|重磅|炸裂|颠覆|真正值得关注|这件事被低估|#[^\s]|[\u{1F300}-\u{1FAFF}]/u);
      sentenceCounts.add((output.match(/[。！？]/g) ?? []).length);
    }
    expect(sentenceCounts.size).toBeGreaterThan(1);

    for (const block of manual) {
      const verifiedUrl = field(block.body, "已核验 URL");
      expect(verifiedUrl).toMatch(/^https:\/\/[^/\s]+\.invalid\//);
      expect(field(block.body, "合格输出").match(/https?:\/\/[^\s]+/g)).toEqual([verifiedUrl]);
      expect(field(block.body, "下游结果")).toBe("skip / manual_publish_candidate");
      expect(field(block.body, "编辑说明")).not.toBe("");
    }
    expect(rejected.map((block) => field(block.body, "问题类型"))).toEqual([
      "感慨式空话", "强行反转", "营销号", "报告腔", "事实不足", "模板重复"
    ]);
    for (const block of rejected) {
      for (const name of ["输入事实", "不合格输出", "问题", "合格改写"]) expect(field(block.body, name)).not.toBe("");
    }
  });

  it("states the evidence-first, no-format, no-auto-link contract without placeholders", async () => {
    const prompt = await readFile(examplePath, "utf8");
    const rules = section(prompt, "写作规则", "合格参考示例");
    expect(rules).toContain("主体和变化");
    expect(rules).toContain("正文不用标题、Markdown、列表、hashtag 或 emoji");
    expect(rules).toContain("自动发布正文默认不含 URL");
    expect(rules).toContain("manual_publish_candidate");
    expect(prompt).toContain("不得把示例当作本轮资料");
    expect(prompt).not.toMatch(/replace[_ -]?with|placeholder|TODO|TBD|sk-[A-Za-z0-9]{12,}/i);
  });
});

type Block = { title: string; body: string };

function section(prompt: string, heading: string, next?: string): string {
  const start = prompt.indexOf(`## ${heading}`);
  const end = next ? prompt.indexOf(`## ${next}`, start + 1) : prompt.length;
  return prompt.slice(start, end);
}

function blocks(value: string): Block[] {
  return value.split(/^### /m).slice(1).map((block) => {
    const [title, ...body] = block.split("\n");
    return { title: title.trim(), body: body.join("\n") };
  });
}

function field(body: string, name: string): string {
  return new RegExp(`^${name}：\\s*(\\S.*)$`, "m").exec(body)?.[1].trim() ?? "";
}
