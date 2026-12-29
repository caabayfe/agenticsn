// What the computer says of a run once the person may have looked away (ADR-0090): it ended, or
// it waits for them. Said by how the run went, never by the words it answered with.

export interface Notice {
  readonly title: string;
  readonly text: string;
}

export type RunTurn =
  // It asked for a password.
  | "asks"
  // It ended and has nothing left to say.
  | "done"
  // It ended with something to answer, or it failed.
  | "stopped";

const SAID: Readonly<Record<RunTurn, string>> = {
  asks: "needs your password. Open the page to go on.",
  done: "is done.",
  stopped: "stopped and needs you. Open the page to see why.",
};

// Shorter than this, the person is still looking at the page.
const LONG_MS = 60_000;

export function noticeOf(
  turn: RunTurn,
  run: { readonly summary: string; readonly instance: string | null; readonly tookMs: number },
): Notice | null {
  if (run.tookMs < LONG_MS) return null;
  const on = run.instance === null ? "" : ` (${run.instance})`;
  return { title: "snagentic", text: `“${run.summary}”${on} ${SAID[turn]}` };
}
