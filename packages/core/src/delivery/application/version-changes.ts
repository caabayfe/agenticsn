import {
  type AuthoringWorkspace,
  type BuildOutcome,
  coalesceValues,
  type FluentToolchain,
  type LedgerEntry,
  readUnits,
  type SourceProject,
  unitDigest,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { type BuiltUnit, type Fields, isDeletion } from "../../metadata/domain/unit";
import type { ApprovedDeletion } from "../domain/approved-deletions";
import { type PlannedUnit, recordName, type UnitProblem, unitName } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";
import type { RemovalRule } from "./delete-removed";
import { asInstalled } from "./left-as-installed";
import {
  NOTHING_REMOVED,
  type RemovedDefinitions,
  removedDefinitions,
} from "./removed-definitions";
import { holdings, lookupOf } from "./removed-holdings";

// What an accelerator's new version does on the instance (ADR-0095), read before anything is
// written: its source is built beside the workspace and compared with the ledger, the list of
// everything the workspace put on that instance.

interface Authoring {
  readonly workspace: AuthoringWorkspace;
  readonly toolchain: FluentToolchain;
}

export interface VersionDependencies {
  readonly reader: InstanceReader;
  readonly decodeCapture?: CaptureDecoder;
  readonly signal: AbortSignal;
  // The workspace as the new version would leave it.
  readonly after: Authoring;
  // With every installed module the plan leaves out besides: a record one of them still has only
  // moved. Absent when the plan leaves out none; built only when something would go.
  readonly installed?: () => Promise<Authoring>;
}

export interface VersionChanges {
  // Every record the version builds, against what the workspace last put on the instance.
  readonly built: readonly {
    readonly unit: BuiltUnit;
    readonly name: string;
    readonly change: "new" | "changed" | "same";
  }[];
  // The records of ours that go, as the instance holds them now.
  readonly deletions: readonly {
    readonly table: string;
    readonly name: string;
    // For a field: the table it is on, and its name there.
    readonly column?: { readonly table: string; readonly field: string };
    readonly approved: ApprovedDeletion;
  }[];
  // ServiceNow's records the version no longer changes: back to ServiceNow's newest version, or
  // left as they are where there is none to put back.
  readonly returned: readonly {
    readonly table: string;
    readonly name: string;
    readonly restored: boolean;
  }[];
  // The update names of every record the version stops holding and leaves there: those, and data.
  readonly released: readonly string[];
  readonly problems: readonly UnitProblem[];
}

type Entries = ReadonlyMap<string, LedgerEntry>;

const columnOf = (table: string, { name = "", element = "" }: Fields) =>
  table === "sys_dictionary" ? { column: { table: name, field: element } } : {};

// What the version's own Now.dels delete: each record the instance still holds.
async function declaredDeletions(
  deps: VersionDependencies,
  project: SourceProject,
  entries: Entries,
  units: readonly BuiltUnit[],
  rule: RemovalRule,
) {
  const copies = await readUnits(deps.reader, units, deps.signal);
  const present = units.flatMap((unit) => {
    const copy = copies.get(unit.updateName) ?? null;
    const updateName = copy?.head["sys_update_name"] || unit.updateName;
    return copy === null ? [] : [{ unit, copy, updateName, lookup: lookupOf(updateName) }];
  });
  const lookups = present.flatMap(({ lookup }) => lookup ?? []);
  const rows = await holdings(deps.reader, lookups, deps.signal);
  const deletions: VersionChanges["deletions"][number][] = [];
  const problems: UnitProblem[] = [];
  for (const { unit, copy, updateName } of present) {
    const { table } = unit.head;
    const sysId = copy.head["sys_id"] ?? unit.head.sysId;
    const name = recordName(rows.get(updateName) ?? copy.head, updateName);
    const { version } = copy;
    const entry = entries.get(updateName);
    const reason = await rule({ name, table, sysId, updateName, version, entry });
    const keys = coalesceValues(unit);
    const approved = { table, version, ...(keys === null ? { sysId } : { keys }) };
    if (reason === null) deletions.push({ table, name, ...columnOf(table, copy.head), approved });
    else problems.push({ project: project.path, updateName, kind: "drift", reason });
  }
  return { deletions, deleting: new Set(present.map((p) => p.updateName)), problems };
}

const deletionOfUnit = ({ table, sysId, name, version }: PlannedUnit, fields: Fields = {}) => ({
  table,
  name,
  ...columnOf(table, fields),
  approved: { table, sysId, ...(version === null ? {} : { version }) },
});

// Whether the version changes a record it no longer has, or stops holding one.
const letsGo = ({ units, problems }: RemovedDefinitions) =>
  problems.length > 0 ||
  units.some((unit) => unit.operation === "delete" || unit.released !== undefined);

const notBuilt = (project: string, reason: string): UnitProblem => ({
  project,
  updateName: "",
  kind: "build",
  reason,
});

const withProblem = (problem: UnitProblem): VersionChanges => ({
  built: [],
  deletions: [],
  returned: [],
  released: [],
  problems: [problem],
});

const NO_PROJECT = "the workspace has no Fluent project there: its now.config.json is missing";

// What the installed modules the plan leaves out build in a project; nothing where they have none.
async function builtAside(
  { workspace, toolchain }: Authoring,
  project: SourceProject,
): Promise<BuildOutcome> {
  const found = (await workspace.projects()).find((p) => p.path === project.path);
  return found === undefined ? { ok: true, units: [], files: new Map() } : toolchain.build(found);
}

// The records the version no longer has. One an installed module outside the plan still has only
// moved there. While those modules do not build nothing tells the two apart, and nothing may go.
async function removedFrom(
  deps: VersionDependencies,
  project: SourceProject,
  units: readonly BuiltUnit[],
  removedWith: (units: readonly BuiltUnit[]) => Promise<RemovedDefinitions>,
): Promise<RemovedDefinitions> {
  const removed = await removedWith(units);
  if (deps.installed === undefined || !letsGo(removed)) return removed;
  const aside = await builtAside(await deps.installed(), project);
  if (aside.ok) return removedWith([...units, ...aside.units]);
  const reason = `with the installed modules this plan leaves out: ${aside.message}`;
  return { ...NOTHING_REMOVED, problems: [notBuilt(project.path, reason)] };
}

async function projectChanges(
  deps: VersionDependencies,
  project: SourceProject,
  instance: string,
): Promise<VersionChanges> {
  const build = await deps.after.toolchain.build(project);
  if (!build.ok) return withProblem(notBuilt(project.path, build.message));
  const entries: Entries =
    (await deps.after.workspace.readLedger(project)).get(instance) ?? new Map();
  const rule = asInstalled(deps);
  const { reader, signal, decodeCapture: decode } = deps;
  const declared = await declaredDeletions(
    deps,
    project,
    entries,
    build.units.filter(isDeletion),
    rule,
  );
  const context = { reader, signal, project, decode, rule };
  const removed = await removedFrom(deps, project, build.units, (units) =>
    removedDefinitions(context, entries, units, declared.deleting),
  );
  const change = (unit: BuiltUnit) => {
    const entry = entries.get(unit.updateName);
    if (entry === undefined) return "new" as const;
    return entry.build === unitDigest(unit) ? ("same" as const) : ("changed" as const);
  };
  return {
    built: build.units
      .filter((unit) => !isDeletion(unit))
      .map((unit) => ({ unit, name: unitName(unit), change: change(unit) })),
    deletions: [
      ...declared.deletions,
      ...removed.units
        .filter((unit) => unit.operation === "delete")
        .map((unit) => deletionOfUnit(unit, removed.built.get(unit.updateName)?.unit.head.fields)),
    ],
    returned: removed.units
      .filter((unit) => unit.released === "shipped")
      .map(({ table, name, operation }) => ({ table, name, restored: operation === "restore" })),
    released: removed.units
      .filter((unit) => unit.released !== undefined)
      .map((unit) => unit.updateName),
    problems: [...declared.problems, ...removed.problems],
  };
}

// The changes of these projects (workspace paths: source/<scope>) on the instance.
export async function versionChanges(
  deps: VersionDependencies,
  query: { readonly instance: string; readonly projects: readonly string[] },
): Promise<VersionChanges> {
  const all: VersionChanges[] = [];
  const projects = await deps.after.workspace.projects();
  for (const path of query.projects) {
    deps.signal.throwIfAborted();
    const project = projects.find((p) => p.path === path);
    all.push(
      project === undefined
        ? withProblem(notBuilt(path, NO_PROJECT))
        : await projectChanges(deps, project, query.instance),
    );
  }
  return {
    built: all.flatMap((c) => c.built),
    deletions: all.flatMap((c) => c.deletions),
    returned: all.flatMap((c) => c.returned),
    released: all.flatMap((c) => c.released),
    problems: all.flatMap((c) => c.problems),
  };
}
