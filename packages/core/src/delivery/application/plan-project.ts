import {
  type AuthoringWorkspace,
  agreedWithoutRows,
  builtRows,
  type FluentToolchain,
  type Ledger,
  type LedgerEntry,
  pendingFor,
  readUnits,
  type SourceProject,
  unitDigest,
  unitSpec,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { type BuiltUnit, isDeletion } from "../../metadata/domain/unit";
import type { ApprovedRemovals } from "../domain/approved-deletions";
import type { PlannedUnit, UnitProblem } from "../domain/unit-plan";
import type { CaptureDecoder, PendingDelivery } from "../ports";
import { arrivedDeletions } from "./arrived-deletions";
import { asPlanned } from "./delete-removed";
import { planCandidate } from "./plan-candidate";
import {
  NOTHING_REMOVED,
  type RemovedDefinitions,
  removedDefinitions,
} from "./removed-definitions";
import { isUnnamedDeletion, unnamedDeletionProblem } from "./unnamed-deletions";

interface ProjectDependencies {
  readonly authoring: {
    readonly workspace: AuthoringWorkspace;
    readonly toolchain: FluentToolchain;
  };
  readonly reader: InstanceReader;
  readonly recheckUnits?: readonly string[];
  readonly decodeCapture?: CaptureDecoder;
  // An accelerator's install: what its new version no longer has is deleted, as its approved plan
  // lists it (ADR-0095).
  readonly approvedRemovals?: ApprovedRemovals;
  readonly signal: AbortSignal;
}

// One project's share of a plan: what push loads, and what it reads back.
export interface ProjectLoad {
  readonly project: SourceProject;
  readonly ledger: Ledger;
  readonly units: readonly PlannedUnit[];
  // Built units and their XML, by update name, for the units planned.
  readonly built: ReadonlyMap<string, { readonly unit: BuiltUnit; readonly xml: string }>;
  // Deletions an unfinished push sent without a definition, which this plan found done.
  readonly arrived?: readonly string[];
}

const problem = (project: string, kind: UnitProblem["kind"], reason: string) => ({
  project,
  updateName: "",
  kind,
  reason,
});

// A unit with rows whose ledger entry never saw them: its build digest proves nothing about them.
function rowsUnseen(unit: BuiltUnit, entry: LedgerEntry | undefined): boolean {
  const child = unitSpec(unit.head.table).children;
  return (
    entry !== undefined &&
    child !== undefined &&
    builtRows(unit, child.table).length > 0 &&
    agreedWithoutRows(entry.instance)
  );
}

function candidatesOf(
  units: readonly BuiltUnit[],
  digests: ReadonlyMap<string, string>,
  entries: ReadonlyMap<string, LedgerEntry>,
  pending: readonly PendingDelivery[],
  recoverPending: boolean,
  recheck: ReadonlySet<string>,
) {
  return units.filter((unit) => {
    const digest = digests.get(unit.updateName) ?? "";
    const receipt = pendingFor(pending, unit, digest);
    return recoverPending
      ? receipt !== undefined
      : isDeletion(unit) ||
          recheck.has(unit.updateName) ||
          entries.get(unit.updateName)?.build !== digest ||
          rowsUnseen(unit, entries.get(unit.updateName)) ||
          receipt !== undefined;
  });
}

function deletionNames(units: readonly BuiltUnit[], copies: Awaited<ReturnType<typeof readUnits>>) {
  return new Map(
    units
      .filter(isDeletion)
      .map((unit) => [
        unit.updateName,
        copies.get(unit.updateName)?.head["sys_update_name"] ?? null,
      ]),
  );
}

// The units a load sends, with their XML: the candidates' builds, and the shipped versions
// restores load (ADR-0061), and the deletions of what an accelerator no longer has (ADR-0095).
function builtOf(
  candidates: readonly BuiltUnit[],
  files: ReadonlyMap<string, string>,
  removed: RemovedDefinitions["built"],
): ProjectLoad["built"] {
  return new Map([
    ...candidates.map(
      (unit) => [unit.updateName, { unit, xml: files.get(unit.file) ?? "" }] as const,
    ),
    ...removed,
  ]);
}

// The ledger's definitions the build no longer makes; while recovering pending deliveries, only
// those whose deletion arrived.
async function removedOf(
  deps: ProjectDependencies,
  project: SourceProject,
  entries: ReadonlyMap<string, LedgerEntry>,
  units: readonly BuiltUnit[],
  deleted: ReadonlyMap<string, string | null>,
): Promise<RemovedDefinitions> {
  if (entries.size === 0) return NOTHING_REMOVED;
  const { reader, signal, decodeCapture: decode, approvedRemovals: approved } = deps;
  const rule = approved === undefined ? undefined : asPlanned;
  const context = { reader, signal, project, decode, rule };
  return removedDefinitions(context, entries, units, new Set(deleted.values()));
}

export async function planProject(
  deps: ProjectDependencies,
  project: SourceProject,
  instance: string,
  userDomain: () => Promise<string>,
  pending: readonly PendingDelivery[],
  recoverPending: boolean,
): Promise<{ load: ProjectLoad | null; problems: UnitProblem[] }> {
  const build = await deps.authoring.toolchain.build(project);
  if (!build.ok) return { load: null, problems: [problem(project.path, "build", build.message)] };
  const ledger = await deps.authoring.workspace.readLedger(project);
  const entries = ledger.get(instance) ?? new Map<string, LedgerEntry>();
  const digests = new Map(build.units.map((unit) => [unit.updateName, unitDigest(unit)]));
  const candidates = candidatesOf(
    build.units,
    digests,
    entries,
    pending,
    recoverPending,
    new Set(deps.recheckUnits),
  );
  const copies = await readUnits(deps.reader, candidates, deps.signal);
  const deleted = deletionNames(candidates, copies);
  const { reader, signal, decodeCapture: decode } = deps;
  const sent = await arrivedDeletions({ reader, signal, project, decode }, pending, build.units);
  const arrived = sent.filter((name) => entries.has(name));
  const removable = recoverPending
    ? new Map([...entries].filter(([name]) => arrived.includes(name)))
    : entries;
  const removed = await removedOf(deps, project, removable, build.units, deleted);
  const units: PlannedUnit[] = [...removed.units];
  const problems = [...removed.problems];
  const draftSchemas = new Map<string, Promise<ReadonlySet<string>>>();
  for (const unit of candidates) {
    const copy = copies.get(unit.updateName) ?? null;
    if (copy !== null && isUnnamedDeletion(unit)) {
      problems.push(unnamedDeletionProblem(unit, copy.head, project.path));
      continue;
    }
    const outcome = await planCandidate(unit, {
      project,
      entries,
      digest: digests.get(unit.updateName) ?? "",
      copy,
      pending,
      removes: deleted.get(unit.updateName) ?? null,
      userDomain,
      reader: deps.reader,
      decodeCapture: deps.decodeCapture,
      signal: deps.signal,
      recoverPending,
      draftSchemas,
    });
    if (outcome === null) continue;
    if (!("operation" in outcome)) problems.push(outcome);
    else units.push(outcome);
  }
  const built = builtOf(candidates, build.files, removed.built);
  return { load: { project, ledger, units, built, arrived }, problems };
}
