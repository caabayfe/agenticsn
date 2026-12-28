import type { Adoption } from "../../add/domain/materialize";
import type { EnsureFact } from "../../layouts/domain/ensure";
import { deliveredDetail } from "../../plan/domain/earlier-sets";
import type { PlannedDeletion } from "../../plan/domain/module-deletions";
import { InstallStopError } from "../domain/install-stop";
import type { FormDelivery } from "./ensure-forms";
import { ensureLayouts } from "./ensure-layouts";
import { foreignSource } from "./foreign-source";
import type { InstallRunDependencies } from "./install-step";

// A module's out-of-box records become this branch's only where the client never changed them:
// otherwise the module stops for the admin's review, before anything of it is pushed.
async function takeOver(
  deps: InstallRunDependencies,
  adoptions: readonly Adoption[],
  signal: AbortSignal,
) {
  if (adoptions.length === 0) return;
  const result = await deps.steps.takeOver(adoptions, signal);
  // A record the module may create is pushed from its source where the instance lacks it.
  const created = new Set(
    adoptions.filter((a) => a.whenAbsent === "create").map((a) => `${a.table} ${a.sysId}`),
  );
  const refused = [
    ...result.customized.map((r) => `customized on the instance: ${r}`),
    ...result.absent.filter((r) => !created.has(r)).map((r) => `not on the instance: ${r}`),
  ];
  if (refused.length > 0) {
    const kind = result.customized.length > 0 ? "changed-there" : "other";
    const review = "(review it, then resume or drop it from the module)";
    throw new InstallStopError(kind, `${refused.join("; ")} ${review}`);
  }
}

// Why a module's push did not arrive whole: the platform's reasons first, with their actions,
// then what is left unexplained.
function undelivered(pushed: Awaited<ReturnType<InstallRunDependencies["steps"]["push"]>>) {
  const refused = pushed.refused.map(
    (g) =>
      `the instance refused ${g.records.length} ${g.table} record(s) (${g.reason}): ${g.action}`,
  );
  const explained = pushed.refused.reduce((n, g) => n + g.records.length, 0);
  const captured = pushed.notCaptured - explained;
  const applied = pushed.notApplied - explained;
  const names =
    pushed.uncaptured.length > 0
      ? [`not in the update set under these names: ${pushed.uncaptured.join(", ")}`]
      : [];
  const rest =
    captured + applied > 0
      ? [
          `${captured} not captured, ${applied} not applied as built`,
          ...names,
          ...pushed.mismatched,
        ]
      : [];
  return [...refused, ...rest].join("; ");
}

// Delivers modules already added (`ids`, cumulative) into the update sets named by `label`.
export async function deliverAs(
  deps: InstallRunDependencies,
  ids: readonly string[],
  changes: {
    readonly pack: string;
    // Limits approved the plan: nobody read what it deletes (ADR-0082).
    readonly unread: boolean;
    // The instance installed on: where the packs' records of form sections are.
    readonly instance: string;
    readonly adoptions: readonly Adoption[];
    readonly ensures: readonly EnsureFact[];
    readonly forms: FormDelivery;
    // The records the approved plan lists for the step's modules: the only ones it may delete.
    readonly deletions: readonly PlannedDeletion[];
    // Every file the approved plan's modules write: the pack's own pending source.
    readonly files: readonly string[];
  },
  labels: { readonly label: string; readonly own: readonly string[] },
  signal: AbortSignal,
): Promise<{ outcome: "done" | "skipped"; detail: string }> {
  const { label, own } = labels;
  const foreign = await foreignSource(deps, changes);
  if (foreign !== null) throw new Error(foreign);
  const added = await deps.steps.add(ids, signal);
  if (added.conflicts.length > 0) {
    throw new InstallStopError("merge-conflict", `merge conflicts: ${added.conflicts.join(", ")}`);
  }
  // The generated layout files first, so their records get keys with the module's (SN-MNT-010).
  const layouts = await ensureLayouts(deps, changes.pack, changes.ensures, changes.forms, signal);
  await deps.steps.keys([...added.copied, ...layouts.written], signal);
  await takeOver(deps, [...changes.adoptions, ...layouts.adoptions], signal);
  const planned = await deps.steps.planPush(label, signal, own, {
    deletions: changes.deletions,
    recheckUnits: layouts.recheckUnits,
  });
  if (planned.units === 0 && planned.problems.length === 0) {
    return {
      outcome: "skipped",
      detail: `${notes(planned)}nothing to deliver: its source is as this workspace last delivered it`,
    };
  }
  if (!planned.ready) {
    throw new InstallStopError(planned.stop, `plan not ready: ${planned.problems.join("; ")}`);
  }
  if (changes.unread && planned.changedDeletions.length > 0) {
    const records = planned.changedDeletions.join(", ");
    throw new InstallStopError("changed-there", `would delete what someone changed: ${records}`);
  }
  const pushed = await deps.steps.push(planned.planId, label, signal);
  if (pushed.notApplied + pushed.notCaptured > 0) throw new Error(undelivered(pushed));
  return {
    outcome: "done",
    detail: `${notes(planned)}${deliveredDetail(pushed.units, pushed.updateSets)}`,
  };
}

// What the report says before the update sets, which a resumed install reads back from the
// detail's end: deletions that lost a change (ADR-0063), and those left to another install.
function notes(planned: {
  readonly changedDeletions: readonly string[];
  readonly withheld: readonly string[];
}): string {
  const line = (label: string, records: readonly string[]) =>
    records.length === 0 ? "" : `${label}: ${records.join(", ")}; `;
  return (
    line(
      "deleted although changed on the instance since it last agreed with source",
      planned.changedDeletions,
    ) +
    line(
      "not deleted, as the approved plan does not list them (left for the install that does)",
      planned.withheld,
    )
  );
}
