import { InstanceUnreachableError, RequestTimedOutError } from "../../connection/index";
import { SnagenticError } from "../../kernel/errors";
import type { ActivationProgress } from "../ports";

// Starting and following a CI/CD request: a plugin activation or a store application install.
// Both change the instance and are never retried, so every ambiguity ends as "unknown".

export interface FollowDependencies {
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  readonly now: () => Date;
}

export interface ActivationLimits {
  readonly pollMs: number;
  readonly maxWaitMs: number;
}

export const DEFAULT_LIMITS: ActivationLimits = { pollMs: 5_000, maxWaitMs: 45 * 60_000 };

// The error that says the outcome is unknown, with the progress to check when there is one.
export type UnknownOutcome = (reason: string, progressId: string | null) => SnagenticError;

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// A refusal the instance stated (rights, unknown id) is a definite answer; anything else after
// the request was sent leaves the outcome unknown.
export async function startOnce<T>(request: () => Promise<T>, unknown: UnknownOutcome): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (
      error instanceof SnagenticError &&
      (error.category === "not-permitted" || error.category === "usage")
    ) {
      throw error;
    }
    throw unknown(reasonOf(error), null);
  }
}

// An instance busy installing may answer nothing for minutes (pdi15, 2026-12-29, 199 applications).
const SILENCE_MINUTES = 15;

// Reads what became of a started request. The read changes nothing, so while the instance does not
// answer it is asked again; after a longer silence, or any other error, the outcome is unknown.
export async function readOutcome<T>(
  deps: FollowDependencies,
  read: () => Promise<T>,
  run: {
    readonly what: string;
    readonly progressId: string;
    readonly pollMs: number;
    readonly signal: AbortSignal;
    readonly unknown: UnknownOutcome;
  },
): Promise<T> {
  const started = deps.now().getTime();
  while (true) {
    try {
      return await read();
    } catch (error) {
      const unanswered =
        error instanceof RequestTimedOutError || error instanceof InstanceUnreachableError;
      const waited = deps.now().getTime() - started;
      if (!unanswered || waited >= SILENCE_MINUTES * 60_000) {
        const silence = unanswered ? `no answer for ${SILENCE_MINUTES} min: ` : "";
        const reason = `${run.what} could not be read: ${silence}${reasonOf(error)}`;
        throw run.unknown(reason, run.progressId);
      }
    }
    await deps.sleep(run.pollMs, run.signal);
  }
}

// Follows a started request to its end, within the time limit.
export async function follow(
  deps: FollowDependencies,
  first: ActivationProgress,
  read: (progressId: string) => Promise<ActivationProgress>,
  run: {
    readonly limits: ActivationLimits;
    readonly signal: AbortSignal;
    readonly report: (progress: ActivationProgress) => void;
    readonly unknown: UnknownOutcome;
  },
): Promise<ActivationProgress> {
  const started = deps.now().getTime();
  let current = first;
  // The installer can sit at one percentage for minutes: the same line once, not every poll.
  let reported = "";
  while (current.status === "pending" || current.status === "running") {
    const now = `${current.status} ${current.percent}`;
    if (now !== reported) run.report(current);
    reported = now;
    if (deps.now().getTime() - started >= run.limits.maxWaitMs) {
      const minutes = Math.round(run.limits.maxWaitMs / 60_000);
      throw run.unknown(`still ${current.status} after ${minutes} min`, current.progressId);
    }
    await deps.sleep(run.limits.pollMs, run.signal);
    const { progressId } = current;
    const { pollMs } = run.limits;
    const what = "its progress";
    current = await readOutcome(deps, () => read(progressId), { ...run, what, progressId, pollMs });
  }
  return current;
}
