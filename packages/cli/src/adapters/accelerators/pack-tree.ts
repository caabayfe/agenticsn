import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MaterializedFile } from "@snagentic/core";
import { childEnvironment } from "../child-environment";

// git with extra environment and an optional stdin, for plumbing on a private index.
export type Plumbing = (
  cwd: string,
  args: string[],
  env: Record<string, string>,
  input?: string,
) => Promise<string>;

export const plumbing: Plumbing = async (cwd, args, env, input) => {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
    env: childEnvironment({ GIT_TERMINAL_PROMPT: "0", ...env }),
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args[0]} failed: ${err.trim()}`);
  return out.trim();
};

const lines = (text: string) => text.split("\n").filter(Boolean);

// The mirror's tree with the files written and the kept paths as `[commit, path]` has them,
// built on a private index so the user's index is never touched. The mirror's tree holds about
// a million files on a PDI, so the files are hashed and staged in one call each: a call per
// file rewrote that index each time (pdi15, 2026-12-08).
export async function packTree(
  git: Plumbing,
  root: string,
  mirror: string,
  files: readonly MaterializedFile[],
  kept: readonly (readonly [string, string])[],
): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), "snagentic-pack-"));
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  try {
    await git(root, ["read-tree", mirror], env);
    const written = await blobs(git, root, scratch, files);
    const entries = [...written, ...(await keptBlobs(git, root, kept))];
    if (entries.length > 0) {
      const info = entries.map(([blob, path]) => `100644 ${blob}\t${path}\n`).join("");
      await git(root, ["update-index", "--index-info"], env, info);
    }
    return await git(root, ["write-tree"], env);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// Each file's text stored as a blob, as `hash-object --stdin` stores it: no filter applied.
async function blobs(
  git: Plumbing,
  root: string,
  scratch: string,
  files: readonly MaterializedFile[],
) {
  if (files.length === 0) return [];
  const paths = files.map((_, i) => join(scratch, `blob-${i}`));
  await Promise.all(files.map((f, i) => writeFile(paths[i] ?? "", f.text)));
  const args = ["hash-object", "-w", "--no-filters", "--stdin-paths"];
  const hashed = lines(await git(root, args, {}, `${paths.join("\n")}\n`));
  return files.map((f, i): [string, string] => [hashed[i] ?? "", f.path]);
}

// The kept paths' blobs where their commit has them; a path it lacks is left out.
async function keptBlobs(
  git: Plumbing,
  root: string,
  kept: readonly (readonly [string, string])[],
) {
  if (kept.length === 0) return [];
  const names = kept.map(([commit, path]) => `${commit}:${path}`).join("\n");
  const found = lines(await git(root, ["cat-file", "--batch-check"], {}, `${names}\n`));
  return kept.flatMap(([, path], i): [string, string][] => {
    const [blob, type] = (found[i] ?? "").split(" ");
    return type === "blob" && blob !== undefined ? [[blob, path]] : [];
  });
}
