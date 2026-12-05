import type { InstanceReader } from "../../connection/ports";
import type { Catalog, CatalogData } from "../../metadata/domain/catalog";
import { DEFAULT_REDACTION, fieldsToRedact } from "../../metadata/domain/redaction";
import {
  AdoptRefusedError,
  AdoptSecretError,
  AdoptTransformFailedError,
  AdoptUnexplainedDifferenceError,
  NothingAdoptedError,
} from "../domain/adopt-errors";
import { agreedEntry } from "../domain/agreed-entry";
import { compareUnit, type Difference } from "../domain/compare";
import { unitDigest } from "../domain/digest";
import { keptValues } from "../domain/kept-values";
import { type LedgerEntry, withEntries } from "../domain/ledger";
import { knownLoss, type LossId, lossSets } from "../domain/losses";
import { conversionRefusal, knownRefusal } from "../domain/refusals";
import { type BuiltUnit, type InstanceCopy, isDeletion } from "../domain/unit";
import { draftFileSecrets, unitSecrets } from "../domain/unit-secrets";
import { unitSpec } from "../domain/unit-specs";
import type {
  AuthoringWorkspace,
  FluentToolchain,
  SdkAccess,
  SourceDraft,
  SourceProject,
  TransformTarget,
} from "../ports";
import { locate } from "./locate-records";
import { readUnits } from "./read-units";
import { unitCatalog } from "./unit-catalog";

// Brings records from a development instance into the workspace's Fluent source (ADR-0031
// item 3): the SDK converts them, the build is compared with the instance, and only when the
// difference is nothing or the SDK's known losses are the source and the ledger written.

export interface AdoptDependencies {
  readonly reader: InstanceReader;
  readonly workspace: AuthoringWorkspace;
  readonly toolchain: FluentToolchain;
  readonly access: SdkAccess;
  readonly signal: AbortSignal;
  // The instance's catalog as last pulled, to know which fields hold secrets; read from the
  // dictionary for the adopted tables when the workspace has none.
  readonly catalog?: CatalogData | null;
}

export interface AdoptedUnit {
  readonly project: string;
  readonly updateName: string;
  readonly table: string;
  readonly losses: readonly LossId[];
  // What a load of the unit also sets, as "table.field = value" (its known losses).
  readonly sets: readonly string[];
}

export interface AdoptResult {
  readonly projects: readonly { readonly path: string; readonly created: boolean }[];
  readonly units: readonly AdoptedUnit[];
  readonly files: readonly string[];
  // Records asked for that the SDK expresses with no unit of their class (table licensing
  // configs, S16): they stay on the instance, unmanaged by source.
  readonly unmanaged: readonly string[];
  // Files a refresh left with conflict markers: resolve them as any git conflict.
  readonly conflicts: readonly string[];
  // Redacted values a refresh left as source holds them, as "<update name>: <field>": the next
  // plan loads the source's (ADR-0063 item 2).
  readonly kept: readonly string[];
}

// Units the transform added or changed, and the units of the records asked for. A record saved
// on the instance without a lasting change (set inactive and active again) builds as it did, but
// its version moved: only a new ledger entry tells the plan they agree again (pdi15, 2026-11-20).
function adoptedUnits(draft: SourceDraft, targets: readonly TransformTarget[]): BuiltUnit[] {
  const before = new Map(draft.before.map((unit) => [unit.updateName, unitDigest(unit)]));
  const asked = new Set(targets.map((target) => target.sysId));
  const askedFor = (unit: BuiltUnit) =>
    !isDeletion(unit) && [unit.head, ...unit.children].some((r) => asked.has(r.sysId));
  return draft.after.filter(
    (unit) => before.get(unit.updateName) !== unitDigest(unit) || askedFor(unit),
  );
}

const shown = (value: string) =>
  JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);

// Whether a field's values must not be shown: those a pull redacts (spec 012, B-19). A JSON
// field's key is named after a dot.
function secret(catalog: Catalog, table: string, field: string): boolean {
  const name = (field.split(".")[0] ?? field).toLowerCase();
  return fieldsToRedact(catalog, table, {}, DEFAULT_REDACTION).has(name);
}

