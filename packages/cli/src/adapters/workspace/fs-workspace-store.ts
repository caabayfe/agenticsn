import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  GITIGNORE,
  MANIFEST_FILE,
  type RepositorySetting,
  type WorkspaceManifest,
  type WorkspaceStore,
  withMirrorAttributes,
} from "@snagentic/core";
import { parse, stringify } from "yaml";
import { runGit, runGitOrThrow } from "../git/run-git";
import { runProcess } from "../run-process";

type Setting = Pick<RepositorySetting, "key" | "value">;

// git settings for repositories with hundreds of thousands of files. Deep mirror records pass
// Windows' 260-character path limit, which git keeps unless core.longpaths is set.
function largeRepositorySettings(platform: NodeJS.Platform): readonly Setting[] {
  const settings = [
    { key: "feature.manyFiles", value: "true" },
    { key: "core.untrackedCache", value: "true" },
  ];
  return platform === "win32" ? [...settings, { key: "core.longpaths", value: "true" }] : settings;
}

// git's file watcher, which snagentic turned on until 2.41: it makes `git status` faster, but a
// watcher that stops answering holds every git command in the workspace for ever (ADR-0014).
const FILE_WATCHER = { key: "core.fsmonitor", value: "false", replaces: "true" } as const;

// A watcher that does not answer is what this ends: it is given this long, then left.
const STOP_WATCHER_MS = 10_000;

// The watcher of this repository, if one runs. None, or a git without it, is no failure.
async function stopFileWatcher(directory: string): Promise<void> {
  const signal = AbortSignal.timeout(STOP_WATCHER_MS);
  await runProcess(["git", "fsmonitor--daemon", "stop"], { cwd: directory, signal }).catch(
    () => undefined,
  );
}

function nearestExisting(directory: string): string {
  let current = resolve(directory);
  while (!existsSync(current) && dirname(current) !== current) {
    current = dirname(current);
  }
  return current;
}

export class FsWorkspaceStore implements WorkspaceStore {
  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  ancestorsOf(directory: string): readonly string[] {
    const ancestors = [resolve(directory)];
    let current = ancestors[0] ?? "/";
    while (dirname(current) !== current) {
      current = dirname(current);
      ancestors.push(current);
    }
    return ancestors;
  }

  async readManifest(directory: string): Promise<unknown | null> {
    const path = join(directory, MANIFEST_FILE);
    if (!existsSync(path)) {
      return null;
    }
    const data: unknown = parse(await readFile(path, "utf8"));
    if (data === null || typeof data !== "object") {
      return {};
    }
    return { layout: Reflect.get(data, "layout"), createdWith: Reflect.get(data, "created_with") };
  }

  async childrenOf(directory: string): Promise<readonly string[]> {
    if (!existsSync(directory)) {
      return [];
    }
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(directory, entry.name))
      .toSorted();
  }

  async isInsideGitRepository(directory: string): Promise<boolean> {
    const result = await runGit(["rev-parse", "--is-inside-work-tree"], nearestExisting(directory));
    return result.exitCode === 0 && result.stdout.trim() === "true";
  }

  async isEmptyOrMissing(directory: string): Promise<boolean> {
    return !existsSync(directory) || (await readdir(directory)).length === 0;
  }

  async create(directory: string, manifest: WorkspaceManifest): Promise<void> {
    await mkdir(join(directory, "instances"), { recursive: true });
    const file = { created_with: manifest.createdWith, layout: manifest.layout };
    await writeFile(join(directory, MANIFEST_FILE), stringify(file, { sortMapEntries: true }));
    await writeFile(join(directory, ".gitignore"), GITIGNORE);
    const attributes = join(directory, ".gitattributes");
    const existing = existsSync(attributes) ? await readFile(attributes, "utf8") : null;
    await writeFile(attributes, withMirrorAttributes(existing));
    await runGitOrThrow(["init", "-q", "-b", "main"], directory);
    await this.tuneRepository(directory, largeRepositorySettings(this.platform));
    // The directory was empty: everything in it is the workspace's own (ADR-0014).
    await runGitOrThrow(["add", "-A"], directory);
    const configured = (await runGit(["config", "user.email"], directory)).stdout.trim() !== "";
    const identity = configured
      ? []
      : ["-c", "user.name=snagentic", "-c", "user.email=snagentic@localhost"];
    await runGitOrThrow([...identity, "commit", "-q", "-m", "snagentic init"], directory);
  }

  async repositoryTuning(directory: string): Promise<readonly RepositorySetting[] | null> {
    if (!(await this.isInsideGitRepository(directory))) {
      return null;
    }
    // Exit code 1 means unset in the scopes read.
    const read = async (args: readonly string[]) => {
      const result = await runGit(["config", ...args], directory);
      return result.exitCode === 0 ? result.stdout.trim() : null;
    };
    const wanted = largeRepositorySettings(this.platform).map(async (setting) => ({
      ...setting,
      current: await read(["--get", setting.key]),
    }));
    // The repository's own value: snagentic wrote it there, and a person's own is elsewhere.
    const watcher = {
      ...FILE_WATCHER,
      current: await read(["--local", "--get", FILE_WATCHER.key]),
    };
    return [...(await Promise.all(wanted)), watcher];
  }

  async tuneRepository(directory: string, settings: readonly Setting[]): Promise<void> {
    for (const { key, value } of settings) {
      await runGitOrThrow(["config", "--local", key, value], directory);
    }
    if (settings.some(({ key }) => key === FILE_WATCHER.key)) await stopFileWatcher(directory);
  }
}
