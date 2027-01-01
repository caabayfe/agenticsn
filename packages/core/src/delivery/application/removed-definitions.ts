import type { LedgerEntry, SourceProject } from "../../authoring/index";
import { carriedNames, namedLists } from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import type { Row } from "../../kernel/row";
import type { BuiltUnit } from "../../metadata/domain/unit";
import { deletionFor, type PlannedUnit, recordName, type UnitProblem } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";
import { deletedUnits, type Kept, type RemovalRule } from "./delete-removed";
import { holdings, lookupOf, shippedAmong } from "./removed-holdings";
import { releasedShipped } from "./restore-shipped";
import { unscopedOf } from "./unscoped-changes";

// Definitions the ledger holds that the build no longer makes, with no Now.del for them
// (ADR-0031 item 7). One of the project's own, still on the instance, would silently stay: the
// plan refuses, or, for an accelerator's new version, deletes it by name (ADR-0095). A record gone
// from the instance too (a plugin activation can remove one without a trace) is forgotten: push
// drops its ledger entry and loads nothing (ADR-0033 as amended, 2026-10-22). So is a record
// ServiceNow ships, which the source stopped restating: deleting it would remove the platform's
// own record, so the branch releases it (ADR-0038 section 8, amended 2026-10-25). A record of a
// table with no application scope is data: the platform refuses to delete it through a load, so
// the branch releases it too and it stays as data (ADR-0060). A released shipped record of another
// table gets its newest shipped version back when the instance still holds what the branch wrote
// (ADR-0061).

type Removed = "forget" | "shipped" | "own" | "refuse";

interface RemovalContext {
  readonly reader: InstanceReader;
  readonly signal: AbortSignal;
  readonly project: SourceProject;
  readonly decode?: CaptureDecoder | undefined;
  // Whether a record of the project's own goes: an accelerator's install. Absent, it never does
  // without its Now.del.
  readonly rule?: RemovalRule | undefined;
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
  { record, entry, row = {} }: Kept,
  released?: PlannedUnit["released"],
): PlannedUnit {
  return {
    project: project.path,
    scope: project.scope,
    scopeId: project.scopeId,
    updateName: record.updateName,
    file: "",
    table: record.table,
    sysId: record.sysId,
    name: recordName(row, record.updateName),
    operation: "forget",
    changes: [],
    losses: [],
    alsoSets: [],
    digest: "",
    ledger: entry.instance,
    version: null,
    removes: null,
    ...(released === undefined ? {} : { released }),
  };
}

export interface RemovedDefinitions {
  // What push drops from the ledger, and the deletions of an accelerator's install.
  readonly units: readonly PlannedUnit[];
  readonly problems: readonly UnitProblem[];
  // What those units load, by update name: the shipped version a restore puts back (ADR-0061),
  // and the deletions.
  readonly built: ReadonlyMap<string, { readonly unit: BuiltUnit; readonly xml: string }>;
}

export const NOTHING_REMOVED: RemovedDefinitions = { units: [], problems: [], built: new Map() };

// Whose each record is that the instance still holds: ServiceNow's when another package than the
// project's holds it, or when a version of it came from ServiceNow.
async function ownersOf(
  context: RemovalContext,
  held: ReadonlyMap<string, Row | null>,
): Promise<(name: string) => Removed> {
  const { reader, signal, project } = context;
  const packageOf = (name: string) => held.get(name)?.["sys_package"] ?? "";
  const elsewhere = (name: string) => !["", "global", project.scopeId].includes(packageOf(name));
  const mine = [...held].filter(([name, row]) => row !== null && !elsewhere(name));
  const shipped = await shippedAmong(
    reader,
    mine.map(([name]) => name),
    signal,
  );
  return (name) => {
    if (!held.has(name)) return "refuse";
    if (held.get(name) === null) return "forget";
    if (elsewhere(name)) return "shipped";
    if (shipped === null) return "refuse";
    return shipped.has(name) ? "shipped" : "own";
  };
}

type Sorted = Readonly<Record<Removed, Kept[]>> & {
  // Names snagentic can tie to no table.
  readonly unnamed: readonly string[];
};

// Each ledger entry the build no longer makes, sorted by what the instance holds for it.
async function sorted(
  context: RemovalContext,
  entries: ReadonlyMap<string, LedgerEntry>,
  units: readonly BuiltUnit[],
  deleting: ReadonlySet<string | null>,
): Promise<Sorted> {
  const built = new Set(units.map((unit) => unit.updateName));
  // Names the SDK no longer builds whose records are still built, or still needed (ADR-0046).
  const renamed = new Set([...carriedNames(units), ...namedLists(units)]);
  const gone = [...entries].filter(([name]) => !built.has(name) && !deleting.has(name));
  const lookups = gone.flatMap(([name]) => lookupOf(name) ?? []);
  const held = await holdings(
    context.reader,
    lookups.filter((l) => !renamed.has(l.updateName)),
    context.signal,
  );
  const ownerOf = await ownersOf(context, held);
  const result: Sorted = {
    forget: [],
    shipped: [],
    own: [],
    refuse: [],
    unnamed: gone.map(([name]) => name).filter((name) => lookupOf(name) === null),
  };
  for (const record of lookups) {
    const entry = entries.get(record.updateName);
    if (entry === undefined) continue;
    const row = held.get(record.updateName);
    const owner = renamed.has(record.updateName) ? "forget" : ownerOf(record.updateName);
    // The client's own record, adopted: no accelerator put it there.
    const outcome = owner === "own" && entry.adopted === true ? "refuse" : owner;
    result[outcome].push({ record, entry, ...(row ? { row } : {}) });
  }
  return result;
}

export async function removedDefinitions(
  context: RemovalContext,
  entries: ReadonlyMap<string, LedgerEntry>,
  units: readonly BuiltUnit[],
  deleting: ReadonlySet<string | null>,
): Promise<RemovedDefinitions> {
  const { reader, signal, project, decode, rule } = context;
  const { own, shipped, ...rest } = await sorted(context, entries, units, deleting);
  const tables = [...new Set([...own, ...shipped].map((kept) => kept.record.table))];
  const unscoped = await unscopedOf(reader, tables, signal);
  const data = own.filter((kept) => unscoped.has(kept.record.table));
  const planned = [
    ...rest.forget.map((kept) => forget(project, kept)),
    ...data.map((kept) => forget(project, kept, "data")),
  ];
  const built = new Map<string, { unit: BuiltUnit; xml: string }>();
  // The project's own records still on the instance: deleted by the rule, or refused.
  const mine = own.filter((kept) => !unscoped.has(kept.record.table));
  const deleted =
    rule === undefined
      ? { units: [], problems: mine.map((kept) => refusal(project, kept.record.updateName)) }
      : await deletedUnits({ reader, signal, project }, mine, rule);
  for (const { planned: unit, built: deletion } of deleted.units) {
    planned.push(unit);
    built.set(unit.updateName, deletion);
  }
  for (const kept of shipped) {
    const unit = forget(project, kept, "shipped");
    // Data stays data (ADR-0060), and a unit named by its keys has no version to restore.
    const outcome =
      unscoped.has(kept.record.table) || kept.record.sysId === ""
        ? { unit }
        : await releasedShipped({ reader, signal, decode }, unit, kept.entry);
    planned.push(outcome.unit);
    if (outcome.built !== undefined) built.set(unit.updateName, outcome.built);
  }
  const refused = [...rest.refuse.map((kept) => kept.record.updateName), ...rest.unnamed];
  return {
    units: planned,
    problems: [...refused.map((name) => refusal(project, name)), ...deleted.problems],
    built,
  };
}
