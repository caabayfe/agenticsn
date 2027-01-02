import { canonicalJson } from "../../../kernel/canonical-json";
import type { BuiltUnit } from "../../../metadata/domain/unit";
import type { Adoption } from "../../add/domain/materialize";
import type { ListColumnFact, ListColumnStatus } from "../../layouts/domain/ensure-column";

// What the version a plan installs changes on the instance, from a build of it (ADR-0095). Pure.

// Ours, by what they are for: those that do the work, those that only load the client's lists, and
// the tests, which no client promotes.
export interface RecordCounts {
  readonly work: number;
  readonly lists: number;
  readonly tests: number;
}

// What the modules put on forms and lists they do not own: how many fields and related lists are
// not there yet, and how each column they swap in a list stands on the instance. A swap an earlier
// version made and this one drops is put back.
export interface OnForms {
  readonly fields: number;
  readonly lists: number;
  readonly columns: readonly {
    readonly fact: ListColumnFact;
    readonly status: ListColumnStatus | "put-back";
  }[];
}

// A record of ServiceNow's the version changes, and why.
interface TheirRecord {
  readonly module: string;
  readonly table: string;
  readonly sysId: string;
  readonly name: string;
  // The version switches it off.
  readonly off: boolean;
  // An earlier install left it as this version has it.
  readonly already: boolean;
  readonly note: string;
}

// What an install's step may delete: this record, in the version the plan saw, or, for one the
// platform names by its keys, the record with these.
type ApprovedRecord = { readonly table: string; readonly version?: string } & (
  | { readonly sysId: string }
  | { readonly keys: Readonly<Record<string, string>> }
);

// What an install's step may do with the records its version no longer has: delete these, and
// stop holding those, by their update names.
export interface PlannedRemovals {
  readonly deletions: readonly ApprovedRecord[];
  readonly released: readonly string[];
}

// A record of ours that goes.
export interface PlannedDeletion {
  readonly table: string;
  readonly name: string;
  // For a field: the table it is on, and its name there. A table has one of its own, with none.
  readonly column?: { readonly table: string; readonly field: string };
  readonly approved: ApprovedRecord;
}

// A record of ServiceNow's the version no longer changes: back to ServiceNow's newest version, or
// left as it is where there is none to put back.
export interface ReturnedRecord {
  readonly table: string;
  readonly name: string;
  readonly restored: boolean;
}

export interface PlannedChanges {
  // Not on the instance yet.
  readonly added: RecordCounts;
  // There already, and built otherwise by this version.
  readonly updated: RecordCounts;
  readonly theirs: readonly TheirRecord[];
  readonly onForms: OnForms;
  readonly deletions: readonly PlannedDeletion[];
  readonly returned: readonly ReturnedRecord[];
  // The update names of every record it stops holding and leaves there: those, and data.
  readonly released: readonly string[];
  // The settings of ours it brings with no value: nothing uses them until someone gives one.
  readonly unset: readonly string[];
}

export interface BuiltRecord {
  readonly unit: BuiltUnit;
  readonly name: string;
  readonly change: "new" | "changed" | "same";
}

const LOADING: ReadonlySet<string> = new Set([
  "sys_data_source",
  "sys_transform_map",
  "sys_transform_entry",
  "sys_transform_script",
]);

// The tables rows land in before a transform map reads them: a data source or a map names each.
function importTables(units: readonly BuiltUnit[]): ReadonlySet<string> {
  const named = units.flatMap(({ head }) => {
    if (head.table === "sys_data_source") return [head.fields["import_set_table_name"] ?? ""];
    return head.table === "sys_transform_map" ? [head.fields["source_table"] ?? ""] : [];
  });
  return new Set(named.filter(Boolean));
}

// Whether a record only loads the client's lists: a data source, a map, or part of an import
// table, which its table, fields, labels and access rules name.
function loadsLists(units: readonly BuiltUnit[]): (unit: BuiltUnit) => boolean {
  const tables = importTables(units);
  const named = (name: string | undefined) => tables.has((name ?? "").split(".")[0] ?? "");
  const rules = new Set(
    units
      .filter(({ head }) => head.table === "sys_security_acl" && named(head.fields["name"]))
      .map(({ head }) => head.sysId),
  );
  return ({ head }) =>
    LOADING.has(head.table) ||
    (["sys_db_object", "sys_dictionary", "sys_documentation"].includes(head.table) &&
      named(head.fields["name"])) ||
    (head.table === "sys_security_acl" && rules.has(head.sysId)) ||
    (head.table === "sys_security_acl_role" && rules.has(head.fields["sys_security_acl"] ?? ""));
}

const isTest = ({ head }: BuiltUnit) => head.table.startsWith("sys_atf_");

const keyOf = (table: string, sysId: string) => `${table} ${sysId}`;

export function plannedChanges(
  version: {
    readonly built: readonly BuiltRecord[];
    readonly deletions: readonly PlannedDeletion[];
    readonly returned: readonly ReturnedRecord[];
    readonly released: readonly string[];
  },
  adoptions: readonly Adoption[],
  onForms: OnForms = { fields: 0, lists: 0, columns: [] },
): PlannedChanges {
  const units = version.built.map((b) => b.unit);
  const byKey = new Map(version.built.map((b) => [keyOf(b.unit.head.table, b.unit.head.sysId), b]));
  const theirs = new Map(adoptions.map((a) => [keyOf(a.table, a.sysId), a]));
  const ours = version.built.filter(
    ({ unit }) => !theirs.has(keyOf(unit.head.table, unit.head.sysId)),
  );
  const lists = loadsLists(units);
  const counted = (change: BuiltRecord["change"]): RecordCounts => {
    const of = ours.filter((b) => b.change === change).map((b) => b.unit);
    const tests = of.filter(isTest).length;
    const loading = of.filter(lists).length;
    return { work: of.length - tests - loading, lists: loading, tests };
  };
  return {
    added: counted("new"),
    updated: counted("changed"),
    theirs: [...theirs].map(([key, a]) => {
      const record = byKey.get(key);
      return {
        module: a.capability,
        table: a.table,
        sysId: a.sysId,
        name: record?.name ?? a.sysId,
        off: record?.unit.head.fields["active"] === "false",
        already: record?.change === "same",
        note: a.note,
      };
    }),
    onForms,
    deletions: version.deletions,
    returned: version.returned,
    released: version.released,
    unset: ours
      .filter(({ unit, change }) => change === "new" && unit.head.table === "sys_properties")
      .filter(({ unit }) => (unit.head.fields["value"] ?? "").trim() === "")
      .map(({ unit }) => unit.head.fields["name"] ?? "")
      .filter(Boolean),
  };
}

// What a plan does with the records its version no longer has: what approving it approves.
export const removalsOf = (changes: PlannedChanges | null): PlannedRemovals => ({
  deletions: (changes?.deletions ?? []).map((d) => d.approved),
  released: changes?.released ?? [],
});

// The same as its id holds it, and as two approvals are compared:
// each deletion by the record and, where it was read, its version then; each record it gives up by
// its name. In a fixed order.
export const removalKeys = ({ deletions, released }: PlannedRemovals): string[] =>
  [
    ...deletions.map((a) =>
      [a.table, "sysId" in a ? a.sysId : canonicalJson({ ...a.keys }), a.version ?? ""].join(" "),
    ),
    ...released.map((name) => `leave ${name}`),
  ].sort();
