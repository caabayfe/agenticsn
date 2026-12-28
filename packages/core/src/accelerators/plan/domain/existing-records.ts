import { sha256Hex } from "../../../kernel/sha256";
import type { DataEntity } from "../../pack/domain/manifest-types";
import { table } from "./markdown-table";

// What a client's rows find on the instance, for the plan (ADR-0087). Rows are numbered from 1,
// the header left out, and never named: the plan is committed, and a row may name a person.
export interface ExistingCount {
  readonly entity: string;
  readonly rows: number;
  // Rows that find a record no load created: the client's, used as it is.
  readonly kept: number;
  // Rows that find a record an earlier load created, which this one updates.
  readonly loaded: number;
  // Rows whose name more than one record has.
  readonly several: readonly number[];
  // Rows whose name could not be looked up.
  readonly unread: readonly number[];
}

export interface ExistingFound {
  readonly found: readonly { readonly value: string; readonly sysId: string }[];
  readonly unread: readonly string[];
}

// The sys_id a pack's load gives the record it creates from a row: what tells it from a client's.
const anchorOf = (pack: string, module: string, entity: string, key: string) =>
  sha256Hex(["anchor", pack, module, entity, key].join("/")).slice(0, 32);

export function countExisting(
  owner: { readonly pack: string; readonly module: string; readonly entity: string },
  keys: readonly string[],
  read: ExistingFound,
): ExistingCount {
  // The instance compares names without regard to case, and so does the load.
  const records = Map.groupBy(read.found, (r) => r.value.toLowerCase());
  const rowsWhere = (holds: (key: string) => boolean) =>
    keys.flatMap((key, i) => (holds(key) ? [i + 1] : []));
  const at = (key: string) => records.get(key.toLowerCase()) ?? [];
  const loaded = (key: string) =>
    at(key).some((r) => r.sysId === anchorOf(owner.pack, owner.module, owner.entity, r.value));
  return {
    entity: owner.entity,
    rows: keys.length,
    kept: rowsWhere((k) => at(k).length > 0 && !loaded(k)).length,
    loaded: rowsWhere(loaded).length,
    several: rowsWhere((k) => at(k).length > 1),
    unread: rowsWhere((k) => read.unread.includes(k)),
  };
}

// The table and field an entity's rows are looked up by, or null for one the plan does not look
// up: only an entity that never changes a client's record says what is kept.
export function lookupOf(entity: DataEntity): { table: string; field: string } | null {
  const [key] = entity.key;
  const field = entity.columns.find((c) => c.name === key)?.field ?? null;
  if (entity.ownOnly !== true || entity.target === null || field === null) return null;
  return { table: entity.target, field };
}

const pointed = (
  counts: readonly ExistingCount[],
  rows: (c: ExistingCount) => readonly number[],
  why: string,
) =>
  counts
    .filter((c) => rows(c).length > 0)
    .map((c) => {
      const numbers = rows(c);
      return `- ${c.entity}, row${numbers.length > 1 ? "s" : ""} ${numbers.join(", ")}: ${why}`;
    });

export function existingSection(counts: readonly ExistingCount[] | undefined): string[] {
  if (counts === undefined || counts.length === 0) return [];
  const notes = [
    ...pointed(
      counts,
      (c) => c.several,
      "several records have this name. The load uses the first it finds: rename the others, or check that any of them will do.",
    ),
    ...pointed(
      counts,
      (c) => c.unread,
      "not looked up, because the name holds a character queries use.",
    ),
  ];
  return [
    "",
    "**Already on the instance** (ADR-0087). A row that finds a record of yours uses it and changes nothing of it. A record an earlier load created is updated, unless someone renamed it or its account is in use.",
    "",
    ...table(
      ["Entity", "Rows", "New", "Yours, kept as they are", "Loaded before"],
      counts.map((c) => [
        c.entity,
        String(c.rows),
        String(c.rows - c.kept - c.loaded - c.unread.length),
        String(c.kept),
        String(c.loaded),
      ]),
    ),
    ...(notes.length === 0 ? [] : ["", ...notes]),
  ];
}
