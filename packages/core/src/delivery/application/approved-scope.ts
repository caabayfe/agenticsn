import { unitSpec } from "../../authoring/index";
import type { BuiltUnit } from "../../metadata/domain/unit";
import type { ApprovedDeletion, ApprovedRemovals } from "../domain/approved-deletions";
import type { PlannedUnit, UnitProblem } from "../domain/unit-plan";
import { changedReason } from "./delete-removed";
import type { ProjectLoad } from "./plan-project";

// Whether the approved deletion names this built deletion. Keys compare on the fields the
// platform coalesces the table on, those both sides state; at least one must. A table whose
// fields snagentic does not know compares on every key the plan lists.
function names(approved: ApprovedDeletion, unit: BuiltUnit): boolean {
  const { table, sysId, fields } = unit.head;
  if (approved.table !== table) return false;
  if ("sysId" in approved) return approved.sysId === sysId;
  const { keys } = approved;
  const coalesce = unitSpec(table).coalesce;
  const compared =
    coalesce?.filter((field) => keys[field] !== undefined && fields[field] !== undefined) ??
    Object.keys(keys);
  return compared.length > 0 && compared.every((field) => keys[field] === fields[field]);
}

// A deletion an install's step may send: the approved one that names it, in the version the plan
// saw; "changed" when somebody changed the record since. Null when the plan does not list it.
function approval(
  unit: PlannedUnit,
  built: BuiltUnit | undefined,
  approved: readonly ApprovedDeletion[],
): "approved" | "changed" | null {
  if (built === undefined) return null;
  const listed = approved.filter((a) => names(a, built));
  if (listed.length === 0) return null;
  const agrees = ({ version }: ApprovedDeletion) =>
    version === undefined || version === unit.version;
  return listed.some(agrees) ? "approved" : "changed";
}

// What the approved plan says of a unit whose definition is gone: null for any other unit, which
// the list does not limit.
function answerFor(
  unit: PlannedUnit,
  load: ProjectLoad,
  approved: ApprovedRemovals,
): "approved" | "changed" | "unlisted" | null {
  if (unit.operation === "delete") {
    return approval(unit, load.built.get(unit.updateName)?.unit, approved.deletions) ?? "unlisted";
  }
  if (unit.released === undefined) return null;
  return approved.released.includes(unit.updateName) ? "approved" : "unlisted";
}

const changedSincePlan = (unit: PlannedUnit): UnitProblem => ({
  project: unit.project,
  updateName: unit.updateName,
  kind: "drift",
  reason: changedReason(unit.name, "the install plan was made"),
});

// An install's step pushes the whole workspace's build, which other packs' adds and other
// modules share. Of the records the build no longer has, only those its approved install plan
// lists may be deleted, given back to ServiceNow or forgotten. Any other is withheld: its ledger
// entry keeps it pending for the install that lists it (pdi15, 2026-12-08: the itsm step deleted
// ai records), or for the later step whose module the record moved to. Without a list (plan-push)
// the plan the user approves is this one, and every removal is in it.
export function withinApproved(
  loads: readonly ProjectLoad[],
  approved: ApprovedRemovals | undefined,
): {
  readonly loads: readonly ProjectLoad[];
  readonly withheld?: readonly PlannedUnit[];
  readonly problems: readonly UnitProblem[];
} {
  if (approved === undefined) return { loads, problems: [] };
  const withheld: PlannedUnit[] = [];
  const problems: UnitProblem[] = [];
  const scoped = loads.map((load) => {
    const answers = new Map(load.units.map((u) => [u.updateName, answerFor(u, load, approved)]));
    const held = load.units.filter((u) =>
      ["changed", "unlisted"].includes(answers.get(u.updateName) ?? ""),
    );
    withheld.push(...held.filter((u) => answers.get(u.updateName) === "unlisted"));
    problems.push(
      ...held.filter((u) => answers.get(u.updateName) === "changed").map(changedSincePlan),
    );
    const names = new Set(held.map((unit) => unit.updateName));
    return {
      ...load,
      units: load.units.filter((unit) => !names.has(unit.updateName)),
      built: new Map([...load.built].filter(([name]) => !names.has(name))),
    };
  });
  return { loads: scoped, withheld, problems };
}
