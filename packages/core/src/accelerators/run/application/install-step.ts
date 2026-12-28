import { SnagenticError } from "../../../kernel/errors";
import { UnknownOutcomeError } from "../../../plugins/index";
import type { InstallPlanDependencies } from "../../plan/application/plan-install";
import type { Worked } from "../../plan/domain/install-pace";
import type { InstallRecord, InstallStepRecord } from "../../plan/domain/install-plan";
import { UPGRADE_STEP } from "../../plan/domain/install-requirements";
import { InstallStepStoppedError } from "../domain/errors";
import type { InstallJournal, InstallSteps, PlatformActions } from "../ports";

// The step that delivers the modules already installed together, and the update set it uses.
export { UPGRADE_STEP };
export const upgradeLabel = (plan: { readonly pack: string; readonly version: string }) =>
  `${plan.pack} ${plan.version} upgrade`;

// Where a module step stands among the plan's modules: the modules already installed are
// delivered together, as one step covering several places.
export interface InstallPlace {
  readonly first: number;
  readonly last: number;
  readonly total: number;
}

// What an install says as it runs, so the admin sees what it does and how much is left.
export type InstallProgress =
  | {
      readonly kind: "begin";
      readonly planId: string;
      readonly title: string;
      readonly modules: number;
      // Modules an earlier run of the same plan finished: a resumed run skips them.
      readonly finished: number;
      // Plugins and store applications still to activate, install or upgrade.
      readonly components: number;
    }
  | { readonly kind: "start"; readonly step: string; readonly place: InstallPlace | null }
  // A gentle install resting, and one waiting for an instance that stopped answering (ADR-0079).
  | { readonly kind: "rest"; readonly seconds: number }
  | { readonly kind: "waiting"; readonly minutes: number }
  | ({ readonly kind: "end"; readonly place: InstallPlace | null } & InstallStepRecord);

export interface InstallRunDependencies extends InstallPlanDependencies {
  readonly steps: InstallSteps;
  readonly journal: InstallJournal;
  readonly now: () => Date;
  // Milliseconds this computer has been awake, to time the steps by; absent: the clock. A step
  // cut off by a sleeping computer did not work for those hours (ADR-0079).
  readonly elapsed?: () => number;
  readonly progress?: (event: InstallProgress) => void;
  // Lets the instance rest after some work (ADR-0079); absent: the install goes straight on.
  readonly rest?: (after: Worked, signal: AbortSignal) => Promise<void>;
  // Absent: this snagentic cannot perform platform actions, and the install says so (ADR-0066).
  readonly actions?: PlatformActions;
}

// The stable code of what stopped a step. A full disk is the system's own error, with its code.
function codeOf(error: unknown): string | null {
  if (error instanceof SnagenticError) return error.code;
  const full = error instanceof Error && "code" in error && error.code === "ENOSPC";
  return full ? "disk-full" : null;
}

// Runs one step, timed, recorded in the journal as it finishes.
export async function step(
  deps: InstallRunDependencies,
  record: { current: InstallRecord },
  name: string,
  run: () => Promise<{ outcome: "done" | "skipped"; detail: string }>,
  place: InstallPlace | null = null,
): Promise<void> {
  const at = () => deps.elapsed?.() ?? deps.now().getTime();
  const started = at();
  const seconds = () => Math.round((at() - started) / 100) / 10;
  const finish = (finished: InstallStepRecord) => {
    record.current = { ...record.current, steps: [...record.current.steps, finished] };
    deps.progress?.({ kind: "end", place, ...finished });
  };
  deps.progress?.({ kind: "start", step: name, place });
  try {
    const { outcome, detail } = await run();
    finish({ step: name, outcome, detail, seconds: seconds() });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // A lost outcome keeps its progress, for the next run to read before it asks again.
    const lost = error instanceof UnknownOutcomeError ? error.progressId : null;
    const progressId = lost === null ? {} : { progressId: lost };
    const code = codeOf(error);
    finish({
      step: name,
      outcome: "stopped",
      detail,
      seconds: seconds(),
      ...progressId,
      ...(code === null ? {} : { code }),
    });
    // Stops the run where it is, with the reason the report gives.
    throw new InstallStepStoppedError(name, detail);
  } finally {
    await deps.journal.write(record.current);
  }
}

// Each module left out, once in the journal, so the report names it with the reason.
export async function recordLeftOut(
  deps: InstallRunDependencies,
  record: { current: InstallRecord },
  left: readonly { readonly id: string; readonly reason: string }[],
  stepOf: (module: string) => string,
) {
  for (const module of left) {
    const name = stepOf(module.id);
    if (record.current.steps.some((s) => s.step === name)) continue;
    await step(deps, record, name, async () => ({ outcome: "skipped", detail: module.reason }));
  }
}
