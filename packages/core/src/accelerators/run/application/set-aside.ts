import type { InstallPlan, SkippedModule } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import { modulesFinished } from "../../plan/domain/install-requirements";
import { setAsideStep, withoutModules } from "../../plan/domain/left-out";
import { type InstallRunDependencies, recordLeftOut } from "./install-step";

const keyOf = (record: { readonly table: string; readonly sysId: string }) =>
  `${record.table} ${record.sysId}`;

// Under limits nobody read the plan, so a record someone changed on the instance is never written
// over: the modules that change it are set aside, with those that depend on them, and the person
// decides at the end (ADR-0082). Asked before anything is copied into the workspace, where a
// module's files could not be taken back. A module already there is not new: its delivery compares
// each record itself, and stops.
export async function setAsideChanged(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<{ readonly plan: InstallPlan; readonly aside: readonly SkippedModule[] }> {
  if (record.current.limits === undefined) return { plan, aside: [] };
  const present = new Set(await deps.workspace.present(plan.modules.flatMap((m) => m.files)));
  const finished = modulesFinished(
    new Set(record.current.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step)),
  );
  const isNew = (m: InstallPlan["modules"][number]) =>
    !finished.includes(m.id) && !m.files.some((f) => present.has(f));
  // A record a module already there changes was changed by its own delivery.
  const ours = new Set(
    plan.modules.filter((m) => !isNew(m)).flatMap((m) => m.adoptions.map(keyOf)),
  );
  // A restated record keeps what the instance holds: nothing of a person's is lost.
  const atRisk = (m: InstallPlan["modules"][number]) =>
    isNew(m) ? m.adoptions.filter((a) => a.restated !== true && !ours.has(keyOf(a))) : [];
  const asked = plan.modules.flatMap(atRisk);
  if (asked.length === 0) return { plan, aside: [] };
  const changed = new Set((await deps.steps.changedThere(asked, signal)).map(keyOf));
  const reasonOf = (id: string) => {
    const module = plan.modules.find((m) => m.id === id);
    const records = module === undefined ? [] : atRisk(module).filter((a) => changed.has(keyOf(a)));
    if (records.length === 0) return undefined;
    return `someone changed on the instance ${records.map((r) => `${keyOf(r)} (${r.note})`).join("; ")}`;
  };
  const kept = withoutModules(plan, reasonOf, "set aside");
  await recordLeftOut(deps, record, kept.skipped, setAsideStep);
  return { plan: kept.plan, aside: kept.skipped };
}
