import { plannedActions } from "../domain/install-actions";
import type { AffectedCount, PlannedModule } from "../domain/install-plan";
import type { InstallPlanDependencies } from "./install-query";

// The plan's count of the records each data job would change on this instance (ADR-0066, jobs by
// risk, point 3): read-only, one listing per job, only for jobs that run on this kind of instance
// (development always does). Nothing runs to preview it.
export async function plannedAffected(
  deps: InstallPlanDependencies,
  modules: readonly PlannedModule[],
  instance: { readonly kind: string },
  signal: AbortSignal,
): Promise<{ readonly affected?: readonly AffectedCount[] }> {
  const counter = deps.affected;
  if (counter === undefined) return {};
  const counted: AffectedCount[] = [];
  for (const { module, action } of plannedActions(modules)) {
    if (action.type !== "run-job" || action.affects === undefined) continue;
    const runs = instance.kind === "development" || action.on.some((k) => k === instance.kind);
    if (!runs) continue;
    const { count, atLeast } = await counter.count(action.affects, signal);
    counted.push({ module, job: action.job, count, atLeast });
  }
  return counted.length === 0 ? {} : { affected: counted };
}
