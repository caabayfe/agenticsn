// What a load would do with each row of a client's lists (ADR-0092, decision 6), and the rows of
// the data files it sends for the ones that are new. Pure.
import {
  type DataRow,
  type Join,
  keyPaths,
  type ModuleEntity,
  type RowState,
  rowKey,
} from "../../data/domain/compare-rows";
import type { DataEntity } from "../../pack/domain/manifest-types";
import type { ClientAnswers, ListRow } from "./answers";
import type { CheckedAnswers, OpenPoint } from "./check-answers";
import { same } from "./check-values";
import type { Workshop, WorkshopList } from "./workshop";

export const LIST_KINDS = ["add", "later", "install", "hand"] as const;
// add: its rows are records a load adds. later: the module that takes them is not installed there.
// install: it changes a setting of ours, which an install does. hand: an administrator's work.
export type ListKind = (typeof LIST_KINDS)[number];

export function listKind(
  list: WorkshopList,
  all: readonly DataEntity[],
  installed: readonly DataEntity[],
): ListKind {
  const [first] = list.writes;
  if (first === undefined) return "hand";
  const entity = all.find((e) => e.entity === first.file);
  const adds = entity !== undefined && keyPaths(entity, all) !== null;
  if (list.replaces !== null || !adds) return "install";
  return installed.some((e) => e.entity === entity.entity) ? "add" : "later";
}

type RowOutcome =
  | { readonly kind: "new"; readonly joins?: Join }
  // Somebody ServiceNow has joins a new team: the person says yes or no.
  | { readonly kind: "asks"; readonly joins: Join }
  | { readonly kind: "there" }
  // Its record is there, and something it writes cannot be looked up: the load checks it.
  | { readonly kind: "check" }
  | { readonly kind: "left"; readonly why: string }
  | { readonly kind: "double"; readonly other: string }
  // To correct, or waiting for a row that is.
  | { readonly kind: "wrong"; readonly why: string };

export interface ListRowWrites {
  readonly list: string;
  readonly row: number;
  readonly writes: readonly { readonly file: string; readonly row: DataRow }[];
}

export interface LoadRow extends ListRowWrites {
  // What a person knows it by: its key.
  readonly name: string;
  readonly outcome: RowOutcome;
  // Each of its writes, as the instance stands.
  readonly states: readonly RowState[];
}

const firstLabel = (list: WorkshopList | undefined): string => list?.columns[0]?.label ?? "";

// The names a client's rows use of a list, without a row of their own there.
export function namesUsed(
  workshop: Workshop,
  said: ClientAnswers,
): ReadonlyMap<string, readonly string[]> {
  const used = new Map<string, Set<string>>();
  for (const list of workshop.lists) {
    for (const { label, in: other } of list.columns) {
      if (other === null) continue;
      const names = used.get(other) ?? new Set();
      for (const row of said.lists[list.name] ?? []) names.add(row[label] ?? "");
      used.set(other, names);
    }
  }
  return new Map(
    [...used].map(([name, names]) => {
      const first = firstLabel(workshop.lists.find((l) => l.name === name));
      const given = new Set((said.lists[name] ?? []).map((r) => (r[first] ?? "").toLowerCase()));
      return [name, [...names].filter((n) => n !== "" && !given.has(n.toLowerCase()))] as const;
    }),
  );
}

function outcomeOf(states: readonly RowState[], open: readonly OpenPoint[]): RowOutcome {
  if (open.length > 0) {
    const why = open.map((o) =>
      o.unknown ? `${o.what}, and ServiceNow does not have it` : o.what,
    );
    return { kind: "wrong", why: why.join(". ") };
  }
  const double = states.find((s) => s.kind === "double");
  if (double !== undefined) return double;
  const left = states.find((s) => s.kind === "left");
  if (left !== undefined) return left;
  const asks = states.find((s) => s.kind === "asks");
  if (asks !== undefined) return asks;
  const fresh = states.filter((s) => s.kind === "new");
  if (fresh.length > 0) return fresh.find((s) => s.joins !== undefined) ?? { kind: "new" };
  return { kind: states.some((s) => s.kind === "unread") ? "check" : "there" };
}

