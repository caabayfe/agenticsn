import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ParityRecord } from "@snagentic/core";
import { GitParityRecords } from "../../../src/adapters/accelerators/git-parity-records";
import { runGitOrThrow } from "../../../src/adapters/git/run-git";
import { allowSlowGitOnWindows } from "../../support/slow-git";

allowSlowGitOnWindows();

const git = (root: string, ...args: string[]) => runGitOrThrow(args, root);

const RECORD: ParityRecord = {
  pack: "itsm",
  version: "1.0.0",
  instance: "dev",
  planId: "abc123abc123",
  completedAt: "2026-12-01T10:00:00.000Z",
  selection: { profile: null, modules: [] },
  modules: ["base"],
  components: [{ kind: "plugin", id: "com.snc.x", version: "1.0" }],
  actions: [{ module: "base", key: "{}", done: true, script: null }],
};

async function workspace(files: Record<string, string>, uncommitted: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "parity-records-"));
  await git(root, "init", "-q", "-b", "main");
  await git(root, "config", "user.name", "t");
  await git(root, "config", "user.email", "t@t");
  const write = (all: Record<string, string>) => {
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  write({ "README.md": "x\n", ...files });
  await git(root, "add", ".");
  await git(root, "commit", "-q", "-m", "installs");
  write(uncommitted);
  return new GitParityRecords(root);
}

const at = (pack: string, planId: string) =>
  `accelerators/installs/dev/${pack}-${planId}/parity.json`;

// The completed development installs a test or production install repeats (ADR-0038 §5).
describe("git parity records", () => {
  it("reads each committed parity record of the pack on the instance", async () => {
    const records = await workspace({
      [at("itsm", "abc123abc123")]: JSON.stringify(RECORD),
      [at("itsm", "abc123abc123").replace("parity.json", "report.md")]: "# report\n",
      [at("ai", "def456def456")]: JSON.stringify({ ...RECORD, pack: "ai" }),
    });
    expect(await records.read("itsm", "dev")).toEqual([RECORD]);
    expect(await records.read("itsm", "uat")).toEqual([]);
  });

  it("does not take a record edited and not committed", async () => {
    const records = await workspace(
      { [at("itsm", "abc123abc123")]: JSON.stringify(RECORD) },
      { [at("itsm", "abc123abc123")]: JSON.stringify({ ...RECORD, modules: ["other"] }) },
    );
    expect(await records.read("itsm", "dev")).toEqual([RECORD]);
  });

  it("refuses a record that is not one snagentic wrote", async () => {
    const records = await workspace({
      [at("itsm", "abc123abc123")]: JSON.stringify({ ...RECORD, actions: "all of them" }),
    });
    await expect(records.read("itsm", "dev")).rejects.toMatchObject({
      code: "parity-record-invalid",
    });
  });

  it("refuses a record filed under another instance", async () => {
    const records = await workspace({
      [at("itsm", "abc123abc123")]: JSON.stringify({ ...RECORD, instance: "uat" }),
    });
    await expect(records.read("itsm", "dev")).rejects.toMatchObject({
      code: "parity-record-invalid",
    });
  });
});
