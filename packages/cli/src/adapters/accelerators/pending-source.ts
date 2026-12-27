import { type PushSide, pendingAfterPushes, pushLedgerSubject } from "@snagentic/core";
import { runGit, runGitOrThrow } from "../git/run-git";

const LEDGERS = "source/*/snagentic.ledger.yaml";

const lines = (text: string) => text.split("\n").filter(Boolean);

// The commits of the last pushes to the instance: one, or one per branch of pushes merged since.
async function lastPushes(root: string, instance: string): Promise<readonly string[]> {
  const subject = `^${pushLedgerSubject("[0-9a-f]*", instance)}$`;
  const found: string[] = [];
  for (;;) {
    const newest = await runGitOrThrow(
      // Every parent of a merge is followed: git would drop the side whose ledger the merge left.
      [
        "log",
        "-1",
        "--full-history",
        "--format=%H",
        `--grep=${subject}`,
        "HEAD",
        ...found.map((commit) => `^${commit}`),
        "--",
        LEDGERS,
      ],
      root,
    );
    if (newest.trim() === "") break;
    found.push(newest.trim());
  }
  if (found.length < 2) return found;
  // Dates can put a push before its own descendant: keep only the last of each line.
  return lines(await runGitOrThrow(["merge-base", "--independent", ...found], root));
}

async function changed(root: string, from: string, to: string): Promise<ReadonlySet<string>> {
  const range = ["diff", "--name-only", "--no-renames", from, to, "--", "source"];
  return new Set(lines(await runGitOrThrow(range, root)));
}

async function changedSinceJoin(root: string, push: string, other: string) {
  if (push === other) return new Set<string>();
  const base = await runGit(["merge-base", push, other], root);
  // Without a common commit nothing shows what this side left alone: all of it counts as changed.
  return base.exitCode === 0
    ? changed(root, base.stdout.trim(), push)
    : new Set(lines(await runGitOrThrow(["ls-files", "--", "source"], root)));
}

// Fluent source no push to this instance delivered; all of it before the first push. Generated
// keys build no record of their own.
export async function pendingSource(root: string, instance: string): Promise<readonly string[]> {
  const pushes = await lastPushes(root, instance);
  const sides = await Promise.all(
    pushes.map(
      async (push): Promise<PushSide> => ({
        differs: await changed(root, push, "HEAD"),
        changedSince: await Promise.all(pushes.map((o) => changedSinceJoin(root, push, o))),
      }),
    ),
  );
  const pending =
    pushes.length === 0
      ? lines(await runGitOrThrow(["ls-files", "--", "source"], root)).sort()
      : pendingAfterPushes(sides);
  return pending.filter(
    (path) => /^source\/[^/]+\/src\//.test(path) && !path.includes("/generated/"),
  );
}
