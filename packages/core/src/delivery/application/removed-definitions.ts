import type { LedgerEntry } from "../../authoring/domain/ledger";
import { carriedNames, namedLists } from "../../authoring/domain/renamed-units";
import type { BuiltUnit } from "../../authoring/domain/unit";
import { keyedTableOf } from "../../authoring/domain/unit-specs";
import type { SourceProject } from "../../authoring/ports";
import type { InstanceReader } from "../../connection/ports";
import { TableName } from "../../kernel/table-name";
import { deletionFor, type PlannedUnit, recordOf, type UnitProblem } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";
import { releasedShipped, SHIPPED_SOURCES } from "./restore-shipped";
import { unscopedOf } from "./unscoped-changes";

// Definitions the ledger holds that the build no longer makes, with no Now.del for them
// (ADR-0031 item 7): a configuration project never deletes, so a record still on the instance
// would silently stay, and the plan refuses. A record gone from the instance too (a plugin
// activation can remove one without a trace) is forgotten: push drops its ledger entry and loads
// nothing (ADR-0033 as amended, 2026-10-22). So is a record a plugin ships, which the source
// stopped restating: deleting it would remove the platform's own record, so the branch releases
// it and the instance keeps it as it is (ADR-0038 section 8, amended 2026-10-25). A project in
// a plugin's scope shares that scope's package with the plugin's own records, so there a record
// counts as shipped when one of its versions came with a store app, a plugin or an upgrade.
// A record of a table with no application scope is data: the platform refuses to delete it
// through a load, so the branch releases it too and it stays as data (ADR-0060). A released
// shipped record of another table gets its newest shipped version back when the instance still
// holds what the branch wrote (ADR-0061).

type Held = "absent" | "shipped" | "own" | "unknown";

// How the instance finds a removed unit's record: by sys_id, or, for a unit named by its keys
// (a dictionary entry, a label), by the update name the platform stores on every record.
// A wiped PDI holds neither (pdi3, 2026-11-02).
interface Lookup {
  readonly table: string;
  readonly sysId: string;
  readonly query: string;
}

function lookupOf(updateName: string): Lookup | null {
  const record = recordOf(updateName);
  if (record !== null) return { ...record, query: `sys_id=${record.sysId}` };
  const table = keyedTableOf(updateName);
  return table === null ? null : { table, sysId: "", query: `sys_update_name=${updateName}` };
}

// Whether the instance holds the record, and whose it is: a plugin's package, or this project's
// (its scope, or global for a project in the global scope).
async function held(
  reader: InstanceReader,
  project: SourceProject,
  record: Lookup,
  updateName: string,
  signal: AbortSignal,
): Promise<Held> {
  const rows = await reader
    .query(
      {
        table: TableName.parse(record.table),
        query: record.query,
        fields: ["sys_id", "sys_package"],
        limit: 1,
      },
      signal,
    )
    // An unreadable table proves nothing: the definition stays a problem.
    .catch(() => null);
  if (rows === null) return "unknown";
  const [row] = rows;
  if (row === undefined) return "absent";
  const sysPackage = row["sys_package"] ?? "";
  if (sysPackage === "" || sysPackage === "global") return "own";
  if (sysPackage !== project.scopeId) return "shipped";
  return shippedVersion(reader, updateName, signal);
}

// A record in the project's own scope: shipped when a version of it came from one of those.
async function shippedVersion(
  reader: InstanceReader,
  updateName: string,
  signal: AbortSignal,
): Promise<Held> {
  const versions = await reader
    .query(
      {
        table: TableName.parse("sys_update_version"),
        query: `name=${updateName}^source_tableIN${SHIPPED_SOURCES.join(",")}`,
        fields: ["sys_id"],
        limit: 1,
      },
      signal,
    )
    .catch(() => null);
  if (versions === null) return "unknown";
  return versions.length > 0 ? "shipped" : "own";
}

function refusal(project: SourceProject, name: string): UnitProblem {
  const line = deletionFor(name);
  // A unit named by its keys is deleted by those keys: a Now.del by sys_id of it gets no name of
  // its own from the SDK (unnamed-deletions.ts).
  const add = line === null ? "add a Now.del by its keys" : `add ${line}`;
  // A removed entry of a typed array (a UI action's role) is a unit of its own: the SDK
  // emits no deletion for it (spec 009 B2).
  return {
    project: project.path,
    updateName: name,
    kind: "removed",
    reason: `its definition was removed: ${add} to delete it on the instance, or restore it`,
  };
}

