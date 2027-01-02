import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MaterializedFile } from "@snagentic/core";
import { GitPackWorkspace } from "../../../src/adapters/accelerators/git-pack-workspace";
import { plumbing } from "../../../src/adapters/accelerators/pack-tree";
import { runGitOrThrow } from "../../../src/adapters/git/run-git";
import { allowSlowGit } from "../../support/slow-git";

allowSlowGit();

const APP = "source/x_min/src/fluent/app.now.ts";
const PROPERTY = "source/x_min/src/fluent/properties.now.ts";
const CONFIG = "source/x_min/now.config.json";

const git = (root: string, ...args: string[]) => runGitOrThrow(args, root);

// A workspace whose main branch has integrated the mirror of instance pdi.
async function workspace() {
  const root = mkdtempSync(join(tmpdir(), "pack-workspace-"));
  await git(root, "init", "-q", "-b", "main");
  await git(root, "config", "user.name", "t");
  await git(root, "config", "user.email", "t@t");
  mkdirSync(join(root, "instances/pdi/metadata/global"), { recursive: true });
  writeFileSync(join(root, "instances/pdi/metadata/global/p--a1.yaml"), "name: p\n");
  await git(root, "add", ".");
  await git(root, "commit", "-q", "-m", "pull");
  await git(root, "branch", "servicenow-remote/pdi");
  return { root, packs: new GitPackWorkspace(root, "pdi") };
}

const file = (path: string, text: string): MaterializedFile => ({ path, text, capability: "base" });
const files = (value: string): MaterializedFile[] => [
  file(CONFIG, '{ "scope": "x_min" }\n'),
  file(APP, `Record({ value: '${value}' })\n`),
];
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

