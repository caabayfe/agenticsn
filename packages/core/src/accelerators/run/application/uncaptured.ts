import { unitSpec } from "../../../authoring/index";

// A pushed unit, as the install reads the push's outcome.
export interface PushedCapture {
  readonly updateName: string;
  readonly table: string;
  readonly captured: boolean;
  readonly applied: boolean;
  readonly refused: string | null;
}

// The update names an install reports as not in the update set: loads the update set did not
// record as built, except the platform's refusals, which their reasons explain, and flows and
// actions not applied, whose mismatch line already says whether their capture is absent or
// differs from the build (pdi15, 2026-12-08).
export function uncapturedNames(units: readonly PushedCapture[]): string[] {
  return units
    .filter(
      (unit) =>
        !unit.captured &&
        unit.refused === null &&
        (unit.applied || unitSpec(unit.table).comparable),
    )
    .map((unit) => unit.updateName);
}
