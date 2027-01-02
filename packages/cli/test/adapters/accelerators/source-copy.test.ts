import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MaterializedFile, SourceVersion } from "@snagentic/core";
import { GitPackWorkspace } from "../../../src/adapters/accelerators/git-pack-workspace";
import { runGitOrThrow } from "../../../src/adapters/git/run-git";
import { allowSlowGit } from "../../support/slow-git";

// The copy an install plan builds a version in (ADR-0095): as the install would leave the
// workspace's source, with nothing of the workspace changed.

allowSlowGit();

const CONFIG = "source/x_min/now.config.json";
const APP = "source/x_min/src/fluent/app.now.ts";
const OLD = "source/x_min/src/fluent/old.now.ts";
const LISTS = "source/global/src/fluent/ensure-incident.now.ts";
const LEDGER = "source/x_min/snagentic.ledger.yaml";

const git = (root: string, ...args: string[]) => runGitOrThrow(args, root);
const file = (path: string, text: string): MaterializedFile => ({ path, text, capability: "base" });
const job = (a: number, d: number) =>
  `Job({\n    a: ${a},\n    b: 2,\n    c: 3,\n    d: ${d},\n})\n`;

async function workspace(added: boolean) {
  const root = mkdtempSync(join(tmpdir(), "source-copy-"));
  await git(root, "init", "-q", "-b", "main");
  await git(root, "config", "user.name", "t");
  await git(root, "config", "user.email", "t@t");
  writeFileSync(join(root, "README.md"), "a workspace\n");
  await git(root, "add", ".");
  await git(root, "commit", "-q", "-m", "init");
  await git(root, "branch", "servicenow-remote/pdi");
  const packs = new GitPackWorkspace(root, "pdi");
  if (added) {
    const files = [file(CONFIG, "{}\n"), file(APP, job(1, 4)), file(OLD, "// old\n")];
    await packs.commit("minimal", (await packs.mirrorCommit()) ?? "", files, "1.0.0", []);
    await packs.merge("minimal");
  }
  return { root, packs };
}

const version = (more: Partial<SourceVersion>): SourceVersion => ({
  pack: "minimal",
  files: [],
  removed: [],
  rewritten: new Map(),
  ...more,
});

describe("a copy of the workspace's source with a version in it", () => {
  it("writes the version's files and takes out those it drops, leaving the workspace as it was", async () => {
    const { root, packs } = await workspace(true);
    writeFileSync(join(root, LEDGER), "dev: {}\n");
    mkdirSync(join(root, "source/x_min/node_modules"));
    const before = await git(root, "status", "--porcelain");
    const copy = await packs.copyWith([
      version({ files: [file(APP, job(0, 4))], removed: [OLD, "source/x_min/src/never.ts"] }),
    ]);
    expect(copy.projects).toEqual(["source/x_min"]);
    expect(readFileSync(join(copy.root, APP), "utf8")).toBe(job(0, 4));
    expect(existsSync(join(copy.root, OLD))).toBe(false);
    // What the workspace put on the instance goes with it; installed packages do not.
    expect(readFileSync(join(copy.root, LEDGER), "utf8")).toBe("dev: {}\n");
    expect(existsSync(join(copy.root, "source/x_min/node_modules"))).toBe(false);
    expect(readFileSync(join(root, APP), "utf8")).toBe(job(1, 4));
    expect(await git(root, "status", "--porcelain")).toBe(before);
    await copy.close();
    expect(existsSync(copy.root)).toBe(false);
  });

  it("keeps what the workspace changed in a file, as the install's merge will", async () => {
    const { root, packs } = await workspace(true);
    writeFileSync(join(root, APP), job(1, 5));
    const copy = await packs.copyWith([version({ files: [file(APP, job(0, 4))] })]);
    expect(readFileSync(join(copy.root, APP), "utf8")).toBe(job(0, 5));
    await copy.close();
  });

  it("takes the version's text where both changed the same line: the install stops there", async () => {
    const { root, packs } = await workspace(true);
    writeFileSync(join(root, APP), job(7, 4));
    const copy = await packs.copyWith([version({ files: [file(APP, job(0, 4))] })]);
    expect(readFileSync(join(copy.root, APP), "utf8")).toBe(job(0, 4));
    await copy.close();
  });

  // The install's add moved the pack's branch on and its merge stopped: git merge --abort.
  it("starts from what the workspace holds, after an add whose merge was taken back", async () => {
    const { root, packs } = await workspace(true);
    writeFileSync(join(root, APP), job(7, 4));
    await git(root, "commit", "-qam", "the user's own value");
    const files = [file(CONFIG, "{}\n"), file(APP, job(0, 4)), file(OLD, "// newer\n")];
    await packs.commit("minimal", (await packs.mirrorCommit()) ?? "", files, "1.0.1", []);
    expect((await packs.merge("minimal")).conflicts).toEqual([APP]);
    await git(root, "merge", "--abort");
    const copy = await packs.copyWith([version({ files })]);
    expect(readFileSync(join(copy.root, OLD), "utf8")).toBe("// newer\n");
    expect(readFileSync(join(copy.root, APP), "utf8")).toBe(job(0, 4));
    await copy.close();
  });

  it("writes generated files again, or takes them out, and counts their projects", async () => {
    const { root, packs } = await workspace(true);
    mkdirSync(join(root, "source/global/src/fluent"), { recursive: true });
    writeFileSync(join(root, LISTS), "one two\n");
    const rewriting = (to: string | null) => new Map([[LISTS, () => to]]);
    const shorter = await packs.copyWith([version({ rewritten: rewriting("one\n") })]);
    expect(shorter.projects).toEqual(["source/global"]);
    expect(readFileSync(join(shorter.root, LISTS), "utf8")).toBe("one\n");
    const none = await packs.copyWith([version({ rewritten: rewriting(null) })]);
    expect(existsSync(join(none.root, LISTS))).toBe(false);
    const same = await packs.copyWith([version({ rewritten: rewriting("one two\n") })]);
    expect(same.projects).toEqual([]);
    await Promise.all([shorter, none, same].map((copy) => copy.close()));
  });

  it("works in a workspace with no source and no pack yet", async () => {
    const { packs } = await workspace(false);
    const copy = await packs.copyWith([version({ files: [file(APP, job(1, 4))] })]);
    expect(copy.projects).toEqual(["source/x_min"]);
    expect(readFileSync(join(copy.root, APP), "utf8")).toBe(job(1, 4));
    await copy.close();
  });
});
