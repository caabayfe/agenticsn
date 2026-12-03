import { readUnits } from "../../authoring/application/read-units";
import { compareUnit } from "../../authoring/domain/compare";
import type { LedgerEntry } from "../../authoring/domain/ledger";
import type { BuiltUnit, InstanceCopy } from "../../authoring/domain/unit";
import { unitSpec } from "../../authoring/domain/unit-specs";
import { agreedEntry } from "../../authoring/index";
import { mismatchesOf, type PlannedUnit } from "../domain/unit-plan";
import type { ProjectLoad } from "./plan-units";
import type { InstanceSession } from "./push-steps";

// What the instance holds after the load, unit by unit, and the ledger it makes.
export async function readBack(
  session: InstanceSession,
  load: ProjectLoad,
  units: readonly PlannedUnit[],
) {
  const built = units.flatMap((u) => load.built.get(u.updateName)?.unit ?? []);
  const copies = await readUnits(session.reader, built, session.signal);
  const ledger = new Map<string, LedgerEntry | undefined>();
  const applied = new Map<string, boolean>();
  // Why each unit not applied reads back otherwise.
  const mismatches = new Map<string, readonly string[]>();
  for (const unit of units) {
    const copy = copies.get(unit.updateName) ?? null;
    const builtUnit = load.built.get(unit.updateName)?.unit;
    if (unit.operation === "forget") {
      applied.set(unit.updateName, true);
      ledger.set(unit.updateName, undefined);
      continue;
    }
    if (unit.operation === "delete" || builtUnit?.head.action === "DELETE") {
      applied.set(unit.updateName, copy === null);
      if (copy === null && unit.removes !== null) ledger.set(unit.removes, undefined);
      continue;
    }
    const differences = mismatchesAfterLoad(builtUnit, copy);
    const same = differences.length === 0;
    applied.set(unit.updateName, same);
    if (!same) mismatches.set(unit.updateName, differences);
    settleLedger(ledger, unit, copy, same);
  }
  return { ledger, applied, copies, mismatches };
}

// A loaded unit's ledger entry after the read-back. A restored shipped record is released once it
// holds its shipped version (ADR-0061).
function settleLedger(
  ledger: Map<string, LedgerEntry | undefined>,
  unit: PlannedUnit,
  copy: InstanceCopy | null,
  same: boolean,
): void {
  if (unit.operation === "restore") {
    if (same) ledger.set(unit.updateName, undefined);
    return;
  }
  const entry = loadedEntry(unit, copy, same);
  if (entry !== null) ledger.set(unit.updateName, entry);
}

// A loaded unit's new ledger entry, or null to keep the one it has.
function loadedEntry(
  unit: PlannedUnit,
  copy: InstanceCopy | null,
  same: boolean,
): LedgerEntry | null {
  if (copy === null) return null;
  if (same) return agreedEntry(unit.table, unit.digest, copy, unit.losses);
  return null;
}

// What keeps the instance's copy from agreeing with the build: nothing when it agrees.
function mismatchesAfterLoad(unit: BuiltUnit | undefined, copy: InstanceCopy | null): string[] {
  if (copy === null) return ["not on the instance after the load"];
  if (unit === undefined) return ["not in the build"];
  return unitSpec(unit.head.table).comparable
    ? mismatchesOf(compareUnit(unit, copy))
    : ["compiled definition requires verified capture"];
}
