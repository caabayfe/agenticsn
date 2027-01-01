import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import type { BuiltUnit, Fields, InstanceCopy } from "../../metadata/domain/unit";

// The fields that say whether anyone saved a record since.
export const VERSION_FIELDS = ["sys_id", "sys_mod_count", "sys_updated_on"] as const;

export const stamp = (fields: Fields) =>
  `${fields["sys_mod_count"] ?? ""}|${fields["sys_updated_on"] ?? ""}`;

// A unit's version on the instance: its head's stamp, and its rows' (ADR-0033 item 3). Saving
// the unit in a designer, or any row of it, changes it. Push stamps what it loads, because a
// load alone does not (ADR-0030 item 5).
export function versionOf(head: Fields, rows: readonly Fields[]): string {
  if (rows.length === 0) return stamp(head);
  const material = rows
    .map((row) => `${row["sys_id"] ?? ""}:${stamp(row)}`)
    .sort()
    .join(";");
  return `${stamp(head)}|rows:${rows.length}:${sha256Hex(material).slice(0, 16)}`;
}

// Whether an agreed version is a head's stamp alone, taken before the unit's rows were read: a
// ledger written before 2.27.0 agreed on an ATF step without its inputs (pdi15, 2026-12-04).
export const agreedWithoutRows = (agreed: string) => !agreed.includes("|rows:");

// Whether nobody saved the unit since that agreement, as far as its stamps say: one on the head
// alone says nothing of the rows.
export const sameVersion = (agreed: string, now: string) =>
  agreed === now || (agreedWithoutRows(agreed) && now.startsWith(`${agreed}|rows:`));

// The rows of `table` a build carries: not the SDK's delete_multiple instruction (a row with no
// sys_id), nor the records of other tables it writes beside them (an ATF step's element mappings).
export const builtRows = (unit: BuiltUnit, table: string) =>
  unit.children.filter((row) => row.table === table && row.sysId !== "");

// The stamps a save changes whatever it writes: a save of the same values moves them too.
const STAMPS: ReadonlySet<string> = new Set(["sys_mod_count", "sys_updated_on", "sys_updated_by"]);

const unstamped = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([field]) => !STAMPS.has(field)));

// A short token of one field and its value, or of one row: 24 bits, so a changed value goes unseen
// once in about 16 million.
const token = (material: string) => sha256Hex(material).slice(0, 6);

// What the instance's copy holds, without its stamps, as one token per head field and one per row:
// "<head tokens> / <row tokens>", each list sorted. The same after a save that changes nothing (a
// data load writing the values a record holds, a restamp), and different after any other. A
// composite's rows count in any order. Per-field tokens let a later build that reads fewer fields
// still compare (ADR-0033, amendment of 2026-11-28).
export function contentOf(copy: InstanceCopy): string {
  const head = Object.entries(unstamped(copy.head))
    .map(([field, value]) => token(`h\u0000${field}\u0000${value}`))
    .sort();
  const rows = [
    ...copy.children.map((row) => token(`r\u0000${canonicalJson(unstamped(row))}`)),
    `x${copy.foreignRows}`,
  ].sort();
  return `${head.join(" ")} / ${rows.join(" ")}`;
}

// Whether the copy still holds what the agreement recorded, for what a load could overwrite: every
// head field read now has the value it had (fields the build no longer names are not written), and
// the rows are exactly the same (a row removed on the instance would come back). Content in any
// other form proves nothing.
export function contentAgrees(agreed: string, copy: InstanceCopy): boolean {
  const [agreedHead, agreedRows, extra] = agreed.split(" / ");
  if (agreedHead === undefined || agreedRows === undefined || extra !== undefined) return false;
  const [head = "", rows = ""] = contentOf(copy).split(" / ");
  const held = new Set(agreedHead.split(" "));
  return head.split(" ").every((t) => held.has(t)) && rows === agreedRows;
}
