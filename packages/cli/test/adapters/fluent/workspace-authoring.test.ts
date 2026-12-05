import { describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMPTY_LEDGER, LedgerUncommittedError, withEntries } from "@snagentic/core";
import { fromCommit } from "../../../src/adapters/fluent/build-in-copy";
import { WorkspaceAuthoring } from "../../../src/adapters/fluent/workspace-authoring";
import { runGitOrThrow } from "../../../src/adapters/git/run-git";

const runtime = async () => ({
  sdkVersion: "4.13.6",
  build: async () => ({ success: true as const, records: [] }),
  transform: async () => ({ success: false as const, message: "unused" }),
});

async function repository() {
  const root = mkdtempSync(join(tmpdir(), "snagentic-authoring-"));
  await runGitOrThrow(["init", "-q"], root);
  await runGitOrThrow(["config", "user.email", "dev@example.com"], root);
  await runGitOrThrow(["config", "user.name", "dev"], root);
  const authoring = new WorkspaceAuthoring(root, runtime);
  const project = await authoring.scaffold({ name: "x_app", sysId: "a".repeat(32) });
  return { root, authoring, project };
}

const commitAll = async (root: string, message: string) => {
  await runGitOrThrow(["add", "-A"], root);
  await runGitOrThrow(["commit", "-qm", message], root);
  return (await runGitOrThrow(["rev-parse", "HEAD"], root)).trim();
};

const SCRIPT = "src/fluent/si.server.js";
const lines = (...items: string[]) => `${items.join("\n")}\n`;

describe("WorkspaceAuthoring", () => {
  it("scaffolds a configuration project with the embedded SDK's version", async () => {
    const { root, authoring, project } = await repository();
    expect(project).toEqual({ path: "source/x_app", scope: "x_app", scopeId: "a".repeat(32) });
    expect(
      JSON.parse(readFileSync(join(root, "source/x_app/now.config.json"), "utf8")),
    ).toMatchObject({
      type: "configuration",
    });
    expect(readFileSync(join(root, "source/x_app/package.json"), "utf8")).toContain(
      '"@servicenow/sdk": "4.13.6"',
    );
    expect(await authoring.project("x_app")).toEqual(project);
    expect(await authoring.project("x_other")).toBeNull();
  });

  it("writes the ledger it reads, and names the commit that last changed it", async () => {
    const { root, authoring, project } = await repository();
    expect(await authoring.ledgerCommit(project)).toBeNull();
    const entry = { build: "b", instance: "1|2026-10-16 06:30:48", losses: [] };
    await authoring.writeLedger(
      project,
      withEntries(EMPTY_LEDGER, "pdi2", new Map([["u", entry]])),
    );
    await expect(authoring.ledgerCommit(project)).rejects.toBeInstanceOf(LedgerUncommittedError);
    const commit = await commitAll(root, "adopt");
    expect(await authoring.ledgerCommit(project)).toBe(commit);
    expect((await authoring.readLedger(project)).get("pdi2")?.get("u")).toEqual(entry);
  });

  it("merges an instance edit with local work, as git merges", async () => {
    const { root, authoring, project } = await repository();
    await authoring.writeFiles(
      project,
      new Map([[SCRIPT, lines("var a = 1;", "", "", "var b = 2;")]]),
    );
    await authoring.writeLedger(project, EMPTY_LEDGER);
    const base = await commitAll(root, "adopt");
    writeFileSync(join(root, "source/x_app", SCRIPT), lines("var a = 10;", "", "", "var b = 2;"));
    const conflicts = await authoring.mergeFiles(
      project,
      base,
      new Map([[SCRIPT, lines("var a = 1;", "", "", "var b = 20;")]]),
    );
    expect(conflicts).toEqual([]);
    expect(readFileSync(join(root, "source/x_app", SCRIPT), "utf8")).toBe(
      lines("var a = 10;", "", "", "var b = 20;"),
    );
  });

  it("names a file the merge left setting a property twice: each side added it elsewhere", async () => {
    const { root, authoring, project } = await repository();
    const FLUENT = "src/fluent/job.now.ts";
    const body = [
      "Job({",
      "    name: 'job',",
      "    frequency: 'on_demand',",
      "    runAs: 'system',",
      "    script: 'x',",
    ];
    await authoring.writeFiles(project, new Map([[FLUENT, lines(...body, "})")]]));
    const base = await commitAll(root, "adopt");
    writeFileSync(
      join(root, "source/x_app", FLUENT),
      lines(...body.slice(0, 3), "    month: 1,", ...body.slice(3), "})"),
    );
    const instance = lines(...body, "    month: 1,", "})");
    expect(await authoring.mergeFiles(project, base, new Map([[FLUENT, instance]]))).toEqual([
      FLUENT,
    ]);
  });

  it("leaves conflict markers where local and instance edits overlap", async () => {
    const { root, authoring, project } = await repository();
    await authoring.writeFiles(project, new Map([[SCRIPT, lines("var a = 1;")]]));
    const base = await commitAll(root, "adopt");
    writeFileSync(join(root, "source/x_app", SCRIPT), lines("var a = 'local';"));
    expect(
      await authoring.mergeFiles(project, base, new Map([[SCRIPT, lines("var a = 'instance';")]])),
    ).toEqual([SCRIPT]);
    const merged = readFileSync(join(root, "source/x_app", SCRIPT), "utf8");
    expect(merged).toContain("<<<<<<< local");
    expect(merged).toContain(">>>>>>> instance");
  });
});

