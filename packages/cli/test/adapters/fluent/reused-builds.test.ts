import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reusedBuilds } from "../../../src/adapters/fluent/reused-builds";
import type { FluentRuntime } from "../../../src/adapters/fluent/sdk-runtime";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

// A copy of a project, as build-in-copy fills one: its source files and nothing built.
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "snagentic-reuse-"));
  roots.push(root);
  const copy = join(root, "project");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(copy, path, ".."), { recursive: true });
    writeFileSync(join(copy, path), text);
  }
  return copy;
}

const SOURCE = { "now.config.json": "{}", "src/fluent/a.now.ts": "// first" };

// An SDK stand-in: each build writes one unit per source file, named by a counter, so a build
// that ran again is told from one reused. `keys` also writes keys.ts, as a build that generates
// ids for new records does.
function sdk(options: { readonly fail?: boolean; readonly keys?: boolean } = {}) {
  const builds: string[] = [];
  const runtime: FluentRuntime = {
    sdkVersion: "4.14.3",
    build: async (dir) => {
      builds.push(dir);
      if (options.fail === true) return { success: false, errors: [] };
      const source = readFileSync(join(dir, "src/fluent/a.now.ts"), "utf8");
      mkdirSync(join(dir, "dist/app/update"), { recursive: true });
      writeFileSync(join(dir, "dist/app/update/unit.xml"), `<x n="${builds.length}">${source}</x>`);
      if (options.keys === true) {
        writeFileSync(join(dir, "src/fluent/generated-keys.ts"), `// ${builds.length}`);
      }
      return { success: true, records: ["dist/app/update/unit.xml"] };
    },
    transform: async () => ({ success: false, message: "unused" }),
  };
  return { runtime, builds };
}

const built = (copy: string) => readFileSync(join(copy, "dist/app/update/unit.xml"), "utf8");

describe("builds reused by content (ADR-0069)", () => {
  it("builds the same source once and gives each later copy that build's output", async () => {
    const { runtime, builds } = sdk();
    const reusing = reusedBuilds(runtime);
    const first = project(SOURCE);
    const second = project(SOURCE);
    expect(await reusing.build(first)).toEqual({
      success: true,
      records: ["dist/app/update/unit.xml"],
    });
    expect(await reusing.build(second)).toEqual({
      success: true,
      records: ["dist/app/update/unit.xml"],
    });
    expect(builds).toEqual([first]);
    expect(built(second)).toBe(built(first));
  });

  it("builds again when any file of the project differs, even one outside src", async () => {
    const { runtime, builds } = sdk();
    const reusing = reusedBuilds(runtime);
    await reusing.build(project(SOURCE));
    await reusing.build(project({ ...SOURCE, "src/fluent/a.now.ts": "// second" }));
    await reusing.build(project({ ...SOURCE, "package.json": "{}" }));
    expect(builds).toHaveLength(3);
  });

  it("never reuses a build that wrote source, such as generated keys", async () => {
    const { runtime, builds } = sdk({ keys: true });
    const reusing = reusedBuilds(runtime);
    await reusing.build(project(SOURCE));
    await reusing.build(project(SOURCE));
    expect(builds).toHaveLength(2);
  });

  it("never reuses a failed build", async () => {
    const { runtime, builds } = sdk({ fail: true });
    const reusing = reusedBuilds(runtime);
    await reusing.build(project(SOURCE));
    expect(await reusing.build(project(SOURCE))).toEqual({ success: false, errors: [] });
    expect(builds).toHaveLength(2);
  });

  it("never reuses a build of a project holding a link, whose target it cannot see", async () => {
    const { runtime, builds } = sdk();
    const reusing = reusedBuilds(runtime);
    for (let i = 0; i < 2; i++) {
      const copy = project(SOURCE);
      symlinkSync(join(copy, "now.config.json"), join(copy, "src/linked.json"));
      await reusing.build(copy);
    }
    expect(builds).toHaveLength(2);
  });

  it("never follows a link to a folder, and never reuses that build", async () => {
    const { runtime, builds } = sdk();
    const reusing = reusedBuilds(runtime);
    const outside = project({ "a.txt": "outside" });
    for (let i = 0; i < 2; i++) {
      const copy = project(SOURCE);
      symlinkSync(outside, join(copy, "src/elsewhere"));
      await reusing.build(copy);
    }
    expect(builds).toHaveLength(2);
  });

  it("forgets the least recently used builds beyond its memory limit", async () => {
    const { runtime, builds } = sdk();
    // Room for one build's output only.
    const reusing = reusedBuilds(runtime, 40);
    const other = { ...SOURCE, "src/fluent/a.now.ts": "// other" };
    await reusing.build(project(SOURCE));
    await reusing.build(project(other));
    await reusing.build(project(SOURCE));
    expect(builds).toHaveLength(3);
  });

  it("passes transforms through unchanged", async () => {
    const { runtime } = sdk();
    const reusing = reusedBuilds(runtime);
    expect(reusing.sdkVersion).toBe("4.14.3");
    const exchange = async () => ({ status: 200, contentType: "", text: "" });
    expect(await reusing.transform("x", [], "h", exchange)).toEqual({
      success: false,
      message: "unused",
    });
  });
});
