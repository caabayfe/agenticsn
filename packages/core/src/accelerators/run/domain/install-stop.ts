import { SnagenticError } from "../../../kernel/errors";
import { MISSING_COMPONENT_RULE } from "../../pack/domain/preflight";
import type { InstallStepRecord } from "../../plan/domain/install-record";

// What a stopped install means for the person who left it running, and what they do (ADR-0079).
// Read from the error's code alone, never from its words. What it does not know it does not
// explain: the step's own detail is always shown with it. Pure.

export const STOP_KINDS = [
  "no-answer",
  "asleep",
  "still-working",
  "sign-in",
  "cancelled",
  "changed-there",
  "other-update-set",
  "half-delivered",
  "local-changes",
  "not-merged",
  "merge-conflict",
  "disk-full",
  "rows",
  "component-missing",
  "needs-approval",
  "other",
] as const;
export type StopKind = (typeof STOP_KINDS)[number];

export interface StopAdvice {
  readonly kind: StopKind;
  readonly says: string;
  readonly next: string;
  // What an interface can offer to do before continuing; null where only the person can.
  readonly action: "sign-in" | "read-again" | null;
}

type Words = Omit<StopAdvice, "kind">;

const WORDS: Readonly<Record<StopKind, Words>> = {
  "no-answer": {
    says: "The instance stopped answering.",
    next: "Open the instance in the browser. When it answers there, continue.",
    action: null,
  },
  asleep: {
    says: "The instance is asleep.",
    next: "Wake it at developer.servicenow.com. When it answers in the browser, continue.",
    action: null,
  },
  "still-working": {
    says: "The instance is still working on a plugin or an application.",
    next: "Give it a few minutes, then continue. It is not asked for twice.",
    action: null,
  },
  "sign-in": {
    says: "The instance did not accept the saved password.",
    next: "Sign in again, then continue.",
    action: "sign-in",
  },
  cancelled: {
    says: "It was stopped before it finished.",
    next: "Continue when you want: what is done is not done twice.",
    action: null,
  },
  "changed-there": {
    says: "Someone changed on the instance a record this module also changes.",
    next: "Decide which version stays. To keep the instance's, bring it into the workspace with snagentic adopt --refresh. Then continue.",
    action: null,
  },
  "other-update-set": {
    says: "A record this module changes is held in another update set that is still open.",
    next: "Complete that update set on the instance, or ask whoever works in it. Then continue.",
    action: null,
  },
  "half-delivered": {
    says: "An earlier delivery was cut off part way.",
    next: "Follow docs/guides/recover-interrupted-delivery.md, then continue.",
    action: null,
  },
  "local-changes": {
    says: "The workspace holds changes that are not committed.",
    next: "Commit them in the workspace, or undo them. Then continue.",
    action: null,
  },
  "not-merged": {
    says: "What was last read from the instance is not in the workspace yet.",
    next: "Read the instance again, then continue.",
    action: "read-again",
  },
  "merge-conflict": {
    says: "The workspace and the accelerator each changed the same file.",
    next: "The files are named in the details. In the workspace, keep the lines that should stay and commit. Then continue.",
    action: null,
  },
  "disk-full": {
    says: "This computer has no space left.",
    next: "Free some space, then continue.",
    action: null,
  },
  rows: {
    says: "The instance did not take some of the data.",
    next: "The rows and the reason are in the details. Correct them, then continue.",
    action: null,
  },
  "component-missing": {
    says: "A plugin or application this module needs is not active on the instance.",
    next: "Its name is in the details. Activate it, read the instance again, then continue.",
    action: "read-again",
  },
  "needs-approval": {
    says: "Something came up that you had not allowed.",
    next: "It is in the details. Plan the install again, read the plan, and approve it if it is right.",
    action: null,
  },
  other: {
    says: "This step did not finish.",
    next: "The reason is in the details. When it is solved, continue.",
    action: null,
  },
};

const BY_CODE: Readonly<Record<string, StopKind>> = {
  "instance-unreachable": "no-answer",
  "request-timed-out": "no-answer",
  "instance-hibernating": "asleep",
  "activation-state-unknown": "still-working",
  "store-app-install-state-unknown": "still-working",
  "store-app-update-state-unknown": "still-working",
  "component-change-running": "still-working",
  "authentication-failed": "sign-in",
  "pending-delivery-target": "half-delivered",
  "record-changed-on-instance": "changed-there",
};

const isKind = (code: string): code is StopKind => STOP_KINDS.some((kind) => kind === code);

export function stopAdvice(stopped: InstallStepRecord): StopAdvice {
  const code = stopped.code ?? "";
  const coded = Object.hasOwn(BY_CODE, code) ? BY_CODE[code] : undefined;
  const kind = coded ?? (isKind(code) ? code : "other");
  return { kind, ...WORDS[kind] };
}

// A stop whose kind is known where it happens: its code is the kind.
export class InstallStopError extends SnagenticError {
  constructor(kind: StopKind, message: string) {
    super(kind, "precondition", message, WORDS[kind].next);
  }
}

// A problem of a delivery plan, as delivery names it.
interface PlanProblem {
  readonly kind: string;
  readonly cause?: "unfinished-delivery" | "uncommitted-source" | undefined;
}

// What keeps a module's delivery plan from being ready: the reason a person must deal with first.
export function planStop(plan: {
  readonly problems: readonly PlanProblem[];
  readonly gate: { readonly blocking: readonly { readonly ruleId: string }[] };
  // A record is held in someone else's open update set.
  readonly held: boolean;
}): StopKind {
  const caused = (cause: PlanProblem["cause"]) => plan.problems.some((p) => p.cause === cause);
  if (plan.gate.blocking.some((f) => f.ruleId === MISSING_COMPONENT_RULE))
    return "component-missing";
  if (caused("unfinished-delivery")) return "half-delivered";
  if (plan.problems.some((p) => p.kind === "drift")) return "changed-there";
  if (plan.held) return "other-update-set";
  return caused("uncommitted-source") ? "local-changes" : "other";
}

// The stops an install waits out by itself. A component whose outcome was lost only where its
// progress can be read: asking for it again could activate it twice (spec 011, I3 c).
export function passes(stopped: InstallStepRecord): boolean {
  const { kind } = stopAdvice(stopped);
  return (
    kind === "no-answer" ||
    kind === "asleep" ||
    (kind === "still-working" && stopped.progressId !== undefined)
  );
}
