import type { MaterializedFile, PreviousAdd } from "@snagentic/core";
import { runGit, runGitOrThrow } from "../git/run-git";

// What a pack's branch says of its earlier adds (ADR-0026 item 2, ADR-0095): each commit of the
// branch is one add, with what it wrote and kept in its message.

const WRITTEN = "Pack-Written";
const KEPT = "Pack-Kept";
// The module the paths after it came with, up to the next one (ADR-0095).
const MODULE = "Pack-Module";

// What this add wrote and kept, for the next version's `previous`: the kept paths whose module
// nobody recorded come first, then each module with its own.
export function trailersOf(
  files: readonly MaterializedFile[],
  keep: readonly string[],
  owners: ReadonlyMap<string, string>,
): string[] {
  const lines = [
    ...files.map((f) => ({ module: f.capability, line: `${WRITTEN}: ${f.path}` })),
    ...keep.map((k) => ({ module: owners.get(k) ?? "", line: `${KEPT}: ${k}` })),
  ];
  const modules = [...new Set(lines.map((l) => l.module))].sort();
  return modules.flatMap((module) => [
    ...(module === "" ? [] : [`${MODULE}: ${module}`]),
    ...lines
      .filter((l) => l.module === module)
      .map((l) => l.line)
      .sort(),
  ]);
}

// Those lines, read back.
export function recordedAdd(message: string): PreviousAdd {
  const written: string[] = [];
  const kept: string[] = [];
  const owners = new Map<string, string>();
  let owner = "";
  for (const line of message.split("\n")) {
    const [, name, value = ""] = /^(Pack-\w+): (.+)$/.exec(line) ?? [];
    if (name === MODULE) owner = value;
    if (name !== WRITTEN && name !== KEPT) continue;
    (name === WRITTEN ? written : kept).push(value);
    if (owner !== "") owners.set(value, owner);
  }
  return { written, kept, ...(owners.size === 0 ? {} : { owners }) };
}

// The last add up to `head` that the working branch holds; null when it holds none. An add whose
// merge stopped, and was taken back, moved the pack's branch on without the workspace, which still
// has the one before. The first add's parent is the mirror.
export async function lastMergedAdd(
  root: string,
  head: string,
  mirror: string,
): Promise<string | null> {
  const ahead = await runGitOrThrow(["rev-list", "--first-parent", "--count", head, "^HEAD"], root);
  const last = (await runGitOrThrow(["rev-parse", `${head}~${ahead.trim()}`], root)).trim();
  const before = await runGit(["merge-base", "--is-ancestor", last, mirror], root);
  return before.exitCode === 0 ? null : last;
}

// Every source file the adds up to this one took away.
export async function takenAway(
  root: string,
  commit: string,
  mirror: string,
): Promise<readonly string[]> {
  const listed = await runGitOrThrow(
    [
      ...["log", "--first-parent", "-m", "--no-renames", "--diff-filter=D", "--name-only"],
      ...["--format=", commit, `^${mirror}`, "--", "source"],
    ],
    root,
  );
  return [...new Set(listed.split("\n").filter(Boolean))].sort();
}