export function loadRows(
  workshop: Workshop,
  checked: Pick<CheckedAnswers, "open" | "lists">,
  writes: readonly ListRowWrites[],
  stateOf: (write: ListRowWrites["writes"][number]) => RowState,
): readonly LoadRow[] {
  const rows = writes.map((row): LoadRow => {
    const list = workshop.lists.find((l) => l.name === row.list);
    const cells = checked.lists.get(row.list)?.[row.row - 1]?.cells ?? {};
    const open = checked.open.filter((o) => o.list === row.list && o.row === row.row);
    const states = row.writes.map(stateOf);
    const name = (list?.key ?? []).map((label) => cells[label] ?? "").filter((c) => c !== "");
    return { ...row, name: name.join(" / "), states, outcome: outcomeOf(states, open) };
  });
  return withoutWaiting(workshop, checked, rows);
}

const stops = ({ outcome }: LoadRow): boolean =>
  outcome.kind === "wrong" || outcome.kind === "double";

// A row that names one that cannot be added yet waits for it, and so does whoever names that row.
function withoutWaiting(
  workshop: Workshop,
  checked: Pick<CheckedAnswers, "lists">,
  rows: readonly LoadRow[],
): readonly LoadRow[] {
  const cellsOf = ({ list, row }: LoadRow): ListRow =>
    checked.lists.get(list)?.[row - 1]?.cells ?? {};
  const stopped = rows.filter(stops);
  if (stopped.length === 0) return rows;
  const blocked = (list: string, name: string): boolean => {
    const label = firstLabel(workshop.lists.find((l) => l.name === list));
    return stopped.some((r) => r.list === list && same(cellsOf(r)[label] ?? "", name));
  };
  let changed = false;
  const next = rows.map((row): LoadRow => {
    if (stops(row) || row.outcome.kind === "there") return row;
    const cells = cellsOf(row);
    const columns = workshop.lists.find((l) => l.name === row.list)?.columns ?? [];
    const waits = columns.find(
      ({ label, in: other }) => other !== null && blocked(other, cells[label] ?? ""),
    );
    if (waits === undefined) return row;
    changed = true;
    const why = `waits for ${cells[waits.label] ?? ""} in ${waits.in ?? ""}`;
    return { ...row, outcome: { kind: "wrong", why } };
  });
  return changed ? withoutWaiting(workshop, checked, next) : next;
}

export const isSent = ({ outcome }: LoadRow): boolean =>
  outcome.kind === "new" || outcome.kind === "check";

export const isWaiting = ({ outcome }: LoadRow): boolean =>
  ["asks", "double", "wrong"].includes(outcome.kind);

// Whoever a row of the same list names comes before it: a manager before their team's people.
function namedFirst(entity: ModuleEntity, rows: readonly DataRow[]): readonly DataRow[] {
  const own = entity.columns.filter((c) => c.references === entity.entity).map((c) => c.name);
  const byKey = new Map(rows.map((row) => [rowKey(entity, row).toLowerCase(), row] as const));
  const done = new Set<DataRow>();
  const place = (row: DataRow, waiting: ReadonlySet<DataRow>): void => {
    if (done.has(row) || waiting.has(row)) return;
    for (const column of own) {
      const other = byKey.get((row[column] ?? "").toLowerCase());
      if (other !== undefined) place(other, new Set([...waiting, row]));
    }
    done.add(row);
  };
  for (const row of rows) place(row, new Set());
  return [...done];
}

// The rows a load sends, by entity, each key once: a category is on every row of its own.
export function sentRows(
  entities: readonly ModuleEntity[],
  rows: readonly LoadRow[],
): ReadonlyMap<string, readonly DataRow[]> {
  const sent = rows
    .filter(isSent)
    .flatMap(({ writes, states }) =>
      writes.filter((_, i) => ["new", "unread"].includes(states[i]?.kind ?? "")),
    );
  return new Map(
    entities.map((entity) => {
      const mine = sent.filter((w) => w.file === entity.entity).map((w) => w.row);
      const once = new Map(mine.map((row) => [rowKey(entity, row), row] as const));
      return [entity.entity, namedFirst(entity, [...once.values()])] as const;
    }),
  );
}

// The rows of the lists that gave the row of a data file with this key.
export const givenBy = (
  entity: ModuleEntity,
  key: string,
  rows: readonly LoadRow[],
): readonly LoadRow[] =>
  rows.filter(
    (row) =>
      isSent(row) &&
      row.writes.some((w) => w.file === entity.entity && rowKey(entity, w.row) === key),
  );
