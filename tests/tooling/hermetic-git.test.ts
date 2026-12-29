import { describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The test preload (tests/setup/hermetic-git.ts) keeps the developer's and the runner's git
// configuration out of every test (spec 014, R1): a global safe.bareRepository=explicit, a
// signing key or a default branch name must not change what the tests see. It sets one thing itself: git's file watcher is off, because
// its process outlives the test's folder (ADR-0014).
describe("the tests' git configuration", () => {
  it("reads no global or system git configuration, and turns the file watcher off", async () => {
    const dir = await mkdtemp(join(tmpdir(), "snagentic-hermetic-git-"));
    try {
      const listed = Bun.spawnSync(["git", "config", "--list", "--show-origin"], {
        cwd: dir,
        env: process.env,
      });
      expect(listed.stdout.toString().trim()).toBe("command line:\tcore.fsmonitor=false");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("leaves no other variable that injects git configuration", () => {
    const injected = Object.keys(process.env).filter((name) =>
      /^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+|PARAMETERS)$/.test(name),
    );
    expect(injected.sort()).toEqual(["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"]);
    expect(process.env["GIT_CONFIG_NOSYSTEM"]).toBe("1");
  });
});
