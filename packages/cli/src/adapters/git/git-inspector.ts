import {
  InstanceName,
  instancePaths,
  type MirrorInspector,
  type MirrorPending,
  type MirrorView,
} from "@snagentic/core";
import { isFileBrowserFile } from "../fs/file-browser-files";
import { runGit, runGitOrThrow } from "./run-git";

async function revParse(root: string, ref: string): Promise<string | null> {
  const result = await runGit(["rev-parse", "--verify", "--quiet", ref], root);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

const lines = (text: string) => text.split("\n").filter(Boolean);

// Synced files that differ from the last integrated pull (the merge base): local edits,
// committed or not, plus new files. Changes still waiting on the remote branch are not
// local, so they are not compared.
async function localChanges(root: string, base: string, owned: readonly string[]) {
  const edited = await runGitOrThrow(
    ["diff", "--name-only", "--no-renames", base, "--", ...owned],
    root,
  );
  const added = await runGitOrThrow(
    ["ls-files", "--others", "--exclude-standard", "--", ...owned],
    root,
  );
  return [...new Set([...lines(edited), ...lines(added)])]
    .filter((path) => !isFileBrowserFile(path))
    .sort();
}

// The mirror branch against the current one, from git's refs: no file is read.
async function tips(root: string, remoteBranch: string) {
  const remoteCommit = await revParse(root, remoteBranch);
  if (remoteCommit === null) {
    return { remoteCommit, head: null, unintegratedPulls: 0 };
  }
  const head = await revParse(root, "HEAD");
  const range = head === null ? remoteCommit : `${head}..${remoteCommit}`;
  const unintegratedPulls = Number(
    (await runGitOrThrow(["rev-list", "--count", range], root)).trim(),
  );
  return { remoteCommit, head, unintegratedPulls };
}

async function pending(root: string, instance: string): Promise<MirrorPending> {
  const paths = instancePaths(InstanceName.parse(instance));
  const { remoteCommit, head, unintegratedPulls } = await tips(root, paths.remoteBranch);
  // Integrating merges the mirror branch: once done, the two branches share a commit.
  const integratedOnce =
    remoteCommit !== null && head !== null && (await mergeBase(root, head, remoteCommit)) !== null;
  return { remoteCommit, unintegratedPulls, integratedOnce };
}

async function inspect(root: string, instance: string): Promise<MirrorView> {
  const paths = instancePaths(InstanceName.parse(instance));
  const { remoteCommit, head, unintegratedPulls } = await tips(root, paths.remoteBranch);
  if (remoteCommit === null) {
    return { remoteCommit, unintegratedPulls, localChanges: [] };
  }
  const base = head === null ? null : await mergeBase(root, head, remoteCommit);
  const owned = [paths.metadata, paths.operational];
  return {
    remoteCommit,
    unintegratedPulls,
    localChanges: base === null ? [] : await localChanges(root, base, owned),
  };
}

async function mergeBase(root: string, head: string, remote: string): Promise<string | null> {
  const result = await runGit(["merge-base", head, remote], root);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

export const gitInspector: MirrorInspector = { inspect, pending };
