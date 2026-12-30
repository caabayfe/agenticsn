import type { FileWatcherState } from "@snagentic/core";
import { childEnvironment } from "../child-environment";
import { runProcess } from "../run-process";

// git's file watcher (core.fsmonitor) makes `git status` on a large mirror take a tenth of a
// second instead of several. When it cannot start, each git command that reads the working tree
// waits up to a minute for it: macOS serves 1,024 file-watching clients in all, and refuses the
// next one. So snagentic starts it itself, once per folder and with a short wait, and runs git
// without it when it does not answer (ADR-0014).

interface WatcherGit {
  // core.fsmonitor as git applies it in the folder.
  setting(cwd: string): Promise<string>;
  // Whether the command succeeded, in the time given to the watcher.
  succeeds(args: readonly string[], cwd: string, ms?: number): Promise<boolean>;
}

const START_SECONDS = 5;
// Past git's own limit, for a git that ignores it.
const ANSWER_MS = (START_SECONDS + 3) * 1000;

// A watcher slower than this is worse than none: without it `git status` on a large mirror takes
// about five seconds.
const REPLY_MS = 3000;
// Reads the index, for which git asks the watcher what changed, and names no file.
const QUESTION = ["ls-files", "--", ":(top,literal).snagentic-asks-the-watcher"];

// The git commands that ask the watcher which files changed.
const READS_FILES = new Set([
  "add",
  "checkout",
  "commit",
  "diff",
  "ls-files",
  "merge",
  "reset",
  "status",
]);

export const WATCHER_GIT: WatcherGit = {
  setting: async (cwd) => {
    const command = ["git", "config", "--type=bool", "--get", "core.fsmonitor"];
    return (await runProcess(command, { cwd })).stdout.trim();
  },
  // Without pipes: a process git leaves behind would hold them open past the time limit.
  succeeds: async (args, cwd, ms = ANSWER_MS) => {
    const child = Bun.spawn(["git", ...args], {
      cwd,
      stdio: ["ignore", "ignore", "ignore"],
      windowsHide: true,
      env: childEnvironment(),
      timeout: ms,
    });
    return (await child.exited) === 0;
  },
};

export async function watcherState(
  cwd: string,
  git: WatcherGit = WATCHER_GIT,
): Promise<FileWatcherState> {
  if ((await git.setting(cwd)) !== "true") return "off";
  const watching = () => git.succeeds(["fsmonitor--daemon", "status"], cwd);
  // One that runs can still leave every question without a reply, for minutes: its status said
  // it was watching while an install stood still (pdi18, 2026-12-30).
  const replies = async () => ((await git.succeeds(QUESTION, cwd, REPLY_MS)) ? "answers" : "fails");
  if (await watching()) return replies();
  const wait = `fsmonitor.startTimeout=${START_SECONDS}`;
  if (await git.succeeds(["-c", wait, "fsmonitor--daemon", "start"], cwd)) return replies();
  // Another git may have started it meanwhile.
  return (await watching()) ? replies() : "fails";
}

const WITHOUT_WATCHER = ["-c", "core.fsmonitor=false"];

const states = new Map<string, Promise<FileWatcherState>>();

// The watcher's state in a folder, asked once in this process.
export function knownWatcherState(cwd: string): Promise<FileWatcherState> {
  const known = states.get(cwd) ?? watcherState(cwd);
  states.set(cwd, known);
  return known;
}

// The options to put before a git command: none, or the watcher off when it is of no use to the
// command or does not answer.
export async function watcherOptions(
  args: readonly string[],
  cwd: string,
  stateOf: (cwd: string) => Promise<FileWatcherState> = knownWatcherState,
  env: Readonly<Record<string, string>> = {},
): Promise<readonly string[]> {
  // An index of our own says nothing about the folder's files, and git would still wait for the
  // watcher to answer: an install stood still in update-index (pdi18, 2026-12-30).
  if (env["GIT_INDEX_FILE"] !== undefined) return WITHOUT_WATCHER;
  if (!args.some((arg) => READS_FILES.has(arg))) return [];
  return (await stateOf(cwd)) === "fails" ? WITHOUT_WATCHER : [];
}
