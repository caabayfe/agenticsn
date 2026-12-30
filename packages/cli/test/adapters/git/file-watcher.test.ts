import { describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WATCHER_GIT, watcherOptions, watcherState } from "../../../src/adapters/git/file-watcher";
import { runGit } from "../../../src/adapters/git/run-git";

// A git whose watcher is turned on (or not) and whose daemon commands succeed as given.
function gitWith(answers: { wanted: string; status: boolean[]; start: boolean; reply?: boolean }) {
  const asked: string[] = [];
  const statuses = [...answers.status];
  return {
    asked,
    setting: async () => answers.wanted,
    succeeds: async (args: readonly string[]) => {
      asked.push(args.join(" "));
      if (args.includes("ls-files")) return answers.reply ?? true;
      return args.at(-1) === "status" ? (statuses.shift() ?? false) : answers.start;
    },
  };
}

describe("git's file watcher", () => {
  it("is left alone where it is not turned on", async () => {
    const git = gitWith({ wanted: "false", status: [], start: true });
    expect(await watcherState("/w", git)).toBe("off");
    expect(git.asked).toEqual([]);
  });

  it("answers when it runs, or once started", async () => {
    const running = gitWith({ wanted: "true", status: [true], start: false });
    expect(await watcherState("/w", running)).toBe("answers");
    const started = gitWith({ wanted: "true", status: [false], start: true });
    expect(await watcherState("/w", started)).toBe("answers");
    expect(started.asked.join()).toContain("fsmonitor.startTimeout=5");
  });

  it("answers when another git started it meanwhile", async () => {
    const git = gitWith({ wanted: "true", status: [false, true], start: false });
    expect(await watcherState("/w", git)).toBe("answers");
  });

  it("fails when it cannot start", async () => {
    const git = gitWith({ wanted: "true", status: [false, false], start: false });
    expect(await watcherState("/w", git)).toBe("fails");
  });

  it("fails when it runs but does not reply in time, and is not started again", async () => {
    const mute = gitWith({ wanted: "true", status: [true], start: true, reply: false });
    expect(await watcherState("/w", mute)).toBe("fails");
    expect(mute.asked.join()).not.toContain("start");
  });

  it("is turned off for the commands that read files, only when it fails", async () => {
    const fails = async () => "fails" as const;
    const answers = async () => "answers" as const;
    expect(await watcherOptions(["status"], "/w", fails)).toEqual(["-c", "core.fsmonitor=false"]);
    expect(await watcherOptions(["status"], "/w", answers)).toEqual([]);
    expect(await watcherOptions(["rev-parse", "HEAD"], "/w", fails)).toEqual([]);
  });

  it("is never asked for an index of our own, which holds no file of the folder", async () => {
    const asked: string[] = [];
    const state = async (cwd: string) => {
      asked.push(cwd);
      return "answers" as const;
    };
    const own = { GIT_INDEX_FILE: "/tmp/index" };
    const off = ["-c", "core.fsmonitor=false"];
    expect(await watcherOptions(["update-index", "--index-info"], "/w", state, own)).toEqual(off);
    expect(await watcherOptions(["add", "."], "/w", state, own)).toEqual(off);
    expect(asked).toEqual([]);
  });

  it("is asked through git, by whether the command succeeded", async () => {
    expect(await WATCHER_GIT.succeeds(["--version"], tmpdir())).toBe(true);
    expect(await WATCHER_GIT.succeeds(["no-such-command"], tmpdir())).toBe(false);
    expect(await WATCHER_GIT.succeeds(["-c", "alias.wait=!sleep 5", "wait"], tmpdir(), 50)).toBe(
      false,
    );
  });

  it("is never started by a test, even in a repository that turns it on", async () => {
    const root = await mkdtemp(join(tmpdir(), "snagentic-watcher-"));
    try {
      await runGit(["init", "-q"], root);
      await runGit(["config", "--local", "core.fsmonitor", "true"], root);
      expect((await runGit(["config", "--get", "core.fsmonitor"], root)).stdout.trim()).toBe(
        "false",
      );
      expect(await watcherState(root)).toBe("off");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
