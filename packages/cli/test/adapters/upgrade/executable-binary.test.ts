import { afterEach, describe, expect, it } from "bun:test";
import { chmod, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ExecutableBinary,
  FILES,
  installedPath,
} from "../../../src/adapters/upgrade/executable-binary";
import { compiledProgram } from "../../support/fake-program";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// Compiling and first starting a stand-in takes seconds where the OS scans new executables.
const BINARY_TIMEOUT = 60_000;

// Stand-ins for a release binary: an executable that reports its version, compiled so that it
// runs on Windows too.
const script = (version: string) =>
  compiledProgram(
    `if (process.argv.includes("--wait")) await Bun.sleep(30_000);\nconsole.log("snagentic ${version} (test)");\nconsole.log(\`args: \${process.argv.slice(2).join(" ")}\`);\n`,
  );

async function installed(name = "snagentic") {
  const dir = await mkdtemp(join(tmpdir(), "snagentic-binary-"));
  folders.push(dir);
  const path = join(dir, name);
  await writeFile(path, await script("1.2.1"));
  await chmod(path, 0o755);
  return { dir, path };
}

describe("ExecutableBinary (ADR-0023)", () => {
  it(
    "swaps in a new binary once it runs and reports the expected version",
    async () => {
      // The release binary as this platform names it: Windows runs only a file named .exe.
      const { path } = await installed(
        process.platform === "win32" ? "snagentic.exe" : "snagentic",
      );
      const binary = new ExecutableBinary(path);
      await binary.replace(await script("1.3.0"), "1.3.0");
      expect(await readFile(path, "utf8")).toContain("snagentic 1.3.0");
      // Windows has no mode bits; the run below shows the binary starts there.
      if (process.platform !== "win32") expect((await stat(path)).mode & 0o111).not.toBe(0);
      const ran = await binary.run(["agent", "install"], tmpdir());
      expect(ran).toMatchObject({
        exitCode: 0,
        stdout: expect.stringContaining("args: agent install"),
      });
    },
    BINARY_TIMEOUT,
  );

  it(
    "keeps the installed binary when the new one reports another version",
    async () => {
      const { dir, path } = await installed();
      await expect(
        new ExecutableBinary(path, "darwin").replace(await script("1.1.0"), "1.3.0"),
      ).rejects.toMatchObject({ code: "binary-not-replaced" });
      expect(await readFile(path, "utf8")).toContain("snagentic 1.2.1");
      const left = await Array.fromAsync(
        new Bun.Glob(".snagentic-upgrade*").scan({ cwd: dir, dot: true }),
      );
      expect(left).toEqual([]);
    },
    BINARY_TIMEOUT,
  );

  it(
    "on Windows moves the running file aside first, and clears it on the next upgrade",
    async () => {
      const { path } = await installed("snagentic.exe");
      const binary = new ExecutableBinary(path, "win32");
      await binary.replace(await script("1.3.0"), "1.3.0");
      expect(await readFile(path, "utf8")).toContain("snagentic 1.3.0");
      expect(await readFile(`${path}.old`, "utf8")).toContain("snagentic 1.2.1");
      await binary.replace(await script("1.4.0"), "1.4.0");
      expect(await readFile(`${path}.old`, "utf8")).toContain("snagentic 1.3.0");
    },
    BINARY_TIMEOUT,
  );

  it(
    "on Windows upgrades again while the binary moved aside last time still runs",
    async () => {
      const { dir, path } = await installed("snagentic.exe");
      const binary = new ExecutableBinary(path, "win32");
      await binary.replace(await script("1.3.0"), "1.3.0");
      // An MCP server started before the upgrade keeps running the old binary.
      const running = Bun.spawn([`${path}.old`, "--wait"], { stdout: "ignore" });
      try {
        await binary.replace(await script("1.4.0"), "1.4.0");
        expect(await readFile(path, "utf8")).toContain("snagentic 1.4.0");
      } finally {
        running.kill();
        await running.exited;
      }
      await binary.replace(await script("1.5.0"), "1.5.0");
      expect((await readdir(dir)).sort()).toEqual(["snagentic.exe", "snagentic.exe.old"]);
      expect(await readFile(`${path}.old`, "utf8")).toContain("snagentic 1.4.0");
    },
    BINARY_TIMEOUT,
  );

  // Windows keeps a program locked for a moment after it ran, while a scanner reads it.
  const locked = () =>
    Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });

  it(
    "on Windows tries again while the new binary is still locked",
    async () => {
      const { path } = await installed("snagentic.exe");
      const waits: number[] = [];
      let refusals = 2;
      const binary = new ExecutableBinary(path, "win32", {
        move: async (from, to) => {
          if (to === path && refusals-- > 0) throw locked();
          await rename(from, to);
        },
        wait: async (ms) => {
          waits.push(ms);
          await FILES.wait(ms);
        },
      });
      await binary.replace(await script("1.3.0"), "1.3.0");
      expect(await readFile(path, "utf8")).toContain("snagentic 1.3.0");
      expect(waits).toEqual([100, 200]);
    },
    BINARY_TIMEOUT,
  );

  it(
    "on Windows puts the installed binary back when the new one can't take its place",
    async () => {
      const { dir, path } = await installed("snagentic.exe");
      const binary = new ExecutableBinary(path, "win32", {
        move: async (from, to) => {
          if (from.includes(".snagentic-upgrade")) throw locked();
          await rename(from, to);
        },
        wait: async () => {},
      });
      await expect(binary.replace(await script("1.3.0"), "1.3.0")).rejects.toMatchObject({
        code: "binary-not-replaced",
        message: expect.stringContaining("EBUSY"),
      });
      expect(await readFile(path, "utf8")).toContain("snagentic 1.2.1");
      expect(await readdir(dir)).not.toContain("snagentic.exe.old");
    },
    BINARY_TIMEOUT,
  );

  it("refuses to replace or run itself when snagentic runs from source", async () => {
    const binary = new ExecutableBinary(null, "darwin");
    await expect(binary.replace(await script("1.3.0"), "1.3.0")).rejects.toMatchObject({
      code: "binary-not-replaced",
    });
    expect(() => binary.run(["--version"], tmpdir())).toThrow("not an installed release");
  });

  it("reports a binary it could not write as not replaced, with the reason", async () => {
    const { dir } = await installed();
    const path = join(dir, "gone", "snagentic");
    await expect(
      new ExecutableBinary(path, "darwin").replace(await script("1.3.0"), "1.3.0"),
    ).rejects.toMatchObject({
      code: "binary-not-replaced",
      message: expect.stringContaining("ENOENT"),
    });
  });

  it("knows a release binary from snagentic run from source", () => {
    expect(installedPath("/usr/local/bin/snagentic")).toBe("/usr/local/bin/snagentic");
    expect(installedPath("C:\\Tools\\snagentic.exe")).toBe("C:\\Tools\\snagentic.exe");
    expect(installedPath("/opt/homebrew/bin/bun")).toBeNull();
  });
});
