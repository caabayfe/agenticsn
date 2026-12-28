import { unitSpec } from "../../authoring/index";
import { type BuiltUnit, isDeletion } from "../../metadata/domain/unit";
import type { ApprovedDeletion } from "../domain/approved-deletions";
import type { PlannedUnit } from "../domain/unit-plan";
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

// A unit an install's step may send: anything but a deletion, or a deletion its plan lists.
function approvedUnit(unit: BuiltUnit, approved: readonly ApprovedDeletion[]): boolean {
  return !isDeletion(unit) || approved.some((a) => names(a, unit));
}

// An install's step pushes the whole workspace's build, which other packs' adds and other
// modules share. Only the deletions its approved install plan lists may go: any other deletion is
// withheld, not sent and not forgotten, so its ledger entry keeps it pending for the install that
// lists it (pdi15, 2026-12-08: the itsm step deleted ai records). Without a list (plan-push) the
// plan the user approves is this one, and every deletion is in it.
export function withinApproved(
  loads: readonly ProjectLoad[],
  approved: readonly ApprovedDeletion[] | undefined,
): { readonly loads: readonly ProjectLoad[]; readonly withheld?: readonly PlannedUnit[] } {
  if (approved === undefined) return { loads };
  const withheld: PlannedUnit[] = [];
  const scoped = loads.map((load) => {
    const held = load.units.filter((unit) => {
      const built = load.built.get(unit.updateName)?.unit;
      return unit.operation === "delete" && (built === undefined || !approvedUnit(built, approved));
    });
    withheld.push(...held);
    const names = new Set(held.map((unit) => unit.updateName));
    return {
      ...load,
      units: load.units.filter((unit) => !names.has(unit.updateName)),
      built: new Map([...load.built].filter(([name]) => !names.has(name))),
    };
  });
  return { loads: scoped, withheld };
}
