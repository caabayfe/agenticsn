import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceFile } from "../../../src/adapters/fs/replace-file";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "snagentic-replace-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("replacing a file whole", () => {
  it("makes its folder, replaces what is there and leaves nothing beside it", async () => {
    const path = join(root, "new", "state.json");
    await replaceFile(path, "one");
    await replaceFile(path, "two");
    expect(await readFile(path, "utf8")).toBe("two");
    expect(await readdir(join(root, "new"))).toEqual(["state.json"]);
  });

  it("leaves nothing beside it when it cannot take its place", async () => {
    const path = join(root, "taken");
    await mkdir(join(path, "inside"), { recursive: true });
    await expect(replaceFile(path, "text")).rejects.toThrow();
    expect(await readdir(root)).toEqual(["taken"]);
  });
});
