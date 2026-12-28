import { SnagenticError } from "../../../kernel/errors";

// --sync belongs to the plan (ADR-0071): a confirmed run must find the plan that was approved.
export class InstallSyncConfirmedError extends SnagenticError {
  constructor() {
    super(
      "install-sync-confirmed",
      "usage",
      "--sync cannot go with --confirm: the approved plan holds the mirror it was made from, and a pull would make it another plan",
      "run the install with --sync and without --confirm to plan again, then confirm the new plan's id",
    );
  }
}

// Limits approve a plan nobody has read; an id approves one a person read (ADR-0082): not both.
export class InstallLimitsConfirmedError extends SnagenticError {
  constructor() {
    super(
      "install-limits-confirmed",
      "usage",
      "--allow cannot go with --confirm: a confirmed plan was read and approved, so there is nothing left to allow",
      "confirm the plan's id without --allow",
    );
  }
}

// A resume runs the plan the admin approved: a pack that changed since makes it another plan.
export class InstallResumeChangedError extends SnagenticError {
  constructor(changes: readonly string[]) {
    super(
      "install-resume-changed",
      "precondition",
      `the stopped install cannot resume: since its plan was approved, ${changes.join("; ")}`,
      "the pack changed since the plan was approved: run accelerator install again without --confirm to get a new plan, get it approved, then confirm its id",
    );
  }
}

// A journal an older version wrote does not say which pack it approved, so a resume cannot
// check it still runs the approved plan.
export class InstallResumeUnknownError extends SnagenticError {
  constructor(planId: string) {
    super(
      "install-resume-unknown",
      "precondition",
      `the stopped install ${planId} was journaled by an older snagentic, which did not record the approved pack: it cannot resume safely`,
      "run accelerator install again without --confirm to get a new plan, get it approved, then confirm its id: modules the instance already holds as built are skipped",
    );
  }
}

// A step of a running install stopped: the run records it and writes the report (ADR-0038).
// Caught by the run, never shown on its own.
export class InstallStepStoppedError extends SnagenticError {
  constructor(step: string, detail: string) {
    super(
      "install-step-stopped",
      "precondition",
      `${step}: ${detail}`,
      "fix what the step reports, then run the same command to resume",
    );
  }
}
