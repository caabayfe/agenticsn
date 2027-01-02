import { keyedTableOf, unitSpec } from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import { chunks } from "../../kernel/chunks";
import type { Row } from "../../kernel/row";
import { KeysetPager, readRows } from "../../sync/index";
import { NAME_FIELDS, recordOf } from "../domain/unit-plan";
import type { CaptureDecoder } from "../ports";
import { SHIPPED_SOURCES } from "./restore-shipped";

// What the instance holds for definitions that left the source, and whose each record is. A
// record is found by its sys_id, or, for a unit named by its keys (a dictionary entry, a label),
// by the update name the platform stores on every record. A wiped PDI holds neither (pdi3,
// 2026-11-02).

const BATCH = 100;

export interface Lookup {
  readonly updateName: string;
  readonly table: string;
  // "" for a unit named by its keys.
  readonly sysId: string;
}

export function lookupOf(updateName: string): Lookup | null {
  const record = recordOf(updateName);
  if (record !== null) return { updateName, ...record };
  const table = keyedTableOf(updateName);
  return table === null ? null : { updateName, table, sysId: "" };
}

const FIELDS = ["sys_id", "sys_package", "sys_update_name", ...NAME_FIELDS];

// `field` is one of these values, in as few listings as it takes. A value with a comma (a form
// section's caption is part of its name) cannot be listed with others.
function listed(field: string, values: readonly string[]): string[] {
  const together = values.filter((value) => !value.includes(","));
  return [
    ...chunks(together, BATCH).map((chunk) => `${field}IN${chunk.join(",")}`),
    ...values.filter((value) => value.includes(",")).map((value) => `${field}=${value}`),
  ];
}

// The rows those queries find, or null when the instance lets this user read none of the table:
// that proves nothing.
async function found(
  reader: InstanceReader,
  query: { readonly table: string; readonly fields: readonly string[] },
  bases: readonly string[],
  signal: AbortSignal,
): Promise<Row[] | null> {
  const pager = new KeysetPager(reader);
  const rows = await Promise.all(
    bases.map((base) => readRows(pager, { ...query, base }, signal)),
  ).catch(() => null);
  signal.throwIfAborted();
  return rows === null ? null : rows.flat();
}

// Each record as the instance holds it, by update name; null when it holds none. One whose table
// could not be read is left out.
export async function holdings(
  reader: InstanceReader,
  lookups: readonly Lookup[],
  signal: AbortSignal,
): Promise<ReadonlyMap<string, Row | null>> {
  const held = new Map<string, Row | null>();
  for (const [table, group] of Map.groupBy(lookups, (lookup) => lookup.table)) {
    const ids = group.map((lookup) => lookup.sysId).filter(Boolean);
    const names = group.filter((l) => l.sysId === "").map((l) => l.updateName);
    const rows = await found(
      reader,
      { table, fields: [...new Set([...FIELDS, ...(unitSpec(table).coalesce ?? [])])] },
      [...listed("sys_id", ids), ...listed("sys_update_name", names)],
      signal,
    );
    if (rows === null) continue;
    const byId = new Map(rows.map((row) => [row["sys_id"] ?? "", row]));
    const byName = new Map(rows.map((row) => [row["sys_update_name"] ?? "", row]));
    for (const { updateName, sysId } of group) {
      const row = sysId === "" ? byName.get(updateName) : byId.get(sysId);
      held.set(updateName, row ?? null);
    }
  }
  return held;
}

// When ServiceNow keeps no earlier version of a record that we delete (a column), it writes one from
// our record and dates it at its last upgrade. That upgrade cannot have brought a record created
// after it. One whose copy cannot be read counts as ServiceNow's, so it is never deleted.
function wroteFromOurs(version: Row, decode: CaptureDecoder | undefined): boolean {
  const copy = decode?.(version["name"] ?? "", version["payload"] ?? "")?.unit.head.fields;
  return (copy?.["sys_created_on"] ?? "") > (version["sys_created_on"] ?? "");
}

// Which of these the instance received with a store app, a plugin or an upgrade: ServiceNow's own
// records, whatever package holds them. Null when its version history cannot be read.
export async function shippedAmong(
  context: {
    readonly reader: InstanceReader;
    readonly signal: AbortSignal;
    readonly decode?: CaptureDecoder | undefined;
  },
  updateNames: readonly string[],
): Promise<ReadonlySet<string> | null> {
  if (updateNames.length === 0) return new Set();
  const sources = `^source_tableIN${SHIPPED_SOURCES.join(",")}`;
  const rows = await found(
    context.reader,
    { table: "sys_update_version", fields: ["sys_id", "name", "sys_created_on", "payload"] },
    listed("name", updateNames).map((base) => `${base}${sources}`),
    context.signal,
  );
  if (rows === null) return null;
  const shipped = rows.filter((version) => !wroteFromOurs(version, context.decode));
  return new Set(shipped.map((version) => version["name"] ?? ""));
}
