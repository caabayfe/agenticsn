import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeShortcut, shortcutFile } from "../../../src/adapters/console/shortcut";

describe("the shortcut that opens the console (ADR-0090)", () => {
  let home = "";
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "snagentic-home-"));
  });
  afterEach(() => rm(home, { recursive: true, force: true }));

  it("names this snagentic by its whole path, whatever the path holds", () => {
    const mac = shortcutFile("darwin", "/Users/ana's mac/bin/snagentic");
    expect(mac.name).toBe("snagentic.command");
    expect(mac.text).toBe("#!/bin/sh\nexec '/Users/ana'\\''s mac/bin/snagentic' ui\n");
    const linux = shortcutFile("linux", "/home/ana/100% bin/$x");
    expect(linux.name).toBe("snagentic.desktop");
    expect(linux.text).toContain('Exec="/home/ana/100%% bin/\\$x" ui\n');
  });

  it("is a program on the desktop, and made again it replaces the one before", async () => {
    if (process.platform === "win32") return;
    await makeShortcut("/old/snagentic", home, "darwin");
    const { file } = await makeShortcut("/new/snagentic", home, "darwin");
    expect(file).toBe(join(home, "Desktop", "snagentic.command"));
    expect(await readFile(file ?? "", "utf8")).toContain("'/new/snagentic' ui");
    expect((await stat(file ?? "")).mode & 0o100).toBe(0o100);
  });

  it("opens the console on Windows, wherever its desktop is", async () => {
    const { file } = await makeShortcut(process.execPath, home, "win32");
    // Anywhere else there is no Windows desktop to put it on.
    if (process.platform !== "win32") return expect(file).toBeNull();
    expect(file).toEndWith("snagentic.lnk");
    await rm(file ?? "", { force: true });
  });

  it("says that it could not be made", async () => {
    // A file where the desktop's folder should be.
    const notAFolder = join(home, "file");
    await Bun.write(notAFolder, "x");
    expect(await makeShortcut("/bin/snagentic", notAFolder, "linux")).toEqual({ file: null });
  });
});
