import {
  type LedgerEntry,
  readUnits,
  type SourceProject,
  unitDigest,
  unitSpec,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import type { Row } from "../../kernel/row";
import type { BuiltUnit, InstanceCopy } from "../../metadata/domain/unit";
import { deletionOf } from "../domain/deletion-unit";
import { type PlannedUnit, recordName, type UnitProblem } from "../domain/unit-plan";
import type { Lookup } from "./removed-holdings";

// The records an accelerator's new version no longer has, deleted by name (ADR-0095): nobody
// writes a Now.del for them, so snagentic writes the deletion from what the instance holds.

// One of the project's own records the build no longer makes, as the instance holds it.
interface RemovedRecord {
  readonly name: string;
  readonly table: string;
  readonly sysId: string;
  readonly updateName: string;
  // Absent for a record this workspace never put there.
  readonly entry?: LedgerEntry | undefined;
  readonly version: string;
}

// Why this record must not go, in words for the person; null when it goes.
export type RemovalRule = (record: RemovedRecord) => Promise<string | null>;

// A removed definition with its ledger entry, and the record where the instance holds it.
export interface Kept {
  readonly record: Lookup;
  readonly entry: LedgerEntry;
  readonly row?: Row;
}

// A record somebody changed on the instance stops the install: whoever owns the instance decides.
// Saving it again as it was does not help: that is a save by somebody else too.
const CHANGED =
  "this version no longer has it. Keep what was changed if somebody needs it, then delete the record on the instance, and plan again";

export const changedReason = (name: string, since: string): string =>
  `"${name}" was changed on the instance since ${since}, and ${CHANGED}`;

// A list layout in a view of its own. The platform reads the view's name from its deletion and the
// record holds the view's id: it makes an empty view called that, and records the deletion under it,
// which deletes nothing where the update set is promoted to (pdi15, 2027-01-01).
const LAYOUTS: ReadonlySet<string> = new Set(["sys_ui_list", "sys_ui_related_list"]);

const inOwnView = ({ record, row }: Kept): boolean =>
  LAYOUTS.has(record.table) && (row?.["view"] ?? "") !== "";

const ownViewReason = (name: string): string =>
  `the list layout of "${name}" in a view of its own is no longer in this version, and an install cannot delete it: delete it on the instance, and plan again`;

// The rule of an install's step: `withinApproved` then keeps only what the approved plan lists.
export const asPlanned: RemovalRule = async () => null;

interface Deleted {
  readonly planned: PlannedUnit;
  readonly built: { readonly unit: BuiltUnit; readonly xml: string };
}

function deletionUnit(
  project: SourceProject,
  built: Deleted["built"],
  { name, table, sysId, updateName, entry, version }: RemovedRecord,
): Deleted {
  return {
    planned: {
      project: project.path,
      scope: project.scope,
      scopeId: project.scopeId,
      updateName,
      file: built.unit.file,
      table,
      sysId,
      name,
      operation: "delete",
      changes: [],
      losses: [],
      alsoSets: [],
      digest: unitDigest(built.unit),
      ledger: entry?.instance ?? null,
      version,
      removes: updateName,
    },
    built,
  };
}

const removedRecord = (
  { record, entry, row = {} }: Kept,
  unit: BuiltUnit,
  copy: InstanceCopy,
): RemovedRecord => ({
  name: recordName(row, record.updateName),
  table: record.table,
  sysId: unit.head.sysId,
  updateName: record.updateName,
  entry,
  version: copy.version,
});

export async function deletedUnits(
  context: {
    readonly reader: InstanceReader;
    readonly signal: AbortSignal;
    readonly project: SourceProject;
  },
  removed: readonly Kept[],
  rule: RemovalRule,
): Promise<{ readonly units: readonly Deleted[]; readonly problems: readonly UnitProblem[] }> {
  const { project } = context;
  const deletions = removed.map((kept) => {
    const { updateName, table } = kept.record;
    const keys = unitSpec(table).coalesce ?? [];
    const record = { updateName, table, scope: project.scope, scopeId: project.scopeId, keys };
    return { kept, built: deletionOf(record, kept.row ?? {}) };
  });
  const copies = await readUnits(
    context.reader,
    deletions.map(({ built }) => built.unit),
    context.signal,
  );
  const units: Deleted[] = [];
  const problems: UnitProblem[] = [];
  for (const { kept, built } of deletions) {
    const copy = copies.get(kept.record.updateName) ?? null;
    // Gone between the two reads: the next plan forgets it.
    if (copy === null) continue;
    const record = removedRecord(kept, built.unit, copy);
    const reason = inOwnView(kept) ? ownViewReason(record.name) : await rule(record);
    if (reason === null) units.push(deletionUnit(project, built, record));
    else
      problems.push({
        project: project.path,
        updateName: record.updateName,
        kind: "drift",
        reason,
      });
  }
  return { units, problems };
}
