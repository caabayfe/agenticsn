import { existsSync } from "node:fs";
import { chmod, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { BinaryNotReplacedError, type InstalledBinary } from "@snagentic/core";
import { runProcess } from "../run-process";

// The executable when it is a release binary; null when snagentic runs from source (bun).
export function installedPath(executable: string): string | null {
  const name = basename(executable.replaceAll("\\", "/")).toLowerCase();
  return name.startsWith("snagentic") ? executable : null;
}

interface Files {
  move(from: string, to: string): Promise<void>;
  wait(ms: number): Promise<void>;
}

export const FILES: Files = { move: rename, wait: (ms) => Bun.sleep(ms) };

const LOCKED = new Set(["EBUSY", "EPERM", "EACCES"]);
const WAITS = [100, 200, 400, 800, 1600, 3200] as const;

const isLocked = (error: unknown) =>
  error instanceof Error && "code" in error && LOCKED.has(String(error.code));

// Windows keeps a program locked for a moment after it ran, while a scanner reads it: tries
// again for some seconds, then fails with the last reason.
async function moveUnlocked(files: Files, from: string, to: string): Promise<void> {
  for (const ms of WAITS) {
    try {
      return await files.move(from, to);
    } catch (error) {
      if (!isLocked(error)) throw error;
      await files.wait(ms);
    }
  }
  await files.move(from, to);
}

// Windows won't remove or replace a file a process runs, but lets it be renamed. The current
// binary moves to <name>.old; while an earlier <name>.old still runs (an MCP server started
// before the last upgrade), to <name>.<time>.old instead. Copies no longer running are removed.
async function moveAside(files: Files, path: string): Promise<string> {
  const dir = dirname(path);
  const name = basename(path);
  const copies = (await readdir(dir)).filter((n) => n.startsWith(`${name}.`) && n.endsWith(".old"));
  // A copy a process still runs stays, for the upgrade after it ends.
  await Promise.allSettled(copies.map((n) => rm(join(dir, n), { force: true })));
  const aside = existsSync(`${path}.old`) ? `${path}.${Date.now()}.old` : `${path}.old`;
  await moveUnlocked(files, path, aside);
  return aside;
}

// The old binary goes back when the new one can't take its place, so there is always one.
async function swapOnWindows(files: Files, staged: string, path: string): Promise<void> {
  const aside = await moveAside(files, path);
  try {
    await moveUnlocked(files, staged, path);
  } catch (error) {
    await moveUnlocked(files, aside, path);
    throw error;
  }
}

// The running snagentic executable (ADR-0023). A new binary is written beside it, must run and
// report the expected version, and only then takes its place with a rename. On Windows the old
// one moves aside first (swapOnWindows).
export class ExecutableBinary implements InstalledBinary {
  constructor(
    readonly path: string | null,
    private readonly platform: string = process.platform,
    private readonly files: Files = FILES,
  ) {}

  async replace(binary: Uint8Array, version: string): Promise<void> {
    const path = this.path;
    if (path === null) {
      throw new BinaryNotReplacedError("snagentic", "it is not an installed release");
    }
    const windows = this.platform === "win32";
    const staged = join(dirname(path), `.snagentic-upgrade-${process.pid}${windows ? ".exe" : ""}`);
    try {
      await writeFile(staged, binary);
      await chmod(staged, 0o755);
      const ran = await runProcess([staged, "--version"], { cwd: dirname(path) });
      if (ran.exitCode !== 0 || !ran.stdout.includes(`snagentic ${version}`)) {
        throw new BinaryNotReplacedError(path, `the downloaded binary does not run as ${version}`);
      }
      await (windows ? swapOnWindows(this.files, staged, path) : this.files.move(staged, path));
    } catch (error) {
      // A copy still locked stays behind; it must not hide why the upgrade failed.
      await Promise.allSettled([rm(staged, { force: true })]);
      if (error instanceof BinaryNotReplacedError) {
        throw error;
      }
      throw new BinaryNotReplacedError(
        path,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  run(args: readonly string[], cwd: string) {
    if (this.path === null) {
      throw new BinaryNotReplacedError("snagentic", "it is not an installed release");
    }
    return runProcess([this.path, ...args], { cwd });
  }
}