describe("git pack workspace (ADR-0026, ADR-0031)", () => {
  it("knows the mirror commit and that main integrated it", async () => {
    const { packs } = await workspace();
    const mirror = await packs.mirrorCommit();
    expect(mirror).toMatch(/^[0-9a-f]{40}$/);
    expect(await packs.includes(mirror ?? "")).toBe(true);
  });

  it("reads the form sections a pack's installs restated, and null before the first", async () => {
    const { root, packs } = await workspace();
    expect(await packs.formRecord("minimal", "pdi")).toBeNull();
    mkdirSync(join(root, "accelerators/installs/pdi"), { recursive: true });
    writeFileSync(join(root, "accelerators/installs/pdi/minimal-form-sections.json"), "{}\n");
    expect(await packs.formRecord("minimal", "pdi")).toBe("{}\n");
  });

  it("commits the pack's source on the mirror with plumbing, then merges it at its workspace paths", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    const status = await git(root, "status", "--porcelain");
    const commit = await packs.commit("minimal", mirror, files("a"), "add minimal 1.0.0", []);
    // The working tree is untouched until the merge.
    expect(await git(root, "status", "--porcelain")).toBe(status);
    expect(await git(root, "rev-parse", "accelerator/minimal/pdi")).toBe(`${commit}\n`);
    expect(await packs.merge("minimal")).toEqual({
      branch: "accelerator/minimal/pdi",
      conflicts: [],
      repeated: [],
    });
    expect(read(root, APP)).toBe("Record({ value: 'a' })\n");
    expect(read(root, CONFIG)).toBe('{ "scope": "x_min" }\n');
    expect(read(root, "instances/pdi/metadata/global/p--a1.yaml")).toBe("name: p\n");
  });

  it("says that edited files keep the merge from starting, whatever git's words", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, files("a"), "add", []);
    await packs.merge("minimal");
    await packs.commit("minimal", mirror, files("b"), "upgrade", []);
    writeFileSync(join(root, APP), "edited\n");
    await expect(packs.merge("minimal")).rejects.toMatchObject({ code: "local-changes" });
    await git(root, "checkout", "-q", "--", APP);
    // Any other refusal is not explained: here, a branch that is not there.
    await expect(packs.merge("absent")).rejects.toMatchObject({
      code: "git-command-failed",
    });
  });

  it("changes nothing when the same version is added again", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    const first = await packs.commit("minimal", mirror, files("a"), "add", []);
    await packs.merge("minimal");
    const head = await git(root, "rev-parse", "HEAD");
    expect(await packs.commit("minimal", mirror, files("a"), "add again", [])).toBe(first);
    expect(await packs.merge("minimal")).toEqual({
      branch: "accelerator/minimal/pdi",
      conflicts: [],
      repeated: [],
    });
    expect(await git(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("leaves a conflict for the user when a new version changes a line they edited", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, files("a"), "1.0.0", []);
    await packs.merge("minimal");
    writeFileSync(join(root, APP), "Record({ value: 'ours' })\n");
    await git(root, "commit", "-qam", "the user's own value");
    await packs.commit("minimal", mirror, files("b"), "1.0.1", []);
    expect(await packs.merge("minimal")).toEqual({
      branch: "accelerator/minimal/pdi",
      conflicts: [APP],
      repeated: [],
    });
  });

  // pdi18, 2026-12-23: a form section made the project of sn_sow_inc, which a later module ships.
  const PACKAGE = "source/x_min/package.json";
  const manifest = (sdk: string, extra: object = {}) =>
    `${JSON.stringify({ name: "x-min", ...extra, devDependencies: { "@servicenow/sdk": sdk } }, null, 4)}\n`;
  async function madeBeforeThePack(ours: string) {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    mkdirSync(join(root, "source/x_min"), { recursive: true });
    writeFileSync(join(root, PACKAGE), ours);
    await git(root, "add", ".");
    await git(root, "commit", "-qm", "the form sections the accelerator adds to");
    await packs.commit(
      "minimal",
      mirror,
      [...files("a"), file(PACKAGE, manifest("4.14.3"))],
      "1",
      [],
    );
    return { root, merged: await packs.merge("minimal") };
  }

  it("takes the pack's package.json where the workspace's differs only in the SDK it declares", async () => {
    const { root, merged } = await madeBeforeThePack(manifest("4.15.0"));
    expect(merged.conflicts).toEqual([]);
    expect(read(root, PACKAGE)).toBe(manifest("4.14.3"));
    expect(read(root, APP)).toBe("Record({ value: 'a' })\n");
    // Committed whole: nothing is left to finish by hand.
    expect(await git(root, "status", "--porcelain")).toBe("");
  });

  it("leaves a package.json someone added to as a conflict", async () => {
    const mine = manifest("4.15.0", { scripts: { lint: "mine" } });
    const { merged } = await madeBeforeThePack(mine);
    expect(merged.conflicts).toEqual([PACKAGE]);
  });

  it("leaves the merge open when it sets a property twice: each side added it in a different place", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    const job = (...lines: string[]) => [
      file(CONFIG, '{ "scope": "x_min" }\n'),
      file(APP, ["Job({", ...lines, "})", ""].join("\n")),
    ];
    const body = [
      "    name: 'job',",
      "    frequency: 'on_demand',",
      "    runAs: 'system',",
      "    script: 'x',",
    ];
    await packs.commit("minimal", mirror, job(...body), "1.0.0", []);
    await packs.merge("minimal");
    // The user's refresh appends the field; the next version sets it after the frequency.
    writeFileSync(join(root, APP), ["Job({", ...body, "    month: 1,", "})", ""].join("\n"));
    await git(root, "commit", "-qam", "refreshed from the instance");
    const head = await git(root, "rev-parse", "HEAD");
    const [name, frequency, ...rest] = body;
    await packs.commit(
      "minimal",
      mirror,
      job(name ?? "", frequency ?? "", "    month: 1,", ...rest),
      "1.0.1",
      [],
    );
    expect(await packs.merge("minimal")).toEqual({
      branch: "accelerator/minimal/pdi",
      conflicts: [],
      repeated: [{ path: APP, property: "month", lines: [4, 7] }],
    });
    // Not committed: the user keeps one, then commits, as after a conflict.
    expect(await git(root, "rev-parse", "HEAD")).toBe(head);
    expect(await git(root, "rev-parse", "-q", "--verify", "MERGE_HEAD")).not.toBe("");
  });

  it("commits a clean merge of a file both sides changed", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    const app = (...lines: string[]) => [
      file(CONFIG, '{ "scope": "x_min" }\n'),
      file(APP, ["Job({", ...lines, "})", ""].join("\n")),
    ];
    await packs.commit(
      "minimal",
      mirror,
      app("    a: 1,", "    b: 2,", "    c: 3,", "    d: 4,"),
      "1.0.0",
      [],
    );
    await packs.merge("minimal");
    writeFileSync(
      join(root, APP),
      ["Job({", "    a: 1,", "    b: 2,", "    c: 3,", "    d: 5,", "})", ""].join("\n"),
    );
    await git(root, "commit", "-qam", "the user's d");
    await packs.commit(
      "minimal",
      mirror,
      app("    a: 0,", "    b: 2,", "    c: 3,", "    d: 4,"),
      "1.0.1",
      [],
    );
    // The workspace's pre-commit hook runs on the user's commits, never on a pack merge.
    writeFileSync(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    expect((await packs.merge("minimal")).repeated).toEqual([]);
    expect(read(root, APP)).toContain("a: 0,");
    expect(read(root, APP)).toContain("d: 5,");
    expect(await git(root, "status", "--porcelain")).toBe("");
  });

  it("remembers what each add wrote, and keeps a dropped file as the last add wrote it (M8)", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    expect(await packs.previous("minimal")).toEqual({ written: [], kept: [], dropped: [] });
    const property = (value: string) => file(PROPERTY, `Record({ on: ${value} })\n`);
    await packs.commit("minimal", mirror, [...files("a"), property("true")], "1.0.0", []);
    await packs.merge("minimal");
    expect(await packs.previous("minimal")).toMatchObject({
      written: [CONFIG, APP, PROPERTY],
      kept: [],
    });
    // 1.0.1 changes the property and drops the application file.
    const next = [file(CONFIG, '{ "scope": "x_min" }\n'), property("false")];
    await packs.commit("minimal", mirror, next, "1.0.1", [APP]);
    expect(await packs.merge("minimal")).toEqual({
      branch: "accelerator/minimal/pdi",
      conflicts: [],
      repeated: [],
    });
    expect(read(root, APP)).toBe("Record({ value: 'a' })\n");
    expect(read(root, PROPERTY)).toBe("Record({ on: false })\n");
    expect(await packs.previous("minimal")).toMatchObject({
      written: [CONFIG, PROPERTY],
      kept: [APP],
    });
  });

  it("remembers the module each file came with, for the files a later version drops (ADR-0095)", async () => {
    const { packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    const of = (path: string, capability: string) => ({ path, text: "// x\n", capability });
    const all = [of(APP, "incident"), of(PROPERTY, "foundation"), of(CONFIG, "foundation")];
    await packs.commit("minimal", mirror, all, "1.0.0", []);
    await packs.merge("minimal");
    const owners = new Map([
      [CONFIG, "foundation"],
      [PROPERTY, "foundation"],
      [APP, "incident"],
    ]);
    expect(await packs.previous("minimal")).toEqual({
      written: [CONFIG, PROPERTY, APP],
      kept: [],
      dropped: [],
      owners,
    });
    await packs.commit("minimal", mirror, [of(CONFIG, "foundation")], "1.0.1", [APP, PROPERTY]);
    await packs.merge("minimal");
    expect((await packs.previous("minimal")).owners).toEqual(owners);
  });

  it("takes out a dropped file nobody changed when the pack's branch no longer keeps it", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, [...files("a"), file(PROPERTY, "// p\n")], "1", []);
    await packs.merge("minimal");
    await packs.commit("minimal", mirror, files("a"), "2", []);
    expect((await packs.merge("minimal")).conflicts).toEqual([]);
    expect(await packs.present([APP, PROPERTY])).toEqual([APP]);
    expect(await git(root, "status", "--porcelain")).toBe("");
  });

  it("names every file its adds took away, for an install that goes on after one", async () => {
    const { packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, [...files("a"), file(PROPERTY, "// p\n")], "1.0.0", []);
    await packs.merge("minimal");
    expect((await packs.previous("minimal")).dropped).toEqual([]);
    await packs.commit("minimal", mirror, files("b"), "1.0.1", []);
    await packs.merge("minimal");
    expect((await packs.previous("minimal")).dropped).toEqual([PROPERTY]);
    await packs.commit("minimal", mirror, files("c"), "1.0.2", []);
    await packs.merge("minimal");
    expect((await packs.previous("minimal")).dropped).toEqual([PROPERTY]);
  });

  // The merge of 1.0.1 stopped at what the user changed, and they took it back.
  it("counts only the adds the workspace holds as its last one", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, [...files("a"), file(PROPERTY, "// p\n")], "1.0.0", []);
    expect(await packs.previous("minimal")).toEqual({ written: [], kept: [], dropped: [] });
    await packs.merge("minimal");
    writeFileSync(join(root, APP), "Record({ value: 'ours' })\n");
    await git(root, "commit", "-qam", "the user's own value");
    await packs.commit("minimal", mirror, files("b"), "1.0.1", []);
    expect((await packs.merge("minimal")).conflicts).toEqual([APP]);
    await git(root, "merge", "--abort");

    expect((await packs.previous("minimal")).written).toContain(PROPERTY);
    expect(await packs.edited("minimal", [APP, PROPERTY])).toEqual([APP]);
    // The next version still keeps the file as the add the workspace holds wrote it.
    await packs.commit("minimal", mirror, files("c"), "1.0.2", [PROPERTY]);
    expect(await git(root, "show", `accelerator/minimal/pdi:${PROPERTY}`)).toBe("// p\n");
  });

  it("names the files the workspace changed since the pack's last add, committed or not", async () => {
    const { root, packs } = await workspace();
    expect(await packs.edited("minimal", [APP])).toEqual([]);
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, [...files("a"), file(PROPERTY, "// p\n")], "1", []);
    await packs.merge("minimal");
    expect(await packs.edited("minimal", [APP, PROPERTY])).toEqual([]);
    writeFileSync(join(root, APP), "Record({ value: 'ours' })\n");
    expect(await packs.edited("minimal", [APP, PROPERTY])).toEqual([APP]);
    await git(root, "commit", "-qam", "ours");
    expect(await packs.edited("minimal", [APP, PROPERTY])).toEqual([APP]);
    // One taken out already is not a change to keep.
    await git(root, "rm", "-q", PROPERTY);
    expect(await packs.edited("minimal", [APP, PROPERTY])).toEqual([APP]);
  });

  // A PDI's mirror tree holds about a million files: an index rewrite per file made an add of 48
  // modules (981 files) take 300 s (pdi15, 2026-12-08).
  it("stages every file of an add, written or kept, in one pass over the index", async () => {
    const { root } = await workspace();
    const calls: string[] = [];
    const packs = new GitPackWorkspace(root, "pdi", (cwd, args, env, input) => {
      calls.push(args[0] ?? "");
      return plumbing(cwd, args, env, input);
    });
    const mirror = (await packs.mirrorCommit()) ?? "";
    const many = Array.from({ length: 30 }, (_, i) =>
      file(`source/x_min/src/fluent/f${i}.now.ts`, `Record({ i: ${i} })\n`),
    );
    await packs.commit("minimal", mirror, [...files("a"), ...many], "1.0.0", []);
    await packs.merge("minimal");
    calls.length = 0;
    const kept = [APP, "source/x_min/src/fluent/f3.now.ts", "source/x_min/never-written.ts"];
    const next = [file(CONFIG, '{ "scope": "x_min" }\n'), ...many.slice(10)];
    await packs.commit("minimal", mirror, next, "1.0.1", kept);
    expect(calls.filter((c) => c === "update-index")).toHaveLength(1);
    expect(calls.filter((c) => c === "hash-object")).toHaveLength(1);
    const tree = await git(root, "ls-tree", "-r", "--name-only", "accelerator/minimal/pdi");
    expect(tree.split("\n").filter((p) => p.startsWith("source/"))).toEqual(
      [
        CONFIG,
        APP,
        "source/x_min/src/fluent/f3.now.ts",
        ...next.slice(1).map((f) => f.path),
      ].sort(),
    );
    const show = (path: string) => git(root, "show", `accelerator/minimal/pdi:${path}`);
    expect(await show(APP)).toBe("Record({ value: 'a' })\n");
    expect(await show("source/x_min/src/fluent/f29.now.ts")).toBe("Record({ i: 29 })\n");
    expect(await show("instances/pdi/metadata/global/p--a1.yaml")).toBe("name: p\n");
  });

  it("reports a merge that fails for another reason", async () => {
    const { packs } = await workspace();
    await expect(packs.merge("never-added")).rejects.toThrow(
      "git merge accelerator/never-added/pdi failed",
    );
  });

  it("names which paths the working branch holds", async () => {
    const { root, packs } = await workspace();
    const mirror = (await packs.mirrorCommit()) ?? "";
    await packs.commit("minimal", mirror, files("1"), "add", []);
    await packs.merge("minimal");
    expect(await packs.present([APP, PROPERTY])).toEqual([APP]);
    expect(await packs.present([])).toEqual([]);
    expect(read(root, APP)).toContain("'1'");
  });

  it("reads the committed reports of the pack's installs on this instance only", async () => {
    const { root, packs } = await workspace();
    const report = (path: string, text: string) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    report("accelerators/installs/pdi/itsm-1b594e036513a172/report.md", "itsm on pdi");
    report("accelerators/installs/pdi/itsm-1b594e036513a172/plan.md", "a plan");
    report("accelerators/installs/pdi/itsm-extra-0bf2d5af60c6bb0e/report.md", "another pack");
    report("accelerators/installs/pdi2/itsm-76f7e1dc53dc27d5/report.md", "another instance");
    await git(root, "add", ".");
    await git(root, "commit", "-q", "-m", "installs");
    report("accelerators/installs/pdi/itsm-c005571e3a6fed3c/report.md", "not committed");
    expect(await packs.installReports("itsm")).toEqual(["itsm on pdi"]);
  });

  it("names the modules a pack's committed install reports show installed on an instance (ADR-0068)", async () => {
    const { root, packs } = await workspace();
    const report = (path: string, steps: readonly string[]) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(
        join(root, path),
        [
          "# Install report",
          "",
          "| Step | Outcome | Detail | Seconds |",
          "|---|---|---|---|",
          ...steps,
        ].join("\n"),
      );
    };
    const FIRST = "accelerators/installs/pdi15/itsm-1b594e036513a172/report.md";
    const LATER = "accelerators/installs/pdi15/itsm-c005571e3a6fed3c/report.md";
    report(FIRST, [
      "| module ai-search | done | 2 unit(s) | 3 |",
      "| module incident | **stopped** | x | 1 |",
    ]);
    report(LATER, [
      "| modules already installed: ai-search | done | 1 unit(s) | 2 |",
      "| module incident | skipped | held as built | 1 |",
    ]);
    report("accelerators/installs/pdi15/ai-76f7e1dc53dc27d5/report.md", [
      "| module ai-enablement | done | x | 1 |",
    ]);
    report("accelerators/installs/pdi/itsm-0bf2d5af60c6bb0e/report.md", [
      "| module problem | done | x | 1 |",
    ]);
    await git(root, "add", ".");
    await git(root, "commit", "-q", "-m", "installs");
    // Read for the instance asked, whichever the workspace was opened for.
    expect(await packs.installedModules("itsm", "pdi15")).toEqual([
      { module: "ai-search", report: FIRST },
      { module: "incident", report: LATER },
    ]);
    expect(await packs.installedModules("csdm", "pdi15")).toEqual([]);
  });

  it("names the source changed since the last push to its instance, deletions included", async () => {
    const { root, packs } = await workspace();
    const commitAll = async (message: string) => {
      await git(root, "add", "-A");
      await git(root, "commit", "-q", "-m", message);
    };
    mkdirSync(join(root, "source/x_min/src/fluent/generated"), { recursive: true });
    writeFileSync(join(root, APP), "a\n");
    writeFileSync(join(root, PROPERTY), "p\n");
    await commitAll("add");
    // Before any push to pdi, all of it is pending.
    expect(await packs.pendingSource()).toEqual([APP, PROPERTY]);
    writeFileSync(join(root, "source/x_min/snagentic.ledger.yaml"), "pdi: {}\n");
    await commitAll("chore(snagentic): ledger after push 0123456789abcdef to pdi");
    expect(await packs.pendingSource()).toEqual([]);
    writeFileSync(join(root, APP), "b\n");
    writeFileSync(join(root, "source/x_min/src/fluent/generated/keys.ts"), "k\n");
    await git(root, "rm", "-q", PROPERTY);
    await commitAll("ai add");
    // A push to another instance delivered nothing to pdi.
    writeFileSync(join(root, "source/x_min/snagentic.ledger.yaml"), "pdi: {}\npdi2: {}\n");
    await commitAll("chore(snagentic): ledger after push fedcba9876543210 to pdi2");
    expect(await packs.pendingSource()).toEqual([APP, PROPERTY]);
  });

  describe("after two installs from separate branches are joined", () => {
    const LEDGER = "source/x_min/snagentic.ledger.yaml";
    const push = (n: number) => `chore(snagentic): ledger after push ${n}123456789abcde to pdi`;

    // Main and `other` each write their files and push them to pdi, then main merges `other`.
    async function joined(main: Record<string, string>, other: Record<string, string>) {
      const { root, packs } = await workspace();
      const commit = async (files: Record<string, string>, message: string) => {
        for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
        await git(root, "add", "-A");
        await git(root, "commit", "-q", "-m", message);
      };
      mkdirSync(join(root, "source/x_min/src/fluent"), { recursive: true });
      const ledger = (first: string, last: string) => `a: ${first}\n\n\n\n\n\nz: ${last}\n`;
      await commit({ [APP]: "a1\n", [PROPERTY]: "p1\n", [LEDGER]: ledger("1", "1") }, push(1));
      await git(root, "checkout", "-q", "-b", "other");
      await commit({ ...other, [LEDGER]: ledger("1", "2") }, push(2));
      await git(root, "checkout", "-q", "main");
      await commit({ ...main, [LEDGER]: ledger("2", "1") }, push(3));
      return { root, packs, commit };
    }

    it("counts both sides' deliveries as delivered, and a later change as pending", async () => {
      const { root, packs, commit } = await joined({ [APP]: "a2\n" }, { [PROPERTY]: "p2\n" });
      await git(root, "merge", "-q", "--no-edit", "other");
      expect(await packs.pendingSource()).toEqual([]);
      await commit({ [PROPERTY]: "p3\n" }, "edit");
      expect(await packs.pendingSource()).toEqual([PROPERTY]);
    });

    it("keeps a file pending when the join brought back what one side had replaced", async () => {
      const { root, packs } = await joined({}, { [PROPERTY]: "p2\n" });
      await git(root, "merge", "-q", "--no-edit", "--no-commit", "other");
      writeFileSync(join(root, PROPERTY), "p1\n");
      await git(root, "commit", "-qam", "join");
      expect(await packs.pendingSource()).toEqual([PROPERTY]);
    });
  });

  it("parses an adopt file as YAML", async () => {
    const { packs } = await workspace();
    expect(packs.parse("- table: incident\n  sys_id: x\n")).toEqual([
      { table: "incident", sys_id: "x" },
    ]);
  });
});
