import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import type { BuiltUnit, Difference, Fields, LossId } from "../../metadata/domain/unit";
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
  // Whose the record is that a removed definition leaves on the instance: ServiceNow's, or data
  // (ADR-0060). Absent where the instance holds none, or another definition still has it.
  readonly released?: "shipped" | "data";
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

// The fields a record's name is read from, the first that has a value.
export const NAME_FIELDS = ["sys_name", "name", "api_name", "element", "title"];

export function recordName(fields: Fields, updateName: string): string {
  for (const field of NAME_FIELDS) {
    const value = fields[field]?.trim();
    if (value) return value;
  }
  return updateName;
}

export const unitName = (unit: BuiltUnit): string => recordName(unit.head.fields, unit.updateName);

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