describe("fromCommit", () => {
  it("copies a project as a commit held it, leaving the working tree alone", async () => {
    const { root, authoring, project } = await repository();
    await authoring.writeFiles(project, new Map([[SCRIPT, lines("var a = 1;")]]));
    const base = await commitAll(root, "adopt");
    writeFileSync(join(root, "source/x_app", SCRIPT), lines("var a = 2;"));
    const scratch = mkdtempSync(join(tmpdir(), "snagentic-from-commit-"));
    await fromCommit(root, project.path, base)(join(scratch, "copy"));
    expect(readFileSync(join(scratch, "copy", SCRIPT), "utf8")).toBe(lines("var a = 1;"));
    expect(readFileSync(join(root, "source/x_app", SCRIPT), "utf8")).toBe(lines("var a = 2;"));
    await expect(
      fromCommit(root, project.path, "0".repeat(40))(join(scratch, "other")),
    ).rejects.toMatchObject({ code: "git-command-failed" });
  });

  // git commit gives its hooks GIT_INDEX_FILE=.git/index, relative to the repository; with the
  // scratch work tree git looked for it there and failed on its lock (pdi15, 2026-11-20).
  it("copies a commit's project inside a git hook, where the index is named relative to the repository", async () => {
    const { root, authoring, project } = await repository();
    await authoring.writeFiles(project, new Map([[SCRIPT, lines("var a = 1;")]]));
    const base = await commitAll(root, "adopt");
    const staged = await runGitOrThrow(["ls-files", "-s"], root);
    const scratch = mkdtempSync(join(tmpdir(), "snagentic-from-commit-"));
    const inherited = process.env["GIT_INDEX_FILE"];
    process.env["GIT_INDEX_FILE"] = ".git/index";
    try {
      await fromCommit(root, project.path, base)(join(scratch, "copy"));
    } finally {
      if (inherited === undefined) delete process.env["GIT_INDEX_FILE"];
      else process.env["GIT_INDEX_FILE"] = inherited;
    }
    expect(readFileSync(join(scratch, "copy", SCRIPT), "utf8")).toBe(lines("var a = 1;"));
    expect(await runGitOrThrow(["ls-files", "-s"], root)).toBe(staged);
  });

  // Git alone reads the commit: no tar program, which on Windows read "C:\..." as a remote host.
  it("copies the project when the workspace is a folder inside the repository", async () => {
    const outer = mkdtempSync(join(tmpdir(), "snagentic-authoring-outer-"));
    await runGitOrThrow(["init", "-q"], outer);
    const root = join(outer, "team", "workspace");
    const authoring = new WorkspaceAuthoring(root, runtime);
    const project = await authoring.scaffold({ name: "x_app", sysId: "a".repeat(32) });
    await authoring.writeFiles(project, new Map([[SCRIPT, lines("var a = 1;")]]));
    await runGitOrThrow(["add", "-A"], outer);
    await runGitOrThrow(
      ["-c", "user.name=dev", "-c", "user.email=dev@example.com", "commit", "-qm", "adopt"],
      outer,
    );
    const base = (await runGitOrThrow(["rev-parse", "HEAD"], outer)).trim();
    writeFileSync(join(root, "source/x_app", SCRIPT), lines("var a = 2;"));
    await runGitOrThrow(["add", "-A"], outer);
    const staged = await runGitOrThrow(["status", "--porcelain"], outer);
    const scratch = mkdtempSync(join(tmpdir(), "snagentic-from-commit-"));
    await fromCommit(root, project.path, base)(join(scratch, "copy"));
    expect(readFileSync(join(scratch, "copy", SCRIPT), "utf8")).toBe(lines("var a = 1;"));
    expect(await runGitOrThrow(["status", "--porcelain"], outer)).toBe(staged);
  });
});

// Names and paths come from the instance and the SDK: none may point outside the project.
describe("WorkspaceAuthoring: paths", () => {
  it("never scaffolds a project outside source/", async () => {
    const { authoring } = await repository();
    await expect(authoring.scaffold({ name: "../outside", sysId: "b".repeat(32) })).rejects.toThrow(
      /outside/,
    );
  });

  it("never writes a file outside its project", async () => {
    const { root, authoring, project } = await repository();
    const writing = authoring.writeFiles(project, new Map([["../../escaped.txt", "x"]]));
    await expect(writing).rejects.toThrow(/outside/);
    expect(() => readFileSync(join(root, "escaped.txt"), "utf8")).toThrow();
  });
});
