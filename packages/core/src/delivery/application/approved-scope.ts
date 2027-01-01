import { unitSpec } from "../../authoring/index";
import type { BuiltUnit } from "../../metadata/domain/unit";
import type { ApprovedDeletion } from "../domain/approved-deletions";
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

// An install's step pushes the whole workspace's build, which other packs' adds and other
// modules share. Only the deletions its approved install plan lists may go: any other deletion is
// withheld, not sent and not forgotten, so its ledger entry keeps it pending for the install that
// lists it (pdi15, 2026-12-08: the itsm step deleted ai records). Without a list (plan-push) the
// plan the user approves is this one, and every deletion is in it.
export function withinApproved(
  loads: readonly ProjectLoad[],
  approved: readonly ApprovedDeletion[] | undefined,
): {
  readonly loads: readonly ProjectLoad[];
  readonly withheld?: readonly PlannedUnit[];
  readonly problems: readonly UnitProblem[];
} {
  if (approved === undefined) return { loads, problems: [] };
  const withheld: PlannedUnit[] = [];
  const problems: UnitProblem[] = [];
  const scoped = loads.map((load) => {
    const held: PlannedUnit[] = [];
    for (const unit of load.units.filter((u) => u.operation === "delete")) {
      const answer = approval(unit, load.built.get(unit.updateName)?.unit, approved);
      if (answer === "approved") continue;
      held.push(unit);
      if (answer === null) withheld.push(unit);
      else {
        const reason = changedReason(unit.name, "the install plan was made");
        problems.push({
          project: unit.project,
          updateName: unit.updateName,
          kind: "drift",
          reason,
        });
      }
    }
    const names = new Set(held.map((unit) => unit.updateName));
    return {
      ...load,
      units: load.units.filter((unit) => !names.has(unit.updateName)),
      built: new Map([...load.built].filter(([name]) => !names.has(name))),
    };
  });
  return { loads: scoped, withheld, problems };
}
