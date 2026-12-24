import { InstallSyncConfirmedError } from "../domain/errors";
import type { InstallRunDependencies } from "./install-step";

const STEP = "pull and integrate before planning";

// --sync (ADR-0071): the plan is made from the instance as it is now, so a person need not know
// to pull first. It belongs to the plan: a confirmed run must find the plan the admin approved,
// whose id holds the mirror it was made from. Not a journaled step: a plan runs nothing.
export async function syncBeforePlan(
  deps: Pick<InstallRunDependencies, "steps" | "schema" | "now" | "progress">,
  query: { readonly sync?: boolean; readonly confirm?: string; readonly signal: AbortSignal },
): Promise<void> {
  if (query.sync !== true) return;
  if (query.confirm !== undefined) throw new InstallSyncConfirmedError();
  const started = deps.now().getTime();
  deps.progress?.({ kind: "start", step: STEP, place: null });
  await deps.steps.refresh(query.signal);
  // The pull brought tables in: what the plan asks the schema is read again.
  deps.schema.refresh();
  deps.progress?.({
    kind: "end",
    place: null,
    step: STEP,
    outcome: "done",
    detail: "the plan reads the instance as it is now",
    seconds: Math.round((deps.now().getTime() - started) / 100) / 10,
  });
}
