import type { Difference } from "../../authoring/domain/compare";
import { knownLoss, type LossId, lossSets } from "../../authoring/domain/losses";
import type { UnitDecision } from "../../authoring/domain/plan-unit";
import type { BuiltUnit } from "../../authoring/domain/unit";
import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import type { GateResult } from "./gate";

// What a plan does with each unit of the workspace's Fluent source (ADR-0033 item 4).

// forget: a ledger entry whose definition left the source, and whose record left the instance or
// is a plugin's own record; push drops the entry and loads nothing.
// restore: such a plugin's record, loaded with its newest shipped version, then forgotten
// (ADR-0061).
export type UnitOperation = "create" | "load" | "delete" | "record" | "forget" | "restore";

export interface PlannedUnit {
  readonly project: string;
  readonly scope: string;
  readonly scopeId: string;
  readonly updateName: string;
  // The built file a load sends, relative to the build output.
  readonly file: string;
  readonly table: string;
  readonly sysId: string;
  readonly name: string;
  readonly operation: UnitOperation;
  // What the load changes: fields of the head (table.field), or a composite's rows (table rows).
  readonly changes: readonly string[];
  // Known SDK losses the load also sets.
  readonly losses: readonly LossId[];
  // What those losses set, as table.field = value (or table rows): shown in every plan.
  readonly alsoSets: readonly string[];
  readonly digest: string;
  // The ledger's instance version, and the instance's now (null for a unit it does not hold).
  readonly ledger: string | null;
  readonly version: string | null;
  // For a deletion: the update name of the record it deletes, whose ledger entry push removes.
  readonly removes: string | null;
  // The load replaces what an unfinished delivery wrote and never verified: the ledger's version
  // is then older than the instance's (ADR-0050, amendment A2).
  readonly replacesUnfinished?: true;
  // Why a removed definition of a shipped record is restored, or only released (ADR-0061).
  readonly reason?: string;
  // A deletion of a record someone changed on the instance since it agreed with source (ADR-0063).
  readonly changedOnInstance?: true;
}

export type UnitProblemKind = "drift" | "not-adopted" | "unsafe" | "removed" | "build";

export interface UnitProblem {
  readonly project: string;
  readonly updateName: string;
  readonly kind: UnitProblemKind;
  readonly reason: string;
  // What snagentic can tell a person to do about it, where the kind alone does not say.
  readonly cause?: "unfinished-delivery" | "uncommitted-source" | undefined;
}

const NAME_FIELDS = ["sys_name", "name", "api_name", "element", "title"];

export function unitName(unit: BuiltUnit): string {
  for (const field of NAME_FIELDS) {
    const value = unit.head.fields[field]?.trim();
    if (value) return value;
  }
  return unit.updateName;
}

// A record unit is named <table>_<sys_id>; units named by their keys (dictionary entries,
// layouts) are not.
const RECORD_UNIT = /^([a-z0-9_]+)_([0-9a-f]{32})$/;

// The table and sys_id of a record unit, or null for a unit named by its keys.
export function recordOf(updateName: string): { table: string; sysId: string } | null {
  const match = RECORD_UNIT.exec(updateName);
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : { table: match[1], sysId: match[2] };
}

// The line that deletes a removed unit's record, by sys_id: deleting by keys gives the deletion
// a sys_id of its own (S16 F3). Null for a unit named by its keys.
export function deletionFor(updateName: string): string | null {
  const match = RECORD_UNIT.exec(updateName);
  return match === null ? null : `Now.del('${match[1]}', '${match[2]}')`;
}

const scopeOf = (unit: BuiltUnit) => unit.head.fields["sys_scope"];

// The differences the source makes, and what the SDK sets beyond it (its known losses).
const authored = (differences: readonly Difference[], scope: string | undefined) =>
  differences.filter((difference) => knownLoss(difference, scope) === null);

export const changesOf = (differences: readonly Difference[]): string[] => [
  ...new Set(
    differences.map((d) => (d.kind === "field" ? `${d.table}.${d.field}` : `${d.table} rows`)),
  ),
];

// A value short enough to read in a line: its first characters, on one line.
const shown = (value: string) => {
  const line = value.replace(/\s+/g, " ").trim();
  return JSON.stringify(line.length > 60 ? `${line.slice(0, 57)}...` : line);
};

// Each difference as the admin reads it: where, what the build loaded, what the instance holds.
export const mismatchesOf = (differences: readonly Difference[]): string[] =>
  differences.map((d) =>
    d.kind === "field"
      ? `${d.table}${d.row === "" ? "" : ` [${d.row}]`}.${d.field}: built ${shown(d.built)}, instance ${shown(d.instance)}`
      : `${d.table} rows: built [${d.built.join(", ")}], instance [${d.instance.join(", ")}]`,
  );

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

// Binds a plan to exactly what it would load, against which instance versions, under which
// gate: any edit, any save on the instance, any finding or waiver gives another id.
export function unitPlanId(
  units: readonly PlannedUnit[],
  gate: GateResult,
  delivery?: {
    readonly instance: string;
    readonly url: string;
    readonly label: string;
    readonly pending: readonly object[];
    readonly recoverPending?: boolean;
  },
): string {
  const material = canonicalJson({
    ...(delivery === undefined
      ? {}
      : {
          delivery: {
            instance: delivery.instance,
            url: delivery.url,
            label: delivery.label,
            pending: delivery.pending.map((entry) => ({ ...entry })),
            ...(delivery.recoverPending ? { recoverPending: true } : {}),
          },
        }),
    // A deletion's update name holds a random sys_id: it is bound by what it deletes.
    units: units.map((u) =>
      [
        u.project,
        u.operation === "delete" ? `${u.table} ${u.removes ?? ""}` : u.updateName,
        u.operation,
        u.digest,
        u.ledger ?? "",
        u.version ?? "",
      ].join(" "),
    ),
    gate: {
      passed: gate.passed,
      blocking: gate.blocking.map((f) => `${f.ruleId} ${f.path}:${f.line ?? ""}`),
      waived: gate.waived.map((f) => `${f.ruleId} ${f.path}:${f.line ?? ""} ${f.approver}`),
    },
  });
  return sha256Hex(material).slice(0, 16);
}
