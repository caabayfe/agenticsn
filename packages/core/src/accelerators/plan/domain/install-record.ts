import type { AgreedLimits, InstallRequest } from "./install-request";
import type { PlannedRemovals } from "./planned-changes";

// What an install in progress keeps, from its approval to its report. Pure.

// One step of an install, as the journal and the report record it.
export interface InstallStepRecord {
  readonly step: string;
  readonly outcome: "done" | "skipped" | "stopped";
  readonly detail: string;
  readonly seconds: number;
  // A component change whose outcome the run lost: the instance's progress for it, read by the
  // next run before it asks for anything (spec 011, I3 c).
  readonly progressId?: string;
  // The stable code of the error that stopped it, when it has one: what the stop means is read
  // from it (ADR-0079).
  readonly code?: string;
}

// An install in progress, kept until it finishes so a re-run with the same plan id resumes it.
export interface InstallRecord {
  readonly planId: string;
  readonly startedAt: string;
  readonly steps: readonly InstallStepRecord[];
  // InstallPlan.apps as approved: a resumed run's own plan already counts the new applications.
  readonly apps?: readonly string[];
  // What identifies the approved plan apart from the instance: a resume refuses when it changed.
  // Absent from journals written by 2.19 and earlier (spec 014, F7).
  readonly approved?: InstallApproval;
  // What the first run was asked; absent from journals written by 2.36 and earlier (ADR-0071).
  readonly request?: InstallRequest;
  // What approved the plan when no person read it (ADR-0082); absent: a person confirmed its id.
  readonly limits?: AgreedLimits;
}

// The approved plan's pack, version and modules, and a hash of its instance-independent content.
export interface InstallApproval {
  readonly pack: string;
  readonly version: string;
  readonly modules: readonly string[];
  readonly content: string;
  // The updates approved, as updateKey names them: a resumed run makes no other (ADR-0088).
  readonly updates?: readonly string[];
  // What was approved for the records the version no longer has; absent when none (ADR-0095). Every
  // step works with these, in a resumed run too: the plan that run makes lists what it still finds,
  // and a record it missed would stay as it was with nothing said.
  readonly removals?: PlannedRemovals;
}
