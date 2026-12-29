import type { FileWatcherState, WorkspaceStore } from "../../workspace/index";
import type { Check } from "../domain/check";

const DETAILS: Readonly<Record<FileWatcherState, string>> = {
  answers: "git's file watcher answers: git status reads only what changed",
  off: "git's file watcher is off (core.fsmonitor)",
  fails:
    "git's file watcher does not start in this workspace; snagentic works without it, but your " +
    "own git commands may wait for it",
};

// Whether git's file watcher works in the workspace: one that cannot start holds the person's own
// git commands, which snagentic's own avoid.
export async function checkFileWatcher(
  store: Pick<WorkspaceStore, "fileWatcher">,
  root: string,
): Promise<Check> {
  const state = await store.fileWatcher(root);
  return {
    name: "git-file-watcher",
    status: state === "fails" ? "warn" : "ok",
    detail: DETAILS[state],
    hint:
      state === "fails"
        ? "macOS serves 1,024 file watchers in all: end those you no longer need (pgrep -fl " +
          "fsmonitor--daemon lists git's), or turn it off here with git config core.fsmonitor false"
        : null,
  };
}
