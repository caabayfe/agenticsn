import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProbe } from "../../../src/adapters/settings/folder-probe";

describe("what a folder given in the settings is (ADR-0076)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "snagentic-probe-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("tells a folder from a file and from nothing", async () => {
    writeFileSync(join(dir, "file"), "");
    expect(await folderProbe.isFolder(dir)).toBe(true);
    expect(await folderProbe.isFolder(join(dir, "file"))).toBe(false);
    expect(await folderProbe.isFolder(join(dir, "missing"))).toBe(false);
  });

  it("names the accelerators a folder holds", async () => {
    mkdirSync(join(dir, "itsm"));
    writeFileSync(join(dir, "itsm", "accelerator.yaml"), "id: itsm\n");
    mkdirSync(join(dir, "notes"));
    expect(await folderProbe.packsIn(dir)).toEqual(["itsm"]);
  });

  it("says when a folder is inside a git repository", async () => {
    expect(await folderProbe.isInsideGitRepository(import.meta.dir)).toBe(true);
    expect(await folderProbe.isInsideGitRepository(dir)).toBe(false);
  });
});
