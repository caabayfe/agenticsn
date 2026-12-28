import { type BuiltUnit, isDeletion } from "../../metadata/domain/unit";
import { unitDigest } from "../domain/digest";
import { type KeptValue, keptValues } from "../domain/kept-values";
import type { SourceDraft, TransformTarget } from "../ports";

// Units the transform added or changed, and the units of the records asked for. A record saved
// on the instance without a lasting change (set inactive and active again) builds as it did, but
// its version moved: only a new ledger entry tells the plan they agree again (pdi15, 2026-11-20).
export function adoptedUnits(
  draft: Pick<SourceDraft, "before" | "after">,
  targets: readonly TransformTarget[],
): BuiltUnit[] {
  const before = new Map(draft.before.map((unit) => [unit.updateName, unitDigest(unit)]));
  const asked = new Set(targets.map((target) => target.sysId));
  const askedFor = (unit: BuiltUnit) =>
    !isDeletion(unit) && [unit.head, ...unit.children].some((r) => asked.has(r.sysId));
  return draft.after.filter(
    (unit) => before.get(unit.updateName) !== unitDigest(unit) || askedFor(unit),
  );
}

// The values a refresh of `targets` keeps as source holds them (ADR-0063 item 2): only of the
// units it adopts. A property elsewhere in the project builds as it did, and its file is not in
// the draft to keep a value in, so naming it would refuse the refresh (pdi15, 2026-12-11).
export function refreshKept(targets: readonly TransformTarget[]) {
  return (before: readonly BuiltUnit[], after: readonly BuiltUnit[]): KeptValue[] =>
    keptValues(before, adoptedUnits({ before, after }, targets));
}
