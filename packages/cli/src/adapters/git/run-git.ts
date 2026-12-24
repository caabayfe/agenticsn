import { SnagenticError } from "@snagentic/core";
import { childEnvironment } from "../child-environment";

// git refused a command (a hook, a lock file, the repository's state): an expected condition
// of the user's repository, not a bug in snagentic.
export class GitCommandFailedError extends SnagenticError {
  constructor(args: readonly string[], stderr: string) {
    super(
      "git-command-failed",
      "precondition",
      `git ${args.join(" ")} failed: ${stderr.trim()}`,
      "fix what git reports (a hook, a lock file such as .git/index.lock, the repository's " +
        "state), then run the command again",
    );
  }
}

interface GitResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Runs git without ever prompting (no terminal, no credential helper dialogs). `env` adds to or
// replaces what git inherits.
export async function runGit(
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {},
): Promise<GitResult> {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: childEnvironment({ GIT_TERMINAL_PROMPT: "0", ...env }),
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

export async function runGitOrThrow(
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {},
): Promise<string> {
  const result = await runGit(args, cwd, env);
  if (result.exitCode !== 0) {
    throw new GitCommandFailedError(args, result.stderr);
  }
  return result.stdout;
}

// The commit a ref points at, or null when there is no such ref.
export async function revParse(repository: string, ref: string): Promise<string | null> {
  const result = await runGit(["rev-parse", "--verify", "--quiet", ref], repository);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

// Streams git's output line by line, so large listings are never held as one string.
// `success` lists the exit codes that are not failures (git grep exits 1 on no match).
export async function* gitLines(
  args: readonly string[],
  cwd: string,
  success: readonly number[] = [0],
): AsyncGenerator<string> {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: childEnvironment({ GIT_TERMINAL_PROMPT: "0" }),
  });
  const stderr = new Response(child.stderr).text();
  const decoder = new TextDecoder();
  let rest = "";
  let finished = false;
  try {
    for await (const chunk of child.stdout) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      yield* lines;
    }
    if (rest !== "") {
      yield rest;
    }
    finished = true;
  } finally {
    // The reader stopped early (it had enough lines): stop git too.
    if (!finished) {
      child.kill();
    }
  }
  if (!success.includes(await child.exited)) {
    throw new GitCommandFailedError(args, await stderr);
  }
}
