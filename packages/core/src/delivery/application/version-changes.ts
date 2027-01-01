import {
  type AuthoringWorkspace,
  coalesceValues,
  contentAgrees,
  type FluentToolchain,
  type LedgerEntry,
  readUnits,
  type SourceProject,
  sameVersion,
  unitDigest,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { type BuiltUnit, isDeletion } from "../../metadata/domain/unit";
import type { ApprovedDeletion } from "../domain/approved-deletions";
import { type PlannedUnit, recordName, type UnitProblem, unitName } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";
import { changedReason, type RemovalRule } from "./delete-removed";
import { type RemovedDefinitions, removedDefinitions } from "./removed-definitions";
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
  // The workspace as it is, and as the new version would leave it.
  readonly before: Authoring;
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
    readonly approved: ApprovedDeletion;
  }[];
  // ServiceNow's records the version no longer changes: back to ServiceNow's newest version, or
  // left as they are where there is none to put back.
  readonly returned: readonly {
    readonly table: string;
    readonly name: string;
    readonly restored: boolean;
  }[];
  readonly problems: readonly UnitProblem[];
}

type Entries = ReadonlyMap<string, LedgerEntry>;

// The units a project builds; none when the workspace has no such project, or it does not build.
async function unitsOf({ workspace, toolchain }: Authoring, project: SourceProject) {
  const found = (await workspace.projects()).find((p) => p.path === project.path);
  if (found === undefined) return [];
  const build = await toolchain.build(found);
  return build.ok ? build.units : [];
}

// A record goes when it is as it was installed: the version the ledger holds, or the same content
// saved again. What it held is compared on the fields its definition had, so the workspace is
// built as it was for that, once.
function asInstalled(deps: VersionDependencies, project: SourceProject): RemovalRule {
  let installed: Promise<readonly BuiltUnit[]> | undefined;
  return async ({ name, updateName, entry, version }) => {
    if (entry === undefined || sameVersion(entry.instance, version)) return null;
    if (entry.content !== undefined) {
      installed ??= unitsOf(deps.before, project);
      const unit = (await installed).find((u) => u.updateName === updateName);
      const copies = unit === undefined ? null : await readUnits(deps.reader, [unit], deps.signal);
      const copy = copies?.get(updateName) ?? null;
      if (copy !== null && contentAgrees(entry.content, copy)) return null;
    }
    return changedReason(name, "we installed it");
  };
}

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
    if (reason === null) deletions.push({ table, name, approved });
    else problems.push({ project: project.path, updateName, kind: "drift", reason });
  }
  return { deletions, deleting: new Set(present.map((p) => p.updateName)), problems };
}

const deletionOfUnit = ({ table, sysId, name, version }: PlannedUnit) => ({
  table,
  name,
  approved: { table, sysId, ...(version === null ? {} : { version }) },
});

const wouldGo = ({ units, problems }: RemovedDefinitions) =>
  problems.length > 0 || units.some((unit) => unit.operation === "delete");

async function projectChanges(
  deps: VersionDependencies,
  project: SourceProject,
  instance: string,
): Promise<VersionChanges> {
  const build = await deps.after.toolchain.build(project);
  if (!build.ok) {
    const problem = { project: project.path, updateName: "", kind: "build" as const };
    const problems = [{ ...problem, reason: build.message }];
    return { built: [], deletions: [], returned: [], problems };
  }
  const entries: Entries =
    (await deps.after.workspace.readLedger(project)).get(instance) ?? new Map();
  const rule = asInstalled(deps, project);
  const { reader, signal, decodeCapture: decode } = deps;
  const declared = await declaredDeletions(
    deps,
    project,
    entries,
    build.units.filter(isDeletion),
    rule,
  );
  const removedWith = (units: readonly BuiltUnit[]) =>
    removedDefinitions(
      { reader, signal, project, decode, rule },
      entries,
      units,
      declared.deleting,
    );
  const first = await removedWith(build.units);
  const removed =
    deps.installed !== undefined && wouldGo(first)
      ? await removedWith([...build.units, ...(await unitsOf(await deps.installed(), project))])
      : first;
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
      ...removed.units.filter((unit) => unit.operation === "delete").map(deletionOfUnit),
    ],
    returned: removed.units
      .filter((unit) => unit.reason !== undefined)
      .map(({ table, name, operation }) => ({ table, name, restored: operation === "restore" })),
    problems: [...declared.problems, ...removed.problems],
  };
}

// The changes of these projects (workspace paths: source/<scope>) on the instance.
export async function versionChanges(
  deps: VersionDependencies,
  query: { readonly instance: string; readonly projects: readonly string[] },
): Promise<VersionChanges> {
  const all: VersionChanges[] = [];
  for (const project of await deps.after.workspace.projects()) {
    if (!query.projects.includes(project.path)) continue;
    deps.signal.throwIfAborted();
    all.push(await projectChanges(deps, project, query.instance));
  }
  return {
    built: all.flatMap((c) => c.built),
    deletions: all.flatMap((c) => c.deletions),
    returned: all.flatMap((c) => c.returned),
    problems: all.flatMap((c) => c.problems),
  };
}
