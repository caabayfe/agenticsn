import { describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DirectoryPackSource } from "../../../src/adapters/accelerators/directory-pack-source";

const FIXTURES = resolve(import.meta.dir, "../../../../../tests/fixtures/accelerators");

describe("directory pack source", () => {
  it("finds packs as directories with an accelerator.yaml, and reads every file by pack path", async () => {
    const packs = new DirectoryPackSource([resolve(FIXTURES, "missing"), FIXTURES]);
    expect(await packs.ids()).toEqual(["minimal"]);
    const files = await packs.files("minimal");
    expect([...files.keys()]).toContain("accelerator.yaml");
    expect([...files.keys()]).toContain("modules/base/module.yaml");
    expect([...files.keys()]).toContain("modules/base/data/demo/location.csv");
    expect(packs.parse(files.get("accelerator.yaml") ?? "")).toMatchObject({
      id: "minimal",
      profiles: { core: ["base"] },
    });
    expect(await packs.files("itsm")).toEqual(new Map());
  });

  // macOS Finder and Windows Explorer write these into any folder they show. Read as pack files,
  // one at the top of a pack or a module stopped an install ("not under modules/<module>/") and
  // one inside a project folder was copied into the workspace (found on 2026-12-20).
  it("leaves out the files a file browser writes into the folders it shows", async () => {
    const root = await mkdtemp(join(tmpdir(), "snagentic-packs-"));
    try {
      const pack = join(root, "minimal");
      const folders = [
        "",
        "modules",
        "modules/base",
        "modules/base/source",
        "modules/base/source/global",
      ];
      await mkdir(join(pack, "modules/base/source/global"), { recursive: true });
      await writeFile(join(pack, "accelerator.yaml"), "id: minimal\n");
      await writeFile(join(pack, "modules/base/module.yaml"), "id: base\n");
      await writeFile(join(pack, "modules/base/source/global/now.config.json"), "{}\n");
      await writeFile(join(root, ".DS_Store"), "\u0000Bud1");
      for (const folder of folders) {
        for (const name of [".DS_Store", "Thumbs.db", "desktop.ini", "Desktop.ini"]) {
          await writeFile(join(pack, folder, name), "\u0000Bud1");
        }
      }
      const packs = new DirectoryPackSource([root]);
      expect(await packs.ids()).toEqual(["minimal"]);
      expect([...(await packs.files("minimal")).keys()]).toEqual([
        "accelerator.yaml",
        "modules/base/module.yaml",
        "modules/base/source/global/now.config.json",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps a pack file whose name only contains a file browser's file name", async () => {
    const root = await mkdtemp(join(tmpdir(), "snagentic-packs-"));
    try {
      const pack = join(root, "minimal");
      await mkdir(join(pack, "modules/base"), { recursive: true });
      await writeFile(join(pack, "accelerator.yaml"), "id: minimal\n");
      await writeFile(join(pack, "modules/base/desktop.ini.md"), "# About desktop.ini\n");
      const files = await new DirectoryPackSource([root]).files("minimal");
      expect([...files.keys()]).toEqual(["accelerator.yaml", "modules/base/desktop.ini.md"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
