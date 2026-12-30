import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binaryFiles } from "../../../src/adapters/fs/binary-files";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "binary-"));
  dirs.push(dir);
  return dir;
}

describe("binaryFiles", () => {
  it("writes a new file byte for byte, and never replaces one", async () => {
    const path = join(await folder(), "lists.xlsx");
    const bytes = Uint8Array.from([0x50, 0x4b, 0x00, 0xff]);
    expect(await binaryFiles.create(path, bytes)).toBe("created");
    expect(await binaryFiles.create(path, Uint8Array.from([1]))).toBe("exists");
    expect(new Uint8Array(await readFile(path))).toEqual(bytes);
    expect(await binaryFiles.read(path)).toEqual(bytes);
  });

  it("says there is no file, and reports any other failure as it is", async () => {
    const dir = await folder();
    expect(await binaryFiles.read(join(dir, "none.xlsx"))).toBeNull();
    await expect(binaryFiles.read(dir)).rejects.toThrow();
    await expect(
      binaryFiles.create(join(dir, "no-folder", "lists.xlsx"), new Uint8Array()),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });
});