function explain(difference: Difference, catalog: Catalog): string {
  if (difference.kind !== "field") {
    return `${difference.table} rows would be [${difference.built.join(", ")}], are [${difference.instance.join(", ")}]`;
  }
  const hidden = secret(catalog, difference.table, difference.field);
  const value = (text: string) => (hidden ? "[redacted]" : shown(text));
  return `${difference.table}.${difference.field} would be ${value(difference.built)}, is ${value(difference.instance)}`;
}

function describe(unit: BuiltUnit, detail: string) {
  return `${unit.updateName}: ${detail}`;
}

// A unit that agrees with the instance: its ledger entry, and what a load of it also sets.
interface Checked {
  readonly entry: LedgerEntry;
  readonly sets: readonly string[];
}

// Checks each unit against the instance: its ledger entry, or why it cannot be adopted.
function entryFor(
  unit: BuiltUnit,
  catalog: Catalog,
  copy: InstanceCopy | null,
  problems: string[],
  refusals: string[],
): Checked | null {
  if (copy === null) {
    problems.push(describe(unit, "the build makes a record the instance does not hold"));
    return null;
  }
  if (copy.foreignRows > 0) {
    // The SDK writes a composite's rows in one domain (S16); here they live in another.
    problems.push(
      describe(unit, `${copy.foreignRows} of its rows are in a domain the SDK would not keep`),
    );
    return null;
  }
  const differences = unitSpec(unit.head.table).comparable ? compareUnit(unit, copy) : [];
  const losses = new Set<LossId>();
  for (const difference of differences) {
    const loss = knownLoss(difference, unit.head.fields["sys_scope"]);
    const refusal = loss === null ? knownRefusal(difference) : null;
    if (loss !== null) losses.add(loss);
    else if (refusal !== null) refusals.push(describe(unit, refusal));
    else problems.push(describe(unit, explain(difference, catalog)));
  }
  return {
    entry: agreedEntry(unit.head.table, unitDigest(unit), copy, [...losses].sort()),
    sets: lossSets(differences, unit.head.fields["sys_scope"]),
  };
}

interface Adoption {
  readonly units: AdoptedUnit[];
  readonly files: string[];
  readonly unmanaged: string[];
  readonly conflicts: string[];
  readonly kept: string[];
}

// The ledger entries of the units a draft adds or changes, refusing any it cannot explain.
async function checkedEntries(
  dependencies: AdoptDependencies,
  units: readonly BuiltUnit[],
  catalog: Catalog,
) {
  const copies = await readUnits(dependencies.reader, units, dependencies.signal);
  const problems: string[] = [];
  const refusals: string[] = [];
  const entries = new Map<string, Checked>();
  for (const unit of units) {
    const copy = copies.get(unit.updateName) ?? null;
    const entry = entryFor(unit, catalog, copy, problems, refusals);
    if (entry !== null && !refusals.some((r) => r.startsWith(`${unit.updateName}:`))) {
      entries.set(unit.updateName, entry);
    }
  }
  if (problems.length > 0) throw new AdoptUnexplainedDifferenceError([...problems, ...refusals]);
  if (refusals.length > 0) throw new AdoptRefusedError(refusals);
  return entries;
}

// Why a draft failed, as the error adopt throws.
function draftFailure(
  scope: string,
  outcome: { readonly message: string; readonly refused?: readonly string[] },
): Error {
  if (outcome.refused !== undefined && outcome.refused.length > 0) {
    return new AdoptRefusedError(outcome.refused.map((reason) => `${scope}: ${reason}`));
  }
  const refusal = conversionRefusal(outcome.message);
  if (refusal !== null) return new AdoptRefusedError([`${scope}: ${refusal}`]);
  return new AdoptTransformFailedError(scope, outcome.message);
}

