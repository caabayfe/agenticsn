import { knownLoss, lossSets, type UnitDecision } from "../../authoring/index";
import type { BuiltUnit, Difference } from "../../metadata/domain/unit";
import {
  changesOf,
  type PlannedUnit,
  type UnitProblem,
  type UnitProblemKind,
  unitName,
} from "../domain/unit-plan";

// Authoring decides what a unit needs; this says it in the plan's own words.

const scopeOf = (unit: BuiltUnit) => unit.head.fields["sys_scope"];

// The differences the source makes, and what the SDK sets beyond it (its known losses).
const authored = (differences: readonly Difference[], scope: string | undefined) =>
  differences.filter((difference) => knownLoss(difference, scope) === null);

const REASONS: Readonly<Record<"drift" | "not-adopted", string>> = {
  drift:
    "changed on the instance since it last agreed with source: run snagentic adopt --refresh, then plan again",
  "not-adopted":
    "the instance holds it and this branch never adopted it: run snagentic adopt first, so source starts from the instance's copy",
};

// A decision as a plan entry, or as the problem that keeps the plan from being ready.
export function plannedOrProblem(
  decision: UnitDecision,
  unit: BuiltUnit,
  context: Omit<
    PlannedUnit,
    | "updateName"
    | "file"
    | "table"
    | "sysId"
    | "name"
    | "operation"
    | "changes"
    | "losses"
    | "alsoSets"
    | "replacesUnfinished"
    | "changedOnInstance"
  >,
): PlannedUnit | UnitProblem | null {
  const problem = (kind: UnitProblemKind, reason: string): UnitProblem => ({
    project: context.project,
    updateName: unit.updateName,
    kind,
    reason,
  });
  if (decision.kind === "none") return null;
  if (decision.kind === "drift" || decision.kind === "not-adopted") {
    return problem(decision.kind, REASONS[decision.kind]);
  }
  if (decision.kind === "unsafe") {
    const { cause } = decision;
    return { ...problem("unsafe", decision.reason), ...(cause === undefined ? {} : { cause }) };
  }
  return {
    ...context,
    updateName: unit.updateName,
    file: unit.file,
    table: unit.head.table,
    sysId: unit.head.sysId,
    name: unitName(unit),
    operation: decision.kind,
    changes:
      decision.kind === "load" ? changesOf(authored(decision.differences, scopeOf(unit))) : [],
    losses: decision.kind === "load" ? decision.losses : [],
    alsoSets: decision.kind === "load" ? lossSets(decision.differences, scopeOf(unit)) : [],
    ...(decision.kind === "load" && decision.replacesUnfinished
      ? { replacesUnfinished: true }
      : {}),
    ...(decision.kind === "delete" && decision.changedOnInstance
      ? { changedOnInstance: true }
      : {}),
  };
}
