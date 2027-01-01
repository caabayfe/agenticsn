import { ensureFilePath } from "../../layouts/domain/ensure";
import { formRecordPath } from "../../layouts/domain/ensure-form-record";
import type { InstallPlan, PlannedModule } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import { modulesBefore } from "../../plan/domain/install-requirements";
import { deliverAs } from "./deliver-module";
import { type InstallRunDependencies, step, UPGRADE_STEP, upgradeLabel } from "./install-step";

// The modules the working branch already holds: re-installing them is an upgrade. Any of its
// files counts: a module that gained files since is still installed, with stale ones. A resumed
// run keeps to what its journal says was there: the workspace now holds this install's files too.
async function installedBefore(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: InstallRecord,
) {
  const known = modulesBefore(record.steps);
  if (known !== null) return plan.modules.filter((m) => known.includes(m.id));
  const present = new Set(await deps.workspace.present(plan.modules.flatMap((m) => m.files)));
  return plan.modules.filter((m) => m.files.some((f) => present.has(f)));
}

// What a step delivers for its modules, and what the approved plan lets every step do with the
// records the version no longer has.
const stepChanges = (plan: InstallPlan, modules: readonly PlannedModule[]) => ({
  pack: plan.pack,
  instance: plan.instance.name,
  adoptions: modules.flatMap((m) => m.adoptions),
  ensures: modules.flatMap((m) => m.ensures),
  forms: {
    modules: [...modules.map((m) => m.id), ...plan.dropped.modules.map((m) => m.id)],
    record: formRecordPath(plan.instance.name, plan.pack),
  },
  removals: {
    deletions: (plan.changes?.deletions ?? []).map((d) => d.approved),
    released: plan.changes?.released ?? [],
  },
  dropped: plan.dropped.removed.map((file) => file.path),
  files: [
    ...plan.modules.flatMap((m) => [...m.files, ensureFilePath(m.id)]),
    ...plan.dropped.modules.map((m) => ensureFilePath(m.id)),
  ],
});

// Each new module goes into its own update set, in dependency order. Modules already in the
// workspace (a re-install or an upgrade) are refreshed and delivered first, together, under one
// upgrade update set: a module's plan builds the whole workspace, so planning them one by one
// would put one module's changes in another's update set.
export async function deliver(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
) {
  // A resumed run skips the steps it finished: their update sets are done.
  const finished = new Set(
    record.current.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step),
  );
  const before = await installedBefore(deps, plan, record.current);
  const done = before.map((m) => m.id);
  const upgradeSet = upgradeLabel(plan);
  // Every update set this install names, in this run or an earlier one.
  const own = [...plan.modules.map((m) => m.label), upgradeSet];
  const upgrade = `${UPGRADE_STEP}${done.join(", ")}`;
  if (before.length > 0 && !finished.has(upgrade)) {
    const changes = stepChanges(plan, before);
    const place = { first: 1, last: before.length, total: plan.modules.length };
    await step(
      deps,
      record,
      upgrade,
      () => deliverAs(deps, done, changes, { label: upgradeSet, own }, signal),
      place,
    );
  }
  let worked = false;
  for (const module of plan.modules.filter((m) => !done.includes(m.id))) {
    done.push(module.id);
    if (finished.has(`module ${module.id}`)) continue;
    if (worked) await deps.rest?.("module", signal);
    worked = true;
    // Every module up to this one: a later add never drops an earlier module's files.
    const ids = [...done];
    const changes = stepChanges(plan, [module]);
    const place = { first: ids.length, last: ids.length, total: plan.modules.length };
    await step(
      deps,
      record,
      `module ${module.id}`,
      () => deliverAs(deps, ids, changes, { label: module.label, own }, signal),
      place,
    );
  }
}