// Adopts into the working tree; refreshing converts as of the commit that last wrote the
// ledger, then merges into the working tree, so local work is kept as git keeps it (S16 F4).
async function adoptInto(
  dependencies: AdoptDependencies,
  project: SourceProject,
  targets: readonly TransformTarget[],
  input: AdoptInput,
): Promise<Adoption> {
  const { toolchain, access, workspace } = dependencies;
  const base = input.refresh === true ? await workspace.ledgerCommit(project) : null;
  if (input.refresh === true && base === null) throw new NothingAdoptedError(project.path);
  const keep = input.refresh === true ? keptValues : undefined;
  const outcome = await toolchain.draftTransform(project, targets, access, base ?? undefined, keep);
  if (!outcome.ok) throw draftFailure(project.scope, outcome);
  const units = adoptedUnits(outcome.draft, targets);
  const catalog = await unitCatalog(dependencies, units);
  const kept = (keep?.(outcome.draft.before, outcome.draft.after) ?? []).map(
    (k) => `${k.updateName}: value`,
  );
  const secrets = unitSecrets(units, catalog, DEFAULT_REDACTION).filter((s) => !kept.includes(s));
  const draftSecrets = draftFileSecrets(outcome.draft.files);
  if (secrets.length > 0 || draftSecrets.length > 0) {
    throw new AdoptSecretError([...secrets, ...draftSecrets]);
  }
  const entries = await checkedEntries(dependencies, units, catalog);
  let conflicts: readonly string[] = [];
  if (base === null) await workspace.writeFiles(project, outcome.draft.files);
  else conflicts = await workspace.mergeFiles(project, base, outcome.draft.files);
  const ledger = withEntries(
    await workspace.readLedger(project),
    input.instance,
    new Map([...entries].map(([name, checked]) => [name, withoutKept(name, checked.entry, kept)])),
  );
  await workspace.writeLedger(project, ledger);
  const inProject = (file: string) => `${project.path}/${file}`;
  return {
    units: units.map((unit) => ({
      project: project.path,
      updateName: unit.updateName,
      table: unit.head.table,
      losses: entries.get(unit.updateName)?.entry.losses ?? [],
      sets: entries.get(unit.updateName)?.sets ?? [],
    })),
    files: [...outcome.draft.files.keys()].map(inProject),
    unmanaged: unexpressed(targets, outcome.draft.after),
    conflicts: conflicts.map(inProject),
    kept,
  };
}

// A unit whose value stays as source holds it records no content: not even a token of the
// instance's value reaches the ledger.
function withoutKept(name: string, entry: LedgerEntry, kept: readonly string[]): LedgerEntry {
  if (!kept.includes(`${name}: value`)) return entry;
  const { content: _content, ...rest } = entry;
  return rest;
}

function unexpressed(targets: readonly TransformTarget[], units: readonly BuiltUnit[]): string[] {
  const tables = new Set(
    units.flatMap((unit) => [unit.head.table, ...unit.children.map((c) => c.table)]),
  );
  return targets.filter((t) => !tables.has(t.table)).map((t) => `${t.table}:${t.sysId}`);
}

export interface AdoptInput {
  readonly instance: string;
  readonly records: readonly TransformTarget[];
  // Re-read records already adopted, after someone changed them on the instance.
  readonly refresh?: boolean;
}

export async function adopt(
  dependencies: AdoptDependencies,
  input: AdoptInput,
): Promise<AdoptResult> {
  const located = await locate(dependencies.reader, input.records, dependencies.signal);
  const byScope = Map.groupBy(located, (record) => record.scope.name);
  const projects: { path: string; created: boolean }[] = [];
  const results: Adoption[] = [];
  for (const [name, group] of [...byScope].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const existing = await dependencies.workspace.project(name);
    const scope = group[0]?.scope ?? { name, sysId: name };
    if (existing === null && input.refresh === true)
      throw new NothingAdoptedError(`source/${name}`);
    const project = existing ?? (await dependencies.workspace.scaffold(scope));
    projects.push({ path: project.path, created: existing === null });
    results.push(
      await adoptInto(
        dependencies,
        project,
        group.map((r) => r.target),
        input,
      ),
    );
  }
  return {
    projects,
    units: results.flatMap((r) => r.units),
    files: results.flatMap((r) => r.files),
    unmanaged: results.flatMap((r) => r.unmanaged),
    conflicts: results.flatMap((r) => r.conflicts),
    kept: results.flatMap((r) => r.kept),
  };
}
