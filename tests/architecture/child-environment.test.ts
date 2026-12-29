import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

// Every process snagentic starts gets childEnvironment(), so no instance credential reaches git,
// gh, tar, a media tool or a new binary (spec 012, step 3). A source check, because forgetting
// `env` silently passes the whole environment. The Fluent SDK worker gets workerEnvironment(), an
// allow-list stricter still (ADR-0044). The one exception is snagentic started again as itself: the
// console in the background (ADR-0090).
const ROOT = join(import.meta.dir, "../..");
const ITSELF = "packages/cli/src/adapters/console/background-console.ts";
const SPAWN = /Bun\.spawn(?:Sync)?\(|from "node:child_process"/g;

function productFiles(): string[] {
  // Windows gives its own separators.
  return [...new Glob("packages/*/src/**/*.ts").scanSync(ROOT)]
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => !path.endsWith(".test.ts"));
}

describe("child processes never get instance credentials", () => {
  it("passes childEnvironment() or workerEnvironment() to every spawn in product code", () => {
    const missing = productFiles().filter((path) => {
      const source = readFileSync(join(ROOT, path), "utf8");
      const spawns = source.match(SPAWN)?.length ?? 0;
      const guarded = source.match(/env: (?:childEnvironment|workerEnvironment)\(/g)?.length ?? 0;
      return spawns > guarded;
    });
    expect(missing).toEqual([ITSELF]);
  });

  // On Windows a program without a terminal, as the console in the background is, would show a
  // window for each command it runs (ADR-0090).
  it("shows no window on Windows for any program it starts", () => {
    const shown = productFiles().filter((path) => {
      const source = readFileSync(join(ROOT, path), "utf8");
      const spawns = source.match(/Bun\.spawn(?:Sync)?\(/g)?.length ?? 0;
      return spawns > (source.match(/windowsHide: true/g)?.length ?? 0);
    });
    expect(shown).toEqual([]);
  });
});
