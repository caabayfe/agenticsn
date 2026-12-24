import type { InstallStepRecord } from "./install-plan";

// What a stopped install means for the person who left it running, and what they do (ADR-0079).
// Read from the error's code, or from the reasons snagentic itself writes in a step. What it
// does not know it does not explain: the step's own detail is always shown with it. Pure.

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
  "component-change-running": "still-working",
  "authentication-failed": "sign-in",
  cancelled: "cancelled",
};

const BY_WORDS: readonly (readonly [RegExp, StopKind])[] = [
  [/SN-MNT-012/, "component-missing"],
  [/\bENOSPC\b/, "disk-full"],
  [/unfinished delivery/, "half-delivered"],
  [/changed on the instance since|customized on the instance:/, "changed-there"],
  [/is held in another update set/, "other-update-set"],
  [/Your local changes to the following files|commit the source first/, "local-changes"],
  [/integrate \S+ first/, "not-merged"],
  [/^merge conflicts: /, "merge-conflict"],
  [/row\(s\) not taken/, "rows"],
];

export function stopAdvice(stopped: InstallStepRecord): StopAdvice {
  const coded = Object.hasOwn(BY_CODE, stopped.code ?? "")
    ? BY_CODE[stopped.code ?? ""]
    : undefined;
  const kind = coded ?? BY_WORDS.find(([words]) => words.test(stopped.detail))?.[1] ?? "other";
  return { kind, ...WORDS[kind] };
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
