import {
  compareUnit,
  contentAgrees,
  type LedgerEntry,
  readUnits,
  unitDigest,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { TableName } from "../../kernel/table-name";
import type { BuiltUnit, Fields, InstanceCopy, UnitRecord } from "../../metadata/domain/unit";
import { changesOf, type PlannedUnit, unitName } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";

// A shipped record the source stops restating gets its newest shipped version back, when the
// instance still holds what the project wrote (ADR-0061). Otherwise it is released as before
// (ADR-0038 section 8): push drops the ledger entry and leaves the record as it is.

// The version sources the platform records when it installs a record, not when someone saves one.
export const SHIPPED_SOURCES = ["sys_store_app", "sys_plugins", "sys_upgrade_history"];

interface ReleasedShipped {
  readonly unit: PlannedUnit;
  // The shipped version as a unit, and the payload push loads: only for a restore.
  readonly built?: { readonly unit: BuiltUnit; readonly xml: string };
}

interface RestoreContext {
  readonly reader: InstanceReader;
  readonly signal: AbortSignal;
  readonly decode: CaptureDecoder | undefined;
}

// What a version's payload carries that a save sets anyway: never compared, and push stamps it.
const VERSION_STAMPS: ReadonlySet<string> = new Set([
  "sys_created_by",
  "sys_created_on",
  "sys_mod_count",
  "sys_updated_by",
  "sys_updated_on",
]);

const unstamped = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([field]) => !VERSION_STAMPS.has(field)));

const unstampedRecord = (record: UnitRecord): UnitRecord => ({
  ...record,
  fields: unstamped(record.fields),
});

// The shipped version as the unit a restore loads and reads back.
export const shippedUnit = (unit: BuiltUnit): BuiltUnit => ({
  ...unit,
  head: unstampedRecord(unit.head),
  children: unit.children.map(unstampedRecord),
});

// The payload of the record's newest shipped version, or null when the instance has none it lets
// this user read.
async function newestShipped(
  reader: InstanceReader,
  updateName: string,
  signal: AbortSignal,
): Promise<string | null> {
  const rows = await reader
    .query(
      {
        table: TableName.parse("sys_update_version"),
        query: `name=${updateName}^source_tableIN${SHIPPED_SOURCES.join(",")}^ORDERBYDESCsys_recorded_at`,
        fields: ["sys_id", "payload"],
        limit: 1,
      },
      signal,
    )
    .catch(() => null);
  const payload = rows?.[0]?.["payload"] ?? "";
  return payload === "" ? null : payload;
}

const released = (unit: PlannedUnit, reason: string): ReleasedShipped => ({
  unit: { ...unit, reason: `released, left as it is: ${reason}` },
});

// Whether the instance still holds what the ledger recorded: the same version, or the same content.
const unchanged = (entry: LedgerEntry, copy: InstanceCopy) =>
  copy.version === entry.instance ||
  (entry.content !== undefined && contentAgrees(entry.content, copy));

// A removed definition of a shipped record (`forget`, as ADR-0038 section 8 plans it): restored
// when it can be, released otherwise, with the reason.
export async function releasedShipped(
  context: RestoreContext,
  forget: PlannedUnit,
  entry: LedgerEntry,
): Promise<ReleasedShipped> {
  const payload = await newestShipped(context.reader, forget.updateName, context.signal);
  if (payload === null) return released(forget, "the instance has no shipped version of it");
  const decoded = context.decode?.(forget.updateName, payload)?.unit;
  if (decoded === undefined) return released(forget, "its shipped version could not be read");
  const unit = shippedUnit(decoded);
  const copy = (await readUnits(context.reader, [unit], context.signal)).get(forget.updateName);
  if (copy == null) return released(forget, "the instance no longer holds it");
  if (!unchanged(entry, copy))
    return released(forget, "changed on the instance since it agreed with source");
  const differences = compareUnit(unit, copy);
  if (differences.length === 0) return released(forget, "it already holds its shipped version");
  return {
    unit: {
      ...forget,
      file: `${forget.updateName}.xml`,
      name: unitName(unit),
      operation: "restore",
      changes: changesOf(differences),
      digest: unitDigest(unit),
      version: copy.version,
      reason: "restored to its newest shipped version (ADR-0061)",
    },
    built: { unit, xml: payload },
  };
}
