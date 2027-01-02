import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SourceCopy, SourceVersion } from "@snagentic/core";
import { isSourceFolder } from "../fluent/build-in-copy";
import { runGit, runGitOrThrow } from "../git/run-git";

// A copy of a workspace's source as adding some packs' versions would leave it (ADR-0095), made
// without git's index, its branches or the working tree: an install plan reads it and nothing else.

const SOURCE = "source";

// The source files whose copy in the working tree is not `commit`'s.
export async function changedSince(root: string, commit: string): Promise<readonly string[]> {
  const listed = await runGitOrThrow(
    ["diff", "--name-only", "--relative", "--no-renames", "-z", commit, "--", SOURCE],
    root,
  );
  return listed.split("\0").filter(Boolean);
}

const textOf = (path: string) => readFile(path, "utf8").catch(() => null);

// A file the workspace changed since the pack's last add, merged as the install's merge will: both
// sides' changes, or the pack's text where they meet, which that merge stops at.
async function merged(
  root: string,
  base: { readonly commit: string; readonly path: string },
  ours: string,
  theirs: string,
): Promise<string> {
  const shown = await runGit(["show", `${base.commit}:./${base.path}`], root);
  if (shown.exitCode !== 0) return theirs;
  const scratch = await mkdtemp(join(tmpdir(), "snagentic-merge-"));
  try {
    const files = await Promise.all(
      [ours, shown.stdout, theirs].map(async (text, i) => {
        const path = join(scratch, String(i));
        await writeFile(path, text);
        return path;
      }),
    );
    const result = await runGit(["merge-file", "-p", ...files], root);
    return result.exitCode === 0 ? result.stdout : theirs;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// The version's files, each with what the workspace changed in it since the pack's last add.
async function writeFiles(
  root: string,
  copy: string,
  { files }: SourceVersion,
  head: string | null,
): Promise<void> {
  const edited = new Set(head === null ? [] : await changedSince(root, head));
  for (const { path, text } of files) {
    const target = join(copy, path);
    const ours = edited.has(path) ? await textOf(target) : null;
    const same = ours === null || head === null || ours === text;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, same ? text : await merged(root, { commit: head, path }, ours, text));
  }
}

// The generated files written again: the paths that changed.
async function rewriteFiles(copy: string, { rewritten }: SourceVersion): Promise<string[]> {
  const touched: string[] = [];
  for (const [path, rewrite] of rewritten) {
    const target = join(copy, path);
    const text = await textOf(target);
    const next = text === null ? null : rewrite(text);
    if (next === text) continue;
    touched.push(path);
    if (next === null) await rm(target);
    else await writeFile(target, next);
  }
  return touched;
}

// Writes one version into the copy: the paths it writes, takes away or writes again.
async function apply(
  root: string,
  copy: string,
  version: SourceVersion,
  head: string | null,
): Promise<string[]> {
  await writeFiles(root, copy, version, head);
  for (const path of version.removed) await rm(join(copy, path), { force: true });
  const touched = await rewriteFiles(copy, version);
  return [...version.files.map((f) => f.path), ...version.removed, ...touched];
}

export async function copySource(
  root: string,
  versions: readonly SourceVersion[],
  headOf: (pack: string) => Promise<string | null>,
): Promise<SourceCopy> {
  const copy = await mkdtemp(join(tmpdir(), "snagentic-version-"));
  const close = () => rm(copy, { recursive: true, force: true });
  try {
    const source = join(root, SOURCE);
    await mkdir(join(copy, SOURCE), { recursive: true });
    await cp(source, join(copy, SOURCE), {
      recursive: true,
      filter: (path) => isSourceFolder(path.slice(source.length + 1), 1),
    }).catch((error: unknown) => {
      // A workspace nothing was added to yet has no source.
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    });
    const paths: string[] = [];
    for (const version of versions) {
      paths.push(...(await apply(root, copy, version, await headOf(version.pack))));
    }
    const projects = new Set(paths.map((path) => path.split("/").slice(0, 2).join("/")));
    return { root: copy, projects: [...projects].sort(), close };
  } catch (error) {
    await close();
    throw error;
  }
}