function forget(
  project: SourceProject,
  name: string,
  record: { table: string; sysId: string },
  entry: LedgerEntry,
): PlannedUnit {
  return {
    project: project.path,
    scope: project.scope,
    scopeId: project.scopeId,
    updateName: name,
    file: "",
    table: record.table,
    sysId: record.sysId,
    name,
    operation: "forget",
    changes: [],
    losses: [],
    alsoSets: [],
    digest: "",
    ledger: entry.instance,
    version: null,
    removes: null,
  };
}

type Removed = "forget" | "shipped" | "own" | "refuse";

// What becomes of one removed definition, before the unscoped tables are known.
async function removedOutcome(
  reader: InstanceReader,
  signal: AbortSignal,
  project: SourceProject,
  name: string,
  record: Lookup | null,
  renamed: ReadonlySet<string>,
): Promise<Removed> {
  if (record === null) return "refuse";
  if (renamed.has(name)) return "forget";
  const where = await held(reader, project, record, name, signal);
  if (where === "absent") return "forget";
  return where === "unknown" ? "refuse" : where;
}

export interface RemovedDefinitions {
  readonly forgotten: PlannedUnit[];
  readonly problems: UnitProblem[];
  // The shipped versions restores load, by update name (ADR-0061).
  readonly restored: ReadonlyMap<string, { readonly unit: BuiltUnit; readonly xml: string }>;
}

interface Kept {
  readonly name: string;
  readonly record: Lookup;
  readonly entry: LedgerEntry;
}

interface Sorted {
  readonly forgotten: PlannedUnit[];
  readonly own: Kept[];
  readonly shipped: Kept[];
  readonly problems: UnitProblem[];
}

// Each ledger entry the build no longer makes, sorted by what the instance holds for it.
async function sorted(
  reader: InstanceReader,
  signal: AbortSignal,
  project: SourceProject,
  entries: ReadonlyMap<string, LedgerEntry>,
  units: readonly BuiltUnit[],
  deleting: ReadonlySet<string | null>,
): Promise<Sorted> {
  const built = new Set(units.map((unit) => unit.updateName));
  // Names the SDK no longer builds whose records are still built, or still needed (ADR-0046).
  const renamed = new Set([...carriedNames(units), ...namedLists(units)]);
  const result: Sorted = { forgotten: [], own: [], shipped: [], problems: [] };
  for (const [name, entry] of entries) {
    if (built.has(name) || deleting.has(name)) continue;
    const record = lookupOf(name);
    const outcome = await removedOutcome(reader, signal, project, name, record, renamed);
    if (record === null || outcome === "refuse") result.problems.push(refusal(project, name));
    else if (outcome === "forget") result.forgotten.push(forget(project, name, record, entry));
    else result[outcome].push({ name, record, entry });
  }
  return result;
}

export async function removedDefinitions(
  reader: InstanceReader,
  signal: AbortSignal,
  project: SourceProject,
  entries: ReadonlyMap<string, LedgerEntry>,
  units: readonly BuiltUnit[],
  deleting: ReadonlySet<string | null>,
  decode?: CaptureDecoder,
): Promise<RemovedDefinitions> {
  const { forgotten, own, shipped, problems } = await sorted(
    reader,
    signal,
    project,
    entries,
    units,
    deleting,
  );
  const tables = [...new Set([...own, ...shipped].map((kept) => kept.record.table))];
  const unscoped = await unscopedOf(reader, tables, signal);
  // The project's own records still on the instance: refused, unless their table is unscoped.
  for (const { name, record, entry } of own) {
    if (unscoped.has(record.table)) forgotten.push(forget(project, name, record, entry));
    else problems.push(refusal(project, name));
  }
  const restored = new Map<string, { unit: BuiltUnit; xml: string }>();
  for (const { name, record, entry } of shipped) {
    const unit = forget(project, name, record, entry);
    // Data stays data (ADR-0060), and a unit named by its keys has no version to restore.
    const outcome =
      unscoped.has(record.table) || record.sysId === ""
        ? { unit }
        : await releasedShipped({ reader, signal, decode }, unit, entry);
    forgotten.push(outcome.unit);
    if (outcome.built !== undefined) restored.set(name, outcome.built);
  }
  return { forgotten, problems, restored };
}
