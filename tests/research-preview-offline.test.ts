import { execFile } from "node:child_process";
import { access, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const projectRoot = process.cwd();
const cliPath = join(projectRoot, "src/cli/debug-online-research-preview.ts");

describe("isolated research preview", () => {
  it("has no publishing, notification, lock, session, or production executor capability", async () => {
    const [cli, core, production, justfile] = await Promise.all([
      readFile(cliPath, "utf8"),
      readFile(join(projectRoot, "src/lib/orchestration/research-draft-core.ts"), "utf8"),
      readFile(join(projectRoot, "src/lib/orchestration/production-operation-executor.ts"), "utf8"),
      readFile(join(projectRoot, "justfile"), "utf8")
    ]);

    expect(cli).toContain('openRuntimeDatabase({ path: ":memory:" })');
    expect(cli).toContain("recentPublishedPosts: []");
    expect(cli.match(/console\.log\(/g)).toHaveLength(1);
    for (const forbidden of [
      "production-operation-executor",
      "online-runner",
      "x-official-publisher",
      "telegram",
      "xOfficialAccessToken",
      "dbFile",
      "lockDir",
      "session"
    ]) {
      expect(cli).not.toContain(forbidden);
      expect(core).not.toContain(forbidden);
    }
    expect(production).toContain('from "./research-draft-core"');
    expect(justfile).toContain("debug-online-research-preview");
    expect(justfile).not.toContain("debug-online-post-preview");
    await expect(access(join(projectRoot, "src/cli/debug-online-post-preview.ts"))).rejects.toThrow();
  });

  it.each(["--db-file", "--lock-dir", "--allow-real-post", "--codex-session-dir"])(
    "rejects %s before touching files or providers",
    async (flag) => {
      const directory = await mkdtemp(join(tmpdir(), "post-foundry-research-args-"));
      try {
        await expect(
          execFileAsync(
            join(projectRoot, "node_modules/.bin/vite-node"),
            [cliPath, "--account", "zh-tech", flag, "forbidden"],
            { cwd: directory }
          )
        ).rejects.toMatchObject({ stderr: expect.stringContaining(`Unknown argument: ${flag}`) });
        expect(await readdir(directory)).toEqual([]);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
  );
});
